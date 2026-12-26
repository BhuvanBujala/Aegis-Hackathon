from io import BytesIO
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
from threading import Event
import unittest
from unittest.mock import Mock, patch

from engine.attribution import changes
from engine.comparison import confirmed, fisher_greater, make_verdict, new_findings
from engine.core import InvestigationRequest, UserError
from engine.investigate import Investigator
from engine.jobs import Jobs, RESTARTED
from engine.observations import Behavior, Run, observe
from engine.sources import Catalog, Version, demo_source, extract_source


def run(variant, index, *observed, complete=True):
    routine = Behavior("source-read", "source-read", "Reads source", "Routine")
    return Run(
        f"{variant}-{index}", variant, complete, None if complete else "install", "demo",
        {behavior.id: behavior for behavior in (routine, *observed)}, frozenset(),
    )


class ComparisonTest(unittest.TestCase):
    def test_exact_test_and_verdict_thresholds(self):
        secret = Behavior("decoy", "decoy-read", "Reads a test marker", "Synthetic")
        baseline = [run("baseline", i) for i in range(10)]
        self.assertAlmostEqual(fisher_greater(6, 10, 0, 10), 0.005418, places=6)
        for count, complete, expected in ((10, 10, "BLOCK"), (5, 10, "REVIEW"), (0, 10, "PASS"), (0, 7, "INCONCLUSIVE")):
            candidate = [
                run("candidate", i, *((secret,) if i < count or i >= complete else ()), complete=i < complete)
                for i in range(10)
            ]
            findings = new_findings(baseline, candidate)
            self.assertEqual(make_verdict(baseline, candidate, ("1", "2"), findings)["status"], expected)

    def test_correction_and_preserving_routine_install(self):
        secret = Behavior("decoy", "decoy-read", "Reads a test marker", "Synthetic")
        command = Behavior("gcc", "process", "Starts gcc", "New executable")
        baseline = [run("baseline", i, command) for i in range(10)]
        candidate = [run("candidate", i, command, *((secret,) if i < 6 else ())) for i in range(10)]
        findings = new_findings(baseline, candidate)
        self.assertEqual(len(findings), 1)
        self.assertFalse(findings[0].clear)

        candidate = [run("candidate", i, secret) for i in range(10)]
        ablated = [run("ablated", i) for i in range(10)]
        self.assertTrue(confirmed(candidate, ablated, {"decoy"}))
        failed = [run("ablated", i, complete=i < 7) for i in range(10)]
        self.assertFalse(confirmed(candidate, failed, {"decoy"}))


class TraceTest(unittest.TestCase):
    def test_successful_opens_and_fixed_address_connections(self):
        trace = "\n".join((
            '15 openat(AT_FDCWD, "/work/home/.ssh/id_ed25519", O_RDONLY) = -1 ENOENT (No such file or directory)',
            '15 openat(AT_FDCWD, "/work/home/.npmrc", O_PATH) = 3</work/home/.npmrc>',
            '15 openat(AT_FDCWD, "/work/home/.aws/credentials", O_RDONLY <unfinished ...>',
            '16 openat(AT_FDCWD</work/source>, "setup.py", O_RDONLY) = 3</work/source/setup.py>',
            '15 <... openat resumed>) = 4</work/home/.aws/credentials>',
            '15 connect(3, {sa_family=AF_INET, sin_port=htons(80), sin_addr=inet_addr("192.0.2.1")}, 16) = -1 ENETUNREACH (Network is unreachable)',
        ))
        recorded = observe("candidate-1", "candidate", {"completed": True, "trace": trace})
        self.assertEqual(recorded.opened, {"setup.py"})
        self.assertEqual({item.label for item in recorded.behaviors.values()}, {
            "Reads ~/.aws/credentials", "Reads its own package files", "Attempts to connect to 192.0.2.1",
        })


class SourcesTest(unittest.TestCase):
    @staticmethod
    def archive(name, kind=tarfile.REGTYPE):
        archive = BytesIO()
        with tarfile.open(fileobj=archive, mode="w:gz") as tar:
            item = tarfile.TarInfo(name)
            item.type = kind
            if kind == tarfile.REGTYPE:
                item.size = 4
                tar.addfile(item, BytesIO(b"data"))
            else:
                item.linkname = "../untrusted"
                tar.addfile(item)
        return archive.getvalue()

    def test_archive_paths(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            extract_source(self.archive("release/setup.py"), folder, Event())
            self.assertEqual((folder / "setup.py").read_bytes(), b"data")
            for name, kind in (
                ("release/../file", tarfile.REGTYPE), ("release/NUL.txt", tarfile.REGTYPE),
                ("release/file:stream", tarfile.REGTYPE), ("release/link", tarfile.SYMTYPE),
                ("release/link", tarfile.LNKTYPE),
            ):
                with self.subTest(name=name, kind=kind), self.assertRaises(UserError):
                    extract_source(self.archive(name, kind), folder, Event())

    def test_demo_attribution_changes_only_the_hook(self):
        with TemporaryDirectory() as directory:
            old, new = Path(directory) / "old", Path(directory) / "new"
            old.mkdir()
            new.mkdir()
            demo_source("1.4.2", old)
            demo_source("1.4.3", new)
            diff = list(changes(old, new, {"setup.py"}, ("1.4.2", "1.4.3")))
            self.assertEqual(len(diff), 1)
            diff[0].apply(new)
            self.assertEqual(
                (new / "setup.py").read_text(),
                (old / "setup.py").read_text().replace('version="1.4.2"', 'version="1.4.3"'),
            )

    def test_pins_an_annotated_release_tag(self):
        catalog = Catalog()
        public = {"private": False, "visibility": "public"}
        releases = [
            {"tag_name": "v1.1", "published_at": "2026-11-01T00:00:00Z"},
            {"tag_name": "v1.2", "published_at": "2026-12-01T00:00:00Z"},
        ]
        annotated = {"object": {"type": "tag", "sha": "a" * 40}}
        peeled = {"object": {"type": "commit", "sha": "b" * 40}}
        tags = [{"name": "v1.1", "commit": {"sha": "c" * 40}}]
        with patch.object(catalog, "_api", side_effect=[public, releases, tags, annotated, peeled]) as api:
            candidate, baseline = catalog.versions("owner/repo")
            self.assertEqual((candidate.id, baseline.id), ("1.2", "1.1"))
            self.assertEqual(baseline.sha, "c" * 40)
            pinned = catalog.pin("owner/repo", candidate, Event())
            self.assertEqual(pinned.sha, "b" * 40)
            self.assertEqual(api.call_args_list[0].args[1], "")
            self.assertEqual(api.call_args_list[3].args[1], "/git/ref/tags/v1.2")

    def test_refuses_nonpublic_repos_before_listing_versions(self):
        catalog = Catalog(token="test-token")
        for info in ({"private": True, "visibility": "private"}, {"private": False, "visibility": "internal"}):
            with self.subTest(info=info), patch.object(catalog, "_api", return_value=info) as api:
                with self.assertRaises(UserError) as error:
                    catalog.versions("owner/repo")
                self.assertEqual(error.exception.status, 404)
                api.assert_called_once()
                self.assertEqual(api.call_args.args[1], "")

    def test_rechecks_visibility_for_selected_versions_before_preparing_docker(self):
        catalog = Catalog()
        runner = Mock()
        selected = (
            Version("1.1", "v1.1", "2026-11-01T00:00:00Z"),
            Version("1.2", "v1.2", "2026-12-01T00:00:00Z"),
        )
        request = InvestigationRequest("owner/repo", "1.1", "1.2", 10)
        with TemporaryDirectory() as directory:
            investigator = Investigator(catalog, runner, Path(directory))
            with patch.object(catalog, "_api", return_value={"private": True, "visibility": "private"}):
                with self.assertRaises(UserError) as error:
                    investigator.investigate("test-id", request, lambda _: None, Event(), selected)
            self.assertEqual(error.exception.status, 404)
            runner.prepare.assert_not_called()


class BlockingRunner:
    def __init__(self):
        self.entered = Event()

    def cleanup_leftovers(self):
        pass


class BlockingInvestigator:
    def __init__(self):
        self.catalog = Catalog()
        self.runner = BlockingRunner()

    def investigate(self, _id, _request, _progress, cancel, _selection):
        self.runner.entered.set()
        cancel.wait(10)


class JobsTest(unittest.TestCase):
    def test_queue_cancel_and_restart(self):
        request = InvestigationRequest("public-owner/python-package", "1.4.2", "1.4.3", 10)
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            engine = BlockingInvestigator()
            jobs = Jobs(folder, engine)
            try:
                job = jobs.start(request)
                self.assertEqual(job["status"], "queued")
                self.assertTrue(engine.runner.entered.wait(2))
                queued = jobs.start(request)
                self.assertEqual(jobs.cancel(queued["id"])["status"], "cancelled")
                self.assertEqual(jobs.cancel(job["id"])["status"], "cancelled")
                interrupted = jobs.start(request)
            finally:
                jobs.close()
            resumed = Jobs(folder, BlockingInvestigator())
            try:
                self.assertEqual(resumed.get(interrupted["id"])["error"], RESTARTED)
                self.assertEqual(resumed.get(queued["id"])["status"], "cancelled")
            finally:
                resumed.close()


if __name__ == "__main__":
    unittest.main()
