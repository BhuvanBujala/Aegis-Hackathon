import { SAMPLES } from '../backend/samples'

/** The one investigation the landing page tells. Everything it shows is read from this sample. */
export const { id, repository, report } = SAMPLES[0]
export const { baseline, candidate, name } = report.subject
const { startLine, endLine } = report.attribution
export const LINES = `lines ${startLine} to ${endLine}`
export const linkTo = (sample: string) => `./app/?investigation=${encodeURIComponent(sample)}&mode=samples`
