"""Run the selected ecosystem's commands as the unprivileged package user."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


CACHE = "/work/cache"
INSTALL = "/work/install"
PYTHON = "/usr/local/bin/python"


def node_commands(folder: Path) -> list[list[str]]:
    manifest = json.loads((folder / "package.json").read_text(encoding="utf-8"))
    manager = str(manifest.get("packageManager", ""))
    if manager.startswith("pnpm@") or (folder / "pnpm-lock.yaml").is_file():
        tool = "/opt/sleeper-js/node_modules/.bin/pnpm"
        install = [tool, "install", "--offline", "--store-dir", f"{CACHE}/pnpm"]
        if (folder / "pnpm-lock.yaml").is_file():
            install.append("--frozen-lockfile")
    elif manager.startswith("yarn@") or (folder / "yarn.lock").is_file():
        is_classic = manager.startswith("yarn@1.") or (
            not manager and not (folder / ".yarnrc.yml").is_file()
        )
        if is_classic:
            tool = "/opt/sleeper-yarn1/node_modules/.bin/yarn"
            install = [tool, "install", "--offline", "--frozen-lockfile", "--cache-folder", f"{CACHE}/yarn"]
        else:
            tool = "/opt/sleeper-js/node_modules/.bin/yarn"
            install = [tool, "install"]
            if (folder / "yarn.lock").is_file():
                install.append("--immutable")
            os.environ["YARN_ENABLE_GLOBAL_CACHE"] = "0"
            if not (folder / ".yarn/cache").is_dir():
                os.environ["YARN_CACHE_FOLDER"] = f"{CACHE}/yarn"
    else:
        tool = "npm"
        action = "ci" if (folder / "package-lock.json").is_file() or (folder / "npm-shrinkwrap.json").is_file() else "install"
        install = [tool, action, "--offline", "--no-audit", "--no-fund", "--cache", f"{CACHE}/npm"]
    commands = [install]
    if isinstance(manifest.get("scripts"), dict) and isinstance(manifest["scripts"].get("build"), str):
        commands.append([tool, "run", "build"])
    return commands


def commands(profile: str, folder: Path, manifest: str) -> list[list[str]]:
    match profile:
        case "python":
            wheels = f"{CACHE}/wheels"
            build_options = ["--find-links", wheels] if Path(wheels).is_dir() else ["--no-build-isolation"]
            return [[
                PYTHON, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check",
                "--no-input", "install", "--no-index", *build_options, "--no-deps",
                "--no-cache-dir", "--prefix", INSTALL, "--report", "/work/pip-results/pip.json", str(folder),
            ]]
        case "node":
            return node_commands(folder)
        case "go":
            return [["go", "build", "./..."]]
        case "rust":
            return [["cargo", "build", "--offline", "--target-dir", f"{INSTALL}/cargo-target"]]
        case "maven":
            return [[
                "mvn", "--batch-mode", "--offline", "--no-transfer-progress", "--file", str(folder / manifest),
                f"-Dmaven.repo.local={CACHE}/maven", "-DskipTests", "package",
            ]]
        case "gradle":
            return [["gradle", "--offline", "--no-daemon", "--max-workers=1", "--console=plain", "assemble"]]
        case "ruby":
            if manifest.endswith(".gemspec"):
                gem = f"{INSTALL}/package.gem"
                return [
                    ["gem", "build", str(folder / manifest), "--output", gem],
                    ["gem", "install", "--local", "--ignore-dependencies", "--no-document", "--install-dir", INSTALL, gem],
                ]
            bundler = shutil.which("bundle") or shutil.which("bundle3.3") or "bundle"
            return [[bundler, "install", "--local", "--jobs", "1"]]
        case "php":
            return [["composer", "--no-interaction", "install", "--no-progress"]]
        case "dotnet":
            return [["dotnet", "build", str(folder / manifest), "--nologo", "--disable-build-servers", "--ignore-failed-sources"]]
        case "cmake":
            build = f"{INSTALL}/cmake"
            return [["cmake", "-S", str(folder), "-B", build], ["cmake", "--build", build, "--parallel", "1"]]
        case "make":
            return [["make", "--jobs=1"]]
        case _:
            raise ValueError("Unknown runner profile")


def main() -> int:
    profile, manifest = sys.argv[1:3]
    for command in commands(profile, Path.cwd(), manifest):
        result = subprocess.run(command, check=False)
        if result.returncode:
            return result.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
