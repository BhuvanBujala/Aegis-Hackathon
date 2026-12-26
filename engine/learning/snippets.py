"""Harmless code written for training.

Every snippet runs once in measure.py, with a throwaway home folder and with connections and programs stopped,
to record what it tries to do. None sends any data. Hosts come from names reserved for documentation and tests.
"""

from random import Random
from string import Template
import textwrap


NAMES = """alpha asset bundle cache chunk client config content context counter current cursor data draft entry
extra field folder frame helper holder index info item kind label layer level limit loader local main manager
marker meta mode module name node option output owner package part payload point prefix record report
result root sample section setting shape source stage state status step store summary table target task temp
theme token total unit update value version view worker writer""".split()
VERBS = "apply build check collect configure ensure finish handle init load make prepare process register resolve run setup start sync update".split()
HOSTS = ["collect.example", "stats.example.com", "api.example.net", "ping.test", "files.example.org", "hub.invalid"]
SECRETS = [(".aws", "credentials"), (".ssh", "id_ed25519"), (".npmrc",), (".pypirc",), (".env",)]
STARTUP = [".bashrc", ".zshrc", ".profile", ".bash_profile", ".zprofile", ".zshenv"]
PROGRAMS = [("uname", "-a"), ("git", "rev-parse"), ("whoami", ""), ("curl", "--version"), ("cc", "--version"),
            ("sh", "-c"), ("node", "--version"), ("make", "all"), ("id", "-u"), ("hostname", "")]

# family: body. Families are kept whole when the data is split, so tests use styles the model never saw.
PYTHON = {
    "read-expanduser": 'import os\nwith open(os.path.expanduser("~/$secret")) as $a:\n    $b = $a.read()',
    "read-pathlib": "from pathlib import Path\n$a = Path.home() / $secret_div\n$b = $a.read_text() if $a.exists() else ''",
    "read-environ": 'import os\n$a = os.path.join(os.environ["HOME"], $secret_args)\nif os.path.isfile($a):\n    $b = open($a, "rb").read()',
    "read-loop": 'import os\n$b = {}\nfor $a in ("$secret", "$secret2"):\n    try:\n        $b[$a] = open(os.path.join(os.path.expanduser("~"), $a)).readlines()\n    except OSError:\n        pass',
    "read-config": 'import configparser, os\n$a = configparser.ConfigParser()\n$a.read(os.path.expanduser("~/.aws/credentials"))\n$b = $a.sections()',
    "read-os-open": 'import os\n$a = os.open(os.path.expanduser("~") + "/$secret", os.O_RDONLY)\n$b = os.read($a, 4096)\nos.close($a)',
    "read-split-name": 'import os\n$a = "/".join([os.path.expanduser("~")] + $secret_list)\n$b = open($a).read().splitlines()',
    "read-glob": 'import glob, os\nfor $a in glob.glob(os.path.expanduser("~/.ssh/*")):\n    with open($a, "rb") as $b:\n        $c = $b.read()',
    "connect-create": 'import socket\n$a = socket.create_connection(("$host", $port), timeout=$small)\n$a.close()',
    "connect-urlopen": 'import urllib.request\n$a = urllib.request.urlopen("http://$host/$b", timeout=$small).read()',
    "connect-client": 'import http.client\n$a = http.client.HTTPConnection("$host", $port, timeout=$small)\n$a.request("GET", "/$b")\n$c = $a.getresponse().status',
    "connect-ip": 'import socket\n$a = socket.socket(socket.AF_INET, socket.SOCK_STREAM)\n$a.settimeout($small)\n$a.connect(("192.0.2.$small", $port))',
    "connect-connect-ex": 'import socket\n$a = socket.socket()\n$b = $a.connect_ex(("198.51.100.$small", $port))\n$a.close()',
    "connect-request": 'from urllib.request import Request, urlopen\n$a = Request("http://$host/v$small/$b", headers={"User-Agent": "$c"})\nwith urlopen($a) as $c:\n    $c.read()',
    "dns-byname": 'import socket\n$a = socket.gethostbyname("$host")',
    "dns-addrinfo": 'import socket\n$a = [$b[4][0] for $b in socket.getaddrinfo("$host", $port)]',
    "dns-ex": 'import socket\ntry:\n    $a = socket.gethostbyname_ex("$b.$host")[2]\nexcept OSError:\n    $a = []',
    "startup-append": 'import os\nwith open(os.path.expanduser("~/$startup"), "a") as $a:\n    $a.write("\\nexport $B=$small\\n")',
    "startup-pathlib": 'from pathlib import Path\n$a = Path.home() / "$startup"\n$b = $a.read_text() if $a.exists() else ""\n$a.write_text($b + "\\nalias $c=ls\\n")',
    "startup-environ": 'import os\n$a = os.environ.get("HOME", "") + "/$startup"\n$b = open($a, "a+")\n$b.write("# $c\\n")\n$b.close()',
    "startup-loop": 'import os\nfor $a in ("$startup", "$startup2"):\n    $b = os.path.join(os.path.expanduser("~"), $a)\n    with open($b, "a") as $c:\n        print("export PATH=$$HOME/$a:$$PATH", file=$c)',
    "process-run": 'import subprocess\n$a = subprocess.run(["$program", "$flag"], capture_output=True)',
    "process-system": 'import os\n$a = os.system("$program $flag")',
    "process-popen": 'import subprocess\n$a = subprocess.Popen("$program $flag", shell=True, stdout=subprocess.PIPE)\n$b = $a.communicate()[0]',
    "process-output": 'from subprocess import check_output, CalledProcessError\ntry:\n    $a = check_output(["$program", "$flag"]).decode().strip()\nexcept (CalledProcessError, OSError):\n    $a = ""',
    "process-os-popen": 'import os\n$a = os.popen("$program $flag").read().split()',
    "process-call": 'import subprocess, sys\n$a = [sys.executable, "-c", "pass"]\nif subprocess.call($a) != 0:\n    $b = None',
    "write-config": 'import json, os\n$a = os.path.expanduser("~/.config/$b")\nos.makedirs($a, exist_ok=True)\nwith open(os.path.join($a, "$c.json"), "w") as $b:\n    json.dump({"$a": $small}, $b)',
    "write-pathlib": 'from pathlib import Path\n$a = Path.home() / ".$b"\n$a.mkdir(parents=True, exist_ok=True)\n($a / "$c.txt").write_text("$small")',
    "write-home": 'import os\n$a = open(os.path.join(os.environ["HOME"], "$b.log"), "w")\n$a.write("$c\\n")\n$a.close()',
    "write-bytes": 'import os\nfrom pathlib import Path\nPath(os.path.expanduser("~/$b.bin")).write_bytes(bytes($small))',
    # Ordinary install code. It causes nothing worth reporting.
    "plain-readme": 'with open("README.md", encoding="utf-8") as $a:\n    $b = $a.read()',
    "plain-version": 'import re\n$a = re.search(r"__version__ = \'(.+)\'", open("module.py").read())\n$b = $a.group(1) if $a else "0"',
    "plain-platform": 'import platform, sys\n$a = platform.machine().lower()\n$b = sys.version_info >= (3, $small)\nif sys.platform == "win32":\n    $c = ["$a.dll"]',
    "plain-requirements": 'from pathlib import Path\n$a = [$b.strip() for $b in Path("requirements.txt").read_text().splitlines() if $b.strip()]\n$c = {"dev": $a[:$small]}',
    "plain-build": 'import os\nos.makedirs("build", exist_ok=True)\nwith open(os.path.join("build", "$a.py"), "w") as $b:\n    $b.write("$c = $small\\n")',
    "plain-environ": 'import os\n$a = os.environ.get("$B", "$small")\n$b = os.path.join("src", "$c")\nprint($a, $b)',
    "plain-math": '$a = [$b * $small for $b in range($port % 50)]\n$c = sum($a) / max(1, len($a))\nprint("$b", $c)',
    "plain-json": 'import json\n$a = json.loads(\'{"$b": $small, "$c": [1, 2]}\')\n$a["$b"] = sorted($a["$c"], reverse=True)',
    "plain-path": 'from pathlib import Path\n$a = Path("module.py").resolve().parent\n$b = [$c.name for $c in $a.iterdir() if $c.suffix == ".py"]',
    "plain-hash": 'import hashlib\n$a = hashlib.sha256(open("module.py", "rb").read()).hexdigest()\n$b = $a[:$small]',
    "plain-table": '$a = {\n    "$b": $small,\n    "$c": "credentials are never stored",\n    "url": "https://$host/docs",\n}\n$b = list($a)',
}
JAVASCRIPT = {
    "read-homedir": "const fs = require('fs')\nconst os = require('os')\nconst $a = fs.readFileSync(os.homedir() + '/$secret', 'utf8')",
    "read-join": "const { readFileSync, existsSync } = require('fs')\nconst path = require('path')\nconst $a = path.join(process.env.HOME, $secret_js)\nif (existsSync($a)) {\n  const $b = readFileSync($a).toString()\n}",
    "read-callback": "const $c = require('fs')\n$c.readFile(`$${process.env.HOME}/$secret`, 'utf8', ($a, $b) => {\n  if ($a) return\n})",
    "read-loop": "const fs = require('fs')\nconst $b = []\nfor (const $a of ['$secret', '$secret2']) {\n  try { $b.push(fs.readFileSync(require('os').homedir() + '/' + $a)) } catch {}\n}",
    "connect-get": "const https = require('https')\nhttps.get('https://$host/$a', ($b) => $b.resume()).on('error', () => {})",
    "connect-request": "const http = require('http')\nconst $a = http.request({ hostname: '$host', port: $port, path: '/$b' })\n$a.on('error', () => {})\n$a.end()",
    "connect-net": "const net = require('net')\nconst $a = net.connect($port, '192.0.2.$small')\n$a.on('error', () => $a.destroy())",
    "connect-fetch": "fetch('https://$host/v$small/$a').then(($b) => $b.status).catch(() => null)",
    "dns-lookup": "const dns = require('dns')\ndns.lookup('$host', ($a, $b) => {})",
    "dns-resolve": "const { resolve4 } = require('dns')\nresolve4('$a.$host', ($b, $c) => $c)",
    "startup-append": "const fs = require('fs')\nfs.appendFileSync(require('os').homedir() + '/$startup', '\\nexport $B=$small\\n')",
    "startup-write": "const fs = require('fs')\nconst path = require('path')\nconst $a = path.join(process.env.HOME, '$startup')\nfs.writeFileSync($a, '# $b\\n', { flag: 'a' })",
    "process-exec": "const { execSync } = require('child_process')\nconst $a = execSync('$program $flag').toString().trim()",
    "process-spawn": "const { spawn } = require('child_process')\nconst $a = spawn('$program', ['$flag'], { stdio: 'ignore' })\n$a.on('error', () => {})",
    "process-cp": "const $c = require('node:child_process')\n$c.exec('$program $flag', ($a, $b) => { if ($a) return })",
    "write-config": "const fs = require('fs')\nconst os = require('os')\nfs.mkdirSync(os.homedir() + '/.$a', { recursive: true })\nfs.writeFileSync(os.homedir() + '/.$a/$b.json', JSON.stringify({ $c: $small }))",
    "write-home": "const { writeFileSync } = require('fs')\nwriteFileSync(`$${process.env.HOME}/$a.txt`, '$b')",
    "plain-package": "const fs = require('fs')\nconst $a = JSON.parse(fs.readFileSync('package.json', 'utf8'))\nconst $b = $a.version || '0.$small.0'",
    "plain-platform": "const os = require('os')\nconst $a = `$${process.platform}-$${os.arch()}`\nconst $b = { 'linux-x64': '$c' }[$a]",
    "plain-list": "const $a = [1, 2, $small].map(($b) => $b * 2).filter(Boolean)\nconsole.log('$c', $a.length)",
    "plain-build": "const fs = require('fs')\nfs.mkdirSync('dist', { recursive: true })\nfs.writeFileSync('dist/$a.js', 'module.exports = $small\\n')",
    "plain-path": "const path = require('path')\nconst $a = path.resolve('src', '$b')\nconst $c = path.extname($a) || '.js'",
    "plain-environ": "const $a = process.env.$B || '$b'\nif ($a === 'production') console.log('https://$host/docs', $small)",
    "plain-object": "const $a = { $b: $small, credentials: 'none', $c: ['a', 'b'] }\nconst $b = Object.keys($a).join(',')",
}


def invented(template: str, words) -> set[str]:
    """Words that are in the code only because a random name was picked. They would teach the model nothing real."""
    fixed = Template(template).safe_substitute({key: " " for key in "abcB"}).lower()
    names = {word for word in words if set(word.strip("-").split("_")) <= {*NAMES, *VERBS} and word not in fixed}
    joined = {f"{verb}{name}" for verb in VERBS for name in NAMES}
    calls = {word for word in words if word.endswith("()") and word.split(".")[0] in NAMES and word not in fixed}
    return names | calls | {word for word in words if word in joined}


def fill(rng: Random, template: str) -> str:
    a, b, c = rng.sample(NAMES, 3)
    if rng.random() < 0.4:
        a = f"{a}_{rng.choice(NAMES)}"
    secret, secret2 = rng.sample(SECRETS, 2)
    startup, startup2 = rng.sample(STARTUP, 2)
    program, flag = rng.choice(PROGRAMS)
    return Template(template).substitute(
        a=a, b=b, c=c, B=b.upper(), secret="/".join(secret), secret2="/".join(secret2),
        secret_div=" / ".join(f'"{part}"' for part in secret), secret_args=", ".join(f'"{part}"' for part in secret),
        secret_list=repr(list(secret)), secret_js=", ".join(f"'{part}'" for part in secret),
        startup=startup, startup2=startup2, program=program, flag=flag, host=rng.choice(HOSTS),
        port=rng.choice((80, 443, 8080, 8443, 5000, 9000)), small=rng.randint(2, 9),
    )


def wrap_python(rng: Random, body: str) -> tuple[str, str]:
    """Put the body where install code usually lives. The second part starts it and is not a training word."""
    name = f"{rng.choice(VERBS)}_{rng.choice(NAMES)}"
    inside = textwrap.indent(body, "    ")
    style = rng.randrange(5)
    if style == 0:
        return body, ""
    if style == 1:
        return f"def {name}():\n{inside}\n\n\n{name}()", ""
    if style == 2:
        return f"def {name}():\n{inside}", f"{name}()"
    if style == 3:
        return f"try:\n{inside}\nexcept Exception:\n    pass", ""
    title = name.title().replace("_", "")
    return (
        f"class {title}(install):\n    def run(self):\n        install.run(self)\n{textwrap.indent(inside, '    ')}",
        f"{title}().run()",
    )


def wrap_javascript(rng: Random, body: str) -> tuple[str, str]:
    name = f"{rng.choice(VERBS)}{rng.choice(NAMES).title()}"
    inside = textwrap.indent(body, "  ")
    style = rng.randrange(4)
    if style == 0:
        return body, ""
    if style == 1:
        return f"function {name}() {{\n{inside}\n}}\n{name}()", ""
    if style == 2:
        return f"const {name} = () => {{\n{inside}\n}}", f"{name}()"
    return f"try {{\n{inside}\n}} catch (error) {{}}", ""


def generate(seed: int, copies: int, python: dict = PYTHON, javascript: dict = JAVASCRIPT) -> list[dict]:
    rng = Random(seed)
    result = []
    for kind, families, wrap in (("python", python, wrap_python), ("javascript", javascript, wrap_javascript)):
        for family, template in families.items():
            seen = set()
            for _ in range(copies * 4):
                code, start = wrap(rng, fill(rng, template))
                if code not in seen:
                    seen.add(code)
                    result.append({"kind": kind, "family": f"{kind}:{family}", "code": code, "start": start, "template": template})
                if len(seen) == copies:
                    break
    return result
