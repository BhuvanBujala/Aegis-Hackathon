"""Choose the same build entry point in both source snapshots."""

import ast
from dataclasses import dataclass
import json
from pathlib import Path
import re
import xml.etree.ElementTree as XML

try:
    import tomllib
except ModuleNotFoundError:
    import tomli as tomllib

from .core import UserError


@dataclass(frozen=True)
class Profile:
    key: str
    ecosystem: str
    build: str
    seconds: int
    memory: int
    markers: tuple[str, ...]


PROFILES = (
    Profile("python", "Python", "pip source install", 60, 512, ("pyproject.toml", "setup.py")),
    Profile("node", "JavaScript / TypeScript", "package-manager install and build script", 90, 768, ("package.json",)),
    Profile("go", "Go", "Go module build", 90, 768, ("go.mod",)),
    Profile("rust", "Rust", "Cargo build", 90, 768, ("Cargo.toml",)),
    Profile("maven", "Java / JVM", "Maven package lifecycle", 110, 896, ("pom.xml",)),
    Profile("gradle", "Java / JVM", "Gradle assemble", 110, 896, ("settings.gradle.kts", "settings.gradle", "build.gradle.kts", "build.gradle")),
    Profile("dotnet", ".NET", ".NET project or solution build", 110, 896, ("*.sln", "*.slnx", "*.csproj", "*.fsproj", "*.vbproj")),
    Profile("ruby", "Ruby", "RubyGems build and install or Bundler install", 70, 640, ("*.gemspec", "Gemfile")),
    Profile("php", "PHP", "Composer install", 75, 640, ("composer.json",)),
    Profile("cmake", "C / C++", "CMake configure and build", 90, 768, ("CMakeLists.txt",)),
    Profile("make", "Make", "Make build", 90, 768, ("Makefile", "makefile", "GNUmakefile")),
)
IGNORED_FOLDERS = {".git", ".github", ".yarn", "vendor", "node_modules", "tests", "test", "docs", "target", "dist"}
READ_LIMIT = 4 * 1024 * 1024
PACKAGE_NAME = re.compile(r"[A-Za-z0-9_@][A-Za-z0-9._@/+:-]{0,199}")


@dataclass(frozen=True)
class Project:
    profile: Profile
    folder: str
    manifest: str
    name: str | None = None
    version: str | None = None

    @property
    def path(self) -> str:
        return (Path(self.folder) / self.manifest).as_posix()


def read_text(path: Path, limit: int = READ_LIMIT) -> str:
    try:
        if path.is_file() and path.stat().st_size <= limit:
            return path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        pass
    return ""


def json_object(path: Path) -> dict:
    try:
        value = json.loads(read_text(path))
        return value if isinstance(value, dict) else {}
    except (ValueError, RecursionError):
        return {}


def toml_object(path: Path) -> dict:
    try:
        return tomllib.loads(read_text(path))
    except (ValueError, RecursionError):
        return {}


def xml_document(path: Path) -> XML.Element | None:
    text = read_text(path)
    if not text or re.search(r"<!\s*(DOCTYPE|ENTITY)", text, re.I):
        return None
    try:
        root = XML.fromstring(text)
    except (XML.ParseError, RecursionError):
        return None
    for node in root.iter():
        node.tag = node.tag.rsplit("}", 1)[-1]
    return root


def object_field(data: object, key: str) -> dict:
    value = data.get(key) if isinstance(data, dict) else None
    return value if isinstance(value, dict) else {}


def setup_values(path: Path) -> dict:
    try:
        tree = ast.parse(read_text(path, 128 * 1024))
    except (SyntaxError, ValueError, RecursionError):
        return {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = node.func.id if isinstance(node.func, ast.Name) else getattr(node.func, "attr", None)
        if name == "setup":
            values = {}
            for item in node.keywords:
                if item.arg not in ("name", "version", "install_requires", "setup_requires"):
                    continue
                try:
                    values[item.arg] = ast.literal_eval(item.value)
                except (ValueError, TypeError, SyntaxError, RecursionError):
                    pass
            return values
    return {}


def identity(project: Project, root: Path) -> Project:
    folder = root / project.folder
    manifest = folder / project.manifest
    key = project.profile.key
    name, version = None, None
    if key == "python":
        config = toml_object(folder / "pyproject.toml")
        data = object_field(config, "project") or object_field(object_field(config, "tool"), "poetry")
        setup = setup_values(folder / "setup.py")
        name, version = data.get("name") or setup.get("name"), data.get("version") or setup.get("version")
    elif key in ("node", "php"):
        data = json_object(manifest)
        name, version = data.get("name"), data.get("version")
    elif key == "rust":
        data = object_field(toml_object(manifest), "package")
        name, version = data.get("name"), data.get("version")
    elif key == "go":
        match = re.search(r"^\s*module\s+\"?([^\s\"]+)", read_text(manifest), re.M)
        name = match[1] if match else None
    elif key == "maven":
        data = xml_document(manifest)
        if data is not None:
            group = data.findtext("groupId") or data.findtext("parent/groupId")
            artifact = data.findtext("artifactId")
            if group and artifact:
                name = f"{group}:{artifact}"
            version = data.findtext("version") or data.findtext("parent/version")
    elif key == "dotnet":
        data = xml_document(manifest)
        if data is not None:
            name = data.findtext(".//PackageId") or manifest.stem
            version = data.findtext(".//PackageVersion") or data.findtext(".//Version")
    elif key == "ruby" and manifest.suffix == ".gemspec":
        text = read_text(manifest)
        matched = re.search(r"\.name\s*=\s*['\"]([^'\"]+)['\"]", text)
        name = matched[1] if matched else manifest.stem
        matched = re.search(r"\.version\s*=\s*['\"]([^'\"]+)['\"]", text)
        version = matched[1] if matched else None
    name = name if isinstance(name, str) and PACKAGE_NAME.fullmatch(name) else None
    version = version if isinstance(version, str) and re.fullmatch(r"[vV]?\d[0-9A-Za-z.!+_-]{0,127}", version) else None
    return Project(project.profile, project.folder, project.manifest, name, version)


def project_entries(root: Path) -> dict[tuple[str, str], Project]:
    folders = {root}
    for path in root.rglob("*"):
        relative = path.relative_to(root)
        if path.is_dir() and len(relative.parts) <= 4 and not any(
            part in IGNORED_FOLDERS or part.startswith(".") for part in relative.parts
        ):
            folders.add(path)
    entries = {}
    for folder in folders:
        relative = folder.relative_to(root).as_posix()
        for profile in PROFILES:
            for marker in profile.markers:
                if "*" in marker:
                    matches = sorted(path.name for path in folder.glob(marker) if path.is_file())
                    if not matches:
                        continue
                    manifest = matches[0]
                elif (folder / marker).is_file():
                    manifest = marker
                else:
                    continue
                if marker == "pyproject.toml" and not (folder / "setup.py").is_file():
                    config = toml_object(folder / marker)
                    if config and not ("build-system" in config or "project" in config or object_field(
                        object_field(config, "tool"), "poetry"
                    )):
                        continue
                entries[(relative, profile.key)] = Project(profile, relative, manifest)
                break
    return entries


def select_projects(baseline: Path, candidate: Path) -> tuple[Project, Project]:
    old, new = project_entries(baseline), project_entries(candidate)
    order = {profile.key: index for index, profile in enumerate(PROFILES)}
    shared = old.keys() & new.keys()
    if not shared:
        raise UserError(
            "The two versions need a shared build manifest. Sleeper supports Python, Node.js, Go, Rust, "
            "Maven, Gradle, .NET, Ruby, Composer, CMake and Make projects."
        )
    key = min(shared, key=lambda item: (item[0] != ".", item[0].count("/"), order[item[1]], item[0]))
    return identity(old[key], baseline), identity(new[key], candidate)
