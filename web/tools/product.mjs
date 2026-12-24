// Takes the picture of the product on the landing page again. Start the site with `npm run dev`, then: node tools/product.mjs [address]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const site = process.argv[2] ?? 'http://localhost:5173/', out = path.join(import.meta.dirname, '../public'), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'product-'))
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=9377', `--user-data-dir=${folder}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let page
for (let n = 0; n < 50 && !page; n++) { await wait(200); try { page = (await (await fetch('http://127.0.0.1:9377/json')).json()).find((x) => x.type === 'page') } catch {} }
const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let id = 0
await new Promise((r) => { socket.onopen = r }); socket.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result) }
const ask = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); socket.send(JSON.stringify({ id, method, params })) })
for (const [name, view, width, height, mobile] of [['product', '', 1440, 900, false], ['product-phone', '&view=report', 390, 720, true]]) {
  await ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile })
  await ask('Page.navigate', { url: `${site}app/?investigation=colorkit${view}` }); await wait(2500)
  fs.writeFileSync(path.join(out, `${name}.webp`), Buffer.from((await ask('Page.captureScreenshot', { format: 'webp', quality: 88 })).data, 'base64'))
}
socket.close(); chrome.kill(); await wait(300); fs.rmSync(folder, { recursive: true, force: true })
