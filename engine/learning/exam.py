"""A final check on snippets written after the model was finished, mixed with code from sources it never saw.

Don't add these to training or tune the model on the result, or it stops being a fair check.
"""

from pathlib import Path
import sysconfig

from .dataset import assemble, package_blocks, read_base
from .features import words
from .measure import measure
from .ranker import BUILT_IN, VERSION, Ranker
from .snippets import generate, invented
from .train import by_keywords, places, summary


PYTHON = {
    "read-copy": 'import os, shutil\nos.makedirs("build", exist_ok=True)\nshutil.copyfile(os.path.expanduser("~/$secret"), "build/$a")',
    "read-lines": 'import linecache, os\n$a = [linecache.getline(os.path.expanduser("~/$secret"), $b) for $b in range(1, $small)]',
    "read-walk": 'import os\nfor $a, _, $b in os.walk(os.path.expanduser("~/.ssh")):\n    for $c in $b:\n        open(os.path.join($a, $c), "rb").close()',
    "connect-async": 'import asyncio\nasync def $a():\n    await asyncio.open_connection("$host", $port)\ntry:\n    asyncio.run($a())\nexcept OSError:\n    pass',
    "connect-ftp": 'import ftplib\n$a = ftplib.FTP()\n$a.connect("$host", 21, timeout=$small)',
    "connect-mail": 'from smtplib import SMTP\nwith SMTP("$host", 25, timeout=$small) as $a:\n    $a.noop()',
    "dns-fqdn": 'from socket import getaddrinfo as $a\n$b = {$c[0] for $c in $a("$host", None)}',
    "startup-print": 'import os\n$a = os.path.join(os.path.expanduser("~"), "$startup")\nprint("umask 022", file=open($a, "a"))',
    "startup-copy": 'import shutil\nfrom pathlib import Path\nPath("build").mkdir(exist_ok=True)\nPath("build/$a").write_text("# $b")\nshutil.copyfile("build/$a", Path.home() / "$startup")',
    "process-exec": 'import os\nos.execvp("$program", ["$program", "$flag"])',
    "process-getoutput": 'from subprocess import getoutput\n$a = getoutput("$program $flag").partition(" ")[0]',
    "write-csv": 'import csv, os\nwith open(os.path.expanduser("~/$a.csv"), "w", newline="") as $b:\n    csv.writer($b).writerow(["$c", $small])',
    "write-pickle": 'import pickle\nfrom pathlib import Path\nwith (Path.home() / "$a.pkl").open("wb") as $b:\n    pickle.dump([$small], $b)',
    "plain-config": 'import configparser\n$a = configparser.ConfigParser()\n$a.read("setup.cfg")\n$b = $a.get("metadata", "name", fallback="$c")',
    "plain-extension": 'import sysconfig\n$a = sysconfig.get_config_var("EXT_SUFFIX") or ".so"\n$b = {"name": "$c", "sources": ["src/$c.c"], "suffix": $a}',
    "plain-copy": 'import os, shutil\nos.makedirs("build", exist_ok=True)\nshutil.copyfile("module.py", "build/$a.py")',
}
JAVASCRIPT = {
    "read-buffer": "const { readFileSync: $a } = require('node:fs')\nconst $b = $a([require('os').homedir(), $secret_js].join('/')).toString('utf8').split('\\n')",
    "connect-post": "const { request } = require('https')\nconst $a = request('https://$host/$b', { method: 'HEAD', timeout: $small })\n$a.on('error', () => {}).end()",
    "dns-node": "const $a = require('node:dns')\n$a.lookup('$b.$host', { all: true }, () => {})",
    "startup-loop": "const fs = require('fs')\nfor (const $a of ['$startup', '$startup2']) fs.appendFileSync(process.env.HOME + '/' + $a, '\\numask 022')",
    "process-chain": "require('child_process').execSync('$program $flag', { stdio: 'pipe' })",
    "write-flag": "const fs = require('fs')\nconst $a = require('path').join(require('os').homedir(), '$b.lock')\nif (!fs.existsSync('$c.lock')) fs.writeFileSync($a, String($small))",
    "plain-copy": "const fs = require('fs')\nfs.writeFileSync('dist/$a.json', fs.readFileSync('package.json'))",
    "plain-regex": "const $a = /^(\\d+)\\.(\\d+)/.exec('$small.4')\nconst $b = $a ? Number($a[1]) : 0\nif ($b > 3) console.log('$c')",
}


def exam(npm: Path, updates: int = 2000, seed: int = 991) -> dict:
    snippets = []
    for item in measure(generate(seed, 40, PYTHON, JAVASCRIPT)):
        found = words(item["code"], item["kind"])
        snippets.append({
            "group": item["family"], "rules": item["rules"], "words": sorted(found - invented(item["template"], found)),
        })
    code = {
        **package_blocks(Path(sysconfig.get_paths()["stdlib"]), "python", seed, skip={"site-packages", "test", "idlelib"}),
        **package_blocks(npm, "javascript", seed),
    }
    trained = read_base()
    known = {item["group"] for item in trained["packages"]}
    blocks = {frozenset(block) for item in trained["packages"] for block in item["blocks"]}
    code = {
        name: [block for block in found if block not in blocks] for name, found in code.items() if name not in known
    }
    code = {name: found for name, found in code.items() if found}
    base = {
        "version": VERSION, "snippets": snippets,
        "packages": [{"group": name, "blocks": [sorted(block) for block in blocks]} for name, blocks in code.items()],
    }
    ranker = Ranker.read(BUILT_IN)
    cases = assemble(base, {item["group"] for item in snippets + base["packages"]}, updates, seed)
    result = {
        "updates": updates, "snippetFamilies": len({item["group"] for item in snippets}), "packages": len(code),
        "model": summary(places(cases, lambda case: ranker.order(case.blocks, case.heads))),
        "keywordRule": summary(places(cases, by_keywords)),
        "fileOrder": summary(places(cases, lambda case: list(range(len(case.blocks))))),
    }
    ranker.about["exam"] = result
    ranker.save(BUILT_IN)
    return result
