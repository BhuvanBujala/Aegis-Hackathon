"""Renders the whole film and the photographs. It skips what is already there, so it can be stopped and started.

    python render.py film [step]     every frame, or every step-th one first
    python render.py stills [name…]  the large photographs in stills.json
"""
import sys, time, json, math; from scene import *
COUNT, LOOP, SIZE = 220, 24, (1920, 1080)        # frames in the film, frames of moving leaves at the start, picture size
def spread(count):
    """Which moments to draw. Steps are even in how far the picture moves, so none are wasted while it is nearly still."""
    pts = [(x, y, z) for x in (-.9, .9) for y in (.12, 1.1) for z in (-.6, .6)]; hist = []
    for n, s in enumerate(shots):
        pose(s, n); bpy.context.view_layer.update(); V = (root.matrix_world @ cam.matrix_basis).inverted(); f = cd.lens / 36; row = []
        for name, ps in (('A', pts), ('B', pts), ('lidA', [(x, .1, z) for x in (-.9, .9) for z in (0, 1.2)]), ('lidB', [(x, .1, z) for x in (-.9, .9) for z in (0, 1.2)]), ('floor', [(x, 0, z) for x in (-.8, .8) for z in (-.5, .5)]), ('key', [(-.5, 0, 0), (.5, 0, .2)]), ('tray', [(x, .4, z) for x in (-.8, .8) for z in (-.5, .5)])):
            M = V @ objs[name].matrix_world
            for p in ps: q = M @ Vector(p); row.append((q.x / max(.4, -q.z) * f, q.y / max(.4, -q.z) * f))
        hist.append(row)
    h = np.clip(np.array(hist), -.9, .9); step = np.sort(np.linalg.norm(np.diff(h, axis=0), axis=2), axis=1)[:, -10:].mean(1); step = np.maximum(step, step.sum() / count * .3); u = np.concatenate([[0], np.cumsum(step)])
    return np.interp(np.linspace(0, u[-1], count), u, np.arange(len(shots)))
def between(x):
    a = int(min(LAST, math.floor(x))); b = min(LAST, a + 1); k = x - a; A, B = shots[a], shots[b]; return {n: [p + (q - p) * k for p, q in zip(v, B[n])] if isinstance(v, list) else v + (B[n] - v) * k for n, v in A.items()}
def shoot(path):
    t0 = time.time(); sc.render.filepath = path + '.part.png'; bpy.ops.render.render(write_still=True); os.replace(path + '.part.png', path); return time.time() - t0
log = lambda *a: (print(*a, flush=True), open(f'{HERE}/render.log', 'a').write(' '.join(map(str, a)) + '\n'))
if __name__ == '__main__':
    if sys.argv[1] == 'film':
        os.makedirs(f'{HERE}/film', exist_ok=True); when = spread(COUNT); json.dump([round(x / 2, 3) for x in when], open(f'{HERE}/tape.json', 'w'))
        bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'; pose.__dict__.pop('last', None)
        for i, x in enumerate(when): pose(between(x), x, key=i)
        for j in range(-1, LOOP + 1): pose(shots[0], 0, key=COUNT + 2 + j, sway=j / LOOP)
        quality(*SIZE, 20, .035)        # no blur: the page moves the pictures itself, and needs them crisp
        # every 16th frame first, then every 4th, then the rest, so the whole film can be judged early
        if len(sys.argv) > 2: todo = list(range(0, COUNT, int(sys.argv[2])))
        else: todo = list(dict.fromkeys([i for st in (16, 4, 1) for i in range(0, COUNT, st)] + [COUNT + 2 + j for j in range(LOOP)]))
        if len(sys.argv) > 3: todo = [int(a) for a in sys.argv[3:]]
        todo = [i for i in todo if not os.path.exists(f'{HERE}/film/{i:04d}.png')]; t0 = time.time()
        for k, i in enumerate(todo): sc.frame_set(i); d = shoot(f'{HERE}/film/{i:04d}.png'); (k % 10 == 0) and log(f'film {k + 1}/{len(todo)}: {d:.0f}s a frame, {(time.time() - t0) / 60:.0f} min in, about {(len(todo) - k - 1) * (time.time() - t0) / (k + 1) / 60:.0f} min left')
        log('film done')
    else:
        os.makedirs(f'{HERE}/stills', exist_ok=True); todo = json.load(open(f'{HERE}/stills.json')); quality(2560, 1440, 48, .02)
        for k, q in todo.items():
            if (len(sys.argv) > 2 and k not in sys.argv[2:]) or os.path.exists(f'{HERE}/stills/{k}.png'): continue
            q = dict(q); n = q.pop('_f') * 2; sc.cycles.samples = q.pop('spp', 48); pose({**shots[int(n)], **q}, n); log('still', k, round(shoot(f'{HERE}/stills/{k}.png')), 's')
        log('stills done')
