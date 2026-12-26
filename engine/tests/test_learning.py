import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Event
from time import monotonic
import unittest
from unittest.mock import patch

from engine.core import DEMO, InvestigationRequest
from engine.investigate import Investigator
from engine.learning import exam
from engine.learning.dataset import assemble, folds, read_base, record, recorded
from engine.learning.features import words
from engine.learning.measure import measure
from engine.learning.ranker import BUILT_IN, Ranker, load
from engine.learning.snippets import generate
from engine.learning.train import by_keywords, places, retrain, summary
from engine.report import ranking_section
from engine.sources import Catalog
from engine.tests.test_ai import Client, FakeRunner, answer, block
from engine.ai import Reviewer


READS = block("setup.py", "import os", "with open(os.path.expanduser('~/.aws/credentials')) as handle:", "    text = handle.read()")
PLAIN = block("tool.py", "def area(width, height):", "    return width * height")
LABELS = block("labels.py", "names = ['one', 'two']", "count = len(names)")


class FeatureTest(unittest.TestCase):
    def test_comments_are_ignored_and_code_after_them_is_kept(self):
        self.assertIn("execsync", words("// subprocess\nexecSync('id')", "javascript"))
        self.assertNotIn("subprocess", words("// subprocess\nexecSync('id')", "javascript"))
        self.assertNotIn("socket", words("/* socket */ run()", "javascript"))
        self.assertNotIn("socket", words("value = 1  # socket.connect", "python"))

    def test_addresses_are_not_learned(self):
        found = words("get('https://files.example.org/a'); connect('192.0.2.7'); host = 'api.example.com'", "python")
        self.assertLessEqual({"<url>", "<ip>", "<host>"}, found)
        self.assertFalse({"example", "192.0.2.7", "files"} & found)

    def test_hostile_text_does_not_slow_it_down(self):
        started = monotonic()
        for unit in ("/*", " /*", "'a.", "A", " ", "a.b ", " //", " #", "1.", "_a"):
            for kind in ("python", "javascript"):
                words(unit * 20_000, kind)
        self.assertLess(monotonic() - started, 3)


class RankerTest(unittest.TestCase):
    def test_puts_the_likely_cause_first_and_keeps_every_block(self):
        readme = block("README.md", "Reads ~/.aws/credentials with open and subprocess")
        ranking = load().rank([readme, PLAIN, LABELS, READS], {"decoy-read"})
        self.assertEqual(ranking.order[0], 4)
        self.assertEqual(ranking.order[-1], 1)
        self.assertEqual(sorted(ranking.order), [1, 2, 3, 4])
        self.assertTrue(ranking.clues[4])

    def test_leaves_the_order_alone_when_it_was_not_trained_for_it(self):
        ranker = load()
        self.assertIsNone(ranker.rank([READS, block("build.rs", "fn main() {}")], {"decoy-read"}))
        self.assertIsNone(ranker.rank([READS, PLAIN], {"source-read"}))
        self.assertIsNone(ranker.rank([READS], {"decoy-read"}))

    def test_beats_the_keyword_rule_on_families_it_never_saw(self):
        base = read_base()
        code = {**base, "snippets": []}
        for item in measure(generate(5, 10, exam.PYTHON, {})):
            code["snippets"].append({
                "group": item["family"], "rules": item["rules"], "words": sorted(words(item["code"], "python")),
            })
        for item in base["snippets"]:
            if item["group"].startswith("javascript"):
                code["snippets"].append(item)
        groups = {item["group"] for item in code["snippets"] + code["packages"]}
        cases = [case for case in assemble(code, groups, 800, 5)]
        ranker = load()
        model = summary(places(cases, lambda case: ranker.order(case.blocks, case.heads)))
        self.assertGreater(model["firstGuessRight"], summary(places(cases, by_keywords))["firstGuessRight"])

    def test_a_broken_local_model_falls_back_to_the_built_in_one(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "ranker.json"
            for text in ("", "[]", '{"version": 99}', '{"version": 1, "about": {}, "weights": {"any": {"a": NaN}}}'):
                path.write_text(text)
                with self.subTest(text), self.assertLogs("engine.learning.ranker"):
                    self.assertEqual(load(Path(directory)).weights, Ranker.read(BUILT_IN).weights)

    def test_test_groups_are_kept_out_of_training(self):
        base = read_base()
        assigned = folds(base)
        self.assertEqual(set(assigned), {item["group"] for item in base["snippets"] + base["packages"]})
        self.assertFalse(set(exam.PYTHON) & {name.split(":")[1] for name in assigned if name.startswith("python")})


class MeasureTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Needs Node.js")
    def test_snippets_do_what_their_family_says(self):
        expected = {
            "read": "decoy-read", "connect": "connect", "dns": "dns", "startup": "startup-write",
            "process": "process", "write": "other-write",
        }
        for item in measure(generate(3, 3)):
            kind = item["family"].split(":")[1].split("-")[0]
            with self.subTest(item["family"]):
                self.assertEqual(expected.get(kind) in item["rules"], kind != "plain")
                self.assertTrue(kind != "plain" or not item["rules"])


class LearningTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)

    def test_saves_words_and_not_code_and_counts_a_result_once(self):
        for _ in range(2):
            self.assertTrue(record(self.folder, [PLAIN, READS], {"decoy-read"}, 2))
        saved = (self.folder / "confirmed.jsonl").read_text()
        self.assertNotIn("open(os.path", saved)
        with (self.folder / "confirmed.jsonl").open("a") as output:
            output.write('not json\n{"version": 1}\n[]\n')
        cases = recorded(self.folder)
        self.assertEqual([(case.cause, case.heads) for case in cases], [(1, ("read",))])

    def test_skips_results_it_cannot_learn_from(self):
        self.assertFalse(record(self.folder, [READS], {"decoy-read"}, 1))
        self.assertFalse(record(self.folder, [READS, block("build.rs", "x")], {"decoy-read"}, 1))
        self.assertFalse(record(self.folder, [READS, PLAIN, block("README.md", "x")], {"decoy-read"}, 3))
        self.assertEqual(recorded(self.folder), [])

    def test_learns_a_new_habit_from_confirmed_checks(self):
        # A helper with an invented name. The built-in model has no reason to suspect it.
        for number in range(30):
            cause = block("setup.py", f"part_{number} = vaultreader.grabsecret(profile_{number})")
            other = block("tool.py", "import os", f"folder = os.path.join('build', 'part_{number}')")
            record(self.folder, [other, cause], {"decoy-read"}, 2)
        kept, result = retrain(self.folder, runs=2)
        self.assertTrue(kept, result)
        self.assertGreater(result["newChecksRightAfter"], result["newChecksRightBefore"])
        fresh = [
            block("tool.py", "import os", "folder = os.path.join('build', 'more')"),
            block("setup.py", "value = vaultreader.grabsecret(account)"),
        ]
        self.assertEqual(Ranker.read(BUILT_IN).rank(fresh, {"decoy-read"}).order[0], 1)
        self.assertEqual(load(self.folder).rank(fresh, {"decoy-read"}).order[0], 2)

    def test_keeps_the_current_model_when_the_new_one_is_worse(self):
        # Results that say the plain block is always the cause, as a hostile package might try to arrange.
        base = read_base()
        with (self.folder / "confirmed.jsonl").open("w") as output:
            for number, case in enumerate(assemble(base, set(folds(base)), 300, 77)):
                wrong = (case.cause + 1) % len(case.blocks)
                output.write(json.dumps({
                    "version": 1, "heads": case.heads, "cause": wrong, "blocks": [sorted(item) for item in case.blocks],
                }) + "\n")
        kept, result = retrain(self.folder, runs=2)
        self.assertFalse(kept, result)
        self.assertFalse((self.folder / "ranker.json").exists())

    def test_needs_results_before_it_retrains(self):
        self.assertFalse(retrain(self.folder)[0])


class InvestigationTest(unittest.TestCase):
    def investigate(self, client=None, baseline="1.4.1", candidate="1.4.3"):
        runner = FakeRunner()
        with TemporaryDirectory() as directory:
            root = Path(directory)
            report = Investigator(
                Catalog(), runner, root / "evidence", Reviewer(client), root / "learning",
            ).investigate("test", InvestigationRequest(DEMO, baseline, candidate, 10), lambda _: None, Event())
            path = root / "evidence" / "test" / "metadata" / "ranking.json"
            return report, runner, json.loads(path.read_text()) if path.exists() else None, recorded(root / "learning")

    @staticmethod
    def probed(runner):
        return list(dict.fromkeys(name[:7] for name, _ in runner.recordings if name.startswith("probe-")))

    def test_report_says_what_the_model_ranked_and_what_the_runs_found(self):
        report, runner, saved, _ = self.investigate()
        self.assertEqual(self.probed(runner), ["probe-1"])
        self.assertTrue(saved["ranking"][0]["confirmedByRuns"])
        evidence = next(item for item in report["evidence"] if item["id"] == "ml-ranking")
        self.assertIn("The runs confirmed that block.", evidence["detail"])
        self.assertTrue(any("has no part in the verdict" in item for item in report["limits"]))

    def test_model_sets_the_order_and_llm_suggestions_can_go_first(self):
        with patch.object(Ranker, "order", lambda _self, blocks, _seen: list(reversed(range(len(blocks))))):
            report, runner, _, _ = self.investigate()
            self.assertEqual(self.probed(runner), ["probe-2", "probe-1"])
            self.assertIn("ranked 2 of 2", json.dumps(report["evidence"]))
            _, runner, _, _ = self.investigate(Client(answer(1)))
            self.assertEqual(self.probed(runner), ["probe-1"])

    def test_order_never_changes_the_verdict_or_the_cause(self):
        normal, *_ = self.investigate()
        with patch.object(Ranker, "order", lambda _self, blocks, _seen: list(reversed(range(len(blocks))))):
            reversed_, *_ = self.investigate()
        with patch("engine.investigate.load", side_effect=RuntimeError("broken")), self.assertLogs("engine.investigate"):
            broken, *_ = self.investigate()
        self.assertIn("did not rank", ranking_section(None, 2, Path())[1][0])
        self.assertNotIn("ml-ranking", [item["id"] for item in broken["evidence"]])
        for report in (reversed_, broken):
            self.assertEqual(report["verdict"], normal["verdict"])
            self.assertEqual(report["attribution"], normal["attribution"])

    def test_real_results_are_saved_for_training_and_the_demo_is_not(self):
        self.assertEqual(self.investigate()[3], [])
        with patch("engine.investigate.DEMO", "someone/else"):
            cases = self.investigate()[3]
        self.assertEqual([(len(case.blocks), case.cause) for case in cases], [(2, 0)])


if __name__ == "__main__":
    unittest.main()
