# Sleeper backend

Use Python 3.10 or later and Docker running Linux containers. Run these commands from the repository root.

~~~sh
python -m pip install -r engine/requirements.txt
docker build -t sleeper-runner:0.1.0 engine/container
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
| `AEGIS_ALLOWED_REPOSITORIES` | Comma-separated GitHub `owner/name` repositories you have permission to test. The bundled demo is always available. GitHub version browsing is public. |
| `AEGIS_GITHUB_TOKEN` | Optional read-only token for GitHub API rate limits. The API process keeps the token on the host. |
| `AEGIS_ORIGINS` | Comma-separated exact web origins. Defaults to `localhost` and `127.0.0.1` on ports 5173 and 4173 using HTTP. |
| `AEGIS_DATA_DIR` | Defaults to `engine/.data`. SQLite stores job state and reports. Each investigation also has a local evidence bundle under `evidence/<id>/`. |

For a GitHub investigation, Sleeper resolves the selected release tags to commit hashes before downloading the source. Where a repository has fewer than two published releases, the version list includes recent tags dated by their commits. A submission with a cached version list is validated immediately. On a cold start, the queued job checks the list before any container starts.

Each install has a fresh Docker container with only loopback networking, a read-only source mount, a separate unprivileged package user and resource limits. The runner records install-time system calls and detects synthetic markers at its loopback listener. Runtime imports, external dependencies and behavior outside the install window are outside this check. Use a local Linux Docker engine for the runner. [Docker's none network driver](https://docs.docker.com/engine/network/drivers/none/)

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
