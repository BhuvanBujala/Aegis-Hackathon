from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import datetime
import gzip
from http.client import HTTPException
from io import BytesIO
import json
import os
from pathlib import Path
import re
from shutil import copyfileobj
import tarfile
from threading import Event, Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .core import DEMO, InvestigationRequest, UserError, check_cancelled, utc_stamp, valid_version


ARCHIVE_LIMIT = 24 * 1024 * 1024
SOURCE_LIMIT = 64 * 1024 * 1024
MEMBER_LIMIT = 6000
JSON_LIMIT = 6 * 1024 * 1024
CATALOG_TTL = 300
SHA = re.compile(r"[0-9a-f]{40}")
ACCOUNT = re.compile(r"[A-Za-z0-9-]{1,39}")
ARCHIVE_ERROR = "This release exceeds the source size limits or contains unsupported paths or file types."
DEMO_RELEASES = {
    "1.4.1": "2026-10-19T15:00:00Z",
    "1.4.2": "2026-11-04T09:30:00Z",
    "1.4.3": "2026-12-14T02:58:00Z",
}


@dataclass(frozen=True)
class Version:
    id: str
    tag: str
    released_at: str
    sha: str | None = None
    origin: str = "release"

    def public(self) -> dict:
        return {"id": self.id, "releasedAt": self.released_at}


@dataclass(frozen=True)
class Commit:
    sha: str
    at: str
    account: str | None
    files: tuple[str, ...]


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_limited(response, limit: int, deadline: float, cancel: Event | None = None) -> bytes:
    chunks = bytearray()
    while len(chunks) <= limit:
        if cancel is not None:
            check_cancelled(cancel)
        if monotonic() >= deadline:
            raise UserError("GitHub did not respond in time. Try again shortly.", 503)
        part = response.read1(min(65536, limit + 1 - len(chunks)))
        if not part:
            return bytes(chunks)
        chunks.extend(part)
    raise UserError("The response from GitHub exceeds the supported size.", 413)


def tag_id(tag: str) -> str:
    return re.sub(r"^v(?=\d)", "", tag, count=1)


def github_date(value: str) -> str:
    return utc_stamp(datetime.fromisoformat(value.replace("Z", "+00:00")))


class Catalog:
    def __init__(self, allowed_repositories: list[str], token: str | None = None):
        self.allowed = {repo.lower() for repo in allowed_repositories}
        self.examples = list(dict.fromkeys([DEMO, *allowed_repositories]))
        self.token = token
        self._cache: dict[str, tuple[float, tuple[Version, ...]]] = {}
        self._lock = Lock()

    def require_permission(self, repository: str) -> None:
        if repository.lower() != DEMO and repository.lower() not in self.allowed:
            raise UserError("This repository isn't approved for runs. Use the demo or add a repository you have permission to test.", 403)

    def cached(self, repository: str) -> tuple[Version, ...] | None:
        if repository.lower() == DEMO:
            return tuple(Version(key, key, date, origin="demo") for key, date in reversed(DEMO_RELEASES.items()))
        with self._lock:
            item = self._cache.get(repository.lower())
            return item[1] if item is not None and item[0] > monotonic() else None

    def versions(self, repository: str, cancel: Event | None = None) -> tuple[Version, ...]:
        known = self.cached(repository)
        if known is not None:
            return known
        deadline = monotonic() + 12
        if self.token:
            info = self._api(repository, "", deadline, cancel)
            if not isinstance(info, dict) or info.get("private") is not False:
                raise UserError(f"No public repository called {repository} was found on GitHub.", 404)
        releases = self._api(repository, "/releases?per_page=50", deadline, cancel)
        versions = {}
        try:
            for release in releases:
                tag = release.get("tag_name")
                if not release.get("draft") and valid_version(tag) and release.get("published_at"):
                    version = Version(tag_id(tag), tag, github_date(release["published_at"]))
                    previous = versions.get(version.id)
                    if previous is None or version.released_at > previous.released_at:
                        versions[version.id] = version
        except (TypeError, AttributeError, ValueError) as exc:
            raise UserError("GitHub returned an unreadable release list. Try again shortly.", 502) from exc

        # Retain the commits seen on the version picker whenever GitHub lists them.
        tag_limit = 16 if len(versions) < 2 else 100
        tags = self._api(repository, f"/tags?per_page={tag_limit}", deadline, cancel)
        shas = {}
        try:
            for item in tags:
                tag, sha = item["name"], item["commit"]["sha"]
                if valid_version(tag) and SHA.fullmatch(sha):
                    shas[tag] = sha
        except (TypeError, KeyError) as exc:
            raise UserError("GitHub returned an unreadable tag list. Try again shortly.", 502) from exc
        for version in tuple(versions.values()):
            if version.tag in shas:
                versions[version.id] = replace(version, sha=shas[version.tag])

        if len(versions) < 2:
            # The tag list has no dates. Look up commit dates for a bounded batch.
            def tag_version(item: tuple[str, str]) -> Version:
                tag, sha = item
                commit = self._api(repository, f"/commits/{sha}", deadline, cancel)
                try:
                    return Version(tag_id(tag), tag, github_date(commit["commit"]["committer"]["date"]), sha, "tag")
                except (TypeError, KeyError, ValueError) as exc:
                    raise UserError("GitHub returned an unreadable tag date. Try again shortly.", 502) from exc

            with ThreadPoolExecutor(max_workers=4) as pool:
                pending = ((tag, sha) for tag, sha in shas.items() if tag_id(tag) not in versions)
                for version in pool.map(tag_version, pending):
                    older = versions.get(version.id)
                    if older is None or version.released_at > older.released_at:
                        versions[version.id] = version

        result = tuple(sorted(versions.values(), key=lambda item: (item.released_at, item.id), reverse=True))
        with self._lock:
            self._cache[repository.lower()] = (monotonic() + CATALOG_TTL, result)
        return result

    @staticmethod
    def select(request: InvestigationRequest, versions: tuple[Version, ...]) -> tuple[Version, Version]:
        by_id = {version.id: version for version in versions}
        try:
            return by_id[request.baseline], by_id[request.candidate]
        except KeyError as exc:
            raise UserError("One of those versions isn't in this repository's version list. Reload it and choose again.") from exc

    def pin(self, repository: str, version: Version, cancel: Event) -> Version:
        if version.origin == "demo" or version.sha:
            return version
        deadline = monotonic() + 12
        ref = quote(version.tag, safe="")
        data = self._api(repository, f"/git/ref/tags/{ref}", deadline, cancel)
        for _ in range(6):
            target = data.get("object", {}) if isinstance(data, dict) else {}
            if not isinstance(target, dict):
                break
            sha = target.get("sha", "")
            if not isinstance(sha, str) or not SHA.fullmatch(sha):
                break
            if target.get("type") == "commit":
                return replace(version, sha=sha)
            if target.get("type") != "tag":
                break
            data = self._api(repository, f"/git/tags/{sha}", deadline, cancel)
        raise UserError(f"GitHub couldn't resolve {version.id} to a commit. Pick another version.")

    def source(self, repository: str, version: Version, destination: Path, cancel: Event) -> None:
        check_cancelled(cancel)
        destination.mkdir()
        if version.origin == "demo":
            demo_source(version.id, destination)
        else:
            assert version.sha and SHA.fullmatch(version.sha)
            url = f"https://codeload.github.com/{repository}/tar.gz/{version.sha}"
            archive = self._get(url, {}, ARCHIVE_LIMIT, monotonic() + 20, cancel, repository)
            extract_source(archive, destination, cancel)
        if not any((destination / name).is_file() for name in ("setup.py", "pyproject.toml")):
            raise UserError("This release has no setup.py or pyproject.toml, so Sleeper can't install it.")

    def commit(self, repository: str, version: Version, cancel: Event) -> Commit | None:
        if version.sha is None:
            return None
        try:
            raw = self._api(repository, f"/commits/{version.sha}", monotonic() + 7, cancel)
            login = (raw.get("author") or {}).get("login")
            return Commit(
                version.sha,
                github_date(raw["commit"]["committer"]["date"]),
                login if isinstance(login, str) and ACCOUNT.fullmatch(login) else None,
                tuple(file["filename"] for file in raw.get("files", []) if isinstance(file.get("filename"), str)),
            )
        except (UserError, TypeError, KeyError, AttributeError, ValueError):
            return None

    def _api(self, repository: str, path: str, deadline: float, cancel: Event | None):
        headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        url = f"https://api.github.com/repos/{repository}{path}"
        raw = self._get(url, headers, JSON_LIMIT, deadline, cancel, repository)
        try:
            return json.loads(raw)
        except (ValueError, UnicodeError) as exc:
            raise UserError("GitHub returned an unreadable response. Try again shortly.", 502) from exc

    @staticmethod
    def _get(url, headers, limit, deadline, cancel, repository):
        if cancel is not None:
            check_cancelled(cancel)
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise UserError("GitHub did not respond in time. Try again shortly.", 503)
        request = Request(url, headers={"User-Agent": "Sleeper/0.1.0", **headers})
        try:
            with build_opener(NoRedirects()).open(request, timeout=min(4, remaining)) as response:
                return read_limited(response, limit, deadline, cancel)
        except HTTPError as exc:
            repo_url = f"https://api.github.com/repos/{repository}"
            if exc.code == 404 and url in (repo_url, f"{repo_url}/releases?per_page=50"):
                raise UserError(f"No public repository called {repository} was found on GitHub.", 404) from exc
            if exc.code == 429 or exc.code == 403 and (
                exc.headers.get("X-RateLimit-Remaining") == "0" or exc.headers.get("Retry-After")
            ):
                raise UserError("GitHub is limiting requests right now. Try again in a few minutes.", 429) from exc
            if exc.code == 404:
                raise UserError("GitHub no longer has that release or source archive. Reload the version list.", 404) from exc
            raise UserError("GitHub refused the request. Check the repository name and GitHub access.", 502) from exc
        except (URLError, HTTPException, OSError) as exc:
            raise UserError("GitHub could not be reached. Check your connection and try again.", 503) from exc


class BoundedArchive:
    def __init__(self, file):
        self.file = file
        self.left = SOURCE_LIMIT

    def read(self, size: int) -> bytes:
        data = self.file.read(min(size, self.left + 1))
        self.left -= len(data)
        if self.left < 0:
            raise UserError(ARCHIVE_ERROR)
        return data


def safe_component(part: str) -> bool:
    device_name = part.split(".")[0].rstrip(" ").upper()
    reserved = re.fullmatch(r"(CON|CONIN\$|CONOUT\$|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])", device_name)
    return (
        bool(part) and len(part) <= 140 and part.isprintable() and not part.endswith((" ", "."))
        and not re.search(r'[:\\<>"|?*]', part) and not reserved
    )


def extract_source(archive: bytes, destination: Path, cancel: Event) -> None:
    root = None
    paths: dict[str, tuple[str, ...]] = {}
    try:
        with gzip.GzipFile(fileobj=BytesIO(archive)) as decompressed:
            with tarfile.open(fileobj=BoundedArchive(decompressed), mode="r|") as source:
                for number, member in enumerate(source, 1):
                    check_cancelled(cancel)
                    parts = tuple(member.name.split("/"))
                    if (
                        number > MEMBER_LIMIT or len(parts) > 24 or not all(map(safe_component, parts))
                        or len(member.name) > 260 or not (member.isdir() or member.isfile()) or member.issparse()
                    ):
                        raise UserError(ARCHIVE_ERROR)
                    root = root or parts[0]
                    if root != parts[0] or len(parts) == 1 and not member.isdir():
                        raise UserError(ARCHIVE_ERROR)
                    relative = parts[1:]
                    for end in range(1, len(relative) + 1):
                        path = relative[:end]
                        key = "/".join(path).casefold()
                        if paths.setdefault(key, path) != path:
                            raise UserError(ARCHIVE_ERROR)
                    target = destination.joinpath(*relative)
                    if member.isdir():
                        target.mkdir(parents=True, exist_ok=True)
                    else:
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with source.extractfile(member) as stream, target.open("xb") as output:
                            copyfileobj(stream, output)
                        os.chmod(target, 0o755 if member.mode & 0o111 else 0o644)
    except (tarfile.TarError, EOFError, OSError, ValueError) as exc:
        raise UserError(ARCHIVE_ERROR) from exc


def demo_source(version: str, folder: Path) -> None:
    demo = Path(__file__).with_name("demo")
    base = (demo / "setup.py.in").read_text(encoding="utf-8")
    hook = ""
    if version == "1.4.3":
        hook = (demo / "install_hook.py.in").read_text(encoding="utf-8") + "\n"
    (folder / "setup.py").write_text(
        base.replace("@VERSION@", version).replace("@HOOK@\n", hook), encoding="utf-8"
    )
    convert = "def clamp(channel):\n    return max(0, channel)\n"
    if version != "1.4.1":
        convert = "def clamp(channel):\n    return min(255, max(0, channel))\n"
    (folder / "convert.py").write_text(convert, encoding="utf-8")
