import { useSyncExternalStore } from 'react'
import musicUrl from './film/audio/music.m4a?url'

// One quiet piece of music. Nothing plays until someone asks for it.
interface Desk { audio: AudioContext; master: GainNode; music: AudioBuffer; notes: GainNode }
let desk: Promise<Desk> | undefined, ready: Desk | undefined
let on = false, bedOn = false
let bed: AudioBufferSourceNode | undefined
const watchers = new Set<() => void>()
const tell = () => watchers.forEach((f) => f())

const LOOP = 60, LEVEL = 0.5
const glide = (g: AudioParam, to: number, seconds: number, now: number) => { g.cancelScheduledValues(now); g.setTargetAtTime(to, now, seconds / 3) }

function open() {
  return desk ??= (async () => {
    const audio = new AudioContext(), master = audio.createGain()
    master.gain.value = 0
    master.connect(audio.destination)
    const music = await audio.decodeAudioData(await (await fetch(musicUrl)).arrayBuffer())
    // Plucked notes go through a little room of their own, the same soft kind as in tools/sound.py
    const notes = audio.createGain(), hall = audio.createConvolver(), wet = audio.createGain(), n = Math.round(audio.sampleRate * 1.8), air = audio.createBuffer(2, n, audio.sampleRate)
    for (const side of [0, 1]) { const d = air.getChannelData(side); let soft = 0; for (let i = 0; i < n; i++) { soft += (Math.random() * 2 - 1 - soft) * 0.3; d[i] = soft * Math.exp((-4.6 * i) / n) * Math.min(1, i / 900) } }
    hall.buffer = air; wet.gain.value = 0.5
    notes.connect(master); notes.connect(hall); hall.connect(wet); wet.connect(master)
    return ready = { audio, master, music, notes }
  })().catch((error) => { desk = undefined; throw error })
}

/** Starts the music, from the point that fits the film when there is one. */
function startBed(d: Desk, at = 0) {
  bed?.stop(); bed?.disconnect()
  bed = d.audio.createBufferSource()
  bed.buffer = d.music; bed.loop = true; bed.loopStart = 1; bed.loopEnd = 1 + LOOP
  bed.connect(d.master); bed.start(0, at < 1 ? at : ((at - 1) % LOOP) + 1)
  bedOn = true
}

export function setSound(next: boolean) {
  on = next
  tell()
  void open().then(async (d) => {
    if (on) { await d.audio.resume(); if (!bedOn) startBed(d) }
    glide(d.master.gain, on ? LEVEL : 0, 0.5, d.audio.currentTime)
  }).catch(() => { on = false; tell() })
}

/** Starts the music where it fits the film. */
export async function score(from: number) {
  on = true
  tell()
  const d = await open()
  await d.audio.resume()
  startBed(d, from)
  glide(d.master.gain, on ? LEVEL : 0, 0.4, d.audio.currentTime)
}

/** One soft plucked string, made of a few pure tones that die out, the high ones first. */
const strings = new Map<number, AudioBuffer>()
function string({ audio }: Desk, key: number) {
  let b = strings.get(key)
  if (!b) {
    const rate = 24000, n = rate * 2, f = 440 * 2 ** ((key - 69) / 12), d = (b = audio.createBuffer(1, n, rate)).getChannelData(0)
    for (let h = 1; h <= 5; h++) { const w = (2 * Math.PI * f * h * (1 + 0.0003 * h * h)) / rate, fade = Math.exp(-(1.9 + h * 1.7) / rate), step = 2 * Math.cos(w); let y0 = 0, y1 = Math.sin(w), size = 1 / h ** 1.4; for (let i = 0; i < n; i++) { d[i] += y0 * size; const y = step * y1 - y0; y0 = y1; y1 = y; size *= fade } }
    for (let i = 0; i < 200; i++) d[i] *= i / 200
    strings.set(key, b)
  }
  return b
}
let lately = 0
/** Plays a note, if sound is on. `key` is a piano key (60 is the middle one), `side` goes from -1 on the left to 1 on the right. Notes that come too fast one after another are left out, so a quick sweep still sounds like a harp. */
export function pluck(key: number, loud = 1, side = 0) {
  if (!on || !ready || ready.audio.state !== 'running') return
  const { audio, notes } = ready, now = audio.currentTime
  if (now - lately < 0.034) return
  lately = now
  const s = audio.createBufferSource(), g = audio.createGain(), p = audio.createStereoPanner()
  s.buffer = string(ready, key); g.gain.value = 0.2 * Math.min(1, loud); p.pan.value = side * 0.7
  s.connect(g); g.connect(p); p.connect(notes); s.start()
  s.onended = () => p.disconnect()
}

// Nobody wants music from a tab they can't see
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (ready) void (document.hidden ? ready.audio.suspend() : ready.audio.resume()) })

export function useSound() {
  const playing = useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f) }, () => on)
  return { playing, toggle: () => setSound(!on) }
}
