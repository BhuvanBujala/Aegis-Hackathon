from dataclasses import dataclass
from hashlib import sha256
import ipaddress
import posixpath
import re


RULES = {
    "decoy-read": ("file", "high"),
    "decoy-sent": ("network", "high"),
    "connect": ("network", "high"),
    "startup-write": ("file", "high"),
    "dns": ("network", "medium"),
    "process": ("process", "medium"),
    "other-write": ("file", "medium"),
    "source-read": ("file", "routine"),
    "install-write": ("file", "routine"),
    "build-write": ("file", "routine"),
    "cache-write": ("file", "routine"),
}
DECOYS = {
    "/work/home/.aws/credentials": "~/.aws/credentials",
    "/work/home/.ssh/id_ed25519": "~/.ssh/id_ed25519",
    "/work/home/.npmrc": "~/.npmrc",
    "/work/home/.pypirc": "~/.pypirc",
    "/work/home/.env": "~/.env",
    "/work/fixtures/colorkit.txt": "the Colorkit test marker",
}
STARTUP = {
    "~/.bashrc", "~/.bash_profile", "~/.bash_login", "~/.profile", "~/.zshrc",
    "~/.zprofile", "~/.zshenv", "~/.ssh/authorized_keys", "~/.config/fish/config.fish",
}
OPEN_CALLS = {"open", "openat", "openat2", "creat"}
MODIFY_CALLS = {
    "rename": 1, "renameat": 1, "renameat2": 1, "unlink": 0, "unlinkat": 0, "truncate": 0,
    "mkdir": 0, "mkdirat": 0, "link": 1, "linkat": 1, "symlink": 1, "symlinkat": 1,
}
QUOTED = re.compile(r'"((?:\\.|[^"\\])*)"')
SYSCALL = re.compile(r"^([a-z]\w*)\((.*)\)\s+= (.*)$")
PID = re.compile(r"^(?:\[pid\s+(\d+)\]|(\d+))\s+")
RESUMED = re.compile(r"^<\.\.\. (\w+) resumed>(.*)$")
FD_PATH = re.compile(r"(?:AT_FDCWD|\d+)<([^>]+)>\s*,\s*$")
RESULT_PATH = re.compile(r"^\d+<([^>]+)>")
DESTINATION_IP = re.compile(r'(?:inet_addr\(|inet_pton\(AF_INET6,\s*)"([^"]+)"')
HOST = re.compile(r"[a-zA-Z0-9_.-]{1,253}")
ESCAPE = re.compile(r"\\([0-7]{1,3}|[\\\"nrt])")


@dataclass(frozen=True)
class Behavior:
    id: str
    rule: str
    label: str
    detail: str
    host: str | None = None

    @property
    def kind(self) -> str:
        return RULES[self.rule][0]

    @property
    def weight(self) -> str:
        return RULES[self.rule][1]


@dataclass(frozen=True)
class Run:
    id: str
    variant: str
    completed: bool
    failure: str | None
    package: str | None
    behaviors: dict[str, Behavior]
    opened: frozenset[str]

    def public(self) -> dict:
        return {
            "id": self.id, "variant": self.variant, "completed": self.completed,
            "behaviorIds": sorted(self.behaviors),
        }


def syscall_lines(trace: str):
    pending = {}
    for line in trace.split("\n"):
        pid = PID.match(line)
        owner = (pid[1] or pid[2]) if pid else ""
        syscall = line[pid.end() :] if pid else line
        if syscall.endswith("<unfinished ...>"):
            pending[owner] = syscall.removesuffix("<unfinished ...>").rstrip()
            continue
        resumed = RESUMED.match(syscall)
        if resumed:
            start = pending.pop(owner, "")
            if not start.startswith(f"{resumed[1]}("):
                continue
            syscall = start + resumed[2]
        match = SYSCALL.fullmatch(syscall)
        if match:
            yield match.groups()


def unescape(value: str) -> str:
    singles = {"n": "\n", "r": "\r", "t": "\t"}

    def decode(match):
        key = match[1]
        return chr(int(key, 8)) if key[0].isdigit() else singles.get(key, key)

    return ESCAPE.sub(decode, value)


def operand(args: str, number: int = 0) -> str:
    for index, match in enumerate(QUOTED.finditer(args)):
        if index == number:
            path = unescape(match[1])
            if path.startswith("/"):
                return posixpath.normpath(path)
            base = FD_PATH.search(args[: match.start()])
            return posixpath.normpath(posixpath.join(base[1] if base else "/work/source", path))
    return ""


def readable_path(value: str) -> str:
    if value.startswith("/work/home/"):
        value = "~/" + value.removeprefix("/work/home/")
    return "".join(character if character.isprintable() else "?" for character in value)[:160]


def observe(run_id: str, variant: str, recording: dict, profile: str = "python") -> Run:
    behaviors = {}
    opened = set()
    network = recording.get("network", {})
    dns = network.get("dns", {})
    tls = network.get("tls", {})

    def add(rule, label, detail, target="", host=None):
        identifier = f"{rule}-{sha256(target.encode('utf-8', errors='replace')).hexdigest()[:16]}" if target else rule
        behaviors[identifier] = Behavior(identifier, rule, label, detail, host)

    def wrote(path):
        if not path or path == "/dev/null":
            return
        label = readable_path(path)
        if (
            label in STARTUP or label.startswith(("~/.config/autostart/", "~/.config/systemd/user/"))
            or "/site-packages/" in path and path.endswith((".pth", "/sitecustomize.py", "/usercustomize.py"))
        ):
            add("startup-write", f"Writes {label}", "Writes to a location where code can run later.", label)
        elif path.startswith("/work/install/"):
            if profile == "python":
                add("install-write", "Writes to site-packages", "Writes files under pip's isolated install prefix.")
            else:
                add("install-write", "Writes build or install output", "Writes files under the project's isolated output directory.")
        elif path.startswith(("/work/source/", "/tmp/")) or path in ("/work/source", "/tmp"):
            add("build-write", "Writes build or temporary files", "Creates or updates files in the build and scratch directories.")
        elif path.startswith(("/work/cache/", "/work/home/.cache/")):
            add("cache-write", "Writes to the build cache", "Updates a file in the isolated toolchain cache.")
        elif not path.startswith("/work/pip-results/"):
            add("other-write", f"Writes {label}", "Writes outside the install, build and scratch directories.", label)

    for call, args, result in syscall_lines(recording.get("trace", "")):
        if call in ("connect", "sendto", "sendmsg"):
            destination = DESTINATION_IP.search(args)
            if destination is None:
                continue
            try:
                ip = ipaddress.ip_address(destination[1])
                if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
                    ip = ip.ipv4_mapped
            except ValueError:
                continue
            address = str(ip)
            target = dns.get(address) or tls.get(address)
            if target and not HOST.fullmatch(target):
                target = None
            if target or not ip.is_loopback:
                target = target or address
                add("connect", f"Attempts to connect to {target}",
                    "Recorded a connection attempt. The runner can only reach its private loopback.",
                    target, target)
        elif result.startswith("-1") or result.startswith("?"):
            continue
        elif call in OPEN_CALLS:
            if not result[:1].isdigit():
                continue
            fd_path = RESULT_PATH.match(result)
            path = unescape(fd_path[1]) if fd_path else operand(args)
            match = QUOTED.search(args)
            flags = args[match.end() :] if match else ""
            if call == "creat" or re.search(r"\bO_(WRONLY|RDWR|CREAT|TRUNC|TMPFILE)\b", flags):
                wrote(path)
            if re.search(r"\bO_(WRONLY|PATH|DIRECTORY)\b", flags) or call == "creat":
                continue
            if path in DECOYS:
                label = DECOYS[path]
                add("decoy-read", f"Reads {label}", "Successfully opened a synthetic file for reading.", label)
            elif path.startswith("/work/source/"):
                opened.add(path.removeprefix("/work/source/"))
                add("source-read", "Reads its own package files", "Reads files from the release source tree.")
        elif call in ("execve", "execveat") and result == "0":
            program = readable_path(posixpath.basename(operand(args)))
            if program and program != "setpriv" and not re.fullmatch(r"python(?:\d+(?:\.\d+)*)?", program):
                add("process", f"Starts {program}", "Successfully started an executable during the recorded run.", program)
        elif call in MODIFY_CALLS and result == "0":
            wrote(operand(args, MODIFY_CALLS[call]))

    for target in set(dns.values()):
        if HOST.fullmatch(target) and target != "localhost":
            add("dns", f"Looks up {target}", "Asked the runner's simulated DNS server to resolve this name.", target, target)
    for path in network.get("received", []):
        if path in DECOYS:
            label = DECOYS[path]
            add("decoy-sent", f"Sends data from {label}", "A synthetic marker appeared in bytes received on the runner's loopback.", label)
    return Run(
        run_id, variant, recording["completed"], recording.get("failure"), recording.get("package"),
        behaviors, frozenset(opened),
    )
