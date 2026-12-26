from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from time import monotonic
import unittest
from unittest.mock import Mock, patch

from engine.dependencies import collect, delta, workflow_delta
from engine.intelligence import Collector, ReleaseHistory, detect_drift
from engine.projects import select_projects
from engine.provenance import Artifact, inspect_artifact
from engine.sources import Version


class ReleaseHistoryTest(unittest.TestCase):
    def test_compares_tags_and_matching_registry_inventories(self):
        with TemporaryDirectory() as temp:
            file = Path(temp) / "history.sqlite3"
            tested = "a" * 40
            moved = "b" * 40
            before = {"PyPI": {"example.whl": "sha256:aaa"}, "GitHub": {"source.zip": "sha256:bbb"}}
            after = {"PyPI": {"example.whl": "sha256:ccc"}}
            self.assertIsNone(ReleaseHistory(file).observe("Org/Repo", "v1", tested, before, "2026-12-01T00:00:00Z"))
            previous = ReleaseHistory(file).observe("org/repo", "v1", moved, after, "2026-12-05T00:00:00Z")
            changes = detect_drift(previous, tested, moved, after)
            self.assertTrue(any("tag moved" in line for line in changes))
            self.assertTrue(any("example.whl" in line for line in changes))
            self.assertFalse(any("Removed assets" in line for line in changes))


class ProvenanceTest(unittest.TestCase):
    def test_verified_identity_is_bound_to_the_tested_commit_and_downloaded_bytes(self):
        github = Mock()
        github.artifact.return_value = b"published bytes"
        github.public_json.return_value = {"attestation_bundles": []}
        digest = sha256(github.artifact.return_value).hexdigest()
        version = Version("1", "v1", "2026-12-01T00:00:00Z", "a" * 40)
        artifact = Artifact(
            "PyPI", "example-1.tar.gz", "https://files.pythonhosted.org/example-1.tar.gz",
            "https://pypi.org/project/example/1/", f"sha256:{digest}", True,
            "https://pypi.org/integrity/example/1/example-1.tar.gz/provenance",
        )
        with patch("engine.provenance.verify_pypi", return_value={"status": "verified"}) as verify:
            info = inspect_artifact(github, artifact, "org/repo", version, monotonic() + 5, Event())
            self.assertEqual(info["integrity"], "matched")
            self.assertEqual(info["attestation"]["status"], "verified")
            self.assertEqual(verify.call_args.args[2:], (digest, "org/repo", version.sha))
            github.artifact.return_value = b"different bytes"
            changed = inspect_artifact(github, artifact, "org/repo", version, monotonic() + 5, Event())
            self.assertEqual(changed["integrity"], "mismatch")
            verify.assert_called_once()


class PublicEvidenceTest(unittest.TestCase):
    def test_reports_locked_dependency_changes_workflows_and_advisories(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            old, new, bundle = (root / name for name in ("old", "new", "report"))
            (bundle / "metadata").mkdir(parents=True)
            for path, version in ((old, "1.0.0"), (new, "2.0.0")):
                path.mkdir()
                (path / "package.json").write_text(
                    '{"name":"example","version":"1.0.0","dependencies":{"dependency":"^1.0.0"}}', encoding="utf-8",
                )
                (path / "package-lock.json").write_text(json.dumps({
                    "packages": {"node_modules/dependency": {"version": version}},
                }), encoding="utf-8")
            workflow = new / ".github/workflows/publish.yml"
            workflow.parent.mkdir(parents=True)
            workflow.write_text(
                "on: release\npermissions:\n  packages: write\njobs:\n  release:\n    steps:\n      - run: npm publish\n",
                encoding="utf-8",
            )
            projects = select_projects(old, new)
            old_deps, new_deps = collect(old, projects[0]), collect(new, projects[1])
            self.assertIn("dependency", delta(old_deps, new_deps)["changed"])
            self.assertTrue(workflow_delta(old, new)[0]["candidate"]["publishes"])
            catalog = Mock()
            catalog.github.public_json.return_value = {"results": [{}, {}, {"vulns": [{"id": "GHSA-example"}]}]}
            collector = Collector(catalog, "org/repo", bundle, Event())
            versions = (
                Version("1.0.0", "v1", "2026-12-01T00:00:00Z", "a" * 40),
                Version("1.0.1", "v1.0.1", "2026-12-03T00:00:00Z", "b" * 40),
            )
            collector.dependencies((old, new), projects, versions)
            dependency_evidence = next(item for item in collector.result.evidence if item["id"] == "osint-dependency-1")
            self.assertEqual(dependency_evidence["detail"], "The baseline lists 1.0.0. The candidate lists 2.0.0.")
            workflow_evidence = collector.result.evidence[-1]
            self.assertEqual(workflow_evidence["title"], "Publishing workflow added")
            self.assertIn("packages write", workflow_evidence["detail"])
            self.assertIn(versions[1].sha, workflow_evidence["url"])
            collector.advisories((old_deps, new_deps), projects, versions)
            queries = catalog.github.public_json.call_args.args[3]["queries"]
            self.assertEqual([query["version"] for query in queries], ["1.0.0", "1.0.0", "2.0.0"])
            self.assertEqual(collector.result.evidence[-1]["url"], "https://osv.dev/vulnerability/GHSA-example")
            result = json.loads((bundle / "metadata/osint-advisories.json").read_text())
            self.assertEqual([row["variants"] for row in result["queries"]], [["baseline", "candidate"], ["baseline"], ["candidate"]])
            self.assertEqual(result["matches"][0]["variants"], ["candidate"])

    def test_contributor_evidence_records_public_handles_and_review_links(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "metadata").mkdir()
            catalog = Mock()
            old = Version("1", "v1", "2026-12-01T00:00:00Z", "a" * 40)
            new = Version("2", "v2", "2026-12-10T00:00:00Z", "b" * 40)
            catalog.github.api.side_effect = [
                {"commits": [{"sha": new.sha, "author": {"login": "public-author"}, "commit": {
                    "author": {"email": "private@example.com"}, "committer": {"date": "2026-12-03T00:00:00Z"},
                }}]},
                [{"sha": new.sha}],
                [{"author": {"login": "earlier-contributor"}}],
                [{"number": 3}],
                {"merged_by": {"login": "public-merger"}, "merged_at": "2026-12-04T00:00:00Z"},
                [{"id": 17, "user": {"login": "public-reviewer"}, "state": "APPROVED", "submitted_at": "2026-12-03T12:00:00Z"}],
            ]
            collector = Collector(catalog, "org/repo", root, Event())
            collector.contributor_activity(old, new, {"author": {"login": "publisher[bot]"}}, [], "setup.py")
            self.assertIn("publisher[bot]", collector.result.contributors[0]["observed"])
            review = next(record for record in collector.result.evidence if record["id"] == "osint-review-17")
            self.assertEqual(review["url"], "https://github.com/org/repo/pull/3#pullrequestreview-17")
            output = "\n".join(file.read_text(encoding="utf-8") for file in (root / "metadata").iterdir())
            self.assertIn("public-merger", output)
            self.assertNotIn("private@example.com", output)
