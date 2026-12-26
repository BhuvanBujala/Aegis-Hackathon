from contextlib import contextmanager
from dataclasses import dataclass
import json
import logging
import os
from pathlib import Path
from queue import Queue
import sqlite3
from threading import Condition, Event, Thread
from uuid import uuid4

from .core import Cancelled, InvestigationRequest, UserError, initial_progress, utc_stamp
from .investigate import Investigator
from .runner import CleanupError
from .sources import Version


log = logging.getLogger(__name__)
RESTARTED = "The server restarted during this check. Run it again."
SUMMARY = "id, repository, baseline, candidate, status, createdAt, verdict, headline"
NOT_FOUND = "That investigation could not be found."


@contextmanager
def data_lock(folder: Path):
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "owner.lock").open("a+b") as handle:
        try:
            if os.name == "nt":
                import msvcrt
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise UserError("Another Sleeper process is already using this data directory.", 503) from exc
        yield


@dataclass(frozen=True)
class Work:
    id: str
    request: InvestigationRequest
    selection: tuple[Version, Version] | None


class Jobs:
    def __init__(self, data_dir: Path, investigator: Investigator):
        self.investigator = investigator
        self.changed = Condition()
        self.pending: Queue[Work | None] = Queue()
        self.running: dict[str, Event] = {}
        self.stopping = False
        self.db = sqlite3.connect(data_dir / "jobs.sqlite3", check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        with self.db:
            self.db.execute("""
                CREATE TABLE IF NOT EXISTS investigations (
                    id TEXT PRIMARY KEY, repository TEXT NOT NULL, baseline TEXT NOT NULL, candidate TEXT NOT NULL,
                    status TEXT NOT NULL, createdAt TEXT NOT NULL, verdict TEXT, headline TEXT,
                    progress TEXT, report TEXT, error TEXT
                )
            """)
            self.db.execute(
                "UPDATE investigations SET status = 'failed', progress = NULL, error = ? WHERE status IN ('queued', 'running')",
                (RESTARTED,),
            )
        self.thread = Thread(target=self._work, name="sleeper-worker", daemon=True)
        self.thread.start()

    def close(self) -> None:
        with self.changed:
            self.stopping = True
            for cancel in self.running.values():
                cancel.set()
            self.pending.put(None)
        self.thread.join(timeout=25)
        if self.thread.is_alive():
            log.error("The investigation worker was still stopping when the server shut down.")
        else:
            self.db.close()

    def list(self) -> list[dict]:
        with self.changed:
            return [dict(row) for row in self.db.execute(
                f"SELECT {SUMMARY} FROM investigations ORDER BY createdAt DESC, rowid DESC"
            )]

    def get(self, job_id: str) -> dict:
        with self.changed:
            row = self.db.execute("SELECT * FROM investigations WHERE id = ?", (job_id,)).fetchone()
            if row is None:
                raise UserError(NOT_FOUND, 404)
            job = dict(row)
            for key in ("progress", "report"):
                if job[key] is not None:
                    job[key] = json.loads(job[key])
            return job

    def start(self, request: InvestigationRequest) -> dict:
        catalog = self.investigator.catalog
        cached = catalog.cached(request.repository)
        selection = catalog.select(request, cached) if cached is not None else None
        job = {
            "id": f"inv_{uuid4().hex}", "repository": request.repository, "baseline": request.baseline,
            "candidate": request.candidate, "status": "queued", "createdAt": utc_stamp(),
            "verdict": None, "headline": None, "progress": initial_progress(request.runs), "report": None, "error": None,
        }
        with self.changed:
            if self.stopping:
                raise UserError("The Sleeper server is shutting down. Try again shortly.", 503)
            with self.db:
                self.db.execute("""
                    INSERT INTO investigations (id, repository, baseline, candidate, status, createdAt, progress)
                    VALUES (:id, :repository, :baseline, :candidate, :status, :createdAt, :progress)
                """, {**job, "progress": json.dumps(job["progress"])})
            self.pending.put(Work(job["id"], request, selection))
        return job

    def cancel(self, job_id: str) -> dict:
        with self.changed:
            job = self.get(job_id)
            if job["status"] == "queued":
                self._finish(job_id, "cancelled")
            elif job["status"] == "running":
                self.running[job_id].set()
                if not self.changed.wait_for(lambda: job_id not in self.running, timeout=16):
                    raise UserError("The containers are still stopping. Check this investigation again shortly.", 503)
            return self.get(job_id)

    def _finish(self, job_id: str, status: str, report: dict | None = None, error: str | None = None) -> None:
        verdict = report["verdict"] if report is not None else {}
        with self.db:
            self.db.execute("""
                UPDATE investigations SET status = ?, verdict = ?, headline = ?, progress = NULL, report = ?, error = ?
                WHERE id = ?
            """, (status, verdict.get("status"), verdict.get("headline"), json.dumps(report) if report else None, error, job_id))

    def _progress(self, job_id: str, progress: dict) -> None:
        with self.changed, self.db:
            self.db.execute("UPDATE investigations SET progress = ? WHERE id = ?", (json.dumps(progress), job_id))

    def _work(self) -> None:
        try:
            if self.investigator.runner is not None:
                self.investigator.runner.cleanup_leftovers()
        except UserError:
            # The HTTP server can still serve saved reports while Docker is down.
            pass
        while (work := self.pending.get()) is not None:
            with self.changed:
                if self.stopping:
                    return
                with self.db:
                    started = self.db.execute(
                        "UPDATE investigations SET status = 'running' WHERE id = ? AND status = 'queued'", (work.id,),
                    )
                if not started.rowcount:
                    continue
                cancel = self.running[work.id] = Event()
            self._run(work, cancel)

    def _run(self, work: Work, cancel: Event) -> None:
        report = None
        error = None
        cleanup_failed = False
        try:
            report = self.investigator.investigate(
                work.id, work.request, lambda progress: self._progress(work.id, progress), cancel, work.selection,
            )
        except Cancelled:
            cancel.set()
        except CleanupError as exc:
            cleanup_failed = True
            error = str(exc)
        except UserError as exc:
            error = str(exc)
        except Exception:
            log.exception("Investigation %s failed", work.id)
            error = "Sleeper couldn't finish this investigation. Try again or check the server log."

        with self.changed:
            try:
                if cancel.is_set() and not cleanup_failed:
                    self._finish(work.id, "failed" if self.stopping else "cancelled", error=RESTARTED if self.stopping else None)
                elif error:
                    self._finish(work.id, "failed", error=error)
                else:
                    self._finish(work.id, "done", report=report)
            finally:
                del self.running[work.id]
                self.changed.notify_all()
