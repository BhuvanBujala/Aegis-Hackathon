"""Three more cases in the same room, one for each real incident on the page.

    python incidents.py [width samples]        two photographs into stills/: looked.png, as they looked, and were.png, what they were
    python incidents.py open [width samples]   each red one opening by itself, into open/, one picture for every screen refresh
"""
import sys; from scene import *
moving = 'open' in sys.argv; nums = [int(a) for a in sys.argv[1:] if a.isdigit()]
W, spp = nums[:2] if len(nums) > 1 else (2560, 20 if moving else 64)
WHO = [('ctx', -.9, .13), ('ultralytics', 2., .0), ('chalk', 4.9, -.13)]; STEPS = 44
# Which part of the picture belongs to each case, in 1920ths across. The cuts are at the left side of the next case, where a shadow ends anyway. pack.py and home.css know them too.
PARTS, TOP = [(0, 732), (732, 1356), (1356, 1920)], .72
A = objs['A']; plain = [A, *A.children_recursive]; made, lids, homes = [], [], []
danger = {'aluminium': metal('danger', srgb('#c01722'), .3), 'inside': metal('danger-in', srgb('#7c0c14'), .34)}
for name, x, turn in WHO:
    twin = {}
    for o in plain:
        c = o.copy(); col.objects.link(c); twin[o] = c
        if o is not A: c.parent = twin[o.parent]; c.matrix_basis = o.matrix_basis.copy()
        if c.type == 'MESH':
            s = c.material_slots[0]; old = o.material_slots[0].material; s.link = 'OBJECT'; s.material = mat(f'front-{name}') if old.name.startswith('front') else old; made.append((s, old.name))
    twin[A].rotation_mode = 'XYZ'; twin[A].location = (x, 0, 0); twin[A].rotation_euler = (0, turn, 0); lids.append(twin[objs['lidA']]); homes.append(twin[A])

# ---------------------------------------------------------------- what was inside: a key, a miner's pick and some coins
def solid(name, v, f, m, bevel=.008, angle=30):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.update(); me.materials.append(m); o = bpy.data.objects.new(name, me); col.objects.link(o)
    if bevel: b = o.modifiers.new('edge', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(angle); b.harden_normals = True
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool)); return o
def slab(name, outline, thick, m, **k):
    n = len(outline); v = [(x, y, z) for z in (-thick / 2, thick / 2) for x, y in outline]
    return solid(name, v, [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, **k)
def lathe(name, prof, m, n=96):
    v = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for r, z in prof for k in range(n)]
    f = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)] + [tuple(range(n))[::-1], tuple((len(prof) - 1) * n + k for k in range(n))]
    o = solid(name, v, f, m, bevel=0); e = o.modifiers.new('edge', 'EDGE_SPLIT'); e.split_angle = math.radians(35); return o
def group(parts, home):
    g = bpy.data.objects.new('thing', None); col.objects.link(g); g.parent = home; g.rotation_mode = 'YXZ'
    for p in parts: p.parent = g
    return g
bright, brass = metal('bright', srgb('#eceae4'), .2), metal('brass', srgb('#e6bd68'), .3)
wood = Mat('handle'); wood = wood.set(Base_Color=wood.mix(wood.ramp(wood.noise(3, 5, .6, wood.scaled(14, 1, 14)), .35, .7), srgb('#6d4a2c'), srgb('#93683f')), Roughness=.42).m
key = objs['key']; key.rotation_mode = 'XYZ'; key.parent = None; key.matrix_basis = Matrix.Rotation(math.pi / 2, 4, 'X'); keys = group([key], homes[0])
t = [i / 24 * 2 - 1 for i in range(25)]; top = [(.72 * a, .2 - .34 * abs(a) ** 1.9) for a in t]; low = [(.72 * a, .2 - .34 * abs(a) ** 1.9 - .02 - .13 * (1 - abs(a) ** 1.5)) for a in t[::-1]]
head = slab('head', top + low, .1, bright, bevel=.014); shaft = lathe('shaft', [(.034, -.86), (.04, -.84), (.04, -.5), (.033, -.2), (.037, .16), (.037, .215), (.03, .225)], wood); shaft.rotation_euler = (-math.pi / 2, 0, 0); collar = slab('collar', [(-.075, -.02), (.075, -.02), (.075, .21), (-.075, .21)], .15, bright, bevel=.016)
pick = group([head, shaft, collar], homes[1])
coin = [(.24, -.026), (.254, -.018), (.254, .018), (.24, .026), (.212, .026), (.204, .017), (.03, .017)]; coin = [(.03, -.017), (.204, -.017), (.212, -.026)] + coin
spots = [(-.43, -.05, .06, -.1, -.36), (.05, .2, -.06, -.02, -.16), (.48, -.09, .1, .08, -.04)]; coins = group([lathe('coin', coin, brass) for _ in spots], homes[2])
for o, (x, y, z, rx, ry) in zip(coins.children, spots): o.location = (x, y, z); o.rotation_euler = (rx, ry, 0)
THINGS = [(keys, 1.76, (.06, .16, .14)), (pick, 1.7, (.1, -.35, .52)), (coins, 1.53, (0, 0, 0))]

view = {**shots[600], 'from': [2.05, 2.05, 10.2], 'look': [2.05, 1.42, 0], 'fov': 27.5, 'open': .03, 'liftA': 0, 'liftB': 0, 'floorX': 0, 'a': 0, 'k': 1, 'f': 0, 'sun': 40000, 'sunC': [1, .74, .47], 'sky': 2.2, 'env': 1, 'lamp': 0, 'card': 0, 'az': .66, 'el': .36}
del view['keyX'], view['keyZ']  # the key is placed below, not by the film
view.update(keyX=0, keyZ=0); pose(view, 600)
for c in [objs['B'], *objs['B'].children_recursive]: c.hide_render = True
key.rotation_mode = 'XYZ'; key.parent = keys; key.matrix_basis = Matrix.Translation((.08, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
def red():
    for s, n in made:
        if n.startswith('front'):       # dark letters can't be read on red, so these are pale and hold their own in the shade
            b = next(q for q in s.material.node_tree.nodes if q.type == 'BSDF_PRINCIPLED').inputs; b['Base Color'].default_value = b['Emission Color'].default_value = srgb('#f6e3df'); b['Emission Strength'].default_value = .42
        else: s.material = danger.get(n, s.material)
hinge = [l.matrix_basis.copy() for l in lids]; soft = lambda a, b, x: (lambda k: 1 - (1 - k) ** 3 * (1 + 0 * k))(min(1, max(0, (x - a) / (b - a))))
def ajar(k, one=None):
    """k goes from 0, shut, to 1. The lid leads, and what is inside follows it up. `one` opens only that case."""
    for n, (l, h) in enumerate(zip(lids, hinge)): l.matrix_basis = h @ Matrix.Rotation(-math.radians(103) * soft(0, .8, k if one in (None, n) else 0), 4, 'X')
    up = soft(.16, 1, k)
    for n, (g, y, (rx, ry, rz)) in enumerate(THINGS):
        g.location = (0, .5 + (y - .5) * up, .06); g.rotation_euler = (rx - .3 * (1 - up), ry - .4 * (1 - up), rz)
        for c in g.children_recursive: c.hide_render = k <= 0 or one not in (None, n)
# as wide as before, with more wall above, so an open lid doesn't reach the headline
cd.sensor_fit = 'HORIZONTAL'; high = round(W * .53); cd.shift_y = (.53 - .43) / 2; quality(W, high, spp, .035 if moving else .02); os.makedirs(f'{HERE}/stills', exist_ok=True); os.makedirs(f'{HERE}/open', exist_ok=True)
if moving:
    red(); only = nums[2:] or range(STEPS)
    r = sc.render; r.use_border = r.use_crop_to_border = True; r.border_min_y, r.border_max_y = 0, TOP
    for i, n in [(i, n) for i in only for n in range(3)]:
        out = f'{HERE}/open/{n + 1}-{i:03d}.png'
        if os.path.exists(out) and not nums[2:]: continue
        ajar(i / (STEPS - 1), n); r.border_min_x, r.border_max_x = (x / 1920 for x in PARTS[n]); sc.render.filepath = out + '.part.png'; bpy.ops.render.render(write_still=True); os.replace(out + '.part.png', out); print('OPEN', i, n + 1, flush=True)
else:
    ajar(0)
    for shot in ('looked', 'were'):
        if shot == 'were': red()
        sc.render.filepath = f'{HERE}/stills/{shot}.png'; bpy.ops.render.render(write_still=True); print('INCIDENT', shot, flush=True)
