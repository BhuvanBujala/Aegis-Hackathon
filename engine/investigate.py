from copy import deepcopy
from dataclasses import asdict
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Event
from typing import Callable

from .attribution import changes
from .comparison import confirmed, finished, make_verdict, new_findings, preserved_install
from .core import DEMO, InvestigationRequest, UserError, check_cancelled, initial_progress
from .observations import Run
from .report import build_report, validate_report, write_json
from .runner import DockerRunner
from .sources import Catalog, Version


def require_finished(version: str, runs: list[Run]) -> None:
    if finished(runs):
        return
    failures = {run.failure for run in runs}
    if failures == {"dependencies"}:
        raise UserError(f"{version} needs other packages to install, which this runner can't download.")
    if failures == {"tracing"}:
        raise UserError(f"Sleeper couldn't capture a complete trace for any install of {version}. Check the runner image.")
    raise UserError(f"{version} could not be installed in any run, so there was nothing to compare.")


class Investigator:
    def __init__(self, catalog: Catalog, runner: DockerRunner, evidence_dir: Path):
        self.catalog = catalog
        self.runner = runner
        self.evidence_dir = evidence_dir

    def investigate(
        self, job_id: str, request: InvestigationRequest, on_progress: Callable[[dict], None], cancel: Event,
        selection: tuple[Version, Version] | None = None,
    ) -> dict:
        check_cancelled(cancel)
        self.catalog.require_permission(request.repository)
        if selection is None:
            selection = self.catalog.select(request, self.catalog.versions(request.repository, cancel))
        image_id = self.runner.prepare()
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
            result = self.runner.run(
                job_id, recording_id, variant, source, bundle, image_id, cancel, demo,
                log_group="probes" if probe is not None else None,
            )
            if probe is None:
                all_runs.append(result)
                progress["runs"][variant]["done"] += 1
                update(progress["stage"])
            return result

        with TemporaryDirectory(prefix="source-", dir=bundle) as temp:
            workspace = Path(temp)
            old_source, new_source = workspace / "baseline", workspace / "candidate"
            for variant, version, source in (("baseline", old, old_source), ("candidate", new, new_source)):
                self.catalog.source(request.repository, version, source, cancel)
                write_json(metadata / f"{variant}.json", asdict(version))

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
            attribution, probes = self.attribute(
                old_source, new_source, (old.id, new.id), candidate, hot, run, update, progress, metadata, cancel,
            )
        update("report")
        commit = self.catalog.commit(request.repository, new, cancel) if attribution["status"] == "isolated" else None
        check_cancelled(cancel)
        report = build_report(request, releases, all_runs, verdict, hot, attribution, probes, commit, bundle)
        validate_report(report, request, bundle)
        write_json(bundle / "report.json", report)
        return report

    @staticmethod
    def attribute(old_source, new_source, versions, candidate, hot, run, update, progress, metadata, cancel):
        if not hot:
            return {
                "status": "not_run", "patch": [],
                "summary": "No new high- or medium-weight behavior appeared in the finished installs.",
            }, 0

        update("attribute")
        opened = {file for attempt in finished(candidate) for file in attempt.opened}
        tried = []
        attribution = {
            "status": "inconclusive", "patch": [],
            "summary": "No eligible changed block was found in the install files or files read by the candidate.",
        }
        for number, change in enumerate(changes(old_source, new_source, opened, versions), 1):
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
                completed = len(finished(confirmation))
                attribution = {
                    **change.location(), "status": "isolated" if isolated else "inconclusive", "evidenceId": "runs-ablated",
                    "summary": (
                        f"Reverting this block removed all new high- and medium-weight behaviors in "
                        f"{completed} finished installs. The package still installed with its routine behaviors."
                        if isolated else f"The block qualified in the trials, but {completed} finished confirmation "
                        "installs did not establish that it caused every new behavior while preserving the install."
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
        return attribution, len(tried)
