from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
from threading import Event
from unittest import TestCase
from unittest.mock import patch

from engine import railway_runner
from engine.core import Cancelled, UserError
from engine.railway_runner import RUNNER_FILES, RailwayRunner


IMAGE_ID = "sha256:" + "a" * 64


class FakeRunner(RailwayRunner):
    """Records what would be sent to Railway."""

    def __init__(self, root: Path, *, saved=False, image=False, save_fails=False, build_code=0):
        super().__init__(root, "token", root, Event())
        self.saved, self.image_present, self.save_fails, self.build_code = saved, image, save_fails, build_code
        self.steps: list[str] = []

    def bridge(self, operation, *, timeout, cancel, **args):
        reply = {}
        if operation == "exec":
            command, code, out = args["command"], 0, ""
            if command.startswith("docker build "):
                operation, code = "build", self.build_code
                self.image_present = code == 0
            elif command.startswith("docker builder prune"):
                operation = "tidy"
            elif "image inspect" in command:
                operation, code, out = "inspect", 0 if self.image_present else 1, f"{IMAGE_ID} 0.2"
            else:
                operation = "other"
            reply = {"code": code, "stdout": out, "stderr": "", "timedOut": False}
        elif operation == "upload":
            with tarfile.open(args["local"]) as archive:
                self.uploaded = {member.name: member.mode for member in archive}
        elif operation == "create":
            self.asked_for = args["checkpoint"]
            reply = {"id": "vm-1", "saved": self.saved}
        elif operation == "checkpoint":
            self.saved_as = args["checkpoint"]
            if self.save_fails:
                self.steps.append(operation)
                raise UserError("no", 503)
        self.steps.append(operation)
        return reply


class RailwayCheckpointTest(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_first_investigation_builds_and_saves_the_runner(self):
        runner = FakeRunner(self.root)
        self.assertEqual(runner.prepare(), IMAGE_ID)
        self.assertEqual(runner.steps.count("build"), 1)
        self.assertLess(runner.steps.index("build"), runner.steps.index("checkpoint"))
        self.assertEqual(runner.saved_as, runner.asked_for)
        # Only the runner's own files may be in the saved VM.
        self.assertEqual(runner.staged_sources, {})
        self.assertEqual(runner.steps[: runner.steps.index("checkpoint")].count("upload"), 1)

    def test_later_investigations_reuse_the_saved_runner(self):
        runner = FakeRunner(self.root, saved=True, image=True)
        self.assertEqual(runner.prepare(), IMAGE_ID)
        self.assertNotIn("build", runner.steps)
        self.assertNotIn("checkpoint", runner.steps)

    def test_builds_again_when_the_saved_vm_has_no_image(self):
        runner = FakeRunner(self.root, saved=True)
        self.assertEqual(runner.prepare(), IMAGE_ID)
        self.assertIn("build", runner.steps)
        self.assertIn("checkpoint", runner.steps)

    def test_a_failed_save_does_not_stop_the_investigation(self):
        runner = FakeRunner(self.root, save_fails=True)
        with self.assertLogs(railway_runner.log, "WARNING"):
            self.assertEqual(runner.prepare(), IMAGE_ID)

    def test_a_failed_build_is_never_saved(self):
        runner = FakeRunner(self.root, build_code=1)
        with self.assertLogs(railway_runner.log, "WARNING"), self.assertRaises(UserError):
            runner.prepare()
        self.assertNotIn("checkpoint", runner.steps)

    def test_cancelling_during_boot_keeps_the_id_for_cleanup(self):
        runner = FakeRunner(self.root)
        bridge = runner.bridge

        def cancelled(operation, **args):
            reply = bridge(operation, **args)
            runner.cancel.set()
            return reply

        with patch.object(runner, "bridge", cancelled), self.assertRaises(Cancelled):
            runner.prepare()
        self.assertEqual(runner.sandbox_id, "vm-1")

    def test_checkpoint_name_follows_the_runner_files(self):
        context = self.root / "container"
        context.mkdir()
        for name in RUNNER_FILES:
            (context / name).write_text(name, encoding="utf-8")
        with patch.object(railway_runner, "CONTEXT", context):
            first = RailwayRunner.checkpoint_name("runner:1")
            self.assertEqual(first, RailwayRunner.checkpoint_name("runner:1"))
            self.assertNotEqual(first, RailwayRunner.checkpoint_name("runner:2"))
            (context / "record.py").write_text("changed", encoding="utf-8")
            self.assertNotEqual(first, RailwayRunner.checkpoint_name("runner:1"))

    def test_private_source_folders_stay_readable_in_the_vm(self):
        source = self.root / "candidate"
        (source / "pkg").mkdir(parents=True)
        for name in ("setup.py", "pkg/__init__.py", "configure"):
            (source / name).write_text("", encoding="utf-8")
        real = tarfile.TarFile.gettarinfo

        def private(archive, *args, **kwargs):
            """What the hosted app's umask of 077 leaves behind."""
            info = real(archive, *args, **kwargs)
            info.mode = 0o700 if info.isdir() or info.name.endswith("configure") else 0o600
            return info

        runner = FakeRunner(self.root)
        with patch.object(tarfile.TarFile, "gettarinfo", private):
            runner.source_mounts(source)
        self.assertEqual(runner.uploaded, {
            ".": 0o755, "./pkg": 0o755, "./setup.py": 0o644, "./pkg/__init__.py": 0o644, "./configure": 0o755,
        })

    def test_a_stopped_recorder_leaves_its_reason_in_the_log(self):
        runner = FakeRunner(self.root)
        stopped = {"code": 1, "stdout": "", "stderr": "PermissionError: setup.py", "timedOut": False}
        (self.root / "recording.json").write_bytes(b"")
        with (
            patch.object(runner, "exec", return_value=stopped),
            self.assertLogs(railway_runner.log, "WARNING") as logs, self.assertRaises(UserError),
        ):
            runner.record("name", runner.cancel, 60)
        self.assertIn("PermissionError: setup.py", logs.output[0])
