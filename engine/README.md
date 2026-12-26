# Sleeper backend

Use Python 3.10 or later and Docker running Linux containers. Run these commands from the repository root.

On Windows with PowerShell 7, Python, Node.js with npm, and Docker Desktop installed, run `.\run-local.ps1` from the repository root. It installs dependencies when needed, starts Docker Desktop if needed, builds the runner image if it is missing, and starts both services. The app defaults to the local API after each launch. Run the script again to restart the services, or use `.\run-local.ps1 -Stop` to stop them. After editing `engine/.env`, rerun the script to apply the changes. Logs are in `engine/.data/local-dev/`.

For manual setup, run the following commands.

~~~sh
python -m pip install -r engine/requirements.txt
docker build -t sleeper-runner:0.2.0 engine/container
python -m engine serve
~~~

The API listens at **http://127.0.0.1:8000**. In the web app, open **Connection**, choose **Aegis backend**, enter that address, and choose **Test and connect**.

The investigation form offers the bundled **sleeper-local/colorkit-demo**. The 1.4.1 → 1.4.2 comparison exercises a small functional fix and gives **PASS**. The 1.4.2 → 1.4.3 comparison exercises an install hook that reads a dedicated synthetic marker and contacts the runner's loopback simulator. It gives **BLOCK** and isolates the hook in `setup.py`. These comparisons use recorded Docker runs.

Use **Samples** to open the bundled example reports or **Try sample packages** from the investigation form to run a simulation. Your live backend connection remains available under **Investigations**.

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

Railway's GitHub integration deploys the connected branch. The root Dockerfile builds Vite and serves the landing page, `/app/`, and `/api` from one service. [Railway GitHub autodeploys](https://docs.railway.com/deployments/github-autodeploys)

1. In the existing Railway service, connect this repository's `main` branch and use the repository root. Clear any frontend-only root directory, build command, or start command overrides so Railway uses the Dockerfile. [Railway monorepo settings](https://docs.railway.com/deployments/monorepo) [Railway Dockerfile builds](https://docs.railway.com/builds/dockerfiles)
2. Keep the service's public HTTPS domain, attach a volume at `/data`, and set the service's Healthcheck Path to `/healthz`. The app reads `RAILWAY_PUBLIC_DOMAIN` by default. [Railway public domains](https://docs.railway.com/networking/domains/working-with-domains) [Railway volumes](https://docs.railway.com/volumes) [Railway health checks](https://docs.railway.com/deployments/healthchecks)
3. In the Railway service's **Variables** tab, set `AEGIS_ADMIN_PASSWORD` and set `RAILWAY_TOKEN` to a project token for the same environment. The app uses the token to create Sandboxes. Add `GROQ_API_KEY` to enable the reviewer and `AEGIS_GITHUB_TOKEN` for GitHub's authenticated API quota. [Railway variables](https://docs.railway.com/variables) [Railway Sandbox authentication](https://docs.railway.com/sandboxes/quickstart)
4. Deploy the latest `main` commit from Railway, then sign in at `/app/` as `aegis` using `AEGIS_ADMIN_PASSWORD`. Set `AEGIS_ADMIN_USER` if you want a different username. `/healthz` reports the deployed Git commit for GitHub-triggered deployments.

**Deploy Aegis to Railway manually** is also available in GitHub Actions. That workflow uses a GitHub Actions secret named `RAILWAY_TOKEN`, copies supplied secrets into the selected Railway service, and deploys on request. Set the `RAILWAY_SERVICE` Actions variable when the project has multiple services. [Railway CLI project tokens](https://docs.railway.com/cli/deploying#cicd-integration)

Each investigation boots a new Railway Sandbox and runs each package build or install in a fresh container with networking disabled. The first investigation builds the trusted recorder image and saves the VM as a checkpoint before any package source is copied in. Later investigations boot from that checkpoint. The checkpoint's name comes from the files in `container/`, so changing them starts a new build. [Railway checkpoints](https://docs.railway.com/sandboxes#checkpoints) The Sandbox is deleted when the job finishes or is cancelled. The first stage of a job includes time to boot the Sandbox and, when no checkpoint matches, to build the recorder image. Projects with external build dependencies need those dependencies available in their source or in a cache built into the recorder image. [Railway Sandboxes](https://docs.railway.com/sandboxes)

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
