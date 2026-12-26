from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path
import re


INSTALL_FILES = ("setup.py", "pyproject.toml", "setup.cfg")
MAX_BLOCKS = 12
MAX_FILE_SIZE = 64 * 1024
MAX_LINES = 3000
VERSION_LINE = re.compile(r"""^(\s*(?:(?:__version__|version)\s*=\s*["']|"version"\s*:\s*"))([^"']+)(["'].*)$""")


@dataclass(frozen=True)
class Change:
    file: str
    start: int
    end: int
    patch: list[dict]
    ablated: str | None

    def apply(self, folder: Path) -> None:
        if self.ablated is None:
            (folder / self.file).unlink()
        else:
            (folder / self.file).write_bytes(self.ablated.encode("utf-8"))

    def location(self) -> dict:
        return {"file": self.file, "startLine": self.start, "endLine": self.end, "patch": self.patch}


def text_lines(path: Path) -> list[str] | None:
    if not path.is_file() or path.stat().st_size > MAX_FILE_SIZE:
        return None
    try:
        text = path.read_bytes().decode("utf-8")
    except UnicodeDecodeError:
        return None
    lines = text.splitlines(keepends=True)
    return lines if len(lines) <= MAX_LINES and "\0" not in text else None


def diff_keys(lines: list[str], version: str) -> list[str]:
    keys = []
    for line in lines:
        match = VERSION_LINE.match(line)
        if match and match[2] in (version, f"v{version}"):
            line = f"{match[1]}@release-version@{match[3]}"
        keys.append(line.replace("\r\n", "\n"))
    return keys


def patch_line(kind: str, index: int, lines: list[str]) -> dict:
    return {"type": kind, "line": index + 1, "text": lines[index].rstrip("\r\n")}


def changes(baseline: Path, candidate: Path, opened: set[str], versions: tuple[str, str], manifest: str = ""):
    # Walk only files in the unpacked candidate. Trace paths may be arbitrary.
    inputs = {
        path.relative_to(candidate).as_posix()
        for path in candidate.rglob("*")
        if path.is_file() and (
            path.relative_to(candidate).as_posix() in opened or path.name in INSTALL_FILES
            or path.relative_to(candidate).as_posix() == manifest
        )
    }
    order = sorted(inputs, key=lambda name: (
        name != manifest,
        INSTALL_FILES.index(Path(name).name) if Path(name).name in INSTALL_FILES else len(INSTALL_FILES),
        name.count("/"), name,
    ))
    count = 0
    for name in order:
        old_file = baseline / name
        old = text_lines(old_file) if old_file.is_file() else []
        new = text_lines(candidate / name)
        if old is None or new is None:
            continue
        matcher = SequenceMatcher(None, diff_keys(old, versions[0]), diff_keys(new, versions[1]))
        for operation, i, j, start, end in matcher.get_opcodes():
            if operation == "equal" or j - i + end - start > 120:
                continue
            patch = []
            if start > 0:
                patch.append(patch_line("context", start - 1, new))
            patch.extend(patch_line("remove", index, old) for index in range(i, j))
            patch.extend(patch_line("add", index, new) for index in range(start, end))
            if end < len(new):
                patch.append(patch_line("context", end, new))
            restored = new[:start] + old[i:j] + new[end:]
            ablated = None if not restored and not old_file.is_file() else "".join(restored)
            line = min(start + 1, max(1, len(new)))
            yield Change(name, line, max(line, end), patch, ablated)
            count += 1
            if count >= MAX_BLOCKS:
                return
