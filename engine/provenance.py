"""Verify the bytes and public signing claims of published artifacts."""

from base64 import b64encode
from dataclasses import dataclass
from hashlib import sha1, sha256, sha512
from hmac import compare_digest
import json
import re
from threading import Event
from urllib.parse import quote, urlsplit

from .core import UserError, check_cancelled
from .github import ARTIFACT_HOSTS, GitHubProxy, public_url
from .projects import Project, object_field
from .sources import Version


HEX_SHA256 = re.compile(r"[0-9a-f]{64}")
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._+ -]{0,239}")
SIZE_LIMIT = 20 * 1024 * 1024
SLSA_TYPES = {"https://slsa.dev/provenance/v1", "https://slsa.dev/provenance/v0.2"}


@dataclass(frozen=True)
class Artifact:
    registry: str
    name: str
    url: str
    page: str
    digest: str | None
    linked_repository: bool
    attestations: str | None = None


def objects(data) -> list[dict]:
    return [item for item in data if isinstance(item, dict)] if isinstance(data, list) else []


def same_repository(value, repository: str) -> bool:
    if not isinstance(value, str):
        return False
    try:
        uri = urlsplit(value.removeprefix("git+"))
        parts = uri.path.strip("/").split("/")
        return uri.hostname == "github.com" and len(parts) >= 2 and (
            f"{parts[0]}/{parts[1].removesuffix('.git')}".casefold() == repository.casefold()
        )
    except ValueError:
        return False


def eligible_file(item: dict, name_key: str = "filename") -> bool:
    name, size = item.get(name_key), item.get("size")
    return isinstance(name, str) and bool(FILE_NAME.fullmatch(name)) and (
        size is None or type(size) is int and 0 < size <= SIZE_LIMIT
    )


def registry_files(
    github: GitHubProxy, repository: str, project: Project, version: Version, deadline: float, cancel: Event,
) -> list[Artifact]:
    if project.name is None or project.profile.key not in ("python", "node"):
        return []
    number = project.version or version.id.removeprefix("v")
    name = quote(project.name, safe="")
    published = quote(number, safe="")
    if project.profile.key == "node":
        page = f"https://www.npmjs.com/package/{quote(project.name, safe='@/')}/v/{published}"
        data = github.public_json(f"https://registry.npmjs.org/{name}/{published}", deadline, cancel)
        dist = object_field(data, "dist")
        url = dist.get("tarball")
        if not isinstance(url, str) or not public_url(url, {"registry.npmjs.org"}):
            return []
        source = data.get("repository") if isinstance(data, dict) else None
        linked = same_repository(source.get("url") if isinstance(source, dict) else source, repository)
        digest = dist.get("integrity")
        if not isinstance(digest, str) and isinstance(dist.get("shasum"), str):
            digest = f"sha1:{dist['shasum']}"
        attestation = object_field(dist, "attestations").get("url")
        if not (
            isinstance(attestation, str) and public_url(attestation, {"registry.npmjs.org"})
            and urlsplit(attestation).path.startswith("/-/npm/v1/attestations/")
        ):
            attestation = None
        artifact_name = urlsplit(url).path.rsplit("/", 1)[-1]
        return [Artifact("npm", artifact_name, url, page, digest if isinstance(digest, str) else None, linked, attestation)]

    data = github.public_json(f"https://pypi.org/pypi/{name}/{published}/json", deadline, cancel)
    info = object_field(data, "info")
    links = list(object_field(info, "project_urls").values()) + [info.get("home_page")]
    linked = any(same_repository(link, repository) for link in links)
    files = [item for item in objects(data.get("urls") if isinstance(data, dict) else None) if eligible_file(item)]
    artifact_order = ("bdist_wheel", "sdist")
    artifacts = []
    for kind in artifact_order:
        possible = sorted(
            (item for item in files if item.get("packagetype") == kind),
            key=lambda item: (not item["filename"].endswith("-none-any.whl"), item["filename"]),
        )
        for item in possible:
            url, filename = item.get("url"), item["filename"]
            if not isinstance(url, str) or not public_url(url, {"files.pythonhosted.org"}):
                continue
            digest = object_field(item, "digests").get("sha256")
            artifacts.append(Artifact(
                "PyPI", filename, url, f"https://pypi.org/project/{name}/{published}/#files",
                f"sha256:{digest}" if isinstance(digest, str) and HEX_SHA256.fullmatch(digest) else None,
                linked, f"https://pypi.org/integrity/{name}/{published}/{quote(filename, safe='')}/provenance",
            ))
            break
    return artifacts


def release_assets(repository: str, version: Version, release: dict) -> list[Artifact]:
    page = f"https://github.com/{repository}/releases/tag/{quote(version.tag, safe='')}"
    artifacts = []
    for asset in objects(release.get("assets")):
        if not eligible_file(asset, "name"):
            continue
        digest = asset.get("digest")
        filename = asset["name"]
        url = f"https://github.com/{repository}/releases/download/{quote(version.tag, safe='')}/{quote(filename, safe='')}"
        artifacts.append(Artifact("GitHub", filename, url, page, digest if isinstance(digest, str) else None, True))
    return artifacts


def digest_state(expected: str | None, data: bytes, sha256_value: str) -> str:
    if expected is None:
        return "not advertised"
    for checksum in expected.split():
        if not checksum.isascii():
            continue
        if checksum.startswith("sha256:") and compare_digest(checksum[7:].lower(), sha256_value):
            return "matched"
        if checksum.startswith("sha512-") and compare_digest(checksum[7:], b64encode(sha512(data).digest()).decode("ascii")):
            return "matched"
        if checksum.startswith("sha1:") and compare_digest(checksum[5:].lower(), sha1(data).hexdigest()):
            return "matched"
    return "mismatch"


def artifact_policy(repository: str, commit: str):
    from sigstore.verify import policy

    return policy.AllOf([
        policy.OIDCIssuerV2("https://token.actions.githubusercontent.com"),
        policy.OIDCSourceRepositoryURI(f"https://github.com/{repository}"),
        policy.OIDCSourceRepositoryDigest(commit),
    ])


def workflow_uri(value, repository: str) -> str | None:
    prefix = f"https://github.com/{repository}/.github/workflows/"
    if isinstance(value, str) and value.startswith(prefix) and len(value) <= 300 and value.isprintable():
        return value
    return None


def verify_pypi(data: dict, artifact: Artifact, digest: str, repository: str, commit: str) -> dict:
    from pypi_attestations import Distribution, Provenance

    attestation_policy = artifact_policy(repository, commit)
    provenance = Provenance.model_validate(data)
    dist = Distribution(name=artifact.name, digest=digest)
    for bundle in provenance.attestation_bundles[:8]:
        for attestation in bundle.attestations[:8]:
            try:
                predicate, _ = attestation.verify(attestation_policy, dist, offline=True)
            except Exception:
                continue
            return {
                "status": "verified", "sourceCommit": commit, "predicate": predicate,
                "workflow": workflow_uri(attestation.certificate_claims.get("1.3.6.1.4.1.57264.1.18"), repository),
            }
    return {"status": "unverified"}


def verify_sigstore(data: dict, hashes: dict, repository: str, commit: str) -> dict:
    from cryptography import x509
    from sigstore.models import Bundle
    from sigstore.verify import Verifier

    entries = objects(data.get("attestations"))
    if not entries:
        return {"status": "absent"}
    verifier = Verifier.production(offline=True)
    verification_policy = artifact_policy(repository, commit)
    for entry in entries[:8]:
        if not isinstance(entry.get("bundle"), dict):
            continue
        try:
            bundle = Bundle.from_json(json.dumps(entry["bundle"]))
            content_type, payload = verifier.verify_dsse(bundle, verification_policy)
            if content_type != "application/vnd.in-toto+json":
                continue
            statement = json.loads(payload)
            if statement.get("predicateType") not in SLSA_TYPES:
                continue
            subjects = objects(statement.get("subject"))
            if not any(
                object_field(subject, "digest").get(algorithm) == value
                for subject in subjects for algorithm, value in hashes.items()
            ):
                continue
        except Exception:
            continue
        workflow = None
        try:
            san = bundle.signing_certificate.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
            workflow = next(filter(None, (workflow_uri(uri, repository) for uri in san.get_values_for_type(x509.UniformResourceIdentifier))), None)
        except x509.ExtensionNotFound:
            pass
        return {"status": "verified", "sourceCommit": commit, "predicate": statement["predicateType"], "workflow": workflow}
    return {"status": "unverified"}


def inspect_artifact(
    github: GitHubProxy, artifact: Artifact, repository: str, version: Version, deadline: float, cancel: Event,
) -> dict:
    row = {
        "registry": artifact.registry, "filename": artifact.name, "url": artifact.page,
        "linkedRepository": artifact.linked_repository, "advertisedDigest": artifact.digest,
    }
    try:
        data = github.artifact(artifact.url, deadline, cancel, SIZE_LIMIT)
    except UserError:
        return {**row, "integrity": "unavailable", "attestation": {"status": "unavailable"}}
    hashes = {"sha256": sha256(data).hexdigest(), "sha512": sha512(data).hexdigest()}
    state = digest_state(artifact.digest, data, hashes["sha256"])
    row.update(sha256=hashes["sha256"], integrity=state)
    check_cancelled(cancel)
    attestation = {"status": "absent"}
    if version.sha and state != "mismatch":
        try:
            commit = version.sha
            if artifact.registry == "PyPI" and artifact.attestations:
                payload = github.public_json(artifact.attestations, deadline, cancel)
                attestation = verify_pypi(payload, artifact, hashes["sha256"], repository, commit)
            elif artifact.registry == "npm" and artifact.attestations:
                payload = github.public_json(artifact.attestations, deadline, cancel)
                attestation = verify_sigstore(payload, hashes, repository, commit)
            elif artifact.registry == "GitHub":
                payload = github.api(repository, f"/attestations/sha256:{hashes['sha256']}?per_page=8", deadline, cancel)
                attestation = verify_sigstore(payload, hashes, repository, commit)
        except UserError as exc:
            attestation = {"status": "absent" if exc.status == 404 else "unavailable"}
        except Exception:
            attestation = {"status": "unverified"}
    elif state == "mismatch":
        attestation = {"status": "unverified"}
    return {**row, "attestation": attestation}
