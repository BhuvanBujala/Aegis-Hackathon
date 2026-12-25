# Sleeper backend

Use Python 3.10 or later and Docker running Linux containers. Run these commands from the repository root.

~~~sh
python -m pip install -r engine/requirements.txt
docker build -t sleeper-runner:0.2.0 engine/container
python -m engine serve
~~~

The API listens at **http://127.0.0.1:8000**. In the web app, open **Connection**, choose **Aegis backend**, enter that address, and choose **Test and connect**.

The investigation form offers the bundled **sleeper-local/colorkit-demo**. The 1.4.1 → 1.4.2 comparison exercises a small functional fix and gives **PASS**. The 1.4.2 → 1.4.3 comparison exercises an install hook that reads a dedicated synthetic marker and contacts the runner's loopback simulator. It gives **BLOCK** and isolates the hook in `setup.py`. These comparisons use recorded Docker runs.

The CLI can produce a report file directly.

~~~sh
python -m engine check sleeper-local/colorkit-demo 1.4.2 1.4.3 > report.json
~~~

In Windows PowerShell 5.1, pipe the output through `Out-File -Encoding utf8 report.json` to select UTF-8.

## Configuration

| Setting | Default or use |
| --- | --- |
| `AEGIS_GITHUB_PROXY` | Optional trusted HTTP CONNECT proxy URL for GitHub requests, such as `http://localhost:3128`. Defaults to the host's standard proxy settings, including `HTTPS_PROXY`. |
| `AEGIS_GITHUB_TOKEN` | Optional read-only token for GitHub API rate limits. The API process keeps the token on the host. |
| `AEGIS_DEPENDENCY_CACHE_DIR` | Optional directory with dedicated offline dependency caches. Each run receives only the selected profile's cache, mounted read-only and copied into scratch space. |
| `AEGIS_ORIGINS` | Comma-separated exact web origins. Defaults to `localhost` and `127.0.0.1` on ports 5173 and 4173 using HTTP. |
| `AEGIS_DATA_DIR` | Defaults to `engine/.data`. SQLite stores job state and reports. Each investigation also has a local evidence bundle under `evidence/<id>/`. |

Enter a public GitHub repo and select two versions with a shared supported build entry point. Sleeper prefers a project at the repository root and can select a shared subproject. When a repository has fewer than two published releases, the version list includes recent tags dated by their commits.

| Project | What the runner exercises |
| --- | --- |
| Python | Source install with pip, including common setuptools, Hatchling, Flit and Poetry build backends |
| JavaScript and TypeScript | npm, pnpm or Yarn install and the package's build script when present |
| Go | Module build |
| Rust | Cargo build and build scripts |
| JVM | Maven package lifecycle or Gradle assemble |
| .NET | SDK build of a project or solution |
| Ruby | RubyGems build and local install, or Bundler local install |
| PHP | Composer install and lifecycle scripts |
| Native | CMake configure and build, or Make |

Framework projects use their ecosystem's build path. Dependencies must be vendored, present in the runner, or available in a dedicated offline cache. The cache path uses the build profile followed by the tool's cache folder. Examples include `python/wheels/` for build dependencies, `node/npm/`, `node/pnpm/`, `node/yarn/`, `maven/maven/`, `gradle/gradle/`, `dotnet/nuget/`, `go/go-mod/` and `rust/cargo/`. Supply package caches that you have already prepared for offline use. Keep account settings and credentials outside these directories.

Sleeper checks repository visibility through GitHub and downloads the selected sources by commit hash. Submissions use the cached version list when available. Otherwise the queued job looks up the list before any container starts. [GitHub repository metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository)

Sleeper reuses version lists for 15 minutes, reads commit dates for multiple tags in a single GitHub API request when possible, and respects GitHub's rate-limit reset and retry times. An authenticated GitHub token provides a higher request quota. [GitHub API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

Each run starts a fresh Docker container with only loopback networking, a read-only source mount, an unprivileged build user and resource limits. The runner records build and install activity and detects synthetic markers at its loopback listener. Application startup, test execution and behavior outside the recorded window are outside this comparison. [Docker's none network driver](https://docs.docker.com/engine/network/drivers/none/)

## Public release evidence

Reports and PDF exports include available public contributor and review activity, dependency and publishing-workflow changes, and OSV matches for exact versions in the baseline and candidate. Each investigation records the current tag mapping and observed artifact digests so later investigations can identify release drift. For selected PyPI, npm and GitHub release files, Sleeper checks the downloaded bytes and verifies supported public attestations against the pinned GitHub commit. The behavior verdict uses the recorded runs. [PyPI integrity API](https://docs.pypi.org/api/integrity/) [GitHub attestations](https://docs.github.com/en/rest/repos/attestations) [OSV API](https://google.github.io/osv.dev/api/)

The benchmark endpoint returns the contract's 404 response. Benchmark runs are a separate step.

## Tests

~~~sh
python -m unittest discover -s engine/tests
~~~

For integration with the web adapter, start the backend and run the live test from PowerShell.

~~~powershell
$env:AEGIS_URL = "http://127.0.0.1:8000"
Set-Location web
npm ci
npx vitest run src/live.test.ts
~~~
