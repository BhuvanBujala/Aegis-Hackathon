import json
import os
import ssl
from http.client import HTTPException
from threading import Event, Lock
from time import monotonic, time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, HTTPSHandler, ProxyHandler, Request, build_opener

import certifi

from .core import UserError, check_cancelled


JSON_LIMIT = 6 * 1024 * 1024
ARCHIVE_LIMIT = 24 * 1024 * 1024
RATE_LIMITED = "GitHub is limiting requests right now. Try again after its limit resets."
UPSTREAM_TIMEOUT = "GitHub did not respond in time. Try again shortly."
METADATA_HOSTS = {"registry.npmjs.org", "pypi.org", "api.osv.dev"}
ARTIFACT_HOSTS = {"registry.npmjs.org", "files.pythonhosted.org", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def public_url(url: str, hosts: set[str]) -> bool:
    try:
        address = urlsplit(url)
        return (
            address.scheme == "https" and address.hostname in hosts and address.port in (None, 443)
            and address.username is None and address.password is None and not address.fragment
        )
    except ValueError:
        return False


class ArtifactRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not public_url(newurl, ARTIFACT_HOSTS):
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read_limited(response, limit: int, deadline: float, cancel: Event | None) -> bytes:
    chunks = bytearray()
    while len(chunks) <= limit:
        if cancel is not None:
            check_cancelled(cancel)
        if monotonic() >= deadline:
            raise UserError(UPSTREAM_TIMEOUT, 503)
        part = response.read1(min(65536, limit + 1 - len(chunks)))
        if not part:
            return bytes(chunks)
        chunks.extend(part)
    raise UserError("The response from GitHub exceeds the supported size.", 413)


class GitHubProxy:
    """Forward only Sleeper's GitHub requests through the host's proxy settings."""

    def __init__(self, token: str | None = None, proxy_url: str | None = None):
        self.headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"
        if proxy_url:
            try:
                address = urlsplit(proxy_url)
                if (
                    address.scheme != "http" or not address.hostname or address.port == 0
                    or address.path not in ("", "/") or address.query or address.fragment
                ):
                    raise ValueError
            except ValueError as exc:
                raise UserError("AEGIS_GITHUB_PROXY must be an HTTP proxy URL such as http://localhost:3128.") from exc
        context = ssl.create_default_context()
        if not (os.environ.get("SSL_CERT_FILE") or os.environ.get("SSL_CERT_DIR")):
            context.load_verify_locations(cafile=certifi.where())
        self._opener = self._build_opener(NoRedirects(), proxy_url, context)
        self._artifacts = self._build_opener(ArtifactRedirects(), proxy_url, context)
        self._rate_lock = Lock()
        self._retry_at = 0.0

    @staticmethod
    def _build_opener(redirects, proxy_url, context):
        handlers = [redirects, HTTPSHandler(context=context)]
        if proxy_url:
            handlers.append(ProxyHandler({"https": proxy_url}))
        return build_opener(*handlers)

    def api(self, repository: str, path: str, deadline: float, cancel: Event | None):
        with self._rate_lock:
            if monotonic() < self._retry_at:
                raise UserError(RATE_LIMITED, 429)
        url = f"https://api.github.com/repos/{repository}{path}"
        raw = self._read(url, self.headers, JSON_LIMIT, deadline, cancel, repository, api=True)
        try:
            return json.loads(raw)
        except (ValueError, UnicodeError) as exc:
            raise UserError("GitHub returned an unreadable response. Try again shortly.", 502) from exc

    def archive(self, repository: str, sha: str, deadline: float, cancel: Event) -> bytes:
        url = f"https://codeload.github.com/{repository}/tar.gz/{sha}"
        return self._read(url, {}, ARCHIVE_LIMIT, deadline, cancel, repository)

    def public_json(self, url: str, deadline: float, cancel: Event, payload: dict | None = None):
        if not public_url(url, METADATA_HOSTS):
            raise UserError("That metadata URL is outside the public evidence sources.", 400)
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        request = Request(url, data=data, headers=headers)
        raw = self._read_public(self._opener, request, JSON_LIMIT, deadline, cancel)
        try:
            return json.loads(raw)
        except (ValueError, UnicodeError) as exc:
            raise UserError("The public evidence source returned unreadable metadata.", 502) from exc

    def artifact(self, url: str, deadline: float, cancel: Event, limit: int = ARCHIVE_LIMIT) -> bytes:
        if not public_url(url, ARTIFACT_HOSTS):
            raise UserError("That artifact URL is outside the supported registries.", 400)
        return self._read_public(self._artifacts, Request(url), limit, deadline, cancel)

    @staticmethod
    def _read_public(opener, request, limit, deadline, cancel):
        check_cancelled(cancel)
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise UserError("The public evidence lookup reached its time limit.", 503)
        try:
            with opener.open(request, timeout=min(4, remaining)) as response:
                return read_limited(response, limit, deadline, cancel)
        except HTTPError as exc:
            with exc:
                raise UserError("The public evidence source did not return this item.", exc.code) from exc
        except (URLError, HTTPException, OSError) as exc:
            raise UserError("The public evidence source could not be reached.", 503) from exc

    def _back_off(self, headers):
        waits = []
        retry_after = headers.get("Retry-After", "")
        reset = headers.get("X-RateLimit-Reset", "")
        if retry_after.isascii() and retry_after.isdecimal():
            waits.append(int(retry_after))
        if headers.get("X-RateLimit-Remaining") == "0" and reset.isascii() and reset.isdecimal():
            waits.append(int(reset) - time())
        with self._rate_lock:
            self._retry_at = max(self._retry_at, monotonic() + max(1, max(waits, default=60)))

    @staticmethod
    def _rate_limited(error: HTTPError) -> bool:
        if error.code == 429:
            return True
        if error.code != 403:
            return False
        if error.headers.get("X-RateLimit-Remaining") == "0" or error.headers.get("Retry-After"):
            return True
        try:
            return b"rate limit" in error.read(4096).lower()
        except (OSError, HTTPException):
            return False

    def _read(self, url, headers, limit, deadline, cancel, repository, *, api=False):
        if cancel is not None:
            check_cancelled(cancel)
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise UserError(UPSTREAM_TIMEOUT, 503)
        request = Request(url, headers={"User-Agent": "Sleeper/0.1.0", **headers})
        try:
            with self._opener.open(request, timeout=min(4, remaining)) as response:
                if api and response.headers.get("X-RateLimit-Remaining") == "0":
                    self._back_off(response.headers)
                return read_limited(response, limit, deadline, cancel)
        except HTTPError as exc:
            with exc:
                if self._rate_limited(exc):
                    if api:
                        self._back_off(exc.headers)
                    raise UserError(RATE_LIMITED, 429) from exc
                if exc.code == 404:
                    if api and url == f"https://api.github.com/repos/{repository}":
                        raise UserError(f"No public repository called {repository} was found on GitHub.", 404) from exc
                    raise UserError("GitHub no longer has that release or source archive. Reload the version list.", 404) from exc
                raise UserError("GitHub refused the request. Check the repository name and GitHub access.", 502) from exc
        except (URLError, HTTPException, OSError) as exc:
            reason = exc.reason if isinstance(exc, URLError) else exc
            if isinstance(reason, ssl.SSLCertVerificationError):
                raise UserError("GitHub's TLS certificate could not be verified. Check your system clock and trusted certificates.", 503) from exc
            raise UserError("GitHub could not be reached. Check your connection and try again.", 503) from exc
