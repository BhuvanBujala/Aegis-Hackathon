# Sleeper backend

Use Python 3.10 or later and Docker running Linux containers. Run these commands from the repository root.

On Windows with PowerShell 7, Python, Node.js with npm, and Docker Desktop installed, run `.\run-local.ps1` from the repository root. It installs dependencies when needed, starts Docker Desktop if needed, builds the runner image if it is missing, and starts both services. Run it again to restart them, or use `.\run-local.ps1 -Stop` to stop the managed processes. After editing `engine/.env`, rerun the script to apply the changes. Logs are in `engine/.data/local-dev/`.

For manual setup, run the following commands.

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

For local use, copy `engine/.env.example` to `engine/.env` if the file is missing. Fill in the keys you need and restart the backend. The file is Git-ignored, and values already set in the process environment take precedence. [Example environment file](.env.example)

| Setting | Default or use |
| --- | --- |
| `AEGIS_GITHUB_PROXY` | Optional trusted HTTP CONNECT proxy URL for GitHub requests, such as `http://localhost:3128`. Defaults to the host's standard proxy settings, including `HTTPS_PROXY`. |
| `AEGIS_GITHUB_TOKEN` | Optional read-only token for GitHub API rate limits. The API process keeps the token on the host. |
| `AEGIS_DEPENDENCY_CACHE_DIR` | Optional directory with dedicated offline dependency caches. Each run receives only the selected profile's cache, mounted read-only and copied into scratch space. |
| `AEGIS_ORIGINS` | Comma-separated exact web origins. Defaults to `localhost` and `127.0.0.1` on ports 5173 and 4173 using HTTP. |
| `GROQ_API_KEY` | Optional key for the Groq reviewer. The backend reads it on startup. |
| `AEGIS_AI` | Set to `off` to run without the AI step, even when a key is present. |
| `AEGIS_AI_MODEL` | Defaults to `openai/gpt-oss-120b`. Choose a Groq model with strict structured output support. |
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

## Trained ranking model

When a new behavior appears and more than one block changed, a small model trained for this project decides which block to test first. It runs on the backend, needs no key and sends nothing anywhere. The verdict is set before it runs, and every block can still be tested, so a wrong guess costs time and nothing else. The report says what the model ranked first and what the runs found. `metadata/ranking.json` has the full list.

The model is a linear ranker (conditional logistic regression, trained with AdaGrad and averaged over six runs) in plain Python. It scores the words in each changed block, with separate weights for each kind of behavior. It ignores comments and addresses. It covers Python and JavaScript. Projects in other languages keep their file order.

**Training data.** `learning/snippets.py` has 66 families of harmless install code written for this. `learning/measure.py` runs each snippet in a throwaway home folder with connections and programs stopped, and records what it tries to do. Those records are the labels. The other blocks come from the source of 88 installed open source packages, which is only read. `learning/base.json.gz` keeps the words from both and no source code.

**Results.** Each number is the share of updates where the first block tested was the real cause.

| Test | Model | Keyword rule | File order |
| --- | --- | --- | --- |
| 5,000 updates from snippet families and packages left out of training | 98.4% | 93.1% | 17.6% |
| 2,000 updates from newly written snippets and 87 unseen packages | 97.1% | 85.3% | 17.6% |

These updates were built for the test, by combining snippets with package code. We haven't measured the model on real malicious releases. The second test was also run on earlier versions of the model, and one bug fix and the averaging came after its first result.

**Learning from checks.** When the runs confirm a cause among two or more blocks, the backend adds the words of those blocks to `learning/confirmed.jsonl` in the data directory. The bundled demo is left out. Retrain with this command, which takes under a minute:

~~~sh
python -m engine.learning retrain
~~~

It needs at least five confirmed checks. The new model replaces the current one only if it stays within one point on the known tests and gets no more than one confirmed check fewer right. Delete `learning/ranker.json` in the data directory to go back to the built-in model.

To rebuild the built-in model, run `build`, `train` and `exam` from the same command. `--help` lists what each one needs. `build` and `exam` use Node.js.

## AI step

When a new behavior appears, Sleeper asks a Groq-hosted model which changed blocks most likely cause it, and why. Sleeper tests the suspects first by reverting them and running the build again. The report shows the model's explanation as a hypothesis, says whether the runs confirmed it, and keeps the full guess in `metadata/ai.json`.

The verdict comes from fixed rules and is set before the model is asked. The model has no tools. Its answer can only reorder the changed blocks and fill in the explanation. Package source is untrusted, so Sleeper drops unknown block numbers and removes an explanation that calls a package safe or contains a link.

The reviewer sends the changed lines and the labels of the new behaviors to Groq and validates the structured response. If the key is missing or the model call fails, Sleeper continues testing changed blocks and records the outcome in the report. [Groq structured outputs](https://console.groq.com/docs/structured-outputs)

## Railway production

Railway can host the static frontend. The current API is local-only. It binds to loopback, accepts only local host headers and runs investigations through a Docker daemon that can mount its source snapshots. Railway expects a web service to listen on `0.0.0.0` and `$PORT`, and standard Railway services lack nested Docker. [Frontend settings](../web/README.md#railway-frontend) [Railway port requirements](https://docs.railway.com/networking/troubleshooting/application-failed-to-respond) [Railway Docker limitation](https://station.railway.com/questions/self-hosted-runners-limitation-0229e01a)

Live production investigations need a Docker-capable host for the API and runner, or a runner integration with Railway Sandboxes, which provide Linux VMs with Docker. Sandbox VMs have outbound internet access, so the runner would still need to enforce offline builds inside them. The API also needs authenticated access and a persistent `AEGIS_DATA_DIR` for jobs, reports and release history. [Railway Sandboxes](https://docs.railway.com/sandboxes)

### Production secrets

Set `GROQ_API_KEY` and, if needed, `AEGIS_GITHUB_TOKEN` where the backend process runs. For a Railway-hosted backend, use that service's Variables tab in the production environment. If GitHub Actions is your source of secrets, the workflow must explicitly write those values to the intended Railway service variables. Use an environment-scoped `RAILWAY_TOKEN` in GitHub Secrets to authenticate the Railway CLI. A GitHub-triggered deploy does not transfer Actions secrets into the running service. [Railway variables](https://docs.railway.com/variables) [Railway CLI authentication](https://docs.railway.com/cli/login) [GitHub Actions secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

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
