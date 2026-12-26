from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock

from fastapi.testclient import TestClient

from engine.server import HostedSite, create_app


class HostedTest(TestCase):
    origin = "https://aegis.example"

    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        frontend = root / "dist"
        (frontend / "app").mkdir(parents=True)
        (frontend / "index.html").write_text("Aegis homepage", encoding="utf-8")
        (frontend / "app" / "index.html").write_text("Aegis dashboard", encoding="utf-8")
        self.investigator = SimpleNamespace(catalog=Mock(), runner=None)
        app = create_app(self.investigator, root / "data", site=HostedSite(self.origin, b"aegis:test-password", frontend))
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.client = stack.enter_context(TestClient(app, base_url=self.origin))
        self.auth = ("aegis", "test-password")

    def test_health_check_and_unauthenticated_routes(self):
        health = self.client.get("/healthz", headers={"Host": "healthcheck.railway.app"})
        self.assertEqual(health.json(), {"status": "ok"})
        for path in ("/", "/app/", "/api/info", "/api/investigations"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 401)
                self.assertIn('Basic realm="Aegis"', response.headers["WWW-Authenticate"])
        self.assertEqual(self.client.get("/api/info", auth=("aegis", "wrong")).status_code, 401)

    def test_same_origin_serves_web_assets_and_api(self):
        self.assertEqual(self.client.get("/", auth=self.auth).text, "Aegis homepage")
        self.assertEqual(self.client.get("/app/", auth=self.auth).text, "Aegis dashboard")
        redirect = self.client.get("/app?mode=samples", auth=self.auth, follow_redirects=False)
        self.assertEqual(redirect.headers["location"], "/app/?mode=samples")
        self.assertIn("runOptions", self.client.get("/api/info", auth=self.auth).json())
        self.assertEqual(self.client.get("/api/investigations", auth=self.auth).json(), {"investigations": []})
        self.assertEqual(self.client.get("/info", auth=self.auth).status_code, 404)

    def test_rejects_mismatched_host_and_cross_origin_writes(self):
        response = self.client.get("/api/info", auth=self.auth, headers={"Host": "another.example"})
        self.assertEqual(response.status_code, 400)
        response = self.client.post("/api/investigations", auth=self.auth, headers={"Origin": "https://another.example"})
        self.assertEqual(response.status_code, 403)
        response = self.client.post("/api/investigations", auth=self.auth, json={}, headers={"Origin": self.origin})
        self.assertEqual(response.status_code, 400)
