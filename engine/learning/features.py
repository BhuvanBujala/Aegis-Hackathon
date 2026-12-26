"""Turn a changed block into the words the model looks at."""

from functools import lru_cache
import re


# Which part of the model scores each behavior rule. Sending a marker needs a read and a connection.
HEADS = {
    "decoy-read": ("read",), "decoy-sent": ("read", "connect"), "connect": ("connect",), "dns": ("dns",),
    "startup-write": ("startup",), "process": ("process",), "other-write": ("write",),
}
LANGUAGES = {
    ".py": "python", ".toml": "python", ".cfg": "python",
    ".js": "javascript", ".cjs": "javascript", ".mjs": "javascript", ".ts": "javascript", ".json": "javascript",
}
# Text that a build reads but doesn't run.
DOCUMENTS = (".md", ".rst", ".txt")
DOCUMENT_NAMES = {"authors", "changelog", "copying", "license", "manifest.in", "notice", "readme", "version"}
MAX_TEXT = 40_000
LINE_COMMENT = {"python": re.compile(r"(?m)(?:^|(?<=\s))#.*$"), "javascript": re.compile(r"(?m)(?:^|(?<=\s))//.*$")}
BLOCK_COMMENT = re.compile(r"(?:^|(?<=[\s;,(){}]))/\*")
# Addresses are replaced, so the model learns that there is one and not which one.
URL = re.compile(r"\b(?:https?|wss?|ftp)://[^\s'\"`)>]*")
IP = re.compile(r"(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])")
HOST = re.compile(r"""(["'`])(?:[\w-]+\.)+(?:com|net|org|io|dev|example|test|invalid|localhost)\1""")
CALL = re.compile(r"\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*\(")
WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
DOTFILE = re.compile(r"(?<![\w.)\]])\.[a-z][a-z0-9_]+\b(?!\s*\()")
CAMEL = re.compile(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+")
ESCAPE = re.compile(r"\\[nrt]")
# Every file is full of these, so they say how code is written and not what it does.
GRAMMAR = frozenset("""
import from as require const let var def class self this return if else elif try except catch finally for in of while
with new function async await lambda pass raise throw not and or is none null undefined true false print str int len
dict set tuple bool isinstance super export default module exports typeof instanceof break continue yield del global
extends static void extend optional any type init __init__ __name__ __main__ error err exception oserror
""".split())
# What a word is usually for. The model learns how much each group matters for each behavior.
GROUPS = {
    "read": frozenset(".aws .ssh .npmrc .pypirc .env .netrc .kube .docker .gnupg credentials id_rsa id_ed25519".split()),
    "connect": frozenset("""socket urllib http https fetch net tls requests httpx aiohttp axios connect urlopen urlretrieve
        create_connection open_connection httpconnection httpsconnection ftplib smtplib websocket xmlhttprequest""".split()),
    "dns": frozenset("dns socket lookup resolve4 resolve6 getaddrinfo gethostbyname gethostbyname_ex getfqdn".split()),
    "startup": frozenset(""".bashrc .bash_profile .bash_login .profile .zshrc .zprofile .zshenv authorized_keys
        config.fish crontab launchagents""".split()),
    "process": frozenset("""subprocess child_process popen os.system() os.popen() execvp execv spawnl spawnlp posix_spawn exec
        execsync execfile execfilesync spawn spawnsync check_output check_call""".split()),
    "write": frozenset("""write writelines write_text write_bytes writefile writefilesync appendfile appendfilesync mkdir makedirs
        mkdirsync copy copyfile copy2 copyfilesync createwritestream rename symlink dump touch""".split()),
    "home": frozenset("home homedir expanduser".split()),
}
TOP_CALL = re.compile(r"(?m)^(?:await\s+)?[A-Za-z_][\w.]*\(")


def language(name: str) -> str | None:
    dot = name.rfind(".")
    return LANGUAGES.get(name[dot:].lower()) if dot > name.rfind("/") else None


def is_document(name: str) -> bool:
    name = name.lower()
    return name.endswith(DOCUMENTS) or name.rsplit("/", 1)[-1] in DOCUMENT_NAMES


def without_comments(text: str, kind: str) -> str:
    """Comments never run, and a package could write them to mislead the model."""
    if kind == "javascript":
        kept, position = [], 0
        while opening := BLOCK_COMMENT.search(text, position):
            closing = text.find("*/", opening.end())
            if closing < 0:
                break
            kept += [text[position : opening.start()], " "]
            position = closing + 2
        text = "".join(kept) + text[position:]
    return LINE_COMMENT[kind].sub(" ", text)


@lru_cache(maxsize=4096)
def words(text: str, kind: str) -> frozenset[str]:
    text = ESCAPE.sub(" ", without_comments(text[:MAX_TEXT], kind))
    found = set()
    for pattern, name in ((URL, "<url>"), (IP, "<ip>"), (HOST, "<host>")):
        text, count = pattern.subn(" ", text)
        if count:
            found.add(name)
    found.update(f"{owner.lower()}.{method.lower()}()" for owner, method in CALL.findall(text))
    found.update(DOTFILE.findall(text))
    for word in WORD.findall(text):
        found.update(part.lower() for part in CAMEL.findall(word) if len(part) > 1)
        if 1 < len(word) <= 40:
            found.add(word.lower())
    if TOP_CALL.search(text):
        found.add("<runs at once>")
    found.update(f"<{group}>" for group, members in GROUPS.items() if found & members)
    return frozenset(found - GRAMMAR)


def block_words(patch: list[dict], kind: str) -> frozenset[str]:
    """Words from added lines, and words that only the removed lines had."""
    added = words("\n".join(line["text"] for line in patch if line["type"] == "add"), kind)
    removed = words("\n".join(line["text"] for line in patch if line["type"] == "remove"), kind)
    return frozenset(added - removed) | {f"-{word}" for word in removed - added}


def heads(rules) -> tuple[str, ...]:
    return tuple(sorted({head for rule in rules for head in HEADS.get(rule, ())}))
