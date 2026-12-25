"""Collect public release evidence without changing the recorded verdict."""

from contextlib import closing
from dataclasses import dataclass, field
import json
import logging
from pathlib import Path
import re
import sqlite3
from threading import Event
from time import monotonic
from urllib.parse import quote

from .core import DEMO, UserError, check_cancelled, utc_stamp
from .dependencies import OSV_ECOSYSTEM, VERSION, Dependency, collect, delta, workflow_delta
from .projects import Project, object_field
from .provenance import FILE_NAME, HEX_SHA256, inspect_artifact, objects, registry_files, release_assets
from .report import write_json
from .sources import Catalog, SHA, Version, github_date


log = logging.getLogger(__name__)
LOGIN = re.compile(r"[A-Za-z0-9-]{1,39}(?:\[bot\])?")
ADVISORY_ID = re.compile(r"[A-Za-z0-9._-]{1,128}")


@dataclass
class Intelligence:
    evidence: list[dict] = field(default_factory=list)
    timeline: list[dict] = field(default_factory=list)
    contributors: list[dict] = field(default_factory=list)
    limits: list[str] = field(default_factory=list)


def actor(value) -> str | None:
    login = value.get("login") if isinstance(value, dict) else None
    return login if isinstance(login, str) and LOGIN.fullmatch(login) else None


def date(value) -> str | None:
    try:
        return github_date(value) if isinstance(value, str) else None
    except ValueError:
        return None


def sha(value) -> str | None:
    return value if isinstance(value, str) and SHA.fullmatch(value) else None


class ReleaseHistory:
    def __init__(self, path: Path):
        self.path = path

    def observe(self, repository: str, tag: str, commit: str, inventories: dict, at: str) -> dict | None:
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS release_history (
                    repository TEXT NOT NULL, tag TEXT NOT NULL, snapshot TEXT NOT NULL,
                    PRIMARY KEY (repository, tag)
                )
            """)
            db.execute("BEGIN IMMEDIATE")
            key = (repository.lower(), tag)
            row = db.execute("SELECT snapshot FROM release_history WHERE repository = ? AND tag = ?", key).fetchone()
            previous = json.loads(row[0]) if row else None
            if previous is None or previous["at"] <= at:
                asset_state = dict((previous or {}).get("inventories", {}))
                asset_state.update({source: {"at": at, "files": files} for source, files in inventories.items()})
                snapshot = {"at": at, "commit": commit, "inventories": asset_state}
                db.execute("INSERT OR REPLACE INTO release_history VALUES (?, ?, ?)", (*key, json.dumps(snapshot)))
            return previous if previous is not None and previous["at"] <= at else None


def detect_drift(previous: dict | None, tested: str, observed: str, inventories: dict) -> list[str]:
    changes = []
    if tested != observed:
        changes.append(f"The current tag points to {observed[:12]}. This run used the pinned commit {tested[:12]}.")
    if previous is not None and previous["commit"] != observed:
        changes.append(f"The tag moved from {previous['commit'][:12]} on {previous['at']} to {observed[:12]}.")
    prior_inventories = (previous or {}).get("inventories", {})
    for source in sorted(prior_inventories.keys() & inventories.keys()):
        prior = prior_inventories[source]
        earlier, assets = prior["files"], inventories[source]
        replaced = [
            name for name in sorted(earlier.keys() & assets.keys())
            if assets[name] and earlier[name] and assets[name].partition(":")[0] == earlier[name].partition(":")[0]
            and assets[name] != earlier[name]
        ]
        added = sorted(assets.keys() - earlier.keys())
        removed = sorted(earlier.keys() - assets.keys())
        for action, files in (("Changed artifact digests", replaced), ("Added assets", added), ("Removed assets", removed)):
            if files:
                changes.append(f"{source}: {action.lower()} since {prior['at']}: {', '.join(files[:5])}.")
    return changes


class Collector:
    def __init__(self, catalog: Catalog, repository: str, bundle: Path, cancel: Event):
        self.catalog = catalog
        self.github = catalog.github
        self.repository = repository
        self.repo_url = f"https://github.com/{repository}"
        self.bundle = bundle
        self.cancel = cancel
        self.deadline = monotonic() + 55
        self.result = Intelligence()

    def cite(self, key: str, title: str, detail: str, data: dict, url: str | None = None) -> str:
        evidence_id = f"osint-{key}"
        source = f"metadata/{evidence_id}.json"
        write_json(self.bundle / source, data)
        record = {"id": evidence_id, "title": title, "detail": detail, "source": source}
        if url:
            record["url"] = url
        self.result.evidence.append(record)
        return evidence_id

    def api(self, path: str, fallback):
        check_cancelled(self.cancel)
        try:
            return self.github.api(self.repository, path, self.deadline, self.cancel)
        except UserError:
            return fallback

    def dependencies(self, paths: tuple[Path, Path], projects: tuple[Project, Project], versions: tuple[Version, Version]):
        old, new = (collect(path, project) for path, project in zip(paths, projects))
        changes = delta(old, new)
        old_sha, new_sha = versions[0].sha, versions[1].sha
        url = f"{self.repo_url}/compare/{old_sha}...{new_sha}" if old_sha and new_sha else None
        if old or new:
            detail = ". ".join(
                f"{len(entries)} {kind}" + (f" ({', '.join(list(entries)[:5])})" if entries else "")
                for kind, entries in changes.items()
            )
            self.cite("dependencies", "Dependency changes", detail + ".", changes, url)
            for index, (name, change) in enumerate(list(changes["changed"].items())[:6], 1):
                old_versions = sorted({row["version"] for row in change["baseline"] if row["version"]})
                new_versions = sorted({row["version"] for row in change["candidate"] if row["version"]})
                if old_versions != new_versions:
                    before = ", ".join(old_versions[:4]) or "no exact version"
                    after = ", ".join(new_versions[:4]) or "no exact version"
                    note = f"The baseline lists {before}. The candidate lists {after}."
                    self.cite(f"dependency-{index}", f"Dependency versions for {name}", note, change, url)
        workflows = workflow_delta(*paths)
        if workflows:
            publisher = [item["path"] for item in workflows if any(
                (item[variant] or {}).get("publishes") for variant in ("baseline", "candidate")
            )]
            detail = f"{len(workflows)} GitHub Actions workflows changed."
            if publisher:
                detail += f" Publishing steps were present in {', '.join(publisher[:5])}."
            self.cite("workflows", "Publishing workflow changes", detail, {"workflows": workflows}, url)
            for index, item in enumerate((item for item in workflows if item["path"] in publisher), 1):
                if index > 6:
                    break
                current = item["candidate"]
                action = "Added" if item["baseline"] is None else "Updated" if current is not None else "Removed"
                sha_ref = versions[1].sha if current is not None else versions[0].sha
                change_url = f"{self.repo_url}/blob/{sha_ref}/{quote(item['path'], safe='/')}" if sha_ref else None
                present = current or item["baseline"]
                triggers = ", ".join(present["triggers"]) or "unspecified"
                permissions = present["permissions"]
                grant = ", ".join(f"{name} {level}" for name, level in permissions.items()) if isinstance(permissions, dict) else permissions
                note = f"{action} {item['path']}. Triggers: {triggers}."
                if grant:
                    note += f" Declared permissions: {grant}."
                self.cite(f"workflow-{index}", f"Publishing workflow {action.lower()}", note, item, change_url)
        return old, new

    def advisories(
        self, dependencies: tuple[tuple[Dependency, ...], tuple[Dependency, ...]],
        projects: tuple[Project, Project], versions: tuple[Version, Version],
    ) -> None:
        scopes: dict[tuple[str, str, str], set[str]] = {}
        subjects = set()
        for variant, deps, project, version in zip(("baseline", "candidate"), dependencies, projects, versions):
            for item in deps:
                if item.version:
                    scopes.setdefault((item.ecosystem, item.name, item.version), set()).add(variant)
            ecosystem = OSV_ECOSYSTEM.get(project.profile.key)
            number = project.version or (version.tag if ecosystem == "Go" else version.id.removeprefix("v"))
            if ecosystem and project.name and VERSION.fullmatch(number):
                subject = (ecosystem, project.name, number)
                scopes.setdefault(subject, set()).add(variant)
                subjects.add(subject)
        selected = sorted(scopes, key=lambda item: (item not in subjects, len(scopes[item]), item))[:100]
        if not selected:
            return
        queries = [{"package": {"ecosystem": eco, "name": name}, "version": number} for eco, name, number in selected]
        try:
            data = self.github.public_json(
                "https://api.osv.dev/v1/querybatch", self.deadline, self.cancel, {"queries": queries},
            )
        except UserError:
            self.result.limits.append("The public OSV advisory lookup was unavailable for this investigation.")
            return
        results = data.get("results") if isinstance(data, dict) else None
        if not isinstance(results, list) or len(results) != len(queries):
            self.result.limits.append("OSV did not return a complete set of advisory results.")
            return
        matches = []
        for item, query, result in zip(selected, queries, results):
            for advisory in objects(result.get("vulns") if isinstance(result, dict) else None):
                key = advisory.get("id")
                if isinstance(key, str) and ADVISORY_ID.fullmatch(key):
                    matches.append({
                        **query, "variants": sorted(scopes[item]), "id": key, "url": f"https://osv.dev/vulnerability/{key}",
                    })
        omitted = len(scopes) - len(selected)
        detail = f"OSV returned {len(matches)} matches across {len(queries)} exact package versions in the comparison."
        if omitted:
            detail += f" The lookup limit left {omitted} additional versions unchecked."
        self.cite(
            "advisories", "Known advisories", detail,
            {"queries": [{**query, "variants": sorted(scopes[item])} for item, query in zip(selected, queries)],
             "matches": matches, "omittedVersions": omitted},
            "https://osv.dev/",
        )
        for index, match in enumerate(matches[:10], 1):
            variants = " and ".join(match["variants"])
            self.cite(
                f"advisory-{index}", match["id"],
                f"OSV matched {match['package']['name']} {match['version']} ({match['package']['ecosystem']}) in the {variants}.",
                match, match["url"],
            )

    def contributor_activity(self, old: Version, new: Version, release: dict, releases: list[dict], install_file: str) -> None:
        published = actor(release.get("author"))
        release_url = f"{self.repo_url}/releases/tag/{quote(new.tag, safe='')}"
        if published:
            recent = [
                actor(item.get("author")) for item in releases
                if item.get("tag_name") != new.tag and (date(item.get("published_at")) or new.released_at) < new.released_at
            ][:5]
            recent = [account for account in recent if account]
            signal = self.cite(
                "publisher", "Release publisher", f"GitHub lists @{published} as the release author.",
                {"candidate": published, "recentReleaseAuthors": recent}, release_url,
            )
            self.result.contributors.append({
                "title": "Release publication", "observed": f"@{published} authored this release.",
                "usual": f"Previous releases list {', '.join('@' + name for name in dict.fromkeys(recent))}." if recent
                else "Earlier public release authors were unavailable.", "evidenceId": signal,
            })
        if old.sha is None or new.sha is None or old.sha == new.sha:
            return
        compare = self.api(f"/compare/{old.sha}...{new.sha}?per_page=30", {})
        commits = []
        for raw in objects(compare.get("commits") if isinstance(compare, dict) else None):
            commit, handle = sha(raw.get("sha")), actor(raw.get("author"))
            event_at = date(object_field(object_field(raw, "commit"), "committer").get("date"))
            if commit and handle and event_at:
                commits.append({"sha": commit, "account": handle, "at": event_at})
        if commits:
            compare_url = f"{self.repo_url}/compare/{old.sha}...{new.sha}"
            signal = self.cite(
                "contributors", "Public contributors between versions",
                f"The returned commit range includes {len(commits)} commits linked to GitHub accounts.",
                {"commits": commits}, compare_url,
            )
            for entry in commits[-5:]:
                self.result.timeline.append({
                    "at": entry["at"], "title": f"@{entry['account']} authored {entry['sha'][:8]}",
                    "detail": "Public GitHub commit in the compared release range.", "evidenceId": signal,
                })
        relevant = []
        if commits:
            path = quote(install_file, safe="")
            related = objects(self.api(f"/commits?sha={new.sha}&path={path}&per_page=8", []))
            compared = {entry["sha"]: entry for entry in commits}
            relevant = [compared[item["sha"]] for item in related if sha(item.get("sha")) in compared]
            if relevant:
                previous = objects(self.api(f"/commits?sha={old.sha}&path={path}&per_page=20", []))
                history = [login for item in previous if (login := actor(item.get("author")))]
                handle = relevant[0]["account"]
                detail = f"@{handle} authored a compared commit touching {install_file}."
                evidence_id = self.cite(
                    "install-contributors", "Build file contributor history", detail,
                    {"file": install_file, "current": relevant, "earlierAccounts": history},
                    f"{self.repo_url}/commit/{relevant[0]['sha']}",
                )
                self.result.contributors.append({
                    "title": f"Changes to {install_file}", "observed": detail,
                    "usual": f"@{handle} appears in {history.count(handle)} of {len(history)} earlier commits with public accounts."
                    if history else "Earlier public commit history for this file was unavailable.",
                    "evidenceId": evidence_id,
                })
        pull = None
        refs = list(dict.fromkeys([
            *(entry["sha"] for entry in relevant[:2]), new.sha, *(entry["sha"] for entry in reversed(commits[-2:])),
        ]))[:3]
        for commit in refs:
            associated = objects(self.api(f"/commits/{commit}/pulls?per_page=4", []))
            pull = next((item for item in associated if type(item.get("number")) is int and item["number"] > 0), None)
            if pull is not None:
                break
        if pull is None:
            return
        number = pull["number"]
        detail = self.api(f"/pulls/{number}", pull)
        detail = detail if isinstance(detail, dict) else pull
        merge_account = actor(detail.get("merged_by"))
        merge_at = date(detail.get("merged_at"))
        reviews = []
        for item in objects(self.api(f"/pulls/{number}/reviews?per_page=40", [])):
            login, when = actor(item.get("user")), date(item.get("submitted_at"))
            review_id, state = item.get("id"), item.get("state")
            if login and when and type(review_id) is int and state in ("APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"):
                reviews.append({"account": login, "at": when, "state": state, "id": review_id})
        actors = ", ".join(dict.fromkeys("@" + review["account"] for review in reviews))
        summary = f"Public reviews by {actors}." if actors else "No public reviews were returned."
        if merge_account:
            summary += f" GitHub lists @{merge_account} as the merge account."
        url = f"{self.repo_url}/pull/{number}"
        evidence_id = self.cite(
            "pull-request", f"Pull request #{number}", summary,
            {"number": number, "author": actor(detail.get("user")), "mergedBy": merge_account, "mergedAt": merge_at, "reviews": reviews},
            url,
        )
        for review in reviews[-5:]:
            review_url = f"{url}#pullrequestreview-{review['id']}"
            review_evidence = self.cite(
                f"review-{review['id']}", f"Public review by @{review['account']}",
                review["state"].replace("_", " ").capitalize(), review, review_url,
            )
            self.result.timeline.append({
                "at": review["at"], "title": f"@{review['account']} reviewed pull request #{number}",
                "detail": review["state"].replace("_", " ").capitalize(), "evidenceId": review_evidence,
            })
        if merge_account and merge_at:
            self.result.timeline.append({
                "at": merge_at, "title": f"@{merge_account} merged pull request #{number}",
                "detail": "Public GitHub merge event.", "evidenceId": evidence_id,
            })

    def releases(self, versions: tuple[Version, Version], projects: tuple[Project, Project], install_file: str):
        latest = objects(self.api("/releases?per_page=50", []))
        by_tag = {release["tag_name"]: release for release in latest if isinstance(release.get("tag_name"), str) and not release.get("draft")}
        live_tags = {
            tag["name"]: sha(object_field(tag, "commit").get("sha"))
            for tag in objects(self.api("/tags?per_page=100", [])) if isinstance(tag.get("name"), str)
        }
        history = ReleaseHistory(self.bundle.parent.parent / "release-history.sqlite3")
        for variant, version, project in reversed(tuple(zip(("baseline", "candidate"), versions, projects))):
            check_cancelled(self.cancel)
            release = by_tag.get(version.tag)
            artifacts = release_assets(self.repository, version, release) if release is not None else []
            inventories: dict[str, dict[str, str | None]] = {}
            if release is not None:
                inventories["GitHub"] = {}
                for asset in objects(release.get("assets")):
                    name, digest = asset.get("name"), asset.get("digest")
                    if isinstance(name, str) and FILE_NAME.fullmatch(name):
                        inventories["GitHub"][name] = digest if (
                            isinstance(digest, str) and digest.startswith("sha256:") and HEX_SHA256.fullmatch(digest[7:])
                        ) else None
            observed = live_tags.get(version.tag)
            if observed is None and version.tag not in live_tags and monotonic() < self.deadline:
                try:
                    observed = self.catalog.resolve_tag(self.repository, version.tag, self.deadline, self.cancel)
                except UserError:
                    pass
            inspected = 0
            try:
                published = registry_files(self.github, self.repository, project, version, self.deadline, self.cancel)
            except UserError:
                published = []
            for artifact in published:
                digest = artifact.digest
                if isinstance(digest, str) and digest.startswith("sha512-"):
                    digest = "sha512:" + digest.split()[0][7:]
                inventories.setdefault(artifact.registry, {})[artifact.name] = digest
            for artifact in published + artifacts[:1]:
                if monotonic() >= self.deadline:
                    break
                row = inspect_artifact(self.github, artifact, self.repository, version, self.deadline, self.cancel)
                inspected += 1
                if row.get("sha256") and artifact.registry in inventories:
                    inventories[artifact.registry][artifact.name] = f"sha256:{row['sha256']}"
                verified = row["attestation"]
                note = f"Artifact digest check: {row['integrity']}. Attestation: {verified['status']}."
                if row.get("sha256"):
                    note += f" Observed SHA-256: {row['sha256']}."
                if verified["status"] == "verified":
                    note += f" The signing identity and artifact digest match commit {version.sha[:12]}."
                    if verified.get("workflow"):
                        note += f" Workflow: {verified['workflow']}."
                if not row["linkedRepository"] and verified["status"] != "verified":
                    note += " The registry metadata did not link this package to the examined repository."
                self.cite(f"{variant}-artifact-{inspected}", f"{artifact.registry} artifact: {artifact.name}", note, row, artifact.page)
            if version.sha and observed:
                when = utc_stamp()
                try:
                    earlier = history.observe(self.repository, version.tag, observed, inventories, when)
                except sqlite3.Error:
                    log.warning("Could not save release history for investigation %s", self.bundle.name)
                    earlier = None
                    self.result.limits.append("Release history could not be saved for this observation.")
                drift = detect_drift(earlier, version.sha, observed, inventories)
                detail = " ".join(drift) if drift else (
                    "The tag matches its previous observation. Available artifact hashes were recorded."
                    if earlier else "The current tag and available asset digests were recorded for future comparisons."
                )
                evidence_id = self.cite(
                    f"{variant}-drift", f"Release drift for {version.tag}", detail,
                    {"tag": version.tag, "testedCommit": version.sha, "observedCommit": observed,
                     "observedAt": when, "previous": earlier, "inventories": inventories, "changes": drift},
                    f"{self.repo_url}/commit/{observed}",
                )
                if drift:
                    self.result.timeline.append({
                        "at": when, "title": f"Release change observed for {version.tag}",
                        "detail": detail, "evidenceId": evidence_id,
                    })
        self.contributor_activity(*versions, by_tag.get(versions[1].tag, {}), latest, install_file)

    def collect(
        self, paths: tuple[Path, Path], projects: tuple[Project, Project], versions: tuple[Version, Version], install_file: str,
    ) -> Intelligence:
        dependencies = self.dependencies(paths, projects, versions)
        if self.repository.lower() != DEMO:
            self.result.limits.append("Registry artifact checks covered the named files in the evidence. The runs used the pinned source archives.")
            self.advisories(dependencies, projects, versions)
            self.releases(versions, projects, install_file)
        return self.result
