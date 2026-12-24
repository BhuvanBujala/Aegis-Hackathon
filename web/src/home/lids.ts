import { clamp } from '../motion'

/** How the opening clips are laid out. It has to agree with `lids` in tools/film/pack.py: the lid opens in 44 pictures, holds for 6, and shuts twice as fast in 22, then holds for 6. */
export const UP = 44, HOLD = 6, DOWN = 22, RATE = 60
const middle = (picture: number) => (picture + 0.5) / RATE
/** The moments where the lid is all the way open, and shut again. */
export const OPEN = middle(UP + 2), REST = middle(UP + HOLD + DOWN + 2)
/** How far open the lid is at a moment of the clip, counted in pictures. */
export const lid = (time: number) => { const p = Math.floor(time * RATE); return p < UP ? p : p < UP + HOLD ? UP - 1 : clamp(UP - 2 - 2 * (p - UP - HOLD), 0, UP - 1) }
/** Where to go on from to open or shut the lid from the height it has now. */
export const forth = (time: number) => middle(lid(time))
export const back = (time: number) => { const at = lid(time); return middle(at >= UP - 1 ? UP + HOLD : UP + HOLD + Math.min(DOWN - 1, Math.round((UP - 2 - at) / 2))) }
