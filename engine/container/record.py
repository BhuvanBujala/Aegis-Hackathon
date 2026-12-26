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
CACHE = Path("/work/cache")
RESULTS = Path("/work/pip-results")
TRACE = Path("/recordings/syscalls.txt")
DECOYS = (".aws/credentials", ".ssh/id_ed25519", ".npmrc", ".pypirc", ".env")
DEMO_FIXTURE = Path("/work/fixtures/colorkit.txt")
MAX_TRACE = 24 * 1024 * 1024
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
            os.chown(Path(directory, file), UID, GID, follow_symlinks=False)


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


def build(limit, demo, profile, folder, manifest):
    env = {
        "PATH": "/opt/node/bin:/opt/gradle/bin:/usr/local/bin:/usr/bin:/bin",
        "HOME": str(HOME), "LANG": "C.UTF-8",
        "GOTOOLCHAIN": "local", "GOPROXY": "off", "GOMODCACHE": f"{CACHE}/go-mod",
        "GOCACHE": f"{CACHE}/go-build", "GOENV": "off", "GOMAXPROCS": "2",
        "CARGO_HOME": f"{CACHE}/cargo", "CARGO_BUILD_JOBS": "1",
        "YARN_ENABLE_NETWORK": "0", "NO_UPDATE_NOTIFIER": "1",
        "npm_config_manage_package_manager_versions": "false",
        "GRADLE_USER_HOME": f"{CACHE}/gradle", "JAVA_TOOL_OPTIONS": "-XX:ActiveProcessorCount=2 -Xmx384m",
        "BUNDLE_PATH": str(INSTALL),
        "COMPOSER_DISABLE_NETWORK": "1", "COMPOSER_CACHE_DIR": f"{CACHE}/composer",
        "DOTNET_CLI_HOME": f"{CACHE}/dotnet", "DOTNET_CLI_TELEMETRY_OPTOUT": "1",
        "DOTNET_SKIP_FIRST_TIME_EXPERIENCE": "1", "DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE": "true",
        "NUGET_PACKAGES": f"{CACHE}/nuget",
    }
    if not (folder / "vendor/cache").is_dir():
        env["BUNDLE_CACHE_PATH"] = f"{CACHE}/ruby"
    if demo:
        env["AEGIS_DEMO_FIXTURE"] = str(DEMO_FIXTURE)
    command = [
        "/usr/bin/strace", "-f", "-qq", "-y", "-s", "0", "-e", f"trace={FILE_SYSCALLS}",
        "-o", str(TRACE), "/usr/bin/setpriv", "--reuid", str(UID), "--regid", str(GID),
        "--clear-groups", "--inh-caps=-all", "--ambient-caps=-all", "--no-new-privs",
        sys.executable, "-I", "/opt/sleeper/build_project.py", profile, manifest,
    ]
    log = bytearray()
    with subprocess.Popen(
        command, cwd=folder, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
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
        if any(text in log.lower() for text in (
            b"modulenotfounderror:", b"backendunavailable:", b"no matching distribution found",
            b"enotcached", b"no_offline_tarball", b"no matching package named",
            b"offline mode", b"cache folder", b"goproxy=off",
            b"could not find gem", b"no versions available", b"nu1101",
        )):
            return "dependencies"
        return "install"


def main():
    limit = int(sys.argv[1])
    demo = sys.argv[2] == "demo"
    profile, project_dir, manifest = sys.argv[3:6]
    if {name for _, name in socket.if_nameindex()} != {"lo"} or not os.statvfs("/src").f_flag & os.ST_RDONLY:
        raise RuntimeError("The recorder requires an isolated network and a read-only source mount")
    shutil.copytree("/src", SOURCE)
    folder = (SOURCE / project_dir).resolve()
    if not folder.is_relative_to(SOURCE):
        raise RuntimeError("The build entry point must stay inside the copied source")
    INSTALL.mkdir()
    RESULTS.mkdir()
    CACHE.mkdir()
    built_in_cache = {"go": "go-build", "maven": "maven"}.get(profile)
    if built_in_cache:
        shutil.copytree(Path("/opt/sleeper-cache") / built_in_cache, CACHE / built_in_cache)
    if Path("/dependencies").is_dir():
        shutil.copytree("/dependencies", CACHE, dirs_exist_ok=True, symlinks=True)
    markers = plant(demo)
    for writable in (SOURCE, HOME, INSTALL, RESULTS, CACHE):
        make_writable(writable)

    with Loopback(markers) as network:
        failure = build(limit, demo, profile, folder, manifest) if (folder / manifest).is_file() else "install"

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
        "package": package_name() if failure is None and profile == "python" else None,
        "trace": trace,
        "network": network.observations(),
    }))


if __name__ == "__main__":
    main()
