from copy import deepcopy
from collections import Counter
from contextlib import AbstractContextManager, ExitStack
from dataclasses import asdict, replace
import logging
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Event
from typing import Callable

from .ai import Reading, Reviewer
from .attribution import changes
from .comparison import confirmed, finished, make_verdict, new_findings, preserved_install
from .core import DEMO, InvestigationRequest, UserError, check_cancelled, initial_progress
from .intelligence import Collector
from .learning.dataset import record
from .learning.ranker import Ranking, load
from .observations import Run
from .projects import select_projects
from .report import build_report, validate_report, write_json
from .runner import DockerRunner
from .sources import Catalog, Version


log = logging.getLogger(__name__)


def require_finished(version: str, runs: list[Run]) -> None:
    if finished(runs):
        return
    failures = {run.failure for run in runs}
    if failures == {"dependencies"}:
        raise UserError(f"{version} needs dependencies in the offline cache to complete its build or install.")
    if failures == {"tracing"}:
        raise UserError(f"Sleeper couldn't capture a complete trace for any run of {version}. Check the runner image.")
    raise UserError(f"{version} could not complete its build or install in any run.")


class Investigator:
    def __init__(
        self, catalog: Catalog, runner: DockerRunner | None, evidence_dir: Path, reviewer: Reviewer | None = None,
        learning_dir: Path | None = None, *,
        runner_factory: Callable[[Event], AbstractContextManager[DockerRunner]] | None = None,
    ):
        self.catalog = catalog
        self.runner = runner
        self.runner_factory = runner_factory
        self.evidence_dir = evidence_dir
        self.reviewer = reviewer or Reviewer()
        self.learning_dir = learning_dir

    def investigate(
        self, job_id: str, request: InvestigationRequest, on_progress: Callable[[dict], None], cancel: Event,
        selection: tuple[Version, Version] | None = None,
    ) -> dict:
        check_cancelled(cancel)
        if selection is None:
            selection = self.catalog.select(request, self.catalog.versions(request.repository, cancel))
        else:
            self.catalog.require_public(request.repository, cancel)
        check_cancelled(cancel)
        releases = tuple(self.catalog.pin(request.repository, version, cancel) for version in selection)
        old, new = releases
        demo = request.repository.lower() == DEMO
        progress = initial_progress(request.runs)
        bundle = self.evidence_dir / job_id
        bundle.mkdir(parents=True)
        metadata = bundle / "metadata"
        metadata.mkdir()
        all_runs: list[Run] = []
        baseline: list[Run] = []
        candidate: list[Run] = []

        def update(stage: str) -> None:
            check_cancelled(cancel)
            progress["stage"] = stage
            on_progress(deepcopy(progress))

        def run(variant, number, source, *, probe=None) -> Run:
            recording_id = f"{variant}-{number}" if probe is None else f"probe-{probe}-{number}"
            result = runner.run(
                job_id, recording_id, variant, source, bundle, image_id, cancel, demo,
                project=projects[0 if variant == "baseline" else 1],
                log_group="probes" if probe is not None else None,
            )
            if probe is None:
                all_runs.append(result)
                progress["runs"][variant]["done"] += 1
                update(progress["stage"])
            return result

        with TemporaryDirectory(prefix="source-", dir=bundle) as temp, ExitStack() as session:
            workspace = Path(temp)
            old_source, new_source = workspace / "baseline", workspace / "candidate"
            for variant, version, source in (("baseline", old, old_source), ("candidate", new, new_source)):
                self.catalog.source(request.repository, version, source, cancel)
                write_json(metadata / f"{variant}.json", asdict(version))
            projects = select_projects(old_source, new_source)
            runner = session.enter_context(self.runner_factory(cancel)) if self.runner_factory else self.runner
            if runner is None:
                raise UserError("No investigation runner is configured.", 503)
            image_id = runner.prepare()
            write_json(metadata / "project.json", {
                "baseline": asdict(projects[0]), "candidate": asdict(projects[1]), "runnerImage": image_id,
            })

            update("run_old")
            for number in range(1, request.runs + 1):
                baseline.append(run("baseline", number, old_source))
                if number == request.runs:
                    require_finished(old.id, baseline)
                    update("run_new")
                candidate.append(run("candidate", number, new_source))
            update("compare")
            require_finished(new.id, candidate)
            findings = new_findings(baseline, candidate)
            verdict = make_verdict(baseline, candidate, (old.id, new.id), findings)
            hot = {item.behavior.id for item in findings}
            rules = {item.behavior.rule for item in findings}
            # The verdict is set. The models only decide which lines are tested first.
            attribution, probes, reading, ranking = self.attribute(
                old_source, new_source, (old.id, new.id), candidate, hot, run, update, progress, metadata, cancel,
                projects[1].path, lambda blocks: self.reviewer.read(blocks, [item.behavior for item in findings], cancel),
                lambda blocks: self.rank(blocks, rules),
                # The demo's answer is known, so it would teach the model nothing.
                lambda blocks, cause: None if demo else self.learn(blocks, rules, cause),
            )
            session.close()
            update("report")
            commit = self.catalog.commit(request.repository, new, cancel) if attribution["status"] == "isolated" else None
            for index, runs in enumerate((baseline, candidate)):
                names = Counter(item.package for item in finished(runs) if item.package)
                if names and not projects[index].name:
                    if index == 0:
                        projects = (replace(projects[0], name=names.most_common(1)[0][0]), projects[1])
                    else:
                        projects = (projects[0], replace(projects[1], name=names.most_common(1)[0][0]))
            intelligence = Collector(self.catalog, request.repository, bundle, cancel).collect(
                (old_source, new_source), projects, (old, new),
                attribution["file"] if attribution["status"] == "isolated" else projects[1].path,
            )
        check_cancelled(cancel)
        report = build_report(
            request, releases, all_runs, verdict, hot, attribution, probes, commit, bundle,
            project=projects[1], intelligence=intelligence, reading=reading, ranking=ranking,
        )
        validate_report(report, request, bundle)
        write_json(bundle / "report.json", report)
        return report

    def rank(self, blocks: list, rules: set[str]) -> Ranking | None:
        try:
            # Read for each check, so a retrained model is used without a restart.
            ranker = load(self.learning_dir)
            return ranker.rank(blocks, rules) if ranker else None
        except Exception:
            log.exception("The ranking model failed, so blocks keep their file order")
            return None

    def learn(self, blocks: list, rules: set[str], cause: int) -> None:
        if self.learning_dir is None:
            return
        try:
            record(self.learning_dir, blocks, rules, cause)
        except Exception:
            log.exception("Couldn't save this result for training")

    @staticmethod
    def attribute(
        old_source, new_source, versions, candidate, hot, run, update, progress, metadata, cancel, manifest, read,
        rank, learn,
    ):
        if not hot:
            return {
                "status": "not_run", "patch": [],
                "summary": "No new high- or medium-weight behavior appeared in the finished runs.",
            }, 0, None, None

        update("attribute")
        opened = {file for attempt in finished(candidate) for file in attempt.opened}
        tried = []
        attribution = {
            "status": "inconclusive", "patch": [],
            "summary": "No eligible changed block was found in the install files or files read by the candidate.",
        }
        blocks = list(changes(old_source, new_source, opened, versions, manifest))
        reading: Reading = read(blocks)
        ranking: Ranking | None = rank(blocks)
        check_cancelled(cancel)
        found = None
        for number, change in reading.arrange(blocks, ranking.order if ranking else None):
            check_cancelled(cancel)
            with TemporaryDirectory(prefix="trial-", dir=new_source.parent) as temp:
                ablated_source = Path(temp) / "ablated"
                shutil.copytree(new_source, ablated_source)
                change.apply(ablated_source)
                trials = [run("ablated", repeat, ablated_source, probe=number) for repeat in range(1, 4)]
                promising = preserved_install(candidate, trials, hot)
                tried.append({
                    "file": change.file, "startLine": change.start, "endLine": change.end,
                    "finished": len(finished(trials)), "qualifiedForConfirmation": promising,
                })
                if not promising:
                    continue
                progress["runs"]["ablated"]["total"] = len(candidate)
                update("attribute")
                confirmation = [run("ablated", repeat, ablated_source) for repeat in range(1, len(candidate) + 1)]
                isolated = confirmed(candidate, confirmation, hot)
                found = number if isolated else None
                completed = len(finished(confirmation))
                attribution = {
                    **change.location(), "status": "isolated" if isolated else "inconclusive", "evidenceId": "runs-ablated",
                    "summary": (
                        f"Reverting this block removed all new high- and medium-weight behaviors in "
                        f"{completed} finished runs. The build or install still finished with its routine behaviors."
                        if isolated else f"The block qualified in the trials, but {completed} finished confirmation "
                        "runs did not establish that it caused every new behavior while preserving the build or install."
                    ),
                }
                break
        if tried:
            write_json(metadata / "attribution.json", {"log": "runs/probes.jsonl", "blocks": tried})
            if "evidenceId" not in attribution:
                attribution.update({
                    "evidenceId": "attribution-probes",
                    "summary": f"Tested {len(tried)} changed blocks. No trial removed every new high- and "
                    "medium-weight behavior while preserving the install.",
                })
        if reading.status == "used":
            write_json(metadata / "ai.json", {
                "model": reading.model, "explanation": reading.explanation,
                "suspects": [
                    {"file": blocks[number - 1].file, "startLine": blocks[number - 1].start,
                     "endLine": blocks[number - 1].end, "reason": reading.reasons[number],
                     "confirmedByRuns": number == found}
                    for number in reading.order
                ],
                "changedBlocks": len(blocks),
            })
        if ranking:
            write_json(metadata / "ranking.json", {
                "trainedOn": ranking.trained_on,
                "ranking": [
                    {"file": blocks[number - 1].file, "startLine": blocks[number - 1].start,
                     "endLine": blocks[number - 1].end, "words": ranking.clues.get(number, []),
                     "confirmedByRuns": number == found}
                    for number in ranking.order
                ],
            })
        if found is not None:
            learn(blocks, found)
        return attribution, len(tried), reading, ranking
