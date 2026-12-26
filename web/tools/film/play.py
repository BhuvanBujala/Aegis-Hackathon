"""The pictures for the parts of the page that people play with. All of it is the same case in the same room.

    python play.py inside            the opening with the fronts of both cases cut away, for the window that follows the pointer
    python play.py gate [frames]     four cases opening, one for each answer, and the empty table they stand on
    python play.py asks [frames]     five things that turn, one for each question
    python play.py lamp [frames]     the last picture, with the lamp in 24 places from left to right

Add `try` for a small rough version. pack.py turns the pictures into what the page loads.
"""
import sys; from scene import *
from PIL import Image as Paint, ImageDraw, ImageFont
what = sys.argv[1]; rough = 'try' in sys.argv; only = [int(a) for a in sys.argv[2:] if a.isdigit()]
OUT = f'{HERE}/{"tries" if rough else what}'; os.makedirs(OUT, exist_ok=True); os.makedirs(f'{HERE}/stills', exist_ok=True)
def shoot(path, again=False):
    if os.path.exists(path) and not again and not rough: return
    sc.render.filepath = path + '.part.png'; bpy.ops.render.render(write_still=True); os.replace(path + '.part.png', path); print('SHOT', os.path.basename(path), flush=True)
def kids(o): return [o, *o.children_recursive]
def show(o, on=True):
    for c in kids(o): c.hide_render = not on
def solid(name, v, f, m, bevel=.008, angle=30):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.update(); me.materials.append(m); o = bpy.data.objects.new(name, me); col.objects.link(o)
    if bevel: b = o.modifiers.new('edge', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(angle); b.harden_normals = True
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool)); return o
def slab(name, outline, thick, m, **k):
    n = len(outline); v = [(x, y, z) for z in (-thick / 2, thick / 2) for x, y in outline]
    return solid(name, v, [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, **k)
def lathe(name, prof, m, n=96, sharp=35):
    """Turned about the y axis: [radius, height]."""
    v = [(r * math.cos(2 * math.pi * k / n), y, -r * math.sin(2 * math.pi * k / n)) for r, y in prof for k in range(n)]
    f = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)] + [tuple(range(n))[::-1], tuple((len(prof) - 1) * n + k for k in range(n))]
    o = solid(name, v, f, m, bevel=0); e = o.modifiers.new('edge', 'EDGE_SPLIT'); e.split_angle = math.radians(sharp); return o
def group(name, home, *parts):
    g = bpy.data.objects.new(name, None); col.objects.link(g); g.parent = home; g.rotation_mode = 'YXZ'
    for p in parts: p.parent = g
    return g
soft = lambda a, b, x: 1 - (1 - min(1, max(0, (x - a) / (b - a)))) ** 3

# ---------------------------------------------------------------- the opening, cut open
if what == 'inside':
    s = {**shots[0], 'keyUp': .1, 'keyTilt': .78, 'keySpin': .1, 'keyX': .02, 'keyZ': .3, 'open': .03}; pose(s, 0)
    for k in ('lidA', 'lidB'): show(objs[k], False)
    for c in objs['A'].children_recursive + objs['B'].children_recursive:
        if c.type == 'MESH' and c.data.materials[0].name.startswith('front'): c.hide_render = True
    todo = []
    for b in 'AB':
        for c in objs[b].children_recursive:
            if c.type != 'MESH' or c.data.materials[0].name not in ('aluminium', 'inside', 'red'): continue
            s2 = c.material_slots[0]; m = c.data.materials[0].copy(); s2.link = 'OBJECT'; s2.material = m; todo.append((m, .425 if b == 'A' else -1.))
    for c in objs['floor'].children_recursive:
        if c.type == 'MESH' and c.data.materials[0].name == 'code': c.hide_render = True
    for m, low in todo:
        t = m.node_tree; N = t.nodes.new; L = t.links.new; out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); was = out.inputs[0].links[0].from_socket
        # everything closer to you than the front wall is left out: the wall itself, and the front of the tray
        g, sp, mt = N('ShaderNodeNewGeometry'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeMath'); tc = N('ShaderNodeTexCoord'); L(tc.outputs['Object'], sp.inputs[0]); mt.operation = 'GREATER_THAN'; mt.inputs[1].default_value = .5; L(sp.outputs[2], mt.inputs[0]); up, both = N('ShaderNodeMath'), N('ShaderNodeMath'); up.operation = 'GREATER_THAN'; up.inputs[1].default_value = low; L(sp.outputs[1], up.inputs[0]); both.operation = 'MULTIPLY'; L(mt.outputs[0], both.inputs[0]); L(up.outputs[0], both.inputs[1])
        mx, tr = N('ShaderNodeMixShader'), N('ShaderNodeBsdfTransparent'); L(both.outputs[0], mx.inputs[0]); L(was, mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); L(mx.outputs[0], out.inputs[0])
    a = lamp('in', 'AREA', 22, (1, .95, .86), (1.1, 2.6, 4.2), (1.1, .4, 0), shape='DISK', size=1.2); a.visible_camera = False
    low = lamp('low', 'AREA', 9, (1, .9, .8), (2.7, 1.0, 3.2), (2.2, .2, 0), shape='DISK', size=.5); low.visible_camera = False; low.visible_glossy = False
    quality(*((960, 540, 16, .05) if rough else (2560, 1440, 64, .02))); sc.cycles.transparent_max_bounces = 16; shoot(f'{OUT if rough else HERE + "/stills"}/inside.png', True)

# ---------------------------------------------------------------- the last picture, with the lamp all along the table
elif what == 'lamp':
    q = dict(json.load(open(f'{HERE}/stills.json'))['evening']); q.pop('_f'); COUNT = 24; quality(*((640, 360, 10, .06) if rough else (1600, 900, 32, .03)))
    for i in only or range(COUNT):
        k = i / (COUNT - 1); x = -2.6 + k * 9.6; pose({**shots[600], **q, 'lampAt': [x, 3.5, 2.9], 'lampTo': [1.2 + (x - 1.2) * .3, .3, 0], 'lamp': 125}, 600); shoot(f'{OUT}/lamp-{i:02d}.png')

else:
    # one plain case in the middle of the table, without a name: the page writes that
    keep = objs['key']; keep.parent = None; keep.rotation_mode = 'XYZ'; keep.matrix_basis = Matrix.Identity(4)
    base = {**shots[600], 'open': .02, 'liftA': 0, 'liftB': 0, 'k': 1, 'f': 0, 'sun': 0, 'sky': 2.6, 'env': 1.3, 'card': 0, 'blank': 1, 'lampC': [1, .86, .68]}
    A = objs['A']; made = [(c, c.data.materials[0].name) for c in A.children_recursive if c.type == 'MESH']; hinge = objs['lidA']
    def stand(view, **k):
        pose({**base, **view}, 600); show(objs['B'], False); keep.parent = None; keep.rotation_mode = 'XYZ'; keep.matrix_basis = Matrix.Identity(4)
    def lid(k): hinge.rotation_mode = 'XYZ'; hinge.matrix_basis = Matrix.Translation(LID) @ Matrix.Rotation(-math.radians(103) * k, 4, 'X')
    def paint(**kw):
        for o, n in made: s = o.material_slots[0]; s.link = 'OBJECT'; s.material = kw.get(n) or mat(n)
    aluminium, bright, brass = mat('aluminium'), metal('bright', srgb('#eceae4'), .2), metal('brass', srgb('#dfae4e'), .3)
    danger = {'inside': metal('danger-in', srgb('#8f0f18'), .34)}; chalk = Mat('chalk').set(Base_Color=srgb('#e4e5e0'), Roughness=.72, Specular_IOR_Level=.3).m
    def small(m):
        """The same case, smaller and shut."""
        g = bpy.data.objects.new('small', None); col.objects.link(g); twin = {A: g}
        for o in A.children_recursive:
            c = o.copy(); col.objects.link(c); twin[o] = c; c.parent = twin[o.parent]; c.matrix_basis = o.matrix_basis.copy()
            if c.type == 'MESH': c.material_slots[0].link = 'OBJECT'; c.material_slots[0].material = m; c['skip'] = o.data.materials[0].name.startswith('front')
        return g

if what == 'gate':
    VIEW = {'from': [0, 2.0, 9.4], 'look': [0, 1.18, 0], 'fov': 24.5, 'lamp': 60, 'lampAt': [-2.6, 5.2, 4.6], 'lampTo': [0, .6, -.4]}; W, H, STEPS = 2560, 1240, 44
    turned = A.matrix_basis.copy(); stand(VIEW); A.matrix_basis = Matrix.Identity(4); cd.sensor_fit = 'HORIZONTAL'; cd.lens = 18 / math.tan(math.radians(24.5)); cd.sensor_width = 36
    key = group('key', A, keep); keep.matrix_basis = Matrix.Translation((.08, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    n, r0, r1 = 14, .3, .39; teeth = []
    for i in range(n):
        for a, r in ((-.27, r0), (-.17, r1), (.17, r1), (.27, r0)): t = 2 * math.pi * (i + a) / n; teeth.append((r * math.cos(t), r * math.sin(t)))
    rim = slab('gear', teeth, .13, brass, bevel=.01); hub = lathe('hub', [(.1, -.1), (.115, -.09), (.115, .09), (.1, .1)], brass); hub.rotation_euler = (math.pi / 2, 0, 0); pin = lathe('pin', [(.05, -.112), (.05, .112)], bright); pin.rotation_euler = (math.pi / 2, 0, 0); gear = group('gear', A, rim, hub, pin)
    box = small(aluminium); inner = group('inner', A, box); box.scale = (.46, .46, .46); box.location = (0, -.25, 0)
    THINGS = [(key, 1.62, (.06, .16, .14)), (gear, 1.56, (.08, -.5, .1)), (inner, 1.46, (.12, -.34, .02)), (None, 0, 0)]
    def ajar(n, k):
        lid(soft(0, .8, k)); up = soft(.16, 1, k)
        for m, (g, y, r) in enumerate(THINGS):
            if not g: continue
            show(g, m == n and k > 0); g.location = (0, .55 + (y - .55) * up, .05); g.rotation_euler = (r[0] - .3 * (1 - up), r[1] - .5 * (1 - up), r[2])
            for c in g.children_recursive:
                if c.get('skip'): c.hide_render = True
    scale = .3 if rough else 1; quality(round(W * scale), round(H * scale), 12 if rough else 22, .06 if rough else .035); r = sc.render
    if not only or rough:
        show(A, False); [show(g, False) for g, *_ in THINGS if g]; sc.cycles.samples = 12 if rough else 64; shoot(f'{OUT if rough else HERE + "/stills"}/bench.png'); show(A); stand(VIEW); A.matrix_basis = Matrix.Identity(4); sc.cycles.samples = 12 if rough else 22
    cd.lens = 18 / math.tan(math.radians(24.5)); keep.parent = key; keep.matrix_basis = Matrix.Translation((.08, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    # only the part of the picture that changes: 1000 across in the middle
    r.use_border = r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = 780 / W, 1780 / W, 0, 1
    for i in only or ([0, 12, 43] if rough else range(STEPS)):
        for n in range(4): paint(**(danger if n == 0 else {})); ajar(n, i / (STEPS - 1)); shoot(f'{OUT}/gate-{n + 1}-{i:03d}.png')

if what == 'asks':
    COUNT, W, H = 33, 900, 1008
    stand({'from': [0, 2.55, 7.6], 'look': [0, .93, 0], 'fov': 18.5, 'lamp': 74, 'lampAt': [-2.8, 5.0, 4.4], 'lampTo': [0, .6, 0], 'sun': 26000, 'az': .72, 'el': .4})
    turn = group('turn', root); A.parent = turn; A.matrix_basis = Matrix.Translation((0, 0, -.25))
    glass = Mat('glass').set(Base_Color=(1, 1, 1, 1), Roughness=.0, IOR=1.38, Transmission_Weight=1.).m; sand = Mat('sand').set(Base_Color=srgb('#d9a441'), Roughness=.8).m
    def font(s): f = ImageFont.truetype(f'{IN}/type.woff2', s); f.set_variation_by_axes([500]); return f
    def card(text, x=.0, z=.95, turned=.0, w=1.12, h=.48):
        """A small white card that stands in front, with a few words on it."""
        p = Paint.new('L', (1470, 630), 255); d = ImageDraw.Draw(p); f = font(182); lines = text.split('\n'); high = 200 * len(lines)
        for i, l in enumerate(lines): d.text((92, 315 - high / 2 + i * 200 - 10), l, fill=0, font=f)
        name = 'card-' + ''.join(c for c in text if c.isalnum())[:12]; p.save(f'{IN}/{name}.png')
        c = .03; o = [(-w / 2 + c, 0), (w / 2 - c, 0), (w / 2, c), (w / 2, h - c), (w / 2 - c, h), (-w / 2 + c, h), (-w / 2, h - c), (-w / 2, c)]
        b = slab(name, o, .022, chalk, bevel=.005); me = bpy.data.meshes.new(name); me.from_pydata([(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, h, 0), (-w / 2, h, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(); uv.data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1]); me.materials.append(ink(name)); t = bpy.data.objects.new(name, me); col.objects.link(t); t.location = (0, 0, .0125)
        g = group(name, turn, b, t); g.location = (x, .004, z); g.rotation_euler = (-.2, turned, 0); return g
    def hourglass():
        g = [(.0, .0)]; prof = [(.265, .07), (.27, .12), (.262, .24), (.215, .4), (.12, .52), (.034, .585), (.034, .605), (.12, .67), (.215, .79), (.262, .95), (.27, 1.07), (.265, 1.12)]
        from bpy_extras import object_utils  # noqa: the bundled one has no spline helper, so the outline is smoothed here
        ys = np.array([p[1] for p in prof]); rs = np.array([p[0] for p in prof]); t = np.linspace(0, 1, len(ys)); T = np.linspace(0, 1, 90); fine = lambda v: np.interp(T, t, v)
        r = np.convolve(np.pad(fine(rs), 4, 'edge'), np.ones(9) / 9, 'valid'); y = np.convolve(np.pad(fine(ys), 4, 'edge'), np.ones(9) / 9, 'valid')
        out = lathe('glass', list(zip(r, y)), glass, 96, 60); s = out.modifiers.new('wall', 'SOLIDIFY'); s.thickness = .014; s.offset = -1; out.visible_shadow = False
        low = [(max(.002, a - .02), b) for a, b in zip(r, y) if .075 < b < .2]; heap = lathe('sand', low + [(.2, .25), (.1, .315), (.004, .35)], sand, 96, 60)
        high = [(max(.004, a - .02), b) for a, b in zip(r, y) if .6 < b < .9]; rest = lathe('sand', high + [(high[-1][0] * .5, high[-1][1] - .03), (.004, high[-1][1] - .06)], sand, 96, 60); fall = lathe('fall', [(.006, .34), (.006, .61)], sand, 16)
        ends = [lathe('end', [(.32, a), (.335, a + .012), (.335, a + .053), (.32, a + .065)], bright) for a in (.0, 1.125)]; rods = []
        for k in range(3): q = lathe('rod', [(.017, .05), (.017, 1.14)], bright, 24); a = 2 * math.pi * (k + .2) / 3; q.location = (.295 * math.cos(a), 0, .295 * math.sin(a)); rods.append(q)
        return group('hourglass', turn, out, heap, rest, fall, *ends, *rods)
    def ruler():
        w, h = .3, 1.62; o = slab('ruler', [(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)], .03, bright, bevel=.006); marks = []
        for i in range(1, 32):
            l = .15 if i % 5 == 0 else .085; y = i * .05; me = bpy.data.meshes.new('tick'); me.from_pydata([(w / 2 - l, y - .0045, 0), (w / 2 - .006, y - .0045, 0), (w / 2 - .006, y + .0045, 0), (w / 2 - l, y + .0045, 0)], [], [(0, 1, 2, 3)]); me.materials.append(dark); t = bpy.data.objects.new('tick', me); col.objects.link(t); t.location = (0, 0, .0156); marks.append(t)
        return group('ruler', turn, o, *marks)
    lining = metal('lining', srgb('#2c4a3d'), .4); dark = Mat('dark').set(Base_Color=srgb('#171c19'), Roughness=.5).m
    glassy = hourglass(); glassy.location = (.62, .003, .82); glassy.scale = (.92,) * 3; rule = ruler(); rule.location = (1.12, .003, .5); rule.rotation_euler = (-.05, -.12, 0)
    real = group('real', A, keep); keep.matrix_basis = Matrix.Translation((.08, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    cards = [card('Nothing\nhappened yet', -.5, 1.0, .1), card('No known\nreports', -.4, 1.02, .08), card('A suggestion,\nwritten by AI', -.4, 1.02, .1), card('A fake key', .1, 1.02, -.04), card('Sample', .0, 1.02, .0)]
    ORDER = [(glassy, 0), (real, 1), (rule, 0), (real, 1), (None, 0)]
    def set_up(n):
        for g in (glassy, rule, real, *cards): show(g, False)
        paint(**(danger if n == 1 else {k: chalk for k in ('aluminium', 'inside', 'table')} if n == 4 else {'inside': lining} if n == 3 else {})); show(cards[n]); thing, is_open = ORDER[n]
        if thing: show(thing)
        lid(is_open); real.location = (0, 1.5, .02); real.rotation_euler = (.06, .16, .14)
        for c in real.children_recursive:
            if c.type == 'MESH': c.material_slots[0].link = 'OBJECT'; c.material_slots[0].material = chalk if n == 3 else c.data.materials[0]
            if c.type == 'MESH' and (c.data.materials[0].name == 'tag'): c.hide_render = True
        for c in cards[n].children_recursive: c.hide_render = False
        for c in A.children_recursive:
            if c.type == 'MESH' and c.data.materials[0].name.startswith('front'): c.hide_render = True
    s = .45 if rough else 1; quality(round(W * s), round(H * s), 16 if rough else 24, .05 if rough else .032); sc.cycles.transmission_bounces = 8; sc.cycles.caustics_refractive = False
    if 'deep' in sys.argv:
        # How far away everything on the turntable is, so the page can fill in the steps between two pictures. What stands still is 0.
        w, h = 150, 168; sheet = np.zeros((5 * h, COUNT * w), np.uint8); moves = {c.name for c in kids(turn)}; turn.rotation_mode = 'XYZ'
        for i in only or range(COUNT):
            for n in range(5):
                set_up(n); turn.rotation_euler = (0, math.radians(-24 + 48 * i / (COUNT - 1)), 0)
                for o in bpy.data.objects: o.hide_viewport = o.hide_render
                bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); C = root.matrix_world @ cam.matrix_basis; back = C.inverted(); at = C.translation; T = 18 / cd.lens; turned = C.to_quaternion()
                for y in range(h):
                    for x in range(w):
                        ok, p, _, _, o, _ = sc.ray_cast(dg, at, turned @ Vector((((x + .5) / w * 2 - 1) * T * w / h, (1 - (y + .5) / h * 2) * T, -1)))
                        if ok and o.name in moves: sheet[n * h + y, i * w + x] = round(min(1, max(0, (-(back @ p).z - 5.5) / 3.5)) * 254) + 1
            print('DEEP', i, flush=True)
        Paint.fromarray(sheet).save(f'{HERE}/asks-deep.png'); print('VIEW', T, [list(r) for r in cam.matrix_basis], flush=True); sys.exit()
    for i in only or ([16] if rough else range(COUNT)):
        for n in range(5): set_up(n); turn.rotation_mode = 'XYZ'; turn.rotation_euler = (0, math.radians(-24 + 48 * i / (COUNT - 1)), 0); shoot(f'{OUT}/ask-{n + 1}-{i:02d}.png')
