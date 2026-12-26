from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
import re

from packaging.requirements import InvalidRequirement, Requirement
from packaging.utils import canonicalize_name
import yaml

from .projects import Project, json_object, object_field, read_text, setup_values, toml_object, xml_document


NAME = re.compile(r"[A-Za-z0-9_@][A-Za-z0-9._@/+:-]{0,199}")
VERSION = re.compile(r"[vV]?[0-9][0-9A-Za-z.!+_-]{0,127}")
SEMVER = re.compile(r"v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.+-]+)?")
PUBLISH_STEP = re.compile(r"\b(?:npm publish|pnpm publish|cargo publish|twine upload|dotnet nuget push|gem push|mvn deploy|gh release)\b")
PUBLISH_ACTIONS = ("pypi-publish", "release-action", "upload-release-asset", "action-gh-release", "publish-crate")
OSV_ECOSYSTEM = {
    "python": "PyPI", "node": "npm", "go": "Go", "rust": "crates.io", "maven": "Maven",
    "gradle": "Maven", "dotnet": "NuGet", "ruby": "RubyGems", "php": "Packagist",
}


@dataclass(frozen=True)
class Dependency:
    ecosystem: str
    name: str
    scope: str
    requirement: str
    version: str | None


def yaml_object(path: Path) -> dict:
    try:
        data = yaml.safe_load(read_text(path))
        return data if isinstance(data, dict) else {}
    except (yaml.YAMLError, ValueError, RecursionError):
        return {}


def collect(root: Path, project: Project) -> tuple[Dependency, ...]:
    key = project.profile.key
    ecosystem = OSV_ECOSYSTEM.get(key)
    if ecosystem is None:
        return ()
    folder = root / project.folder
    found: set[Dependency] = set()

    def add(name, requirement, scope="declared", *, pinned=False):
        if not isinstance(name, str) or not NAME.fullmatch(name) or not isinstance(requirement, str):
            return
        if ecosystem == "PyPI":
            name = canonicalize_name(name)
        version = requirement if pinned and VERSION.fullmatch(requirement) else None
        if version and ecosystem in ("npm", "Packagist"):
            version = version.removeprefix("v")
        found.add(Dependency(ecosystem, name, scope, requirement[:160], version))

    def add_map(values, scope):
        for name, value in values.items():
            if isinstance(value, dict):
                value = value.get("version")
            add(name, value, scope, pinned=isinstance(value, str) and bool(SEMVER.fullmatch(value)))

    def python_requirements(values, scope):
        if not isinstance(values, (list, tuple)):
            return
        for value in values:
            if not isinstance(value, str) or len(value) > 1600:
                continue
            try:
                spec = Requirement(value)
            except InvalidRequirement:
                continue
            specs = list(spec.specifier)
            if not spec.marker and len(specs) == 1 and specs[0].operator == "==" and VERSION.fullmatch(specs[0].version):
                add(spec.name, specs[0].version, scope, pinned=True)
            elif not spec.url:
                add(spec.name, str(spec.specifier) or "*", scope)

    match key:
        case "python":
            config = toml_object(folder / "pyproject.toml")
            data = object_field(config, "project")
            python_requirements(data.get("dependencies"), "declared")
            for values in object_field(data, "optional-dependencies").values():
                python_requirements(values, "optional")
            python_requirements(object_field(config, "build-system").get("requires"), "build")
            add_map(object_field(object_field(object_field(config, "tool"), "poetry"), "dependencies"), "declared")
            setup = setup_values(folder / "setup.py")
            python_requirements(setup.get("install_requires"), "declared")
            python_requirements(setup.get("setup_requires"), "build")
            for requirements in ("requirements.txt", "requirements-dev.txt"):
                python_requirements(read_text(folder / requirements).splitlines(), requirements)
            for name in ("uv.lock", "poetry.lock", "pdm.lock", "pylock.toml"):
                data = toml_object(folder / name)
                packages = data.get("package", data.get("packages"))
                for package in packages if isinstance(packages, list) else ():
                    if isinstance(package, dict):
                        add(package.get("name"), package.get("version"), "locked", pinned=True)
        case "node":
            data = json_object(folder / "package.json")
            for scope in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"):
                add_map(object_field(data, scope), scope)
            for lock in ("package-lock.json", "npm-shrinkwrap.json"):
                packages = object_field(json_object(folder / lock), "packages")
                for path, entry in packages.items():
                    if isinstance(entry, dict) and "node_modules/" in path and not entry.get("link"):
                        add(path.rsplit("node_modules/", 1)[1], entry.get("version"), "locked", pinned=True)
            for entry in object_field(yaml_object(folder / "pnpm-lock.yaml"), "packages"):
                name, delimiter, version = entry.lstrip("/").split("(", 1)[0].rpartition("@")
                if delimiter and name:
                    add(name, version, "locked", pinned=True)
            name = None
            for line in read_text(folder / "yarn.lock").splitlines():
                if line and not line[0].isspace():
                    match = re.match(r"""^["']?(@[^/@\s"']+/[^@\s"']+|[^@\s"']+)@""", line)
                    name = match[1] if match else None
                elif name and (match := re.match(r"""^\s+version(?::|\s)\s*["']?([^\s"']+)""", line)):
                    add(name, match[1], "locked", pinned=True)
        case "go":
            text = read_text(folder / "go.mod")
            for block in re.findall(r"(?m)^\s*require\s*(\([^)]*\)|[^(\n]+)", text):
                for match in re.finditer(r"(?m)^\s*([A-Za-z0-9_./-]+)\s+(v[^\s/]+)", block.strip("()\n ")):
                    add(match[1], match[2], pinned=True)
        case "rust":
            data = toml_object(folder / "Cargo.toml")
            for scope in ("dependencies", "dev-dependencies", "build-dependencies"):
                add_map(object_field(data, scope), scope)
            packages = toml_object(folder / "Cargo.lock").get("package")
            for package in packages if isinstance(packages, list) else ():
                if isinstance(package, dict) and str(package.get("source", "")).startswith("registry+"):
                    add(package.get("name"), package.get("version"), "locked", pinned=True)
        case "maven":
            data = xml_document(folder / "pom.xml")
            if data is not None:
                properties = {node.tag: node.text for node in data.findall("./properties/*")}
                for dependency in data.findall("./dependencies/dependency"):
                    group, artifact = dependency.findtext("groupId"), dependency.findtext("artifactId")
                    version = dependency.findtext("version") or "*"
                    if version.startswith(") and version.endswith("):
                        version = properties.get(version[2:-1], "*")
                    if group and artifact:
                        add(f"{group}:{artifact}", version, dependency.findtext("scope") or "declared", pinned=True)
        case "gradle":
            for filename in ("build.gradle", "build.gradle.kts"):
                for match in re.finditer(
                    r"""(?m)\b(implementation|api|compileOnly|runtimeOnly|testImplementation|classpath)\s*\(?\s*["']"""
                    r"""([A-Za-z0-9._-]+:[A-Za-z0-9._-]+):([^"'\s]+)["']""", read_text(folder / filename),
                ):
                    add(match[2], match[3], match[1], pinned=True)
            for match in re.finditer(r"(?m)^([^:\s]+:[^:\s]+):([^\s=]+)=", read_text(folder / "gradle.lockfile")):
                add(match[1], match[2], "locked", pinned=True)
        case "dotnet":
            manifests = [folder / project.manifest, folder / "Directory.Packages.props"]
            if project.manifest.endswith((".sln", ".slnx")):
                manifests.extend(sorted(folder.glob("*/*.*proj"))[:24])
            for manifest in manifests:
                data = xml_document(manifest)
                if data is None:
                    continue
                for tag in ("PackageReference", "PackageVersion"):
                    for node in data.findall(f".//{tag}"):
                        add(
                            node.attrib.get("Include") or node.attrib.get("Update"),
                            node.attrib.get("Version") or node.findtext("Version") or "*", pinned=True,
                        )
            for path in {folder / "packages.lock.json", *(item.parent / "packages.lock.json" for item in manifests)}:
                for packages in object_field(json_object(path), "dependencies").values():
                    if isinstance(packages, dict):
                        for name, metadata in packages.items():
                            if isinstance(metadata, dict) and metadata.get("type") != "Project":
                                add(name, metadata.get("resolved"), "locked", pinned=True)
        case "ruby":
            for match in re.finditer(r"""(?m)^\s*gem\s+['"]([^'"]+)['"](?:,\s*['"]([^'"]+)['"])?""", read_text(folder / "Gemfile")):
                add(match[1], match[2] or "*", pinned=True)
            for section in re.findall(r"(?ms)^GEM\n(.*?)(?=^[A-Z]|\Z)", read_text(folder / "Gemfile.lock")):
                for match in re.finditer(r"(?m)^ {4}([-\w.]+) \(([^\s)]+)\)$", section):
                    add(match[1], match[2], "locked", pinned=True)
        case "php":
            data = json_object(folder / "composer.json")
            for scope in ("require", "require-dev"):
                add_map({name: value for name, value in object_field(data, scope).items() if "/" in name}, scope)
            lock = json_object(folder / "composer.lock")
            for scope in ("packages", "packages-dev"):
                packages = lock.get(scope)
                for package in packages if isinstance(packages, list) else ():
                    if isinstance(package, dict):
                        add(package.get("name"), package.get("version"), "locked", pinned=True)
    return tuple(sorted(found, key=lambda item: (item.name, item.scope, item.requirement, item.version or "")))[:2000]


def delta(baseline: tuple[Dependency, ...], candidate: tuple[Dependency, ...]) -> dict:
    def by_package(deps):
        result = {}
        for dep in deps:
            result.setdefault(dep.name, []).append(asdict(dep))
        return result

    old, new = by_package(baseline), by_package(candidate)
    return {
        "added": {name: new[name] for name in sorted(new.keys() - old.keys())},
        "removed": {name: old[name] for name in sorted(old.keys() - new.keys())},
        "changed": {
            name: {"baseline": old[name], "candidate": new[name]}
            for name in sorted(old.keys() & new.keys()) if old[name] != new[name]
        },
    }


def publishing_workflows(root: Path) -> dict[str, dict]:
    workflows = {}
    for path in sorted((root / ".github" / "workflows").glob("*.y*ml"))[:100]:
        text = read_text(path, 128 * 1024)
        if not text:
            continue
        config = yaml_object(path)
        jobs = object_field(config, "jobs")
        steps = (
            step for job in jobs.values() if isinstance(job, dict) and isinstance(job.get("steps"), list)
            for step in job["steps"] if isinstance(step, dict)
        )
        actions, commands = set(), set()
        for step in steps:
            uses = step.get("uses")
            if isinstance(uses, str) and len(uses) < 180 and NAME.fullmatch(uses):
                actions.add(uses)
            command = step.get("run")
            if isinstance(command, str):
                commands.update(PUBLISH_STEP.findall(command))
        permissions = config.get("permissions")
        triggers = config.get("on", config.get(True))
        workflows[path.relative_to(root).as_posix()] = {
            "sha256": sha256(text.encode("utf-8")).hexdigest(),
            "actions": sorted(actions),
            "publishes": bool(commands or any(marker in action for action in actions for marker in PUBLISH_ACTIONS)),
            "publishCommands": sorted(commands),
            "triggers": sorted(str(trigger) for trigger in triggers if isinstance(trigger, str)) if isinstance(triggers, (dict, list)) else (
                [triggers] if isinstance(triggers, str) else []
            ),
            "permissions": permissions if isinstance(permissions, str) else {
                name: value for name, value in permissions.items() if isinstance(name, str) and isinstance(value, str)
            } if isinstance(permissions, dict) else {},
        }
    return workflows


def workflow_delta(baseline: Path, candidate: Path) -> list[dict]:
    old, new = publishing_workflows(baseline), publishing_workflows(candidate)
    return [
        {"path": path, "baseline": old.get(path), "candidate": new.get(path)}
        for path in sorted(old.keys() | new.keys()) if old.get(path) != new.get(path)
    ]
