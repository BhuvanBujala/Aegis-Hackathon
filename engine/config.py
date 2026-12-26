"""Read local backend settings and locate its persistent data."""

import os
from pathlib import Path

from dotenv import load_dotenv


ENGINE_DIR = Path(__file__).resolve().parent
ENV_FILE = ENGINE_DIR / ".env"


def backend_data_dir() -> Path:
    """Load local defaults while preserving the process environment."""
    load_dotenv(ENV_FILE, override=False, interpolate=False, encoding="utf-8-sig")
    return Path(os.environ.get("AEGIS_DATA_DIR", ENGINE_DIR / ".data")).resolve()
