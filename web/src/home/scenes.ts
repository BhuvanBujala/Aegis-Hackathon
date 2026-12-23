/** Turns how far a section has scrolled (0 to 1) into a scene number from 0 to `last`, giving each scene the same share. */
export const sceneAt = (progress: number, last = 4) => Math.min(last, Math.max(0, progress * (last + 1) - 0.5))
