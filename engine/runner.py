import csv
import gzip
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import re
import subprocess
from threading import Event
from time import monotonic

from .core import UserError, check_cancelled
from .observations import Run, observe
from .projects import Project


IMAGE = "sleeper-runner:0.2.0"
STORE_LABEL = "org.aegis.sleeper.store"
JOB_LABEL = "org.aegis.sleeper.job"
DOCKER_ERROR = "The test containers couldn't start. Start Docker with Linux containers and try again."
CLEANUP_ERROR = "Docker couldn't confirm that the test container stopped. Check Docker before running another investigation."
CONTAINER_ID = re.compile(r"[0-9a-f]{12,64}")
IMAGE_ID = re.compile(r"sha256:[0-9a-f]{64}")
PROXIES = ("HTTP_PROXY", "HTTPS_PROXY", "FTP_PROXY", "ALL_PROXY", "NO_PROXY")


class CleanupError(UserError):
    pass


def mount(path: Path | str, target: str) -> str:
    output = StringIO()
    csv.writer(output, lineterminator="").writerow(("type=bind", f"source={path}", f"target={target}", "readonly"))
    return output.getvalue()


class DockerRunner:
    def __init__(self, data_dir: Path, image: str = IMAGE, cache_dir: Path | None = None):
        self.store = sha256(str(data_dir.resolve()).encode()).hexdigest()[:24]
        self.image = image
        self.cache_dir = cache_dir.resolve() if cache_dir else None
        self._cleanup_needed = True

    @staticmethod
    def docker(*args, timeout=8):
        try:
            return subprocess.run(["docker", *args], capture_output=True, timeout=timeout, check=False)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise UserError(DOCKER_ERROR, 503) from exc

    def cleanup_leftovers(self) -> None:
        if not self._cleanup_needed:
            return
        listing = self.docker("ps", "-aq", "--filter", f"label={STORE_LABEL}={self.store}")
        if listing.returncode:
            raise UserError(DOCKER_ERROR, 503)
        for name in listing.stdout.decode("ascii", errors="replace").split():
            if not CONTAINER_ID.fullmatch(name):
                raise CleanupError(CLEANUP_ERROR, 503)
            self.remove(name)
        self._cleanup_needed = False

    def prepare(self) -> str:
        self.cleanup_leftovers()
        found = self.docker(
            "image", "inspect", "--format",
            '{{.Id}} {{index .Config.Labels "org.aegis.sleeper.runner"}}', self.image,
        )
        info = found.stdout.decode("ascii", errors="replace").strip().split()
        if found.returncode or len(info) != 2 or not IMAGE_ID.fullmatch(info[0]) or info[1] != "0.2":
            raise UserError("Build the current Sleeper runner image before starting an investigation.", 503)
        return info[0]

    def remove(self, name: str) -> None:
        try:
            stopped = self.docker("rm", "-f", name)
        except UserError as exc:
            self._cleanup_needed = True
            raise CleanupError(CLEANUP_ERROR, 503) from exc
        if stopped.returncode and b"No such container" not in stopped.stderr:
            self._cleanup_needed = True
            raise CleanupError(CLEANUP_ERROR, 503)

    def source_mounts(self, source: Path) -> tuple[Path | str, Path | str]:
        return source.resolve(), (Path(__file__).with_name("container") / "resolv.conf").resolve()

    def run(
        self, job_id: str, run_id: str, variant: str, source: Path, bundle: Path,
        image_id: str, cancel: Event, demo: bool, *, project: Project, log_group: str | None = None,
    ) -> Run:
        check_cancelled(cancel)
        name = f"sleeper-{job_id}-{run_id}"
        source_path, resolv = self.source_mounts(source)
        memory = f"{project.profile.memory}m"
        command = [
            "create", "--pull=never", "--name", name, "--hostname", "sleeper",
            "--label", f"{STORE_LABEL}={self.store}", "--label", f"{JOB_LABEL}={job_id}",
            "--network=none", "--ipc=private", "--read-only", "--no-healthcheck",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges:true", "--log-driver=none",
            f"--memory={memory}", f"--memory-swap={memory}", "--cpus=1", "--pids-limit=192",
            "--ulimit", "nofile=512:512",
            "--tmpfs", "/work:rw,nosuid,nodev,size=512m,mode=0755",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m,mode=1777",
            "--tmpfs", "/recordings:rw,nosuid,nodev,noexec,size=28m,mode=0700",
            "--mount", mount(source_path, "/src"),
            "--mount", mount(resolv, "/etc/resolv.conf"),
        ]
        for capability in ("CHOWN", "SETUID", "SETGID", "SYS_PTRACE", "KILL", "NET_BIND_SERVICE"):
            command.extend(("--cap-add", capability))
        for proxy in PROXIES:
            command.extend(("--env", f"{proxy}=", "--env", f"{proxy.lower()}="))
        if self.cache_dir is not None:
            cache = (self.cache_dir / project.profile.key).resolve()
            if not cache.is_relative_to(self.cache_dir):
                raise UserError("The dependency cache must stay within its configured directory.")
            if cache.is_dir():
                command.extend(("--mount", mount(cache, "/dependencies")))
        command.extend((
            image_id, str(project.profile.seconds), "demo" if demo else "package",
            project.profile.key, project.folder, project.manifest,
        ))

        try:
            created = self.docker(*command, timeout=6)
            if created.returncode:
                raise UserError(DOCKER_ERROR, 503)
            check_cancelled(cancel)
            recording = self.record(name, cancel, project.profile.seconds)
        finally:
            self.remove(name)
        check_cancelled(cancel)

        run = observe(run_id, variant, recording, project.profile.key)
        trace = recording.get("trace")
        trace_name = None
        if trace:
            trace_name = f"traces/{run_id}.txt.gz"
            (bundle / "traces").mkdir(exist_ok=True)
            with gzip.open(bundle / trace_name, "wt", encoding="utf-8", compresslevel=3) as output:
                output.write(trace)
        (bundle / "runs").mkdir(exist_ok=True)
        with (bundle / "runs" / f"{log_group or variant}.jsonl").open("a", encoding="utf-8") as output:
            json.dump({
                **run.public(), "failure": run.failure, "package": run.package, "trace": trace_name,
                "networkIsolated": recording.get("networkIsolated"), "network": recording.get("network", {}),
                "profile": project.profile.key,
                "behaviors": [behavior.__dict__ for behavior in run.behaviors.values()],
            }, output)
            output.write("\n")
        return run

    def record(self, name: str, cancel: Event, seconds: int) -> dict:
        deadline = monotonic() + seconds + 12
        try:
            with subprocess.Popen(
                ["docker", "start", "--attach", name], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            ) as process:
                try:
                    while True:
                        check_cancelled(cancel)
                        if monotonic() >= deadline:
                            return {"completed": False, "failure": "timeout"}
                        try:
                            output, _ = process.communicate(timeout=0.2)
                            break
                        except subprocess.TimeoutExpired:
                            continue
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.communicate()
        except OSError as exc:
            raise UserError(DOCKER_ERROR, 503) from exc

        return self.parse_recording(output, process.returncode, name)

    def parse_recording(self, output: bytes, returncode: int, name: str) -> dict:
        if not output and returncode:
            state = self.docker("inspect", "--format", "{{.State.OOMKilled}}", name)
            if state.returncode == 0 and state.stdout.strip() == b"true":
                return {"completed": False, "failure": "resources"}
        try:
            recording = json.loads(output)
            if (
                returncode or recording["protocol"] != 1 or recording["networkIsolated"] is not True
                or type(recording["completed"]) is not bool or not isinstance(recording["trace"], str)
            ):
                raise ValueError
        except (ValueError, KeyError, TypeError) as exc:
            raise UserError("The runner couldn't record this install. Rebuild the image and make sure Docker is using Linux containers.", 503) from exc
        return recording
