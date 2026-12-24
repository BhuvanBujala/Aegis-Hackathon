"""Turns the rendered pictures into the two tapes the page plays, and the photographs into webp.

    python pack.py tape <out folder>    large (1920 x 1080) and small (1280 x 720) tapes, and the shapes
    python pack.py stills <out folder>  the photographs, large and small
    python pack.py lids <out folder>    the three cases opening and shutting, one short clip each
    python pack.py asks <out folder>    the things that turn beside the questions
    python pack.py lamp <out folder>    the last picture with the lamp in 24 places
    python pack.py loose <out folder>   every part that can be pulled away, cut out, and the room without them
    python pack.py gate <out folder>    the four cases of the game, one short clip each, and the first picture of them, shut

A tape is plain H.264 with a full picture at least every 8 frames, so any moment can be reached quickly in either direction. Its index is a small JSON file.
It comes in two parts: the opening, the moving leaves and every full picture; then everything in between.
"""
import sys, os, json, struct, base64, shutil, tempfile
import numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); COUNT, LOOP, GROUP = 220, 24, 8

def encode(files, size, crf, out, fps=24):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; tmp = tempfile.mkdtemp(dir=HERE)
    try:
        for i, f in enumerate(files): Image.open(f).convert('RGB').resize(size, Image.LANCZOS).save(f'{tmp}/{i:04d}.png', compress_level=1)
        ed = sc.sequence_editor_create(); strip = ed.strips.new_image('film', f'{tmp}/0000.png', 1, 1); [strip.elements.append(f'{i:04d}.png') for i in range(1, len(files))]; strip.frame_final_duration = len(files)
        sc.frame_start, sc.frame_end = 1, len(files); r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage, r.fps = *size, 100, fps
        sc.display_settings.display_device = 'sRGB'; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.sequencer_colorspace_settings.name = 'sRGB'
        im = r.image_settings; im.media_type = 'VIDEO'; im.file_format = 'FFMPEG'; im.color_mode = 'RGB'; f = r.ffmpeg; f.format = 'MPEG4'; f.codec = 'H264'; f.audio_codec = 'NONE'; f.ffmpeg_preset = 'BEST'; f.gopsize = GROUP; f.use_max_b_frames = True; f.max_b_frames = 0
        f.constant_rate_factor = 'CUSTOM' if 'CUSTOM' in f.bl_rna.properties['constant_rate_factor'].enum_items else crf
        if f.constant_rate_factor == 'CUSTOM': f.custom_constant_rate_factor = crf if isinstance(crf, int) else 20
        r.filepath = out; r.use_file_extension = False; bpy.ops.render.render(animation=True)
    finally: shutil.rmtree(tmp)

def boxes(b, a=0, z=None):
    z = len(b) if z is None else z
    while a < z:
        n, k = struct.unpack('>I4s', b[a:a + 8]); h = 8
        if n == 1: n = struct.unpack('>Q', b[a + 8:a + 16])[0]; h = 16
        yield k.decode('latin1'), a + h, a + n; a += n or z
def find(b, path, a=0, z=None):
    for k, s, e in boxes(b, a, z):
        if k == path[0]: return (s, e) if len(path) == 1 else find(b, path[1:], s, e)
def unwrap(path):
    """The bare pictures inside an mp4, with their type, and the settings a decoder needs."""
    b = open(path, 'rb').read(); tr = find(b, ['moov', 'trak', 'mdia', 'minf', 'stbl']); u = lambda a: struct.unpack('>I', b[a:a + 4])[0]; at = lambda k: find(b, [k], *tr)
    s, e = at('stsd'); i = b.index(b'avcC', s, e); n = u(i - 4); avcc = b[i + 4:i - 4 + n]
    s, _ = at('stsz'); same, n = u(s + 4), u(s + 8); size = [same or u(s + 12 + 4 * k) for k in range(n)]
    s, _ = at('stss') or (0, 0); key = {u(s + 8 + 4 * k) - 1 for k in range(u(s + 4))} if s else set(range(n))
    wide = at('co64') is not None; s, _ = at('co64' if wide else 'stco'); chunk = [struct.unpack('>Q', b[s + 8 + 8 * k:s + 16 + 8 * k])[0] if wide else u(s + 8 + 4 * k) for k in range(u(s + 4))]
    s, _ = at('stsc'); runs = [(u(s + 8 + 12 * k) - 1, u(s + 12 + 12 * k)) for k in range(u(s + 4))]; out = []; k = 0
    for c, o in enumerate(chunk):
        per = [r[1] for r in runs if r[0] <= c][-1]
        for _ in range(per):
            if k < n: out.append(b[o:o + size[k]]); o += size[k]; k += 1
    return out, key, avcc

def tape(files, at, size, crf, folder, name, loop=LOOP):
    mp4 = f'{HERE}/{name}.mp4'; encode(files, size, crf, mp4); data, key, avcc = unwrap(mp4); film = len(files) - loop; assert len(data) == len(files), (len(data), len(files))
    first = [i for i in range(len(files)) if i < 24 or i >= film or i in key]; have = set(first); parts = [first, [i for i in range(len(files)) if i not in have]]
    for n, p in enumerate(parts): open(f'{folder}/{name}-{n}.bin', 'wb').write(b''.join(data[i] for i in p))
    json.dump({'codec': 'avc1.' + avcc[1:4].hex(), 'width': size[0], 'height': size[1], 'setup': base64.b64encode(avcc).decode(), 'film': film, 'loop': loop, 'at': at, 'parts': [[[i, len(data[i]), int(i in key)] for i in p] for p in parts]}, open(f'{folder}/{name}.json', 'w'), separators=(',', ':'))
    print('TAPE', name, len(files), 'pictures', len(key), 'full', [round(sum(len(data[i]) for i in p) / 1e6, 2) for p in parts], 'MB', 'avc1.' + avcc[1:4].hex())

def like_a_photo(path):
    """Marks a clip as having the same brightness curve as a webp. As plain video, a Mac shows it with another one, and a clip laid over its photograph stands out."""
    b = bytearray(open(path, 'rb').read()); i = b.index(b'colrnclx') + 8; assert b[i:i + 6] == bytes([0, 1, 0, 1, 0, 1]); b[i + 3] = 13
    s, _ = find(b, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd']); s = b.index(b'avcC', s) + 4 + 8; pos = 8    # the decoder's own settings say it too, bit by bit
    def bits(n):
        nonlocal pos; v = 0
        for _ in range(n): v = v * 2 + (b[s + pos // 8] >> (7 - pos % 8) & 1); pos += 1
        return v
    def ue():
        n = 0
        while not bits(1): n += 1
        return (1 << n) - 1 + bits(n)
    profile = bits(8); bits(16); ue()
    if profile >= 100: assert ue() == 1; ue(); ue(); bits(1); assert not bits(1)
    ue(); poc = ue(); assert poc in (0, 2); poc or ue(); ue(); bits(1); ue(); ue(); bits(1) or bits(1); bits(1)
    if bits(1): [ue() for _ in range(4)]
    assert bits(1)
    if bits(1) and bits(8) == 255: bits(32)
    if bits(1): bits(1)
    assert bits(1); bits(4); assert bits(1) and bits(8) == 1; at = pos; assert bits(8) == 1 and bits(8) == 1 and b'\0\0\3' not in b[s:s + pos // 8 + 1]
    for k in range(8): p = at + k; m = 1 << (7 - p % 8); b[s + p // 8] = b[s + p // 8] & ~m | (m if 13 >> (7 - k) & 1 else 0)
    open(path, 'wb').write(b)

def lids(folder):
    """Each clip opens a lid, holds it, shuts it twice as fast and holds again. home/lids.ts counts on this order."""
    order = [*range(44), *[43] * 6, *range(42, -1, -2), *[0] * 6]; tmp = tempfile.mkdtemp(dir=HERE); shut = Image.open(f'{HERE}/stills/were.png').convert('RGB').resize((1920, 1018), Image.LANCZOS)
    try:
        for n, (a, b) in enumerate([(0, 732), (732, 1356), (1356, 1920)]):
            base = np.asarray(shut.crop((a, 0, b, 1018)), np.float32); files = []
            for i in range(44):
                part = np.asarray(Image.open(f'{HERE}/open/{n + 1}-{i:03d}.png').convert('RGB'), np.float32); h, w = part.shape[:2]
                # The wall above is the photograph itself. The two are blended where they meet, and a shadow fades out where the next case begins.
                k = np.clip(np.arange(h) / 40, 0, 1)[:, None] * (np.clip((w - np.arange(w)) / 60, 0, 1) if n < 2 else np.ones(w))
                full = base.copy(); full[1018 - h:] += (part - full[1018 - h:]) * k[..., None]; files.append(f'{tmp}/{n}-{i:03d}.png'); Image.fromarray(full.round().astype(np.uint8)).save(files[-1], compress_level=1)
            out = f'{folder}/open-{n + 1}.mp4'; encode([files[i] for i in order], (b - a, 1018), 19, out, 60); like_a_photo(out); print('LID', n + 1, os.path.getsize(out) // 1000, 'KB')
    finally: shutil.rmtree(tmp)

def gate(folder):
    """Each clip opens a case and holds it. home/bench.ts lays it over the photograph of the empty table."""
    shut = Image.open(f'{HERE}/gate/gate-4-000.png').convert('RGB'); shut.save(f'{folder}/gate.webp', quality=88, method=6)
    for n in range(1, 5):
        files = [f for i in range(44) if os.path.exists(f := f'{HERE}/gate/gate-{n}-{i:03d}.png')]; out = f'{folder}/gate-{n}.mp4'; encode(files + files[-1:] * 6, shut.size, 18, out, 60); like_a_photo(out); print('GATE', n, len(files), os.path.getsize(out) // 1000, 'KB')

def asks(folder):
    """The five things that turn, one after another on one tape, the middle picture of each, and how far away everything is."""
    files = [f'{HERE}/asks/ask-{n}-{i:02d}.png' for n in range(1, 6) for i in range(33)]; tape(files, list(range(len(files))), (900, 1008), 20, folder, 'asks', 0)
    for n in range(1, 6): Image.open(f'{HERE}/asks/ask-{n}-16.png').convert('RGB').save(f'{folder}/ask-{n}.webp', quality=86, method=6)
    deep = Image.open(f'{HERE}/asks-deep.png'); w, h = 150, 168; out = Image.new('L', (11 * w, 15 * h))
    # a little wider than the things are, so their edges move along with them
    for n in range(5):
        for i in range(33): out.paste(deep.crop((i * w, n * h, i * w + w, n * h + h)).filter(ImageFilter.MaxFilter(5)), (i % 11 * w, (n * 3 + i // 11) * h))
    out.save(f'{folder}/asks-deep.webp', lossless=True, quality=100, method=6)

def loose(folder):
    """Each loose part cut out, all on one sheet: on the left as it hangs among the others, on the right alone. Then the cases and the room without them, and how dark the room gets where the sun is kept off."""
    where = json.load(open(f'{HERE}/loose/where.json')); names = ['lidA', 'lidB', 'tray', 'floor', 'key']; cut = {}; y = 0; rows = []
    def spread(im, steps=40, but=None):
        """Carries the color of a cut-out on past its edge, so that looking it up right at the outline never finds anything else."""
        px = np.asarray(im.convert('RGBA'), np.float32); have = px[..., 3] > 252; have &= True if but is None else ~but; c = px[..., :3] * have[..., None]; n = have.astype(np.float32)
        for _ in range(steps):
            s = np.zeros_like(c); m = np.zeros_like(n)
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): s += np.roll(c * n[..., None], (dy, dx), (0, 1)); m += np.roll(n, (dy, dx), (0, 1))
            new = (n == 0) & (m > 0); c[new] = s[new] / m[new][:, None]; n[new] = 1
        return Image.fromarray(np.clip(c, 0, 255).astype(np.uint8))
    for k in names:
        own, alone = (Image.open(f'{HERE}/loose/{w}-{k}.png') for w in ('own', 'alone'))
        but = None
        if k == 'floor':    # right behind the key it is dark, because they nearly touch. That shows as soon as the plate moves, so it takes the color around it
            a, b = where['floor'], where['key']; full = Image.new('L', own.size); full.paste(Image.open(f'{HERE}/loose/own-key.png').getchannel('A'), (round((b[0] - a[0]) * 2560), round((b[1] - a[1]) * 1440))); but = np.asarray(full.filter(ImageFilter.MaxFilter(25))) > 8
        rows.append((spread(own, 130 if k == 'floor' else 40, but), spread(alone), y)); cut[k] = (own.size, y); y += own.height
    keyless = spread(Image.open(f'{HERE}/loose/keyless-floor.png')); rows.append((keyless, keyless, y)); extra = y; y += keyless.height
    W = max(o.width for o, _, _ in rows); sheet = Image.new('RGB', (W * 2, y))
    for o, l, top in rows: sheet.paste(o, (0, top)); sheet.paste(l, (W, top))
    sheet.save(f'{folder}/loose.webp', quality=90, method=6)
    json.dump({**{k: {'from': [round(v, 6) for v in where[k][:2]], 'size': [round(2560 / (W * 2), 6), round(1440 / y, 6)], 'at': [0, round(cut[k][1] / y, 6)]} for k in names}, 'keyless': round(extra / y, 6)}, open(f'{folder}/../../src/film/loose.json', 'w'), indent=1)
    # The wall around the cases is never taken from this one, so their color goes on past their outline too
    bare = Image.open(f'{HERE}/loose/bare.png').convert('RGB'); outline = Image.open(f'{HERE}/loose/cases.png').getchannel('A').filter(ImageFilter.MinFilter(3)); bare.putalpha(outline); spread(bare, 24).save(f'{folder}/bare.webp', quality=88, method=6)
    Image.open(f'{HERE}/loose/lit.png').convert('RGB').save(f'{folder}/lit.webp', quality=88, method=6)
    lit, dark = (np.asarray(Image.open(f'{HERE}/loose/{n}.png').convert('RGB').resize((640, 360), Image.LANCZOS), np.float32) + 2 for n in ('lit', 'unlit'))
    Image.fromarray((np.clip(dark / lit, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1)).save(f'{folder}/dim.webp', quality=90, method=6); print('LOOSE', sheet.size, [os.path.getsize(f'{folder}/{n}.webp') for n in ('loose', 'bare', 'lit', 'dim')])

def held(folder): tape([f'{HERE}/lamp/lamp-{i:02d}.png' for i in range(24)], list(range(24)), (1280, 720), 18, folder, 'lamp', 0)

if __name__ == '__main__':
    what, folder = sys.argv[1:3]; os.makedirs(folder, exist_ok=True)
    if what == 'tape':
        at = json.load(open(f'{HERE}/tape.json')); files = [f'{HERE}/film/{i:04d}.png' for i in [*range(COUNT), *(COUNT + 2 + j for j in range(LOOP))]]
        tape(files, at, (1920, 1080), 21, folder, 'large'); tape(files, at, (1280, 720), 22, folder, 'small'); shutil.copy(f'{HERE}/in/shape.bin', folder)
    elif what == 'lids': lids(folder)
    elif what == 'gate': gate(folder)
    elif what == 'asks': asks(folder)
    elif what == 'lamp': held(folder)
    elif what == 'loose': loose(folder)
    else:
        for f in sorted(os.listdir(f'{HERE}/stills')):
            if not f.endswith('.png') or f.count('.') > 1: continue
            im = Image.open(f'{HERE}/stills/{f}').convert('RGB'); n = f[:-4]
            if n == 'were':     # red only near the cases. Elsewhere it has to match the other picture, or an edge would show as it comes down
                base = Image.open(f'{HERE}/stills/looked.png').convert('RGB'); far = np.abs(np.asarray(im, np.float32) - np.asarray(base, np.float32)).max(2); near = Image.fromarray((np.clip((far - 9) / 12, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(7)); im = Image.composite(im, base, near)
            im.save(f'{folder}/{n}.webp', quality=86, method=6); im.resize((im.width // 2, round(im.height / 2)), Image.LANCZOS).save(f'{folder}/{n}-small.webp', quality=82, method=6)
        im = Image.open(f'{HERE}/stills/hold-3.png').convert('RGB'); im.crop((0, 48, 2560, 48 + 1344)).resize((1200, 630), Image.LANCZOS).save(f'{folder}/share.jpg', quality=86)   # for links shared in chats
