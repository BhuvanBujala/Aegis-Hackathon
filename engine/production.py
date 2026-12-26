"""Serve the compiled site and its API from one Railway service."""

from functools import partial
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

import uvicorn

from .ai import Reviewer
from .core import UserError
from .investigate import Investigator
from .railway_runner import railway_runner
from .server import HostedSite, create_app
from .sources import Catalog


def public_origin() -> str:
    origin = os.environ.get("AEGIS_PUBLIC_ORIGIN")
    domain = os.environ.get("RAILWAY_PUBLIC_DOMAIN")
    if not origin and domain:
        origin = f"https://{domain}"
    try:
        url = urlsplit(origin or "")
        if (
            url.scheme == "https" and url.path in ("", "/") and not url.query and not url.fragment
            and re.fullmatch(r"[a-zA-Z0-9.-]+", url.netloc)
        ):
            return f"https://{url.netloc.lower()}"
    except ValueError:
        pass
    raise UserError("Generate a Railway public domain or set AEGIS_PUBLIC_ORIGIN to the site's HTTPS origin.")


def prepare_data_dir(data_dir: Path) -> None:
    mount = os.environ.get("RAILWAY_VOLUME_MOUNT_PATH")
    if os.environ.get("RAILWAY_SERVICE_ID") and (not mount or not data_dir.is_relative_to(Path(mount).resolve())):
        raise UserError("Mount a Railway volume at /data for Aegis investigation history and evidence.")
    data_dir.mkdir(parents=True, exist_ok=True)
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        import pwd

        user = pwd.getpwnam("aegis")
        os.chown(data_dir, user.pw_uid, user.pw_gid)
        os.setgroups([])
        os.setgid(user.pw_gid)
        os.setuid(user.pw_uid)
    os.umask(0o077)


def main() -> int:
    try:
        origin = public_origin()
        user = os.environ.get("AEGIS_ADMIN_USER", "aegis")
        password = os.environ.get("AEGIS_ADMIN_PASSWORD", "")
        credentials = f"{user}:{password}".encode()
        if not re.fullmatch(r"[!-9;-~]+", user) or not password.strip() or len(credentials) > 3000:
            raise UserError("Set AEGIS_ADMIN_PASSWORD and, optionally, an AEGIS_ADMIN_USER without spaces or colons.")
        token = os.environ.get("RAILWAY_TOKEN")
        if not token:
            raise UserError("Set RAILWAY_TOKEN to a project token for this Railway environment.")
        port = os.environ.get("PORT", "8080")
        if not re.fullmatch(r"[0-9]{1,5}", port) or not 1 <= int(port) <= 65535:
            raise UserError("Set PORT to a valid TCP port.")
        data_dir = Path(os.environ.get("AEGIS_DATA_DIR", "/data")).resolve()
        prepare_data_dir(data_dir)
        frontend = Path(__file__).resolve().parents[1] / "web" / "dist"
        catalog = Catalog(os.environ.get("AEGIS_GITHUB_TOKEN"), proxy_url=os.environ.get("AEGIS_GITHUB_PROXY"))
        investigator = Investigator(
            catalog, None, data_dir / "evidence", Reviewer.from_environment(), data_dir / "learning",
            runner_factory=partial(railway_runner, data_dir, token),
        )
        release = os.environ.get("RAILWAY_GIT_COMMIT_SHA") or os.environ.get("AEGIS_RELEASE")
        site = HostedSite(origin, credentials, frontend, release)
        uvicorn.run(
            create_app(investigator, data_dir, site=site), host="0.0.0.0", port=int(port),
            access_log=False, proxy_headers=False,
        )
    except (UserError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
