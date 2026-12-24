"""Makes the film's music: python3 tools/sound.py

60 seconds that loop, written here note by note, so nothing in it is anyone else's.
"""
import subprocess, wave
from pathlib import Path
import numpy as np

SR, BAR = 44100, 3.0
OUT = Path(__file__).parent.parent / 'src/film/audio'
rng = np.random.default_rng(4)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
smooth = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))

def band(x, low, high):
    """Keep only the sound between two pitches, with soft edges."""
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    return np.fft.irfft(np.fft.rfft(x) / np.sqrt(1 + (low / f) ** 6) / np.sqrt(1 + (f / high) ** 6), len(x))

def room(x, seconds, seed, wrap=True):
    """A soft hall. With wrap, the tail runs into the start, so the loop has no seam."""
    n = int(seconds * 1.6 * SR); t = np.arange(n) / SR
    tail = band(np.random.default_rng(seed).standard_normal(n), 220, 3200) * np.exp(-t * 6.9 / seconds) * smooth(t / 0.02)
    tail /= np.sqrt((tail ** 2).sum())
    size = len(x) if wrap else len(x) + n
    return np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(tail, size), size)[:len(x)]

def save(name, left, right, rate):
    x = np.stack([left, right], 1)
    peak = abs(x).max()
    if peak > 0.89: x *= 0.89 / peak
    path = OUT / f'{name}.wav'
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(rate), str(path), str(path.with_suffix('.m4a'))], check=True)
    path.unlink()
    print(name, f'{len(x) / SR:.1f}s peak {abs(x).max():.2f} level {20 * np.log10(np.sqrt((x ** 2).mean())):.1f} dB')

def music():
    n = int(20 * BAR * SR)
    pad = np.zeros((2, n)); keys = np.zeros((2, n)); low = np.zeros(n); beat = np.zeros(n)
    def add(track, at, sound):
        spots = (int(at * SR) + np.arange(len(sound))) % n
        track[spots] += sound
    # Bass note and chord for each three-second bar. Warm, then uneasy, then it opens up and comes home.
    A, F, C, G = (45, [57, 60, 64, 71]), (41, [57, 60, 64, 69]), (48, [55, 60, 62, 67]), (43, [55, 59, 62, 69])
    D, E = (38, [53, 57, 60, 64]), (40, [52, 57, 59, 64])
    bars = [C, G, A, F, D, D, E, F, C, G, A, F, G, F, G, A, None, F, G, C]
    for b, chord in enumerate(bars):
        if not chord: continue
        bass, notes = chord
        uneasy, moving = 4 <= b <= 6, 7 <= b <= 14 or b >= 17
        t = np.arange(int((BAR + 1.6) * SR)) / SR
        shape = smooth(t / 1.1) * smooth((BAR + 1.6 - t) / 1.6)
        for side, off in ((0, -0.0016), (1, 0.0016)):
            for m in notes:
                f = hz(m) * (1 + off)
                add(pad[side], b * BAR, sum(np.sin(2 * np.pi * f * k * t + rng.uniform(0, 6)) / k ** 1.55 for k in (1, 2, 3, 4, 5, 6)) * shape * (0.05 if uneasy else 0.062))
        add(low, b * BAR, (np.sin(2 * np.pi * hz(bass) * t) + 0.32 * np.sin(4 * np.pi * hz(bass) * t) + 0.1 * np.sin(6 * np.pi * hz(bass) * t)) * smooth(t / 0.25) * smooth((BAR + 0.3 - t) / 0.5) * 0.075)
        # Felt piano, eight to a bar when things move and four when they don't
        order = [0, 2, 3, 1, 2, 3, 1, 2] if moving else [0, 2, 1, 3]
        for k, pick in enumerate(order):
            if uneasy and k % 2: continue
            f = hz(notes[pick] + 12); s = np.arange(int(2.4 * SR)) / SR
            note = sum(np.sin(2 * np.pi * f * h * (1 + 0.0003 * h * h) * s) * np.exp(-s * (1.7 + h * 1.5)) / h ** 1.35 for h in range(1, 7)) * smooth(s / 0.012)
            loud = 0.15 * (1 if k % 4 == 0 else 0.68) * rng.uniform(0.88, 1.06); lean = 0.5 + 0.28 * np.sin(k * 1.9 + b)
            at = b * BAR + k * BAR / len(order) + rng.uniform(0, 0.012)
            add(keys[0], at, note * loud * (1 - lean) * 1.4); add(keys[1], at, note * loud * lean * 1.4)
        if moving:
            s = np.arange(int(0.42 * SR)) / SR
            for k in range(4): add(beat, b * BAR + k * BAR / 4, np.sin(2 * np.pi * (52 * s + 1.5 * (1 - np.exp(-s * 26)))) * np.exp(-s * 9) * smooth(s / 0.004) * 0.13)
            hush = np.arange(int(0.16 * SR)) / SR
            for k in range(4): add(beat, b * BAR + (k + 0.5) * BAR / 4, band(rng.standard_normal(len(hush)), 3500, 8000) * np.exp(-hush * 34) * smooth(hush / 0.006) * 0.03)
    out = []
    for side in (0, 1):
        dry = pad[side] * 0.8 + keys[side]
        out.append(band(dry + room(dry, 2.8, 10 + side) * 0.5 + low + beat, 38, 7500))
    level = np.sqrt((np.stack(out) ** 2).mean())
    # The first two seconds again at the end. The page loops from second 1 to second 61, clear of the file's edges.
    save('music', *(np.concatenate([x, x[:2 * SR]]) * 0.115 / level for x in out), 128000)

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    music()
