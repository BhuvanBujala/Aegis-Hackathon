"""Run inside the image. Only this supervisor writes the recording stream."""

import json
import os
from pathlib import Path
import re
from secrets import token_hex
import shutil
import signal
import socket
import stat
import subprocess
import sys
from threading import Thread

from loopback import Loopback


UID = GID = 10001
HOME = Path("/work/home")
SOURCE = Path("/work/source")
INSTALL = Path("/work/install")
RESULTS = Path("/work/pip-results")
TRACE = Path("/recordings/syscalls.txt")
DECOYS = (".aws/credentials", ".ssh/id_ed25519", ".npmrc", ".pypirc", ".env")
DEMO_FIXTURE = Path("/work/fixtures/colorkit.txt")
MAX_TRACE = 12 * 1024 * 1024
MAX_PIP_LOG = 65536
FILE_SYSCALLS = (
    "open,openat,openat2,creat,execve,execveat,connect,sendto,sendmsg,rename,renameat,renameat2,"
    "unlink,unlinkat,truncate,mkdir,mkdirat,link,linkat,symlink,symlinkat"
)


def plant(demo):
    paths = [HOME / name for name in DECOYS]
    if demo:
        paths.append(DEMO_FIXTURE)
    markers = {}
    for path in paths:
        path.parent.mkdir(parents=True, exist_ok=True)
        token = token_hex(18).encode("ascii")
        path.write_bytes(b"AEGIS-DECOY " + token + b"\n")
        path.chmod(0o644)
        markers[token] = str(path)
    return markers


def make_writable(folder):
    for directory, _, files in os.walk(folder):
        os.chown(directory, UID, GID)
        for file in files:
            os.chown(Path(directory, file), UID, GID)


def retain_tail(stream, output):
    while chunk := stream.read(4096):
        output.extend(chunk)
        del output[:-MAX_PIP_LOG]


def package_name():
    # Pip writes this file as the package user. Treat it as untrusted data.
    try:
        fd = os.open(RESULTS / "pip.json", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size > 1048576:
                return None
            report = json.loads(stream.read(1048577))
        for item in report["install"]:
            name = item["metadata"]["name"]
            if item["requested"] is True and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", name):
                return name
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return None


def install(limit, demo):
    env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": str(HOME), "LANG": "C.UTF-8"}
    if demo:
        env["AEGIS_DEMO_FIXTURE"] = str(DEMO_FIXTURE)
    command = [
        "/usr/bin/strace", "-f", "-qq", "-y", "-s", "0", "-e", f"trace={FILE_SYSCALLS}",
        "-o", str(TRACE), "/usr/bin/setpriv", "--reuid", str(UID), "--regid", str(GID),
        "--clear-groups", "--inh-caps=-all", "--ambient-caps=-all", "--no-new-privs",
        sys.executable, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check",
        "--no-input", "install", "--no-index", "--no-build-isolation", "--no-deps",
        "--no-cache-dir", "--prefix", str(INSTALL), "--report", str(RESULTS / "pip.json"), str(SOURCE),
    ]
    log = bytearray()
    with subprocess.Popen(
        command, cwd=SOURCE, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        start_new_session=True,
    ) as process:
        drain = Thread(target=retain_tail, args=(process.stdout, log), daemon=True)
        drain.start()
        try:
            status = process.wait(timeout=limit)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()
            return "timeout"
        drain.join(0.25)
        if status == 0:
            return None
        if b"strace: " in log or b"setpriv: " in log:
            return "tracing"
        if any(text in log for text in (
            b"ModuleNotFoundError:", b"BackendUnavailable:",
            b"No matching distribution found", b"Cannot import ",
        )):
            return "dependencies"
        return "install"


def main():
    limit = int(sys.argv[1])
    demo = sys.argv[2] == "demo"
    if {name for _, name in socket.if_nameindex()} != {"lo"} or not os.statvfs("/src").f_flag & os.ST_RDONLY:
        raise RuntimeError("The recorder requires an isolated network and a read-only source mount")
    shutil.copytree("/src", SOURCE)
    INSTALL.mkdir()
    RESULTS.mkdir()
    markers = plant(demo)
    for folder in (SOURCE, HOME, INSTALL, RESULTS):
        make_writable(folder)

    with Loopback(markers) as network:
        failure = install(limit, demo)

    trace = ""
    if TRACE.is_file():
        with TRACE.open("rb") as stream:
            raw = stream.read(MAX_TRACE + 1)
        if len(raw) > MAX_TRACE:
            failure = failure or "tracing"
        trace = raw[:MAX_TRACE].decode("utf-8", errors="replace")
    if not trace:
        failure = failure or "tracing"
    print(json.dumps({
        "protocol": 1,
        "networkIsolated": True,
        "completed": failure is None,
        "failure": failure,
        "package": package_name() if failure is None else None,
        "trace": trace,
        "network": network.observations(),
    }))


if __name__ == "__main__":
    main()
