from collections import Counter
from dataclasses import dataclass
from math import comb

from .observations import Behavior, Run


ALPHA = 0.01
MIN_COMPLETION = 0.8


def fisher_greater(seen: int, total: int, other_seen: int, other_total: int) -> float:
    """One-sided Fisher exact probability for seeing at least this many."""
    positives = seen + other_seen
    numerator = sum(
        comb(total, number) * comb(other_total, positives - number)
        for number in range(max(seen, positives - other_total), min(total, positives) + 1)
    )
    return numerator / comb(total + other_total, positives)


def finished(runs: list[Run]) -> list[Run]:
    return [run for run in runs if run.completed]


def observations(runs: list[Run]) -> dict[str, Behavior]:
    return {key: behavior for run in runs for key, behavior in run.behaviors.items()}


def counts(runs: list[Run]) -> Counter:
    return Counter(key for run in runs for key in run.behaviors)


def risky(runs: list[Run]) -> set[str]:
    return {key for key, behavior in observations(runs).items() if behavior.weight != "routine"}


@dataclass(frozen=True)
class Finding:
    behavior: Behavior
    seen: int
    adjusted_p: float

    @property
    def clear(self) -> bool:
        return self.adjusted_p < ALPHA


def new_findings(baseline: list[Run], candidate: list[Run]) -> list[Finding]:
    old = finished(baseline)
    new = finished(candidate)
    if not old or not new:
        return []
    old_counts, new_counts = counts(old), counts(new)
    comparisons = len(risky(old + new))
    findings = [
        Finding(behavior, new_counts[key], min(1, comparisons * fisher_greater(new_counts[key], len(new), 0, len(old))))
        for key, behavior in observations(new).items()
        if behavior.weight != "routine" and old_counts[key] == 0
    ]
    return sorted(findings, key=lambda item: (
        item.behavior.weight != "high", item.adjusted_p, item.behavior.label,
    ))


def make_verdict(baseline: list[Run], candidate: list[Run], versions: tuple[str, str], findings: list[Finding]) -> dict:
    old_count, new_count = len(finished(baseline)), len(finished(candidate))
    expected = len(candidate)
    high = [item for item in findings if item.behavior.weight == "high"]
    medium = [item for item in findings if item.behavior.weight == "medium"]
    low_completion = min(old_count, new_count) / expected < MIN_COMPLETION
    baseline_version, candidate_version = versions

    if any(item.clear for item in high):
        status = "BLOCK"
    elif high:
        status = "REVIEW"
    elif low_completion or any(not item.clear for item in medium):
        status = "INCONCLUSIVE"
    elif medium:
        status = "REVIEW"
    else:
        status = "PASS"

    reasons = [
        f"{item.behavior.label} appeared in {item.seen} of {new_count} finished "
        f"{candidate_version} installs and 0 of {old_count} finished {baseline_version} installs."
        for item in findings[:2]
    ]
    if low_completion:
        reasons.append(f"{old_count} of {expected} baseline installs and {new_count} of {expected} candidate installs finished.")
    if status == "PASS":
        headline = f"No verdict rule triggered in the recorded installs of {candidate_version}."
        reasons.append(
            f"No new high- or medium-weight behavior appeared in {new_count} finished candidate "
            f"installs compared with {old_count} finished baseline installs."
        )
    elif status == "INCONCLUSIVE":
        headline = f"The recorded installs of {candidate_version} could not establish a clear result."
    else:
        label = findings[0].behavior.label
        headline = f"Installing {candidate_version} {label[0].lower() + label[1:]}."
    return {"status": status, "headline": headline, "reasons": reasons}


def preserved_install(candidate: list[Run], ablated: list[Run], targets: set[str]) -> bool:
    new = finished(candidate)
    reduced = finished(ablated)
    if not reduced or len(reduced) / len(ablated) < MIN_COMPLETION:
        return False
    candidate_observations, ablated_observations = observations(new), observations(reduced)
    routine = {key for key, behavior in candidate_observations.items() if behavior.weight == "routine"}
    packages = {run.package.lower() for run in new if run.package}
    if not routine.issubset(ablated_observations) or not targets.isdisjoint(ablated_observations):
        return False
    return not packages or all(run.package and run.package.lower() in packages for run in reduced)


def confirmed(candidate: list[Run], ablated: list[Run], targets: set[str]) -> bool:
    if not preserved_install(candidate, ablated, targets):
        return False
    new = finished(candidate)
    reduced = finished(ablated)
    compared = len(risky(new + reduced))
    new_counts = counts(new)
    return all(
        compared * fisher_greater(new_counts[key], len(new), 0, len(reduced)) < ALPHA
        for key in targets
    )
