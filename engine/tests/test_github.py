from io import BytesIO
import ssl
from threading import Event
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.request import HTTPSHandler, ProxyHandler

from engine.core import UserError
from engine.github import GitHubProxy
from engine.sources import Catalog


class Response(BytesIO):
    def __init__(self, data: bytes, headers: dict | None = None):
        super().__init__(data)
        self.headers = headers or {}


class GitHubProxyTest(unittest.TestCase):
    def test_uses_verified_tls_for_metadata_and_artifact_downloads(self):
        proxy = GitHubProxy()
        api = next(handler for handler in proxy._opener.handlers if isinstance(handler, HTTPSHandler))
        artifact = next(handler for handler in proxy._artifacts.handlers if isinstance(handler, HTTPSHandler))
        self.assertIs(api._context, artifact._context)
        self.assertTrue(api._context.check_hostname)
        self.assertEqual(api._context.verify_mode, ssl.CERT_REQUIRED)

    def test_reports_certificate_errors(self):
        proxy = GitHubProxy()
        failed = URLError(ssl.SSLCertVerificationError(1, "certificate has expired"))
        with (
            patch("engine.github.monotonic", return_value=100),
            patch.object(proxy._opener, "open", side_effect=failed) as request,
        ):
            with self.assertRaisesRegex(UserError, "TLS certificate could not be verified"):
                proxy.api("owner/repo", "", 110, None)
            request.assert_called_once()

    def test_connect_proxy_and_origin_specific_headers(self):
        proxy = GitHubProxy(token="test-token", proxy_url="http://localhost:3128")
        handler = next(handler for handler in proxy._opener.handlers if isinstance(handler, ProxyHandler))
        self.assertEqual(handler.proxies, {"https": "http://localhost:3128"})
        with (
            patch("engine.github.monotonic", return_value=100),
            patch.object(proxy._opener, "open", side_effect=[Response(b"{}"), Response(b"archive")]) as request,
        ):
            self.assertEqual(proxy.api("owner/repo", "", 110, None), {})
            self.assertEqual(proxy.archive("owner/repo", "a" * 40, 110, Event()), b"archive")
        api, archive = (call.args[0] for call in request.call_args_list)
        self.assertEqual(api.full_url, "https://api.github.com/repos/owner/repo")
        self.assertEqual(api.get_header("Authorization"), "Bearer test-token")
        self.assertEqual(archive.host, "codeload.github.com")
        self.assertIsNone(archive.get_header("Authorization"))

    def test_waits_for_retry_after_without_sending_another_request(self):
        proxy = GitHubProxy()
        limited = HTTPError(
            "https://api.github.com/repos/owner/repo", 429, "Too Many Requests", {"Retry-After": "30"}, BytesIO(),
        )
        with (
            patch("engine.github.monotonic", return_value=100) as clock,
            patch.object(proxy._opener, "open", side_effect=[limited, Response(b"{}")]) as request,
        ):
            for _ in range(2):
                with self.assertRaises(UserError) as error:
                    proxy.api("owner/repo", "", 150, None)
                self.assertEqual(error.exception.status, 429)
            request.assert_called_once()
            clock.return_value = 130
            self.assertEqual(proxy.api("owner/repo", "", 150, None), {})
            self.assertEqual(request.call_count, 2)

    def test_observes_primary_limit_reset_from_a_successful_response(self):
        proxy = GitHubProxy()
        last_response = Response(b"{}", {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1075"})
        with (
            patch("engine.github.monotonic", return_value=100) as clock,
            patch("engine.github.time", return_value=1000),
            patch.object(proxy._opener, "open", side_effect=[last_response, Response(b"{}")]) as request,
        ):
            self.assertEqual(proxy.api("owner/repo", "", 200, None), {})
            clock.return_value = 174
            with self.assertRaises(UserError) as error:
                proxy.api("owner/repo", "/tags", 200, None)
            self.assertEqual(error.exception.status, 429)
            request.assert_called_once()
            clock.return_value = 175
            self.assertEqual(proxy.api("owner/repo", "/tags", 200, None), {})


class GitHubCatalogTest(unittest.TestCase):
    def test_batches_tag_dates_then_reuses_the_version_list(self):
        catalog = Catalog()
        commits = [
            {"sha": letter * 40, "commit": {"committer": {"date": f"2026-12-0{index}T00:00:00Z"}}}
            for index, letter in enumerate("abc", 1)
        ]
        tags = [
            {"name": f"v1.{index}", "commit": {"sha": commit["sha"]}}
            for index, commit in enumerate(commits, 1)
        ]
        with patch.object(catalog, "_api", side_effect=[{"private": False}, [], tags, commits[1:], commits[0]]) as api:
            versions = catalog.versions("owner/repo")
            self.assertEqual([version.id for version in versions], ["1.3", "1.2", "1.1"])
            self.assertEqual(catalog.versions("OWNER/repo"), versions)
            self.assertEqual(
                [call.args[1] for call in api.call_args_list],
                ["", "/releases?per_page=50", "/tags?per_page=16", "/commits?per_page=100", f"/commits/{'a' * 40}"],
            )
