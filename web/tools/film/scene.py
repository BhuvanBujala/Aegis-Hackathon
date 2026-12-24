"""The room, the boxes and the camera, for Blender's Cycles. See render.py for how it is used."""
import bpy, json, math, os, sys
import numpy as np
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); IN = os.path.join(HERE, 'in')
data = json.load(open(f'{IN}/scene.json')); raw = np.fromfile(f'{IN}/scene.bin', dtype=np.uint8); shots = data['shots']; LAST = len(shots) - 1

bpy.ops.wm.read_factory_settings(use_empty=True)
BLIND = 1.7
sc = bpy.context.scene; col = sc.collection
root = bpy.data.objects.new('root', None); root.rotation_euler = (math.pi / 2, 0, 0); col.objects.link(root)   # y is up in the film's own numbers

# ---------------------------------------------------------------- materials
def srgb(h): return tuple(((c / 12.92) if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))) + (1,)
def image(name, color=False, ext='REPEAT'):
    im = bpy.data.images.load(f'{IN}/{name}.png', check_existing=True); im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'; return im
class Mat:
    def __init__(s, name):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.b = next(n for n in s.t.nodes if n.type == 'BSDF_PRINCIPLED'); s.co = None
    def n(s, kind, ins=None, **props):
        n = s.t.nodes.new(kind)
        for k, v in props.items(): setattr(n, k, v)
        for k, v in (ins or {}).items(): s.put(n.inputs[k], v)
        return n
    def put(s, sock, v):
        if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, sock)
        elif isinstance(v, bpy.types.Node): s.t.links.new(v.outputs[0], sock)
        else: sock.default_value = v
    def set(s, **kw):
        for k, v in kw.items(): s.put(s.b.inputs[k.replace('_', ' ')], v)
        return s
    def math(s, op, a, b=0., clamp=False): n = s.n('ShaderNodeMath', operation=op, use_clamp=clamp); s.put(n.inputs[0], a); s.put(n.inputs[1], b); return n.outputs[0]
    def ramp(s, v, lo, hi, a=0., b=1.): n = s.n('ShaderNodeMapRange', clamp=True, interpolation_type='SMOOTHSTEP'); [s.put(n.inputs[i], x) for i, x in enumerate((v, lo, hi, a, b))]; return n.outputs[0]
    def mix(s, f, a, b): n = s.n('ShaderNodeMix', data_type='RGBA'); s.put(n.inputs[0], f); s.put(n.inputs[6], a); s.put(n.inputs[7], b); return n.outputs[2]
    def obj(s):
        if not s.co: s.co = s.n('ShaderNodeTexCoord').outputs['Object']
        return s.co
    def scaled(s, sx, sy, sz): return s.n('ShaderNodeMapping', {'Vector': s.obj(), 'Scale': (sx, sy, sz)}).outputs[0]
    def noise(s, scale, detail=3., rough=.5, vec=None): return s.n('ShaderNodeTexNoise', {'Vector': vec or s.obj(), 'Scale': scale, 'Detail': detail, 'Roughness': rough}).outputs[0]
    def pic(s, name, vec, color=False, ext='REPEAT', projection='FLAT'):
        n = s.n('ShaderNodeTexImage', image=image(name, color), extension=ext, projection=projection, interpolation='Cubic'); 
        if projection == 'BOX': n.projection_blend = .25
        s.put(n.inputs[0], vec); return n
    def bump(s, h, strength, dist, normal=None):
        n = s.n('ShaderNodeBump', {'Height': h, 'Strength': strength, 'Distance': dist}); 
        if normal: s.put(n.inputs['Normal'], normal)
        return n.outputs[0]
    def dirt(s, dist, samples=1): return s.n('ShaderNodeAmbientOcclusion', {'Distance': dist}, samples=samples, only_local=True).outputs['AO']

def metal(name, base, rough):
    """Metal blasted with fine beads and anodised: soft, even reflections and no pattern."""
    m = Mat(name); drift = m.ramp(m.noise(2.2, 3, .55), .3, .7, -.006, .008); r = m.math('ADD', rough, drift)
    m.set(Metallic=1., Base_Color=base, Roughness=r, Normal=m.bump(m.noise(520, 1, .5), .05, .0006))
    return m.m
def ink(name, rough=.5):
    """Only the letters of a picture. Everything around them is left out, so what is underneath shows."""
    m = Mat(name); m.set(Base_Color=srgb('#171c19'), Roughness=rough, Specular_IOR_Level=.25, Alpha=m.math('SUBTRACT', 1., m.pic(name, m.n('ShaderNodeTexCoord').outputs['UV'], ext='EXTEND').outputs[0])); return m.m
def make(name):
    if name == 'aluminium': return metal(name, srgb('#d3d7d4'), .3)
    if name.startswith('front') or name in ('code', 'tag'): return ink(name)
    if name == 'inside': return metal(name, srgb('#dadedb'), .34)
    if name == 'red': return metal(name, srgb('#7c0c14'), .36)
    if name == 'steel': return metal(name, srgb('#f0ece4'), .13)
    if name == 'white': return Mat(name).set(Base_Color=srgb('#e9ebe6'), Roughness=.42).m
    if name == 'wall': m = Mat(name); return m.set(Base_Color=m.mix(m.ramp(m.noise(.6, 3, .5), .3, .7), srgb('#16342a'), srgb('#19392e')), Roughness=.62, Specular_IOR_Level=.3, Normal=m.bump(m.noise(240, 2, .5), .06, .002)).m
    if name == 'table': m = Mat(name); return m.set(Base_Color=srgb('#1b2c24'), Roughness=m.ramp(m.noise(1.6, 4, .6), .3, .7, .2, .27), Specular_IOR_Level=.55, Normal=m.bump(m.noise(300, 2, .5), .05, .0012)).m
    raise KeyError(name)
mats = {}
def mat(name):
    if name not in mats: mats[name] = make(name)
    return mats[name]

# ---------------------------------------------------------------- objects, straight from the site's own models
objs = {}
def get(rng): o, n = rng; return raw[o:o + n * 4].view(np.float32)
skip = set()
for nd in data['nodes']:
    if nd['name'] == 'window' or nd['parent'] in skip: skip.add(nd['name']); continue      # the light has its own window
    if 'p' in nd:
        p, nr, uv = get(nd['p']).reshape(-1, 3), get(nd['n']).reshape(-1, 3), get(nd['u']).reshape(-1, 2); keys, inv = np.unique(np.round(p, 5), axis=0, return_inverse=True); inv = inv.reshape(-1); tri = inv.reshape(-1, 3)
        ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2]); tri = tri[ok]; sel = np.repeat(ok, 3); me = bpy.data.meshes.new(nd['name'])
        me.vertices.add(len(keys)); me.vertices.foreach_set('co', keys.astype(np.float32).ravel()); me.loops.add(tri.size); me.loops.foreach_set('vertex_index', tri.ravel().astype(np.int32)); me.polygons.add(len(tri)); me.polygons.foreach_set('loop_start', np.arange(0, tri.size, 3, dtype=np.int32))
        me.update(calc_edges=True); l = me.uv_layers.new(); l.data.foreach_set('uv', uv[sel].ravel()); me.polygons.foreach_set('use_smooth', np.ones(len(tri), bool)); me.normals_split_custom_set(nr[sel].tolist()); me.materials.append(mat(nd['mat'])); ob = bpy.data.objects.new(nd['name'], me)
    else: ob = bpy.data.objects.new(nd['name'], None)
    col.objects.link(ob); ob.parent = objs.get(nd['parent'], root); ob.matrix_basis = Matrix([nd['m'][i::4] for i in range(4)]); objs[nd['name']] = ob
LID = tuple(objs['lidB'].matrix_basis.translation)
for k in ('lidA', 'lidB', 'floor', 'key'): objs[k].rotation_mode = 'ZYX'; objs[k].matrix_basis = objs[k].matrix_basis

# ---------------------------------------------------------------- light
def aim(o, frm, to): o.parent = root; f, t = Vector(frm), Vector(to); z = (f - t).normalized(); x = Vector((0, 1, 0)).cross(z).normalized(); y = z.cross(x); o.matrix_basis = Matrix((x, y, z)).transposed().to_4x4(); o.location = f
def lamp(name, kind, power, color, frm, to, **kw):
    d = bpy.data.lights.new(name, kind); d.energy = power; d.color = color; [setattr(d, k, v) for k, v in kw.items()]; o = bpy.data.objects.new(name, d); col.objects.link(o); aim(o, frm, to); return o
def sun_at(az, el, d=30): return (-math.cos(el) * math.cos(az) * d, math.sin(el) * d, math.cos(el) * math.sin(az) * d)
sun = lamp('sun', 'SPOT', 1, (1, .74, .47), sun_at(.72, .37), (0, .9, -.6), spot_size=math.radians(26), spot_blend=0, shadow_soft_size=.16)
# the sun shines through a tall plain window, and through a tree that moves in the wind
sun.data.use_nodes = True; t = sun.data.node_tree; em = next(n for n in t.nodes if n.type == 'EMISSION'); L = t.links.new
def tn(kind, **p): n = t.nodes.new(kind); [setattr(n, k, v) for k, v in p.items()]; return n
tc = tn('ShaderNodeTexCoord'); sp = tn('ShaderNodeSeparateXYZ'); L(tc.outputs['Normal'], sp.inputs[0]); dv = []
for i in (0, 1): m = tn('ShaderNodeMath', operation='DIVIDE'); L(sp.outputs[i], m.inputs[0]); L(sp.outputs[2], m.inputs[1]); dv.append(m)
cb = tn('ShaderNodeCombineXYZ'); L(dv[0].outputs[0], cb.inputs[0]); L(dv[1].outputs[0], cb.inputs[1])
def layer(name, scale, loc, keep, ext='CLIP'):
    mp = tn('ShaderNodeMapping'); L(cb.outputs[0], mp.inputs[0]); mp.inputs['Scale'].default_value = (scale, scale, 1); mp.inputs['Location'].default_value = (*loc, 0); im = tn('ShaderNodeTexImage', image=image(name), extension=ext, interpolation='Cubic'); L(mp.outputs[0], im.inputs[0]); return mp, im
sash_m, sash_i = layer('sash', 2.6, (.5, .5), 1); far_m, far_i = layer('leaves-far', 2.0, (.5, .42), 1, 'REPEAT'); near_m, near_i = layer('leaves-near', 1.55, (.42, .5), 1, 'REPEAT')
def through(im, amt): a = tn('ShaderNodeMath', operation='MULTIPLY'); L(im.outputs[0], a.inputs[0]); a.inputs[1].default_value = amt; b = tn('ShaderNodeMath', operation='SUBTRACT'); b.inputs[0].default_value = 1; L(a.outputs[0], b.inputs[1]); return b
f1, f2 = through(far_i, .7), through(near_i, .86); m1 = tn('ShaderNodeMath', operation='MULTIPLY'); L(f1.outputs[0], m1.inputs[0]); L(f2.outputs[0], m1.inputs[1]); m2 = tn('ShaderNodeMath', operation='MULTIPLY'); L(m1.outputs[0], m2.inputs[0]); L(sash_i.outputs[0], m2.inputs[1]); L(m2.outputs[0], em.inputs['Strength'])

def plane(name, w, h, frm, to, emit=None, color=None, camera=False, diffuse=True):
    me = bpy.data.meshes.new(name); me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(); uv.data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1]); o = bpy.data.objects.new(name, me); col.objects.link(o); aim(o, frm, to); me.materials.append(emit or color); o.visible_camera = camera; o.visible_diffuse = diffuse; o.visible_shadow = False; return o
def glow(name, lo, hi, power, side=0.):
    """A lit surface, `lo` at the foot and `hi` at the head, fading out at its edges like a cloth in front of a lamp."""
    m = bpy.data.materials.new(name); m.use_nodes = True; tr = m.node_tree; tr.nodes.clear(); o = tr.nodes.new('ShaderNodeOutputMaterial'); e = tr.nodes.new('ShaderNodeEmission'); u = tr.nodes.new('ShaderNodeTexCoord'); s = tr.nodes.new('ShaderNodeSeparateXYZ'); mx = tr.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; tr.links.new(u.outputs['UV'], s.inputs[0]); tr.links.new(s.outputs[1], mx.inputs[0]); mx.inputs[6].default_value = lo; mx.inputs[7].default_value = hi; tr.links.new(mx.outputs[2], e.inputs[0]); tr.links.new(e.outputs[0], o.inputs[0]); e.inputs[1].default_value = power
    if side:
        prev = None
        for i in (0, 1):
            a = tr.nodes.new('ShaderNodeMath'); a.operation = 'PINGPONG'; tr.links.new(s.outputs[i], a.inputs[0]); a.inputs[1].default_value = .5; r = tr.nodes.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHERSTEP'; tr.links.new(a.outputs[0], r.inputs[0]); r.inputs[2].default_value = side; q = tr.nodes.new('ShaderNodeMath'); q.operation = 'MULTIPLY'; tr.links.new(r.outputs[0], q.inputs[0]); q.inputs[1].default_value = power if prev is None else 1
            if prev: tr.links.new(prev.outputs[0], q.inputs[1])
            prev = q
        tr.links.new(prev.outputs[0], e.inputs[1])
    return m, e
# what the metal sees: two tall windows on the left, a pale blind behind the camera, a lamp on the right, and a dark room
sky_m, sky_e = glow('sky', srgb('#7f9a8a'), srgb('#d9e8f6'), 5.5)
def tall(x, z, w=3.0, h=8.5, y=3.4):
    plane('pane', w, h, (x, y, z), (x + 1, y, z), sky_m)
tall(-8, -.2); tall(-8, 5.2)
def cloth(name, power):
    """A pale blind behind the camera: bright on the left, falling away to the right and to the floor, so flat metal gets a slope of light and not a mirror's black."""
    m = bpy.data.materials.new(name); m.use_nodes = True; tr = m.node_tree; tr.nodes.clear(); N = tr.nodes.new; o, e, u, sp = N('ShaderNodeOutputMaterial'), N('ShaderNodeEmission'), N('ShaderNodeTexCoord'), N('ShaderNodeSeparateXYZ'); tr.links.new(u.outputs['UV'], sp.inputs[0])
    def curve(sock, pts):
        c = N('ShaderNodeValToRGB'); c.color_ramp.interpolation = 'B_SPLINE'; el = c.color_ramp.elements; el[0].position, el[1].position = pts[0][0], pts[-1][0]; el[0].color = (pts[0][1],) * 3 + (1,); el[1].color = (pts[-1][1],) * 3 + (1,)
        for p, v in pts[1:-1]: q = el.new(p); q.color = (v, v, v, 1)
        tr.links.new(sock, c.inputs[0]); return c.outputs[0]
    x, y = curve(sp.outputs[0], [(0, 0), (.2, .3), (.36, .3), (.43, .55), (.505, 1.3), (.555, 1.35), (.62, .6), (.72, .24), (1, .03)]), curve(sp.outputs[1], [(0, .04), (.27, .16), (.345, .62), (.43, 1.15), (.6, .95), (.8, .5), (1, .1)])
    k = N('ShaderNodeMath'); k.operation = 'MULTIPLY'; tr.links.new(x, k.inputs[0]); tr.links.new(y, k.inputs[1]); p = N('ShaderNodeMath'); p.operation = 'MULTIPLY'; tr.links.new(k.outputs[0], p.inputs[0]); p.inputs[1].default_value = power
    tr.links.new(p.outputs[0], e.inputs[1]); e.inputs[0].default_value = srgb('#efeae0'); tr.links.new(e.outputs[0], o.inputs[0]); return m, p
blind_m, blind_e = cloth('blind', BLIND)
# seen from the boxes its left is our left, so it faces them
blind = plane('blind', 30, 17, (3.5, 1.2, 13), (3.5, 1.2, 0), blind_m, diffuse=False)
shade_m, shade_e = glow('shade', srgb('#ff9b45'), srgb('#ffd9a0'), 9, .3); plane('shade', 1.7, 1.5, (8.2, 2.6, 6.5), (1, 1, 0), shade_m)
head_m, head_e = glow('head', srgb('#cfd6d0'), srgb('#cfd6d0'), .55, .4); plane('head', 9, 5, (2.6, 8.5, 1), (2.62, 0, 1), head_m)
spot = lamp('lamp', 'AREA', 1, (1, .80, .56), (2.9, 4.6, 2.2), (2.2, .3, 0), shape='DISK', size=.5)
card = lamp('card', 'AREA', 1, (1, .83, .62), (-1.5, 4.0, 5.4), (.8, 1.6, 2.05), shape='RECTANGLE', size=1.7, size_y=1.1)
for o in (spot, card): o.visible_camera = False
w = bpy.data.worlds.new('room'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = srgb('#23352c'); bg.inputs[1].default_value = .16

# ---------------------------------------------------------------- camera
cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); col.objects.link(cam); cam.parent = root; cam.rotation_mode = 'QUATERNION'; sc.camera = cam; cd.sensor_width = 36; cd.dof.use_dof = True; cd.dof.aperture_blades = 9; cd.dof.aperture_rotation = .3; cd.clip_start = .02
BASE = .045; FLOOR = BASE + .36
def pose(s, n=0, key=None, sway=None):
    """Puts everything where `s` says. With `key`, also writes it down as frame `key`."""
    todo = []
    def put(o, path, v, i=-1):
        cur = getattr(o, path) if not path.startswith('[') else None
        setattr(o, path, v); todo.append((o, path))
    put(objs['lidA'], 'location', (0, LID[1] + s['liftA'], LID[2])); put(objs['lidB'], 'location', (0, LID[1] + s['liftB'], LID[2])); put(objs['tray'], 'location', (0, s['trayUp'], 0))
    put(objs['floor'], 'location', (s['floorX'], FLOOR + s['floorUp'], s['floorZ'])); put(objs['floor'], 'rotation_euler', (s['tilt'], s['spin'], s['yaw']))
    put(objs['key'], 'location', (.02 + s['keyX'], BASE + .085 + s['keyUp'], s['keyZ'])); put(objs['key'], 'rotation_euler', (s['keyTilt'], s['keySpin'], 0))
    p = Vector(sun_at(s['az'], s['el'])); aim(sun, p, (0, .9, -.6)); sun.rotation_mode = 'QUATERNION'; sun.rotation_quaternion = sun.matrix_basis.to_quaternion(); sun.scale = (1, 1, 1); todo += [(sun, 'location'), (sun, 'rotation_quaternion')]
    put(sun.data, 'energy', s['sun'] * SUN); put(sun.data, 'color', s['sunC']); put(spot.data, 'energy', s['lamp'] * LAMP); put(card.data, 'energy', s.get('card', 0) * CARD)
    aim(spot, s.get('lampAt', (2.9, 4.6, 2.2)), s.get('lampTo', (2.2, .3, 0))); spot.data.color = s.get('lampC', (1, .80, .56)); aim(card, (-1.5, 4.0, 5.4), s['cardTo']); blind_e.inputs[1].default_value = BLIND * s.get('blind', 1)
    k = s['env']
    for sock, v in ((sky_e.inputs[1], 5.5 * s['sky'] / 2.2), (bg.inputs[1], .16 * k)): sock.default_value = v; todo.append((sock, 'default_value'))
    # wind: two layers of leaves on different paths that meet again after one turn
    a = 2 * math.pi * (sway if sway is not None else n / 192); far_m.inputs['Location'].default_value = (.5 + .010 * math.sin(a), .42 + .006 * math.sin(2 * a + 1), 0); near_m.inputs['Location'].default_value = (.42 + .017 * math.sin(a + .7) + .005 * math.sin(3 * a), .5 + .010 * math.sin(2 * a + 2), 0); near_m.inputs['Rotation'].default_value = (0, 0, .018 * math.sin(a + 1.4))
    todo += [(far_m.inputs['Location'], 'default_value'), (near_m.inputs['Location'], 'default_value'), (near_m.inputs['Rotation'], 'default_value')]
    aim(cam, s['from'], s['look']); q = cam.matrix_basis.to_quaternion(); q2 = getattr(pose, 'last', q); q = -q if q.dot(q2) < 0 else q; pose.last = q.copy(); cam.rotation_quaternion = q; cam.location = s['from']; todo += [(cam, 'location'), (cam, 'rotation_quaternion')]
    put(cd, 'lens', 18 / (math.tan(math.radians(s['fov']) / 2) * 16 / 9)); put(cd.dof, 'focus_distance', s.get('focus') or (Vector(s['from']) - Vector(s['look'])).length); put(cd.dof, 'aperture_fstop', cd.lens / 1000 / s['open'])
    for o, v in ((objs['A'], s.get('a', 1)), (objs['key'], s.get('k', 1)), (objs['floor'], s.get('f', 1))):
        for c in [o, *o.children_recursive]: c.hide_render = not v
    for k in ('lidA', 'lidB', 'tray', 'floor', 'key'):        # `unseen` parts still cast their shadows, for what is behind something that gets pulled away
        for c in [objs[k], *objs[k].children_recursive]: c.visible_camera = k not in s.get('unseen', ())
    for k in ('A', 'B'):        # `blank` leaves the names off, for a picture where the page writes them itself
        for c in objs[k].children_recursive:
            if c.type == 'MESH' and c.data.materials[0].name.startswith('front'): c.hide_render = bool(s.get('blank')) or (k == 'A' and not s.get('a', 1))
    if key is not None:
        for o, path in todo:
            o.keyframe_insert(path, frame=key) if not isinstance(o, bpy.types.CameraDOFSettings) else cd.keyframe_insert('dof.' + path, frame=key)
SUN, LAMP, CARD = 3.4, 9., 7.

# ---------------------------------------------------------------- camera film and quality
def quality(w, h, samples, noise=.02):
    r = sc.render; r.engine = 'CYCLES'; r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100; r.use_persistent_data = True
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = d.type == 'METAL'
    c = sc.cycles; c.device = 'GPU'; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = noise; c.adaptive_min_samples = min(12, samples); c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'; c.denoising_use_gpu = True
    c.max_bounces = 6; c.diffuse_bounces = 2; c.glossy_bounces = 5; c.transmission_bounces = 0; c.volume_bounces = 0; c.sample_clamp_indirect = 6; c.sample_clamp_direct = 0; c.blur_glossy = .35; c.caustics_reflective = True; c.caustics_refractive = False; c.use_light_tree = True; c.pixel_filter_type = 'BLACKMAN_HARRIS'; c.filter_width = 1.4
    v = sc.view_settings; v.view_transform = 'AgX'; v.look = 'AgX - Medium High Contrast'; v.exposure = EXPOSURE; r.dither_intensity = 1; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGB'; r.image_settings.compression = 15; r.film_transparent = False
EXPOSURE = 0.
def bloom(strength=.14):
    """What a real lens does around a bright edge: a small soft spill of light."""
    g = bpy.data.node_groups.new('lens', 'CompositorNodeTree'); sc.compositing_node_group = g; g.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor'); rl = g.nodes.new('CompositorNodeRLayers'); gl = g.nodes.new('CompositorNodeGlare'); out = g.nodes.new('NodeGroupOutput')
    for k, v in {'Type': 'Bloom', 'Quality': 'High', 'Threshold': 1.6, 'Strength': strength, 'Size': .45, 'Saturation': .85, 'Smoothness': .4}.items():
        if k in gl.inputs: gl.inputs[k].default_value = v
        else: print('no glare input', k, [i.name for i in gl.inputs])
    g.links.new(rl.outputs['Image'], gl.inputs['Image']); g.links.new(gl.outputs['Image'], out.inputs[0]); sc.render.use_compositing = True
bloom()
