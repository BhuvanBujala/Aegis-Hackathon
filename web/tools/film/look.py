"""Quick looks: python look.py <w> <h> <samples> <name:frame> ...  A moment is counted in halves: 0 to 600."""
import sys, time, json; from scene import *
os.makedirs(f'{HERE}/look', exist_ok=True); w, h, spp = map(int, sys.argv[1:4]); quality(w, h, spp, .04)
stills = json.load(open(f'{HERE}/stills.json')) if os.path.exists(f'{HERE}/stills.json') else {}
for a in sys.argv[4:]:
    t0 = time.time()
    if a in stills: q = dict(stills[a]); n = int(q.pop('_f') * 2); pose({**shots[n], **q}, n)
    else: n = int(a); pose(shots[n], n)
    sc.render.filepath = f'{HERE}/look/{a}.png'; bpy.ops.render.render(write_still=True); print('LOOK', a, round(time.time() - t0, 1), 's', flush=True)
