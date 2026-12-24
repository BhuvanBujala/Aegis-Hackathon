"""The thread board: both cases without their lids, under a wall of steel pins. The page ties the threads itself.

    python board.py [wide|tall] [scale samples]     into stills/, as board-wide.png and board-tall.png

Where the camera and the pins are is in board.json. The page reads the same file, so the threads end on the pins.
"""
import sys; from scene import *
which = [a for a in sys.argv[1:] if a in ('wide', 'tall')] or ['wide', 'tall']; rest = [float(a) for a in sys.argv[1:] if a not in ('wide', 'tall')]
scale, spp = (rest[0], int(rest[1])) if len(rest) > 1 else (1, 64)
WALL = -2.7; steel = metal('pin', srgb('#dfe2df'), .24)
def turned(prof, n=64):
    """A shape turned on a lathe: [radius, how far out from the wall]."""
    v, f = [], []
    for r, z in prof: v += [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    for i in range(len(prof) - 1): f += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)]
    f.append([(len(prof) - 1) * n + k for k in range(n)]); me = bpy.data.meshes.new('pin'); me.from_pydata(v, [], f); me.update(); me.polygons.foreach_set('use_smooth', np.ones(len(f), bool)); me.materials.append(steel)
    o = bpy.data.objects.new('pin', me); col.objects.link(o); o.parent = root; e = o.modifiers.new('edge', 'EDGE_SPLIT'); e.split_angle = math.radians(35); return o
# a plain machined stud: a foot, a waist the thread goes around, and a flat head
shape = [(.1, 0), (.1, .024), (.094, .03), (.05, .036), (.042, .06), (.042, .16), (.05, .178), (.09, .182), (.096, .189), (.096, .222), (.09, .23)]
pins = [turned(shape) for _ in range(6)]
for name in which:
    b = json.load(open(f'{HERE}/board.json'))[name]
    for o, (x, y) in zip(pins, b['pins'].values()): o.matrix_basis = Matrix.Translation((x, y, WALL))
    pose({**shots[0], 'from': b['from'], 'look': b['look'], 'fov': b['fov'], 'open': .02, 'focus': b['from'][2] + 1.2, 'liftA': 0, 'liftB': 0, 'k': 0, 'sun': 42000, 'sunC': [1, .74, .47], 'sky': 2.2, 'env': 1.1, 'lamp': 10, 'lampAt': [1.2, 6.2, 5.5], 'lampTo': [1.2, 2.6, -2], 'card': 0, 'az': .66, 'el': .3}, 0)
    for k in ('lidA', 'lidB'):
        for c in [objs[k], *objs[k].children_recursive]: c.hide_render = True
    cd.sensor_fit = 'HORIZONTAL'; W, H = b['size']; quality(round(W * scale), round(H * scale), spp, .02 if spp > 30 else .05)
    os.makedirs(f'{HERE}/stills', exist_ok=True); sc.render.filepath = f'{HERE}/stills/board-{name}.png'; bpy.ops.render.render(write_still=True); print('BOARD', name, flush=True)
