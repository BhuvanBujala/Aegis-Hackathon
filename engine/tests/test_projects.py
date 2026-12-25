from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
import unittest

from engine.core import UserError
from engine.projects import select_projects
from engine.runner import DockerRunner


FIXTURES = {
    "python": {
        "setup.py": 'from setuptools import setup\nsetup(name="example", version="1", py_modules=["example"])\n',
        "example.py": "value = 1\n",
    },
    "node": {
        "package.json": '{"name":"example","version":"1.0.0","scripts":{"build":"node build.js"}}',
        "build.js": "require('node:fs').writeFileSync('build.txt', 'local build')\n",
    },
    "pnpm": {"package.json": '{"name":"example","version":"1.0.0","packageManager":"pnpm@10.11.0"}'},
    "yarn": {"package.json": '{"name":"example","version":"1.0.0","packageManager":"yarn@1.22.22"}'},
    "yarn-modern": {"package.json": '{"name":"example","version":"1.0.0","packageManager":"yarn@4.9.2"}'},
    "go": {
        "go.mod": "module example.com/example\n\ngo 1.23.0\n",
        "example.go": 'package example\nimport "fmt"\nfunc Value() string { return fmt.Sprint(1) }\n',
    },
    "rust": {"Cargo.toml": '[package]\nname="example"\nversion="1.0.0"\nedition="2021"\n',
             "src/lib.rs": "pub fn value() -> u32 { 1 }\n"},
    "maven": {
        "pom.xml": "<project><modelVersion>4.0.0</modelVersion><groupId>local.example</groupId>"
                   "<artifactId>example</artifactId><version>1</version><properties>"
                   "<maven.compiler.source>17</maven.compiler.source><maven.compiler.target>17</maven.compiler.target>"
                   "</properties></project>",
        "src/main/java/Example.java": "public class Example { public static int value() { return 1; } }\n",
    },
    "gradle": {"settings.gradle": "rootProject.name = 'example'\n", "build.gradle": "plugins { id 'java' }\n",
               "src/main/java/Example.java": "public class Example {}\n"},
    "dotnet": {
        "Example.csproj": '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework>'
                          "</PropertyGroup></Project>",
        "Example.cs": "public class Example { public int Value => 1; }\n",
    },
    "ruby": {
        "example.gemspec": "Gem::Specification.new do |s|\n  s.name = 'example'\n  s.version = '1.0.0'\n"
                           "  s.summary = 'Offline example'\n  s.authors = ['Fixture']\n  s.files = ['example.rb']\nend\n",
        "example.rb": "VALUE = 1\n",
    },
    "bundler": {"Gemfile": 'source "https://rubygems.org"\n'},
    "php": {"composer.json": '{"name":"sleeper/example","version":"1.0.0","description":"Offline example"}'},
    "cmake": {"CMakeLists.txt": "cmake_minimum_required(VERSION 3.16)\nproject(example C)\nadd_executable(example main.c)\n",
              "main.c": "int main(void) { return 0; }\n"},
    "make": {"Makefile": "all:\n\tprintf 'offline build' > result.txt\n"},
}


def fixture(folder: Path, files: dict[str, str]) -> None:
    for name, text in files.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")


class ProjectsTest(unittest.TestCase):
    def test_detects_matching_nested_project_for_each_profile(self):
        for kind, files in FIXTURES.items():
            with self.subTest(kind=kind), TemporaryDirectory() as temp:
                old, new = Path(temp) / "old", Path(temp) / "new"
                fixture(old / "packages" / "selected", files)
                fixture(new / "packages" / "selected", files)
                baseline, candidate = select_projects(old, new)
                expected = {"pnpm": "node", "yarn": "node", "yarn-modern": "node", "bundler": "ruby"}.get(kind, kind)
                self.assertEqual((baseline.profile.key, candidate.profile.key), (expected, expected))
                self.assertEqual(candidate.folder, "packages/selected")

    def test_requires_a_shared_build_entry_point(self):
        with TemporaryDirectory() as temp:
            old, new = Path(temp) / "old", Path(temp) / "new"
            fixture(old, FIXTURES["node"])
            fixture(new, FIXTURES["python"])
            with self.assertRaisesRegex(UserError, "shared build manifest"):
                select_projects(old, new)


@unittest.skipUnless(os.environ.get("AEGIS_TEST_DOCKER") == "1", "Set AEGIS_TEST_DOCKER=1 to verify the runner image")
class RunnerProfilesTest(unittest.TestCase):
    def test_runs_each_profile_in_a_network_isolated_container(self):
        workspace = Path("engine/.data")
        workspace.mkdir(exist_ok=True)
        with TemporaryDirectory(prefix="profiles-test-", dir=workspace) as temp:
            root = Path(temp)
            runner = DockerRunner(root)
            image = runner.prepare()

            def check(kind):
                case = root / kind
                source = case / "source"
                fixture(source, FIXTURES[kind])
                project, _ = select_projects(source, source)
                run = runner.run("profiles-smoke", kind, "candidate", source, case, image, Event(), False, project=project)
                recording = json.loads((case / "runs" / "candidate.jsonl").read_text(encoding="utf-8"))
                return kind, run, recording["networkIsolated"]

            with ThreadPoolExecutor(max_workers=2) as pool:
                for kind, run, isolated in pool.map(check, FIXTURES):
                    with self.subTest(kind=kind):
                        self.assertTrue(run.completed, run.failure)
                        self.assertTrue(isolated)
