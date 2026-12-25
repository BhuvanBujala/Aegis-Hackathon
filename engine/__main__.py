import argparse
import json
import os
from pathlib import Path
import sys
from threading import Event
from uuid import uuid4

from .ai import Reviewer
from .core import RUN_OPTIONS, InvestigationRequest, UserError
from .investigate import Investigator
from .jobs import data_lock
from .runner import DockerRunner
from .sources import Catalog


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m engine", description="Run the Sleeper backend or check a release pair.")
    commands = parser.add_subparsers(dest="command")
    serve = commands.add_parser("serve", help="start the localhost HTTP server")
    serve.add_argument("--port", type=int, default=8000)
    check = commands.add_parser("check", help="run an investigation and print its report")
    check.add_argument("repository")
    check.add_argument("baseline")
    check.add_argument("candidate")
    check.add_argument("--runs", type=int, choices=RUN_OPTIONS, default=RUN_OPTIONS[0])
    args = parser.parse_args()

    data_dir = Path(os.environ.get("AEGIS_DATA_DIR", Path(__file__).with_name(".data"))).resolve()
    cache_dir = os.environ.get("AEGIS_DEPENDENCY_CACHE_DIR")
    cache = Path(cache_dir) if cache_dir else None
    try:
        catalog = Catalog(os.environ.get("AEGIS_GITHUB_TOKEN"), proxy_url=os.environ.get("AEGIS_GITHUB_PROXY"))
        if args.command == "check":
            request = InvestigationRequest.parse(vars(args))
            cli_dir = data_dir / "cli"
            with data_lock(cli_dir):
                investigator = Investigator(
                    catalog, DockerRunner(cli_dir, cache_dir=cache), data_dir / "evidence", Reviewer.from_environment(),
                    data_dir / "learning",
                )
                report = investigator.investigate(f"cli_{uuid4().hex}", request, lambda _: None, Event())
            print(json.dumps(report, indent=2))
        else:
            import uvicorn
            from .server import create_app

            investigator = Investigator(
                catalog, DockerRunner(data_dir, cache_dir=cache), data_dir / "evidence", Reviewer.from_environment(),
                data_dir / "learning",
            )
            uvicorn.run(
                create_app(investigator, data_dir), host="127.0.0.1", port=getattr(args, "port", 8000),
                access_log=False, proxy_headers=False,
            )
        return 0
    except KeyboardInterrupt:
        return 130
    except UserError as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
