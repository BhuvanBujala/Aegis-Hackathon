from collections import Counter
from datetime import datetime
import json
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import quote

from .comparison import finished
from .core import InvestigationRequest, UserError, VARIANTS, utc_stamp
from .observations import Run
from .projects import Project
from .sources import Commit, Version

if TYPE_CHECKING:
    from .ai import Reading
    from .intelligence import Intelligence
    from .learning.ranker import Ranking


def write_json(path: Path, value: dict) -> None:
    pending = path.with_suffix(".json.tmp")
    with pending.open("w", encoding="utf-8") as output:
        json.dump(value, output, indent=2, ensure_ascii=True)
        output.write("\n")
    pending.replace(path)


def short(label: str) -> str:
    return label if len(label) < 24 else label[:22] + "…"


def version_context(repository: str, version: Version, variant: str) -> tuple[dict, dict, dict]:
    if version.origin == "demo":
        title = f"{version.id} is released in the bundled demo"
        detail = "Version supplied with the local Colorkit simulation."
    elif version.origin == "tag":
        title = f"Commit tagged {version.tag}"
        detail = "Dated by the commit because the tag has no published release date."
    else:
        title = f"{version.id} is released"
        detail = "Public GitHub release."
    evidence_id = f"release-{variant}"
    evidence = {
        "id": evidence_id, "title": title, "detail": detail, "source": f"metadata/{variant}.json",
    }
    if version.sha:
        evidence["url"] = (
            f"https://github.com/{repository}/releases/tag/{quote(version.tag, safe='')}"
            if version.origin == "release" else f"https://github.com/{repository}/tree/{version.sha}"
        )
    timeline = {"at": version.released_at, "title": title, "detail": detail, "evidenceId": evidence_id}
    node = {"id": f"version-{variant}", "type": "version", "label": version.id, "evidenceId": evidence_id}
    return evidence, timeline, node


def remediation(verdict: str, baseline: str) -> list[dict]:
    if verdict == "BLOCK":
        return [{"action": f"Hold the update and keep using {baseline} while you investigate.",
                 "why": "A new high-weight behavior met the comparison threshold."}]
    if verdict == "REVIEW":
        return [{"action": "Review the new behavior and its evidence before updating.",
                 "why": "The candidate showed a behavior that triggered a review rule."}]
    if verdict == "INCONCLUSIVE":
        return [{"action": "Repeat the investigation before relying on this result.",
                 "why": "The completed runs did not establish a clear result."}]
    return []


def ai_section(reading: "Reading | None", attribution: dict, bundle: Path) -> tuple[list[dict], dict | None, list[str]]:
    """Describe the model's guess and what the runs said about it."""
    if reading is None:
        return [], None, []
    if reading.status == "off":
        return [], None, ["No language model was asked about the changed blocks."]
    if reading.status == "unavailable":
        return [], None, [f"{reading.detail} Changed blocks were tested without its guess."]
    record = json.loads((bundle / "metadata" / "ai.json").read_text(encoding="utf-8"))
    count = record["changedBlocks"]
    blocks = f"{count} changed block{'' if count == 1 else 's'}"
    evidence = {"id": "ai-suspects", "title": "AI guess before the line tests", "source": "metadata/ai.json"}
    limits = [
        "An AI model suggested which changed lines to test first. The verdict comes from fixed rules applied to the "
        "recorded runs, and was set before the model was asked.",
    ]
    if not record["suspects"]:
        evidence["detail"] = f"The model read {blocks} and named no suspect."
        return [evidence], None, limits
    first = record["suspects"][0]
    where = f"{first['file']} from line {first['startLine']} to {first['endLine']}"
    if first["confirmedByRuns"]:
        outcome = "Sleeper then took those lines out, and the runs confirmed the guess."
    elif attribution["status"] == "isolated":
        outcome = "Sleeper tested the guess, and the runs pointed to different lines."
    else:
        outcome = "Sleeper tested the guess, and the runs did not confirm it."
    evidence["detail"] = f"The model read {blocks} and suspected {where}. {outcome}"
    narrative = None
    if reading.explanation:
        cited = ["ai-suspects", "runs-candidate"] + (["runs-ablated"] if attribution["status"] == "isolated" else [])
        narrative = {"text": f"{reading.explanation} {outcome}", "model": reading.model, "evidenceIds": cited}
    return [evidence], narrative, limits


def ranking_section(ranking: "Ranking | None", probes: int, bundle: Path) -> tuple[list[dict], list[str]]:
    """Describe how Sleeper's own model ordered the blocks and what the runs said about it."""
    if ranking is None:
        return [], ["Sleeper's ranking model did not rank these blocks."] if probes > 1 else []
    record = json.loads((bundle / "metadata" / "ranking.json").read_text(encoding="utf-8"))["ranking"]
    first = record[0]
    detail = (
        f"Sleeper's own trained model ranked {len(record)} changed blocks and put {first['file']} from line "
        f"{first['startLine']} to {first['endLine']} first."
    )
    if first["words"]:
        detail += f" Words that raised it: {', '.join(first['words'])}."
    place = next((number for number, item in enumerate(record, 1) if item["confirmedByRuns"]), None)
    if place == 1:
        detail += " The runs confirmed that block."
    elif place:
        detail += f" The runs confirmed the block it had ranked {place} of {len(record)}."
    else:
        detail += " The runs did not confirm a single block."
    return [{"id": "ml-ranking", "title": "Trained model's ranking", "detail": detail, "source": "metadata/ranking.json"}], [
        "Sleeper's ranking model learned mostly from updates constructed for training. It only affects the order in "
        "which changed blocks are tested, and has no part in the verdict.",
    ]


def build_report(
    request: InvestigationRequest, versions: tuple[Version, Version], runs: list[Run],
    verdict: dict, hot: set[str], attribution: dict, probes: int, commit: Commit | None, bundle: Path,
    *, project: Project, intelligence: "Intelligence", reading: "Reading | None" = None,
    ranking: "Ranking | None" = None,
) -> dict:
    old, new = versions
    metadata = bundle / "metadata"
    evidence = [{
        "id": "runner-profile", "title": f"{project.profile.ecosystem} environment",
        "detail": f"Ran {project.profile.build} from {project.path} in network-isolated containers.",
        "source": "metadata/project.json",
    }]
    ai_evidence, narrative, ai_limits = ai_section(reading, attribution, bundle)
    ml_evidence, ml_limits = ranking_section(ranking, probes, bundle)
    timeline = list(intelligence.timeline)
    accounts = []
    commits = []
    files = []
    version_nodes = []
    behavior_nodes = []
    hosts = {}
    edges = []

    def edge(start, end, label, evidence_id):
        edges.append({"from": start, "to": end, "label": label, "evidenceId": evidence_id})

    for variant in VARIANTS:
        selected = [run for run in runs if run.variant == variant]
        if selected:
            evidence.append({
                "id": f"runs-{variant}", "title": f"{len(selected)} {variant} runs",
                "detail": f"{len(finished(selected))} finished. The evidence includes observations and trace file names.",
                "source": f"runs/{variant}.jsonl",
            })
    if probes:
        evidence.append({
            "id": "attribution-probes", "title": "Attribution trials", "detail": f"Tested {probes} changed blocks.",
            "source": "metadata/attribution.json",
        })

    for variant, version in (("baseline", old), ("candidate", new)):
        release, entry, node = version_context(request.repository, version, variant)
        if variant == "candidate" and hot:
            entry["firstSuspicious"] = True
            node["suspicious"] = True
        evidence.append(release)
        timeline.append(entry)
        version_nodes.append(node)

    if attribution["status"] == "isolated":
        path = attribution["file"]
        files.append({
            "id": "file-change", "type": "file", "label": short(path), "suspicious": True,
            "evidenceId": "runs-ablated",
        })
        edge("file-change", "version-candidate", "shipped in", "release-candidate")
        if commit is not None and path in commit.files:
            detail = f"Changed {path} in the candidate's source commit."
            write_json(metadata / "commit.json", {"sha": commit.sha, "at": commit.at, "account": commit.account, "file": path})
            evidence.append({
                "id": "commit-candidate", "title": f"Commit {commit.sha[:8]}", "detail": detail,
                "source": "metadata/commit.json",
                "url": f"https://github.com/{request.repository}/commit/{commit.sha}",
            })
            timeline.append({
                "at": commit.at, "title": f"Commit {commit.sha[:8]}", "detail": detail, "evidenceId": "commit-candidate",
            })
            commits.append({
                "id": "commit-tip", "type": "commit", "label": commit.sha[:8], "suspicious": True,
                "evidenceId": "commit-candidate",
            })
            edge("commit-tip", "file-change", "changed", "commit-candidate")
            if commit.account:
                accounts.append({
                    "id": "account-tip", "type": "account", "label": short(commit.account), "evidenceId": "commit-candidate",
                })
                edge("account-tip", "commit-tip", "wrote", "commit-candidate")

    behavior_records = {}
    observed_in = {}
    sources = {}
    priority = {"baseline": 0, "candidate": 1, "ablated": 2}
    for run in sorted(runs, key=lambda item: (not item.completed, priority[item.variant])):
        for key, behavior in run.behaviors.items():
            behavior_records[key] = behavior
            sources.setdefault(key, f"runs-{run.variant}")
            if run.completed:
                observed_in.setdefault(key, set()).add(run.variant)
    ordered = sorted(behavior_records.values(), key=lambda item: (
        item.id not in hot, item.weight == "routine", item.label, item.id,
    ))
    behaviors = [
        {"id": item.id, "kind": item.kind, "label": item.label, "detail": item.detail, "evidenceId": sources[item.id]}
        for item in ordered
    ]
    for behavior in ordered[:14]:
        key = behavior.id
        node_id = f"behavior-{key}"
        hot_node = key in hot
        behavior_nodes.append({
            "id": node_id, "type": "behavior", "label": short(behavior.label),
            "evidenceId": sources[key], "behaviorId": key, "suspicious": hot_node,
        })
        for variant in ("baseline", "candidate"):
            if variant in observed_in.get(key, set()):
                edge(f"version-{variant}", node_id, "showed", f"runs-{variant}")
        if behavior.host and (behavior.host in hosts or len(hosts) < 6):
            host = hosts.setdefault(behavior.host, {
                "id": f"host-{len(hosts) + 1}", "type": "host", "label": short(behavior.host),
                "evidenceId": sources[key], "suspicious": False,
            })
            host["suspicious"] |= hot_node
            edge(node_id, host["id"], "asked for", sources[key])

    names = Counter(run.package for run in runs if run.variant == "candidate" and run.completed and run.package)
    return {
        "schemaVersion": "0.1", "provenance": "recorded", "generatedAt": utc_stamp(),
        "subject": {
            "name": names.most_common(1)[0][0] if names else (project.name or request.repository.split("/")[1]),
            "ecosystem": project.profile.ecosystem, "baseline": old.id, "candidate": new.id,
        },
        "verdict": verdict,
        "behaviors": behaviors,
        "runs": [run.public() for run in runs],
        "attribution": attribution,
        "evidence": evidence + ml_evidence + ai_evidence + intelligence.evidence,
        "timeline": sorted(timeline, key=lambda item: datetime.fromisoformat(item["at"].replace("Z", "+00:00"))),
        "graph": {"nodes": accounts + commits + files + version_nodes + behavior_nodes + list(hosts.values()), "edges": edges},
        "contributorSignals": intelligence.contributors,
        "narrative": narrative,
        "remediation": remediation(verdict["status"], old.id),
        "limits": [
            f"The runner exercised {project.profile.build}. Starting the application and running its tests were outside this comparison.",
            "Builds and installs were time-limited and ran offline. Only finished runs count toward comparisons.",
            "Network evidence comes from a private loopback simulation and recorded connection attempts.",
            "A limited set of system calls was recorded. Behavior that depends on a later trigger or a real remote response can be missed.",
            "Attribution tests individual changed blocks in build descriptors and files read by the runner.",
            *ml_limits,
            *ai_limits,
            *intelligence.limits,
        ],
    }


def validate_report(report: dict, request: InvestigationRequest, bundle: Path) -> None:
    def require(condition: bool) -> None:
        if not condition:
            raise UserError("Sleeper couldn't assemble a consistent report from these runs.", 500)

    def ids(records: list[dict]) -> set[str]:
        values = {record["id"] for record in records}
        require(len(values) == len(records))
        return values

    def references(records: list[dict], available: set[str], key: str) -> None:
        require(all(record[key] in available for record in records))

    require(report["verdict"]["status"] in ("PASS", "REVIEW", "BLOCK", "INCONCLUSIVE"))
    require(bool(report["verdict"]["reasons"] and report["limits"]))
    require((report["subject"]["baseline"], report["subject"]["candidate"]) == (request.baseline, request.candidate))
    evidence = ids(report["evidence"])
    require(all((bundle / item["source"]).is_file() for item in report["evidence"]))
    behaviors = ids(report["behaviors"])
    references(report["behaviors"], evidence, "evidenceId")
    ids(report["runs"])
    numbers = Counter(run["variant"] for run in report["runs"])
    require(numbers["baseline"] == numbers["candidate"] == request.runs and numbers["ablated"] in (0, request.runs))
    for run in report["runs"]:
        require(run["variant"] in VARIANTS and type(run["completed"]) is bool and set(run["behaviorIds"]) <= behaviors)

    attribution = report["attribution"]
    if attribution["status"] == "isolated":
        require(bool(numbers["ablated"] and attribution["file"] and attribution["patch"]))
        require(1 <= attribution["startLine"] <= attribution["endLine"])
    references([attribution] if "evidenceId" in attribution else [], evidence, "evidenceId")
    references(report["timeline"], evidence, "evidenceId")
    references(report["contributorSignals"], evidence, "evidenceId")
    if report["narrative"] is not None:
        require(bool(report["narrative"]["text"]) and set(report["narrative"]["evidenceIds"]) <= evidence)
    graph = report["graph"]
    nodes = ids(graph["nodes"])
    references(graph["nodes"] + graph["edges"], evidence, "evidenceId")
    references([item for item in graph["nodes"] if item["type"] == "behavior"], behaviors, "behaviorId")
    references(graph["edges"], nodes, "from")
    references(graph["edges"], nodes, "to")
