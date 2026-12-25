from dataclasses import dataclass
from datetime import datetime, timezone
import re
from threading import Event


RUN_OPTIONS = (10, 20)
DEMO = "sleeper-local/colorkit-demo"
ACTIVE = ("queued", "running")
VARIANTS = ("baseline", "candidate", "ablated")


class UserError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


class Cancelled(Exception):
    pass


def check_cancelled(cancel: Event) -> None:
    if cancel.is_set():
        raise Cancelled


def utc_stamp(when: datetime | None = None) -> str:
    return (when or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def repository_name(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[\w-]{1,100}/[\w.-]{1,100}", value, re.ASCII):
        raise UserError("Enter a GitHub repository in owner/name format.")
    if not value.split("/")[1].strip("."):
        raise UserError("Enter a GitHub repository in owner/name format.")
    return value


def valid_version(value: object) -> bool:
    return isinstance(value, str) and 0 < len(value) <= 128 and value.isprintable() and value == value.strip()


@dataclass(frozen=True)
class InvestigationRequest:
    repository: str
    baseline: str
    candidate: str
    runs: int

    @classmethod
    def parse(cls, data: object) -> "InvestigationRequest":
        if not isinstance(data, dict):
            raise UserError("Send a repository, two versions and the number of runs.")
        repository = repository_name(data.get("repository"))
        baseline, candidate, runs = (data.get(key) for key in ("baseline", "candidate", "runs"))
        if not valid_version(baseline) or not valid_version(candidate):
            raise UserError("Choose two versions from the repository's version list.")
        if baseline == candidate:
            raise UserError("Choose different versions to compare.")
        if type(runs) is not int or runs not in RUN_OPTIONS:
            raise UserError("Choose one of the offered run counts.")
        return cls(repository, baseline, candidate, runs)


def initial_progress(runs: int) -> dict:
    return {
        "stage": "fetch",
        "runs": {
            variant: {"done": 0, "total": 0 if variant == "ablated" else runs}
            for variant in VARIANTS
        },
    }
