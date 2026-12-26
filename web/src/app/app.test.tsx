import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadConnection, saveConnection } from '../backend'
import { SAMPLE_BENCHMARK } from '../backend/samples'
import colorkit from '../backend/samples/colorkit.json'
import { App } from './App'
import { score } from './BenchmarkView'

const at = (search = '') => { history.replaceState(null, '', `/app/${search}`); render(<App />) }
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.stubGlobal('scrollTo', () => {}); HTMLDialogElement.prototype.showModal = function () { this.open = true } })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

test('lists, filters and opens an investigation', async () => {
  at()
  expect(await screen.findAllByRole('link', { name: /aegis-sample/ })).toHaveLength(5)
  await userEvent.click(screen.getByRole('button', { name: 'Pass 1' }))
  expect(screen.getAllByRole('link', { name: /aegis-sample/ })).toHaveLength(1)
  await userEvent.click(screen.getByRole('link', { name: 'aegis-sample/tablefmt-demo' }))
  expect(await screen.findByRole('heading', { level: 1, name: /Nothing new was seen/ })).toBeTruthy()
  expect(location.search).toBe('?investigation=tablefmt')
})

test('starts an investigation and can cancel it', async () => {
  at('?page=new')
  await userEvent.click(await screen.findByRole('button', { name: 'colorkit-demo' }))
  const old = await screen.findByLabelText(/Trusted version/)
  await userEvent.selectOptions(old, '1.4.3')
  expect(screen.getByRole('alert').textContent).toBe('Pick two different versions.')
  expect((screen.getByRole('button', { name: 'Start investigation' }) as HTMLButtonElement).disabled).toBe(true)
  await userEvent.selectOptions(old, '1.4.2')
  await userEvent.click(screen.getByRole('button', { name: 'Start investigation' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel investigation' }))
  expect(await screen.findByRole('heading', { name: 'This investigation was cancelled' })).toBeTruthy()
})

test('board view groups by verdict, and columns sort', async () => {
  at()
  await userEvent.click(await screen.findByRole('button', { name: 'Table' }))
  await userEvent.click(screen.getByRole('button', { name: 'Package' }))
  expect(screen.getAllByRole('link', { name: /aegis-sample/ })[0].textContent).toContain('colorkit')
  await userEvent.click(screen.getByRole('button', { name: 'Board' }))
  expect(within(screen.getByRole('group', { name: 'Board' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Block1', 'Review1', 'Inconclusive1', 'Pass1', 'No verdict1'])
})

test('quick find opens with the keyboard and jumps to a result', async () => {
  at()
  await userEvent.keyboard('{Control>}k{/Control}')
  await screen.findByRole('option', { name: /netping/, hidden: true })
  await userEvent.type(screen.getByRole('combobox', { hidden: true }), 'netping{Enter}')
  expect(location.search).toBe('?investigation=netping')
})

test('run again fills in the form', async () => {
  at('?investigation=csvtools')
  await userEvent.click(await screen.findByRole('link', { name: 'Run again' }))
  expect(((await screen.findByLabelText(/Trusted version/)) as HTMLSelectElement).value).toBe('3.0.1')
  expect((screen.getByLabelText(/New version/) as HTMLSelectElement).value).toBe('3.1.0')
})

test('a real repository is refused in sample mode', async () => {
  at('?page=new')
  await userEvent.type(await screen.findByLabelText('GitHub repository'), 'https://github.com/psf/requests{Enter}')
  expect((await screen.findByRole('alert')).textContent).toContain('Connect a backend')
})

test('the local launcher uses the API when the browser has a saved sample connection', async () => {
  const url = 'http://127.0.0.1:8000'
  vi.stubEnv('VITE_API_URL', url)
  vi.stubEnv('VITE_AEGIS_LOCAL_SESSION', 'first-launch')
  localStorage.setItem('aegis.connection', JSON.stringify({ kind: 'sample' }))
  const fetchInvestigations = vi.fn(async () => Response.json({ investigations: [] }))
  vi.stubGlobal('fetch', fetchInvestigations)

  at()

  expect(await screen.findByRole('heading', { name: 'Nothing here yet' })).toBeTruthy()
  expect(fetchInvestigations).toHaveBeenCalledWith(`${url}/investigations`, expect.anything())
  expect(screen.getByRole('link', { name: `Connected to ${url}` })).toBeTruthy()
})

test('a local connection choice lasts until the next launcher run', () => {
  const url = 'http://127.0.0.1:8000'
  vi.stubEnv('VITE_API_URL', url)
  vi.stubEnv('VITE_AEGIS_LOCAL_SESSION', 'first-launch')
  const usual = { kind: 'http', url: 'https://backend.example' } as const
  localStorage.setItem('aegis.connection', JSON.stringify(usual))

  saveConnection({ kind: 'sample' })
  expect(loadConnection()).toEqual({ kind: 'sample' })

  vi.stubEnv('VITE_AEGIS_LOCAL_SESSION', 'next-launch')
  expect(loadConnection()).toEqual({ kind: 'http', url })

  vi.stubEnv('VITE_AEGIS_LOCAL_SESSION', '')
  expect(loadConnection()).toEqual(usual)
})

test('the Railway build starts with the API on the current origin', async () => {
  vi.stubEnv('VITE_API_URL', '/api')
  localStorage.setItem('aegis.connection', JSON.stringify({ kind: 'sample' }))
  const api = vi.fn(async () => Response.json({ investigations: [] }))
  vi.stubGlobal('fetch', api)

  at()

  expect(await screen.findByRole('heading', { name: 'Nothing here yet' })).toBeTruthy()
  expect(api).toHaveBeenCalledWith(`${location.origin}/api/investigations`, expect.anything())
})

test('a live connection can open sample reports and run a sample', async () => {
  const url = 'http://127.0.0.1:8000'
  const connection = JSON.stringify({ kind: 'http', url })
  localStorage.setItem('aegis.connection', connection)
  const api = vi.fn(async (address: string) => {
    if (address === `${url}/info`) {
      return Response.json({ name: 'Sleeper', version: '0.1', runOptions: [10], exampleRepositories: ['sleeper-local/colorkit-demo'] })
    }
    if (address === `${url}/investigations`) return Response.json({ investigations: [] })
    throw new Error(`Unexpected live request for ${address}`)
  })
  vi.stubGlobal('fetch', api)

  at('?page=new')
  expect(await screen.findByRole('button', { name: 'colorkit-demo' })).toBeTruthy()
  await userEvent.click(screen.getByRole('link', { name: 'Try sample packages' }))
  await userEvent.click(await screen.findByRole('button', { name: 'csvtools-demo' }))
  expect((await screen.findByLabelText(/Trusted version/) as HTMLSelectElement).value).toBe('3.0.1')
  await userEvent.click(screen.getByRole('button', { name: 'Start investigation' }))
  expect(await screen.findByRole('button', { name: 'Cancel investigation' })).toBeTruthy()
  expect(new URLSearchParams(location.search).get('mode')).toBe('samples')

  await userEvent.click(screen.getByRole('link', { name: 'Samples' }))
  expect(await screen.findByRole('heading', { name: 'Sample investigations' })).toBeTruthy()
  const report = await screen.findByRole('link', { name: 'aegis-sample/tablefmt-demo' })
  expect(report.getAttribute('href')).toContain('mode=samples')
  await userEvent.click(report)
  expect(await screen.findByRole('heading', { level: 1, name: /Nothing new was seen/ })).toBeTruthy()

  await userEvent.click(screen.getByRole('link', { name: 'Investigations' }))
  expect(await screen.findByRole('heading', { name: 'Nothing here yet' })).toBeTruthy()
  expect(localStorage.getItem('aegis.connection')).toBe(connection)
  expect(api.mock.calls.map(([address]) => address)).toEqual([`${url}/info`, `${url}/investigations`])
})

test('a failing backend shows the error, never sample data', async () => {
  localStorage.setItem('aegis.connection', JSON.stringify({ kind: 'http', url: 'http://localhost:9' }))
  vi.stubGlobal('fetch', async () => { throw new TypeError('down') })
  at()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be reached')
  expect(screen.queryByText(/aegis-sample/)).toBeNull()
  expect(screen.queryByText(/Sample data/)).toBeNull()
})

test('a connection is only saved once it works', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('down') })
  at('?page=connection')
  await userEvent.click(screen.getByLabelText(/Aegis backend/))
  await userEvent.type(screen.getByLabelText('Backend address'), 'http://localhost:9')
  await userEvent.click(screen.getByRole('button', { name: 'Test and connect' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Your connection was not changed')
  expect(localStorage.getItem('aegis.connection')).toBeNull()
  vi.stubGlobal('fetch', async () => Response.json({ name: 'Sleeper', version: '1.0', runOptions: [10, 30], exampleRepositories: [] }))
  await userEvent.click(screen.getByRole('button', { name: 'Test and connect' }))
  expect(await screen.findByText('Connected to Sleeper 1.0.')).toBeTruthy()
  expect(screen.queryByText(/Every result is made up/)).toBeNull()
})

test('failed, missing and unknown pages explain themselves', async () => {
  at('?investigation=imgsize')
  expect(await screen.findByText(/needs Python 3.15/)).toBeTruthy()
  cleanup(); at('?investigation=nope')
  expect((await screen.findByRole('alert')).textContent).toContain('does not exist')
  cleanup(); at('?page=nope')
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy()
})

test('opens a report file, and explains a bad one', async () => {
  at()
  const input = screen.getByLabelText('Open a report file')
  await userEvent.upload(input, new File(['{'], 'broken.json', { type: 'application/json' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('broken.json was not opened. The file is not valid JSON.'))
  await userEvent.upload(input, new File([JSON.stringify({ ...colorkit, provenance: 'recorded' })], 'real.json', { type: 'application/json' }))
  expect(await screen.findByRole('heading', { level: 1, name: /Installing 1.4.3/ })).toBeTruthy()
  expect(screen.queryByText(/^Sample data/)).toBeNull()
})

test('benchmark scores come from the cases', () => {
  expect(score(SAMPLE_BENCHMARK, 'aegis')).toEqual({ caught: 3, harmful: 4, falseAlarms: 1, harmless: 4, inconclusive: 1 })
})

test('the graph tells its story step by step, and closes again', async () => {
  at('?investigation=colorkit')
  await userEvent.click(await screen.findByRole('button', { name: 'Play the story' }))
  const story = screen.getByRole('complementary', { name: 'Story' })
  expect(within(story).getByRole('status').textContent).toContain('maintainer-a commits a rounding fix')
  expect(screen.queryByRole('button', { name: /Commit a91f3c2/ })).toBeNull()
  for (let n = 0; n < 8; n++) await userEvent.click(within(story).getByRole('button', { name: 'Next' }))
  expect(within(story).getByRole('status').textContent).toContain('reads your AWS credentials file')
  expect(screen.getByRole('button', { name: /Commit a91f3c2/ })).toBeTruthy()
  await userEvent.click(within(story).getByRole('button', { name: 'Play it again' }))
  expect(within(story).getByRole('status').textContent).toContain('maintainer-a commits a rounding fix')
  await userEvent.click(screen.getByRole('button', { name: 'Close the story' }))
  expect(screen.queryByRole('complementary', { name: 'Story' })).toBeNull()
})

test('a running check counts its runs in words, also where nothing can be drawn', async () => {
  at('?page=new')
  await userEvent.click(await screen.findByRole('button', { name: 'colorkit-demo' }))
  await userEvent.click(screen.getByRole('button', { name: 'Start investigation' }))
  await screen.findByRole('button', { name: 'Cancel investigation' })
  expect(screen.getAllByText(/^\d+ of 10 runs$/)).toHaveLength(3)
  expect(document.querySelector('canvas')).toBeNull()
  expect(document.querySelectorAll('.cells i')).toHaveLength(30)
})
