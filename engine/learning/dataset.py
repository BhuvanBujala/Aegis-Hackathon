"""Build training updates out of measured snippets and real package code, and keep confirmed results from checks."""

import ast
from collections import defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path
from random import Random

from ..attribution import Change
from .features import GROUPS, heads, words
from .measure import measure
from .ranker import Case, VERSION, readable
from .snippets import generate, invented


BASE = Path(__file__).with_name("base.json.gz")
FOLDS = 5
PER_PACKAGE = 60

def pieces(path: Path, kind: str) -> list[str]:
    """Cut a source file into functions, classes and paragraphs. The code is read and never run."""
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if kind == "python":
        nodes = ast.parse(text).body
        found = ["\n".join(lines[node.lineno - 1 : node.end_lineno]) for node in nodes]
    else:
        found = text.split("\n\n")
    return [piece for piece in found if 3 <= piece.count("\n") + 1 <= 40 and max(map(len, piece.splitlines())) <= 200]


def package_blocks(folder: Path, kind: str, seed: int, skip: set[str] = frozenset()) -> dict[str, list[frozenset[str]]]:
    result = {}
    packages = [item for item in sorted(folder.iterdir()) if item.is_dir() and not item.name.startswith((".", "__"))]
    packages = [inner for item in packages for inner in (sorted(item.iterdir()) if item.name.startswith("@") else [item])]
    for package in packages:
        if package.name.endswith((".dist-info", ".libs")) or package.name in skip:
            continue
        rng = Random(f"{seed}:{package.name}")
        files = [
            path for path in package.rglob("*.py" if kind == "python" else "*.js")
            if path.is_file() and path.stat().st_size < 200_000 and ".min." not in path.name
        ]
        files = sorted(files)
        rng.shuffle(files)
        found: set[frozenset[str]] = set()
        for path in files[:200]:
            try:
                choices = pieces(path, kind)
            except (SyntaxError, UnicodeDecodeError, ValueError):
                continue
            for piece in rng.sample(choices, min(4, len(choices))):
                found.add(words(piece, kind))
            if len(found) >= PER_PACKAGE:
                break
        kept = sorted((item for item in found if len(item) >= 5), key=sorted)[:PER_PACKAGE]
        if len(kept) >= 5:
            result[f"{kind}:{package.relative_to(folder).as_posix()}"] = kept
    return result


def build(python_packages: Path, javascript_packages: Path, seed: int = 7) -> dict:
    snippets = []
    for item in measure(generate(seed, 40)):
        found = words(item["code"], item["kind"])
        found -= invented(item["template"], found)
        snippets.append({"group": item["family"], "rules": item["rules"], "words": sorted(found)})
    code = {**package_blocks(python_packages, "python", seed), **package_blocks(javascript_packages, "javascript", seed)}
    base = {
        "version": VERSION, "snippets": snippets,
        "packages": [{"group": name, "blocks": [sorted(block) for block in blocks]} for name, blocks in code.items()],
    }
    # A fixed time stamp keeps the file the same for the same input.
    BASE.write_bytes(gzip.compress(json.dumps(base, separators=(",", ":")).encode(), mtime=0))
    return base


def read_base(path: Path = BASE) -> dict:
    base = json.loads(gzip.decompress(path.read_bytes()))
    if base["version"] != VERSION:
        raise ValueError("Rebuild the training data for this version.")
    return base


def folds(base: dict) -> dict[str, int]:
    """Give each snippet family and each package one fold. Sorting puts similar families in different folds."""
    result = {}
    for groups in ({item["group"] for item in base["snippets"]}, {item["group"] for item in base["packages"]}):
        result.update((group, number % FOLDS) for number, group in enumerate(sorted(groups)))
    return result


def assemble(base: dict, groups: set[str], count: int, seed: int) -> list[Case]:
    """Make updates with 2 to 12 changed blocks, where one measured snippet is the only cause."""
    rng = Random(seed)
    causes, plain, code, alarming = (defaultdict(lambda: defaultdict(list)) for _ in range(4))
    for item in base["snippets"]:
        if item["group"] in groups:
            kind, family = item["group"].split(":")
            (causes if item["rules"] else plain)[kind][family].append((frozenset(item["words"]), tuple(item["rules"])))
    every_risk = set().union(*GROUPS.values())
    for item in base["packages"]:
        if item["group"] in groups:
            kind = item["group"].split(":")[0]
            for block in map(frozenset, item["blocks"]):
                code[kind][item["group"]].append(block)
                if block & every_risk:
                    alarming[kind][item["group"]].append(block)

    def pick(table):
        return rng.choice(table[rng.choice(sorted(table))])

    cases = []
    while len(cases) < count:
        kind = "python" if rng.random() < 0.6 else "javascript"
        found, rules = pick(causes[kind])
        if rng.random() < 0.3:  # One change can do two things, such as read a file and connect.
            more, extra = pick(causes[kind])
            found, rules = found | more, tuple(sorted({*rules, *extra}))
        if rng.random() < 0.4:  # The cause can sit inside a larger ordinary change.
            found = found | pick(code[kind])
        others = []
        if rng.random() < 0.3:  # Risky code that the old version already ran isn't new behavior.
            known, old_rules = pick(causes[kind])
            if not set(heads(old_rules)) & set(heads(rules)):
                others.append(known)
        others += [pick(plain[kind])[0] for _ in range(rng.randint(0, 2)) if plain[kind]]
        for _ in range(max(1, rng.randint(1, 11) - len(others))):
            others.append(pick(alarming[kind] if rng.random() < 0.4 and alarming[kind] else code[kind]))
        others = [block for block in others[:11] if block != found]
        cause = rng.randint(0, len(others))
        cases.append(Case(others[:cause] + [found] + others[cause:], heads(rules), cause))
    return cases


def vocabulary(base: dict, groups: set[str], recorded: list[Case] = ()) -> set[str]:
    """Keep words found in at least two families or packages, so one writing style can't decide."""
    where = defaultdict(set)
    for item in base["snippets"]:
        if item["group"] in groups:
            for word in item["words"]:
                where[word].add(item["group"])
    for item in base["packages"]:
        if item["group"] in groups:
            for block in item["blocks"]:
                for word in block:
                    where[word].add(item["group"])
    for number, case in enumerate(recorded):
        for block in case.blocks:
            for word in block:
                where[word].add(number)
    return {word for word, places in where.items() if len(places) >= 2}


def record(folder: Path, changes: list[Change], rules: set[str], cause: int) -> bool:
    """Save a confirmed result for later training. Only the words are kept, not the code."""
    code = readable(changes)
    if len(code) < 2 or cause not in code or not heads(rules):
        return False
    row = {
        "version": VERSION, "heads": heads(rules), "cause": list(code).index(cause),
        "blocks": [sorted(words) for words in code.values()],
    }
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "confirmed.jsonl").open("a", encoding="utf-8") as output:
        output.write(json.dumps(row, sort_keys=True) + "\n")
    return True


def recorded(folder: Path) -> list[Case]:
    """Read confirmed results, each one once."""
    path = folder / "confirmed.jsonl"
    cases = {}
    for line in path.read_text(encoding="utf-8").splitlines() if path.is_file() else ():
        try:
            row = json.loads(line)
            blocks = [frozenset(block) for block in row["blocks"]]
            if row["version"] == VERSION and 0 <= row["cause"] < len(blocks) and row["heads"]:
                cases[sha256(line.encode()).hexdigest()] = Case(blocks, tuple(row["heads"]), row["cause"])
        except (ValueError, KeyError, TypeError):
            continue
    return [cases[key] for key in sorted(cases)]
