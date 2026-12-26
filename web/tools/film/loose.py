"""Every loose part by itself, for the moment when the parts hang apart and can be pulled away.

    python loose.py [scale]     into loose/
        own-<part>.png    the part as it hangs there, with the light and the reflections of everything around it, cut out
        alone-<part>.png  the same part with nothing else hanging there
        keyless-floor.png the plate as it hangs there, only without the key in front of it
        cases.png         only the two cases, for their outline
        bare.png          the two cases without anything loose, not even its shadow
        lit.png, unlit.png  the wall and the table with and without the sun, without the cases in the way
        where.json        which part of the picture each cut-out is, from the left and from the top, 0 to 1
"""
import sys, json; from scene import *
from bpy_extras.object_utils import world_to_camera_view as seen
OUT = f'{HERE}/loose'; os.makedirs(OUT, exist_ok=True); k = float(sys.argv[1]) if len(sys.argv) > 1 else 1; W, H = int(2560 * k), int(1440 * k)
LOOSE = ('lidA', 'lidB', 'tray', 'floor', 'key'); MOMENT = 125
def kids(o): return [o, *o.children_recursive]
def shoot(name):
    path = f'{OUT}/{name}.png'
    if os.path.exists(path): return
    t0 = time.time(); sc.render.filepath = path + '.part.png'; bpy.ops.render.render(write_still=True); os.replace(path + '.part.png', path); print('SHOT', name, round(time.time() - t0), 's', flush=True)
import time
quality(W, H, 48, .02); shot = shots[MOMENT * 2]; pose(shot, MOMENT * 2); bpy.context.view_layer.update()
meshes = [o for o in bpy.data.objects if o.type == 'MESH']; usual = {o.name: (o.visible_camera, o.hide_render) for o in meshes}
def again():
    for o in meshes: o.visible_camera, o.hide_render = usual[o.name]
def without(names):
    for n in names:
        for c in kids(objs[n]): c.hide_render = True
where = {}; r = sc.render
for p in LOOSE:
    mine = {c.name for c in kids(objs[p])}; spots = [seen(sc, cam, c.matrix_world @ v.co) for c in kids(objs[p]) if c.type == 'MESH' for v in c.data.vertices]; room = 28 / 2560
    a, b = max(0, min(s.x for s in spots) - room), min(1, max(s.x for s in spots) + room); c, d = max(0, min(s.y for s in spots) - room * 16 / 9), min(1, max(s.y for s in spots) + room * 16 / 9)
    a, b, c, d = int(a * W) / W, math.ceil(b * W) / W, int(c * H) / H, math.ceil(d * H) / H; where[p] = [a, 1 - d, b, 1 - c]
    r.use_border = True; r.use_crop_to_border = True; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = a, b, c, d; r.film_transparent = True; r.image_settings.color_mode = 'RGBA'; r.use_compositing = False
    for name, gone in (('own', ()), ('alone', [q for q in LOOSE if q != p]), *([('keyless', ['key'])] if p == 'floor' else [])):
        again(); without(gone)
        for o in meshes:
            if o.name not in mine: o.visible_camera = False
        shoot(f'{name}-{p}')
json.dump(where, open(f'{OUT}/where.json', 'w')); r.use_border = False; again(); without(LOOSE); both = {c.name for n in ('A', 'B') for c in kids(objs[n])}; quality(W, H, 16, .1); r.film_transparent = True; r.image_settings.color_mode = 'RGBA'
for o in meshes: o.visible_camera = o.name in both
shoot('cases'); quality(W, H, 48, .02); again()
r.use_border = False; r.film_transparent = False; r.image_settings.color_mode = 'RGB'; r.use_compositing = True
without(LOOSE); shoot('bare')
for n in ('A', 'B'):
    for c in kids(objs[n]): c.visible_camera = False
shoot('lit'); quality(W // 2, H // 2, 64, .01); sun.data.energy = 0; shoot('unlit'); print('DONE')
