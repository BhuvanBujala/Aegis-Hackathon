from base64 import b64decode
from binascii import Error as Base64Error
from contextlib import asynccontextmanager
from dataclasses import dataclass
import json
import os
from pathlib import Path
from secrets import compare_digest
from urllib.parse import urlsplit

from fastapi import APIRouter, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from .core import DEMO, RUN_OPTIONS, InvestigationRequest, UserError, repository_name
from .investigate import Investigator
from .jobs import Jobs, data_lock


DEFAULT_ORIGINS = ",".join(
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 4173)
)
MAX_REQUEST = 4096


@dataclass(frozen=True)
class HostedSite:
    origin: str
    credentials: bytes
    frontend: Path
    release: str | None = None

    def authorized(self, request: Request) -> bool:
        scheme, _, encoded = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() != "basic" or len(encoded) > 4096:
            return False
        try:
            return compare_digest(b64decode(encoded, validate=True), self.credentials)
        except (Base64Error, ValueError):
            return False


def error_response(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": {"message": message}}, status_code=status)


def create_app(
    investigator: Investigator, data_dir: Path, allowed_origins: list[str] | None = None,
    *, site: HostedSite | None = None,
) -> FastAPI:
    catalog = investigator.catalog
    origins = allowed_origins if allowed_origins is not None else [
        origin.strip() for origin in os.environ.get("AEGIS_ORIGINS", DEFAULT_ORIGINS).split(",")
        if origin.strip() and origin.strip() != "*"
    ]
    site_host = urlsplit(site.origin).netloc if site else None
    if site:
        origins = [site.origin]

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        with data_lock(data_dir):
            app.state.jobs = Jobs(data_dir, investigator)
            try:
                yield
            finally:
                await run_in_threadpool(app.state.jobs.close)

    app = FastAPI(
        lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False,
    )

    @app.middleware("http")
    async def protect_api(request: Request, call_next):
        host = request.headers.get("host", "").lower()
        if site:
            if request.scope["path"] == "/healthz" and request.method in ("GET", "HEAD"):
                return await call_next(request)
            if host != site_host:
                return error_response(400, "Connect using the configured Aegis domain.")
            if not site.authorized(request):
                response = error_response(401, "Sign in to Aegis to continue.")
                response.headers["WWW-Authenticate"] = 'Basic realm="Aegis", charset="UTF-8"'
                response.headers["Cache-Control"] = "no-store"
                return response
        elif host.split(":", 1)[0] not in ("localhost", "127.0.0.1"):
            return error_response(400, "Connect to Sleeper using localhost or 127.0.0.1.")
        if request.method == "POST" and "origin" in request.headers and request.headers["origin"] not in origins:
            return error_response(403, "This website isn't allowed to change investigations.")
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    if site is None:
        app.add_middleware(
            CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
        )

    @app.exception_handler(UserError)
    async def user_error(_request: Request, exc: UserError):
        return error_response(exc.status, str(exc))

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, exc: HTTPException):
        messages = {404: "That endpoint could not be found.", 405: "That request method isn't available here."}
        return error_response(exc.status_code, messages.get(exc.status_code, "Sleeper couldn't handle that request."))

    @app.exception_handler(Exception)
    async def internal_error(_request: Request, _exc: Exception):
        return error_response(500, "Sleeper couldn't handle that request. Try again or check the server log.")

    api = APIRouter(prefix="/api" if site else "")

    @api.get("/info")
    def info():
        return {"name": "Sleeper", "version": "0.1.0", "runOptions": list(RUN_OPTIONS), "exampleRepositories": [DEMO]}

    @api.get("/repositories/{owner}/{name}/versions")
    def versions(owner: str, name: str):
        repository = repository_name(f"{owner}/{name}")
        return {"versions": [item.public() for item in catalog.versions(repository)]}

    @api.get("/investigations")
    def investigations(request: Request):
        return {"investigations": request.app.state.jobs.list()}

    @api.post("/investigations", status_code=202)
    async def start(request: Request):
        content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
        if content_type != "application/json":
            raise UserError("Send the investigation as application/json.", 415)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > MAX_REQUEST:
                raise UserError("That investigation request is too large.", 413)
            body.extend(chunk)
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeError, ValueError, RecursionError) as exc:
            raise UserError("Send a valid JSON investigation request.") from exc
        selection = InvestigationRequest.parse(payload)
        return await run_in_threadpool(request.app.state.jobs.start, selection)

    @api.get("/investigations/{job_id}")
    def investigation(job_id: str, request: Request):
        return request.app.state.jobs.get(job_id)

    @api.post("/investigations/{job_id}/cancel")
    def cancel(job_id: str, request: Request):
        return request.app.state.jobs.cancel(job_id)

    @api.get("/benchmark")
    def benchmark():
        raise UserError("No recorded benchmark is available yet.", 404)

    app.include_router(api)
    if site:
        @app.api_route("/healthz", methods=["GET", "HEAD"])
        def health():
            result = {"status": "ok"}
            if site.release:
                result["release"] = site.release
            return result

        @app.api_route("/app", methods=["GET", "HEAD"], include_in_schema=False)
        def app_directory(request: Request):
            query = f"?{request.url.query}" if request.url.query else ""
            return RedirectResponse(f"/app/{query}", status_code=308)

        app.mount("/", StaticFiles(directory=site.frontend, html=True))
    return app
