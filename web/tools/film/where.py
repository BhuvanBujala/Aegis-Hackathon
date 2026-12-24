"""Where Blender puts a few points, for the page to check itself against."""
import sys, json; sys.argv=['x']; from scene import *
from bpy_extras.object_utils import world_to_camera_view as see
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080; out = []; P = [(.9, .3, .5), (-.6, .02, -.4)]
for m in (0, 47, 90, 125, 160, 186, 210, 232, 252, 268, 300):
    pose(shots[m * 2], m * 2); bpy.context.view_layer.update()
    for n, k in enumerate(['room', 'A', 'lidA', 'B', 'lidB', 'tray', 'floor', 'key']):
        for p in P: v = see(sc, cam, objs[k].matrix_world @ Vector(p)); out.append([m, n, p, [round(v.x, 5), round(1 - v.y, 5), round(v.z, 4)]])
json.dump(out, open(f'{HERE}/where.json', 'w'), separators=(',', ':')); print('WROTE', len(out))
