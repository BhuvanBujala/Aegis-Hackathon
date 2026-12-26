"""Run the recorder's Docker commands inside a temporary Railway VM."""

from contextlib import contextmanager
from hashlib import sha256
import json
import logging
import os
from pathlib import Path
import shlex
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from threading import Event
from time import monotonic

from .core import UserError, check_cancelled
from .runner import CleanupError, DockerRunner


log = logging.getLogger(__name__)
ENGINE = Path(__file__).resolve().parent
BRIDGE = ENGINE / "railway" / "sandbox.mjs"
CONTEXT = ENGINE / "container"
RUNNER_FILES = ("Dockerfile", "build_project.py", "loopback.py", "record.py", "resolv.conf")
REMOTE = "/tmp/aegis"
RECORDING_LIMIT = 160 * 1024 * 1024
SANDBOX_ERROR = "Railway couldn't operate the investigation sandbox. Check the project token and Sandbox availability."
SANDBOX_CLEANUP_ERROR = "Railway couldn't confirm that the investigation sandbox was deleted. Check its status in Railway."


class RailwayRunner(DockerRunner):
    def __init__(self, data_dir: Path, token: str, workspace: Path, cancel: Event):
        super().__init__(data_dir)
        self.workspace = workspace
        self.cancel = cancel
        self.sandbox_id: str | None = None
        self.staged_sources: dict[Path, str] = {}
        self.env = {key: os.environ[key] for key in ("PATH", "SYSTEMROOT", "WINDIR") if key in os.environ}
        self.env["RAILWAY_TOKEN"] = token

    def bridge(self, operation: str, *, timeout: int, cancel: Event | None, **args) -> dict:
        if cancel is not None:
            check_cancelled(cancel)
        request = json.dumps({"operation": operation, "id": self.sandbox_id, **args}).encode()
        deadline = monotonic() + timeout
        try:
            with subprocess.Popen(
                ["node", str(BRIDGE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, env=self.env,
            ) as process:
                try:
                    while monotonic() < deadline:
                        if cancel is not None:
                            check_cancelled(cancel)
                        try:
                            output, _ = process.communicate(input=request, timeout=0.2)
                            break
                        except subprocess.TimeoutExpired:
                            request = None
                    else:
                        log.warning("Railway sandbox %s timed out", operation)
                        raise UserError(SANDBOX_ERROR, 503)
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.communicate()
            result = json.loads(output)
            if process.returncode or not isinstance(result, dict):
                if isinstance(result, dict):
                    log.warning("Railway sandbox %s failed (%s)", operation, result.get("error", "unknown"))
                    if operation == "create" and isinstance(result.get("sandboxId"), str):
                        self.sandbox_id = result["sandboxId"]
                raise UserError(SANDBOX_ERROR, 503)
            return result
        except (OSError, ValueError) as exc:
            log.warning("Railway sandbox %s failed (%s)", operation, type(exc).__name__)
            raise UserError(SANDBOX_ERROR, 503) from exc

    def exec(self, command: str, timeout: int, *, cancel: Event | None, recording: dict | None = None) -> dict:
        # Allow time for the connection and a bounded transfer after the command exits.
        return self.bridge(
            "exec", timeout=timeout + (60 if recording else 10), cancel=cancel, command=command,
            timeoutSec=timeout, recording=recording,
        )

    def docker(self, *args, timeout=8):
        cleanup = args[:2] == ("rm", "-f")
        result = self.exec(shlex.join(("docker", *args)), timeout, cancel=None if cleanup else self.cancel)
        return subprocess.CompletedProcess(
            args, result["code"] if result["code"] is not None else -1,
            result["stdout"].encode(), result["stderr"].encode(),
        )

    def upload(self, local: Path, remote: str) -> None:
        self.bridge("upload", timeout=120, cancel=self.cancel, local=str(local), remote=remote)

    def extract(self, archive: Path, destination: str) -> None:
        remote = f"{REMOTE}/upload.tar.gz"
        self.upload(archive, remote)
        commands = (
            ("mkdir", "-p", destination),
            ("tar", "--no-same-owner", "--no-same-permissions", "-xzf", remote, "-C", destination),
            ("rm", "-f", remote),
        )
        result = self.exec("umask 022 && " + " && ".join(map(shlex.join, commands)), 30, cancel=self.cancel)
        if result["code"] != 0:
            raise UserError("Railway couldn't stage the investigation files in the sandbox.", 503)

    @staticmethod
    def checkpoint_name(image: str) -> str:
        """The name follows the runner files, so a changed runner never boots from an old build."""
        digest = sha256(image.encode())
        for name in RUNNER_FILES:
            content = (CONTEXT / name).read_bytes()
            digest.update(f"\0{name}\0{len(content)}\0".encode())
            digest.update(content)
        return f"aegis-runner-{digest.hexdigest()[:16]}"

    def has_image(self) -> bool:
        # Docker may still be starting in a VM that has just booted.
        ready = "for _ in $(seq 20); do docker info >/dev/null 2>&1 && break; sleep 1; done; "
        inspect = shlex.join(("docker", "image", "inspect", "--format", "{{.Id}}", self.image))
        return self.exec(ready + inspect, 40, cancel=self.cancel)["code"] == 0

    def save(self, checkpoint: str) -> None:
        """Keep the built image for later investigations. No package source has reached this VM yet."""
        try:
            self.exec("docker builder prune --all --force >/dev/null 2>&1; sync", 90, cancel=self.cancel)
            self.bridge("checkpoint", timeout=300, cancel=self.cancel, checkpoint=checkpoint)
        except UserError:
            log.warning("Railway couldn't save the runner image. The next investigation will build it again.")

    def prepare(self) -> str:
        check_cancelled(self.cancel)
        checkpoint = self.checkpoint_name(self.image)
        # Finish provisioning so cleanup gets the ID even when cancellation arrives during boot.
        created = self.bridge("create", timeout=180, cancel=None, checkpoint=checkpoint)
        self.sandbox_id = created["id"]
        check_cancelled(self.cancel)
        archive = self.workspace / "runner.tar.gz"
        with tarfile.open(archive, "w:gz") as context:
            for name in RUNNER_FILES:
                context.add(CONTEXT / name, arcname=name)
        self.extract(archive, f"{REMOTE}/runner")
        if not (created.get("saved") and self.has_image()):
            built = self.docker("build", "--tag", self.image, f"{REMOTE}/runner", timeout=1200)
            if built.returncode:
                log.warning("Railway runner image build failed (%s)", built.stderr.decode(errors="replace")[-1800:])
                raise UserError("Railway couldn't build the Sleeper runner image. Check the deployment logs.", 503)
            self.save(checkpoint)
        return super().prepare()

    def source_mounts(self, source: Path) -> tuple[str, str]:
        if source not in self.staged_sources:
            remote = f"{REMOTE}/source-{len(self.staged_sources) + 1}"
            archive = self.workspace / "source.tar.gz"

            def member(info: tarfile.TarInfo) -> tarfile.TarInfo:
                check_cancelled(self.cancel)
                if not (info.isdir() or info.isreg()):
                    raise UserError("Only regular files and directories can be staged in the investigation sandbox.")
                # The hosted app runs with umask 077. The recorder has no DAC_OVERRIDE, so it loses access to
                # a private folder as soon as it hands that folder to the package user.
                info.mode = 0o755 if info.isdir() or info.mode & 0o111 else 0o644
                return info

            with tarfile.open(archive, "w:gz", compresslevel=3) as contents:
                contents.add(source, arcname=".", filter=member)
            self.extract(archive, remote)
            self.staged_sources[source] = remote
        return self.staged_sources[source], f"{REMOTE}/runner/resolv.conf"

    def record(self, name: str, cancel: Event, seconds: int) -> dict:
        local = self.workspace / "recording.json"
        remote = f"{REMOTE}/recording.json"
        result = self.exec(
            f'{shlex.join(("docker", "start", "--attach", name))} > {shlex.quote(remote)}', seconds + 12,
            cancel=cancel, recording={"remote": remote, "local": str(local), "limit": RECORDING_LIMIT},
        )
        if result["timedOut"]:
            return {"completed": False, "failure": "timeout"}
        if result["code"]:
            log.warning("The recorder stopped with code %s (%s)", result["code"], result["stderr"][-1800:])
        return self.parse_recording(local.read_bytes(), result["code"], name)

    def close(self) -> None:
        if self.sandbox_id is not None:
            try:
                self.bridge("destroy", timeout=12, cancel=None)
            except UserError as exc:
                raise CleanupError(SANDBOX_CLEANUP_ERROR, 503) from exc


@contextmanager
def railway_runner(data_dir: Path, token: str, cancel: Event):
    with TemporaryDirectory(prefix="sleeper-railway-") as directory:
        runner = RailwayRunner(data_dir, token, Path(directory), cancel)
        try:
            yield runner
        finally:
            runner.close()
