from contextlib import asynccontextmanager
import json
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .core import RUN_OPTIONS, InvestigationRequest, UserError, repository_name
from .investigate import Investigator
from .jobs import Jobs, data_lock


DEFAULT_ORIGINS = ",".join(
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 4173)
)
MAX_REQUEST = 4096


def error_response(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": {"message": message}}, status_code=status)


def create_app(investigator: Investigator, data_dir: Path, allowed_origins: list[str] | None = None) -> FastAPI:
    catalog = investigator.catalog
    origins = allowed_origins if allowed_origins is not None else [
        origin.strip() for origin in os.environ.get("AEGIS_ORIGINS", DEFAULT_ORIGINS).split(",")
        if origin.strip() and origin.strip() != "*"
    ]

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
    async def protect_local_api(request: Request, call_next):
        host = request.headers.get("host", "").split(":", 1)[0].lower()
        if host not in ("localhost", "127.0.0.1"):
            return error_response(400, "Connect to Sleeper using localhost or 127.0.0.1.")
        if request.method == "POST" and "origin" in request.headers and request.headers["origin"] not in origins:
            return error_response(403, "This website isn't allowed to change investigations.")
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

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

    @app.get("/info")
    def info():
        return {"name": "Sleeper", "version": "0.1.0", "runOptions": list(RUN_OPTIONS), "exampleRepositories": catalog.examples}

    @app.get("/repositories/{owner}/{name}/versions")
    def versions(owner: str, name: str):
        repository = repository_name(f"{owner}/{name}")
        return {"versions": [item.public() for item in catalog.versions(repository)]}

    @app.get("/investigations")
    def investigations(request: Request):
        return {"investigations": request.app.state.jobs.list()}

    @app.post("/investigations", status_code=202)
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

    @app.get("/investigations/{job_id}")
    def investigation(job_id: str, request: Request):
        return request.app.state.jobs.get(job_id)

    @app.post("/investigations/{job_id}/cancel")
    def cancel(job_id: str, request: Request):
        return request.app.state.jobs.cancel(job_id)

    @app.get("/benchmark")
    def benchmark():
        raise UserError("No recorded benchmark is available yet.", 404)

    return app
