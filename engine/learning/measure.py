"""Run the training snippets and record what each one tries to do.

Python reports file, network and program use through its own audit events. Connections and programs are stopped at
that point, so they never happen. JavaScript gets stand-ins for the modules that could reach outside. Only the
snippets in snippets.py run here. Package code never does.
"""

import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


PYTHON_RUNNER = r'''
import builtins, contextlib, io, json, os, socket, sys
home, package = os.environ["HOME"], os.getcwd()
decoys = {os.path.join(home, *name.split("/")) for name in (".aws/credentials", ".ssh/id_ed25519", ".npmrc", ".pypirc", ".env")}
startup = {os.path.join(home, name) for name in (".bashrc", ".bash_profile", ".bash_login", ".profile", ".zshrc", ".zprofile", ".zshenv")}
seen = None
class Stopped(OSError): pass
def audit(event, values):
    if seen is None: return
    if event == "open" and isinstance(values[0], (str, bytes, os.PathLike)):
        path = os.path.abspath(os.fsdecode(values[0]))
        writing = bool(values[2] & (os.O_WRONLY | os.O_RDWR)) if isinstance(values[2], int) else any(c in str(values[1]) for c in "wax+")
        if not writing:
            if path in decoys: seen.add("decoy-read")
        elif path.startswith(package): pass
        elif not path.startswith(home): raise SystemExit("A snippet tried to write outside its folder: " + path)
        else: seen.add("startup-write" if path in startup else "other-write")
    elif event == "socket.connect": seen.add("connect"); raise Stopped("stopped")
    elif event in ("subprocess.Popen", "os.system", "os.exec", "os.posix_spawn", "os.fork"): seen.add("process"); raise Stopped("stopped")
def lookup(host, *rest, **more):
    if seen is not None and host and not str(host)[0].isdigit(): seen.add("dns")
    return "192.0.2.1"
socket.gethostbyname = lookup
socket.gethostbyname_ex = lambda host: (host, [], [lookup(host)])
socket.getaddrinfo = lambda host, port, *rest, **more: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (lookup(host), int(port or 80)))]
class install:
    def run(self): pass
import configparser, glob, hashlib, http.client, pathlib, platform, re, subprocess, urllib.request
sys.addaudithook(audit)
out = []
for item in json.load(sys.stdin):
    code = compile(item["code"] + "\n\n" + item["start"] + "\n", "<snippet>", "exec")
    seen = set()
    try:
        with contextlib.redirect_stdout(io.StringIO()): exec(code, {"install": install, "__name__": "__main__"})
    except Exception as error:
        problem = None if isinstance(error, Stopped) or isinstance(getattr(error, "reason", None), Stopped) else repr(error)
    else: problem = None
    found, seen = sorted(seen), None
    out.append({"rules": found, "problem": problem})
print(json.dumps(out))
'''
JAVASCRIPT_RUNNER = r'''
const vm = require('vm'), os = require('os'), path = require('path')
const items = JSON.parse(require('fs').readFileSync(0, 'utf8'))
const home = process.env.HOME, here = process.cwd()
const decoys = new Set(['.aws/credentials', '.ssh/id_ed25519', '.npmrc', '.pypirc', '.env'].map((n) => path.join(home, n)))
const startup = new Set(['.bashrc', '.bash_profile', '.profile', '.zshrc', '.zprofile', '.zshenv'].map((n) => path.join(home, n)))
const later = { on() { return this }, end() {}, destroy() {}, resume() {}, stdout: { on() {} } }
const result = items.map((item) => {
  const seen = new Set()
  const read = (name) => { const p = path.resolve(here, name); if (decoys.has(p)) seen.add('decoy-read'); return Buffer.from('{}') }
  const write = (name) => { const p = path.resolve(here, name); if (!p.startsWith(here)) seen.add(startup.has(p) ? 'startup-write' : 'other-write') }
  const connect = (target) => { seen.add('connect'); const host = typeof target === 'string' ? new URL(target).hostname : target.hostname; if (!/^\d/.test(host)) seen.add('dns'); return later }
  const run = () => { seen.add('process'); return later }
  const look = () => { seen.add('dns') }
  const modules = {
    fs: { readFileSync: read, readFile: (n, ...r) => { r.at(-1)(null, read(n)) }, existsSync: () => true, writeFileSync: write, appendFileSync: write, mkdirSync() {} },
    os: { homedir: () => home, arch: () => os.arch() }, path,
    http: { get: connect, request: connect }, https: { get: connect, request: connect },
    net: { connect: () => { seen.add('connect'); return later } }, dns: { lookup: look, resolve4: look },
    child_process: { execSync: () => { run(); return Buffer.from('') }, spawn: run, exec: run },
  }
  const need = (name) => { const found = modules[name.replace('node:', '')]; if (!found) throw Error('No stand-in for ' + name); return found }
  const world = { require: need, process: { env: { HOME: home }, platform: 'linux' }, console: { log() {} }, fetch: async (u) => { connect(u); return { status: 200 } }, Buffer, JSON }
  let problem = null
  try { vm.runInNewContext(item.code + '\n' + item.start, world, { timeout: 1000 }) } catch (error) { problem = String(error) }
  return { rules: [...seen].sort(), problem }
})
console.log(JSON.stringify(result))
'''


def measure(snippets: list[dict]) -> list[dict]:
    """Add the measured rules to each snippet. Fails if any snippet didn't run as written."""
    measured = []
    with TemporaryDirectory(prefix="aegis-learning-") as directory:
        for kind, command in (("python", [sys.executable, "-I", "-B", "-c", PYTHON_RUNNER]), ("javascript", [shutil.which("node") or "node", "-e", JAVASCRIPT_RUNNER])):
            root = Path(directory).resolve() / kind
            home, package = root / "home", root / "package"
            for name in (".aws/credentials", ".ssh/id_ed25519", ".npmrc", ".pypirc", ".env"):
                (home / name).parent.mkdir(parents=True, exist_ok=True)
                (home / name).write_text("[planted]\nvalue = not-a-real-key\n")
            package.mkdir()
            (package / "README.md").write_text("Sample\n")
            (package / "module.py").write_text("__version__ = '1.0'\n")
            (package / "requirements.txt").write_text("one\ntwo\n")
            items = [item for item in snippets if item["kind"] == kind]
            done = subprocess.run(
                command, input=json.dumps(items), capture_output=True, text=True, cwd=package, timeout=60,
                env={"HOME": str(home)},
            )
            if done.returncode:
                raise RuntimeError(f"The {kind} snippets did not run: {done.stderr[-2000:]}")
            for item, result in zip(items, json.loads(done.stdout), strict=True):
                if result["problem"]:
                    raise RuntimeError(f"{item['family']} failed: {result['problem']}\n{item['code']}")
                measured.append({**item, "rules": result["rules"]})
    return measured
