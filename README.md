# Aegis

**Know what an update does before you install it.**

Aegis runs the version of an open source package you trust and its update in sealed containers, at least ten times each. It compares what they did and finds the lines that caused anything new. Then it takes those lines out and runs the update again. If the new behavior stops, those lines were the cause.

![The Aegis app showing a Block answer for colorkit-demo 1.4.3, with a graph from the change to the server it tried to reach](web/public/product.webp)

*The app with its built-in sample data. This package and its results are made up.*

## Why

A package you trust can turn harmful in one update. It happened to [ctx](https://github.com/advisories/GHSA-4g82-3jcr-q52w) in 2022, [ultralytics](https://osv.dev/vulnerability/PYSEC-2024-154) in 2024 and [chalk](https://semgrep.dev/blog/2025/chalk-debug-and-color-on-npm-compromised-in-new-supply-chain-attack) in 2025.

Vulnerability scanners list problems that people have already reported, so a brand new one isn't on the list yet. Aegis looks at what the update does when it runs.

## How it works

1. **Run both versions.** Every run is one build or install in a new container that can't reach the internet. Fake keys are planted inside, and a simulated network answers if the package tries to connect somewhere.
2. **Compare them.** Aegis records the files, programs and connections in each run, and looks for anything the update did that the old version never did.
3. **Decide.** Fixed rules give one of four answers.
4. **Find the cause.** Aegis takes out one changed block of lines at a time and runs the update again. It names a block as the cause only if all the new behavior that matters stops and the package still installs normally.
5. **Show the evidence.** The report has every run, the lines responsible, the release history and what the check didn't cover. You can download it as a PDF or JSON.

| Answer | When |
| --- | --- |
| **Block** | The update does something high-risk that the old version didn't, and the difference is clear. |
| **Review** | It does something high-risk but the difference isn't clear, or something medium-risk and the difference is clear. |
| **Inconclusive** | Too few runs finished, or it does something medium-risk and the difference isn't clear. |
| **Pass** | No rule was triggered in these runs. This doesn't mean the package is safe. |

High-risk means reading or sending a planted key, trying to connect to an outside server, or writing where code can run later. Medium-risk means looking up a server name, starting a new program, or writing outside the usual folders. "Clear" is a one-sided Fisher's exact test with p below 0.01, corrected for the number of behaviors compared.

## Results on the demo package

`colorkit-demo` is a harmless package we made up for testing. It comes with the engine. These are real runs from December 25, 2026, on a Windows 11 PC. Each check took less than 90 seconds.

| Update | Answer | What Aegis saw |
| --- | --- | --- |
| 1.4.1 to 1.4.2 | **Pass** | Nothing new that matters in 10 runs of each version. |
| 1.4.2 to 1.4.3 | **Block** | 1.4.3 read a planted file and tried to connect to `collect.example` in 10 of 10 runs. 1.4.2 did neither in 10 runs. |

For the second update, Aegis traced the cause to lines 27 to 34 of `setup.py`. With those lines removed, both behaviors stopped in 10 of 10 runs and the package still installed.

## Try it

You need [Python](https://www.python.org/downloads/) 3.10 or later, a current [Node.js](https://nodejs.org/) (22.22.2+, 24.15+ or 26+), and [Docker](https://www.docker.com/) running Linux containers.

On Windows with PowerShell 7, run `.\run-local.ps1` from the repository root to start both services, then go to step 3. Run it again to restart, or use `.\run-local.ps1 -Stop` to stop both services.

**1. Start the app.**

```sh
cd web
npm ci
npm run dev
```

Open <http://localhost:5173/app/>. It starts with sample data, so you can look around without the engine.

**2. Start the engine.** In a second terminal, from the top folder of this repo:

```sh
python -m pip install -r engine/requirements.txt
docker build -t sleeper-runner:0.2.0 engine/container
python -m engine serve
```

The Docker image is about 4 GB, so the first build takes a while.

**3. Run a real check.** In the app, open **Connection**, choose **Aegis backend**, enter `http://127.0.0.1:8000` and press **Test and connect**. Then press **New**, pick the `colorkit-demo` example and press **Start investigation**.

You can also run a check without the app:

```sh
python -m engine check sleeper-local/colorkit-demo 1.4.2 1.4.3
```

Settings are listed in [engine/README.md](engine/README.md).

## Where AI fits in

**AI never decides the answer.** Fixed rules set it from the recorded runs before any model is used. The models only help find the cause faster and explain it.

- **Our own trained model** guesses which changed block to test first in Python and JavaScript packages. It runs on your machine, needs no key and sends nothing anywhere. On 2,000 test updates its first guess was right 97.1% of the time, compared with 85.3% for a keyword search. We built those updates ourselves and haven't measured it on real malicious releases. [How it was trained and tested](engine/README.md#trained-ranking-model)
- **An optional Groq step** suggests suspect lines and writes a short possible explanation, labeled as written by AI. Set `GROQ_API_KEY` in `engine/.env` to enable it locally. The reviewer sends the changed lines and the names of the new behaviors to Groq. We verified the SDK request against a local mock endpoint. [Groq configuration](engine/README.md#ai-step)

## What it can check

Aegis takes public GitHub repositories where both versions share a supported build file:

Python, JavaScript and TypeScript, Go, Rust, Java (Maven and Gradle), .NET, Ruby, PHP, CMake and Make.

Our container test builds a small project of each kind. We've also checked one small public Python project from GitHub, and all 20 runs finished. Runs are offline, so a package that needs others to build must include them, or you have to prepare an [offline cache](engine/README.md#configuration).

## What it doesn't cover

- It tests the build or install only. It doesn't start the application or run its tests.
- Code that waits, needs a reply from a real server or notices it's being tested can stay hidden.
- Contributor history is shown as context. It never affects the answer.
- Our benchmark against other methods hasn't been run yet, so the Benchmark page is empty when you're connected to the engine.

## Safety

Package code runs only inside containers, as an ordinary user, with no outside network, a read-only copy of the source, and limits on memory and time. The planted keys are fake and new for every run.

The local engine listens on loopback. The Railway deployment requires a login and runs investigations in dedicated sandbox VMs.

## Deploy to Railway

The repository builds the frontend and API into one Railway service. Railway can deploy pushes to `main` directly from the connected GitHub repository. [Railway setup](engine/README.md#railway-production)

## What's in this repo

| Folder | What it holds |
| --- | --- |
| [`engine/`](engine/README.md) | The testing engine, called Sleeper. It has the local server, the container, the rules and the trained model. Python. |
| [`web/`](web/README.md) | The landing page and the app. React and TypeScript. |
| [`docs/`](docs/backend-brief.md) | Design notes, and the agreement between the app and the engine. |

## Tests

From the top folder:

```sh
python -m unittest discover -s engine/tests
```

From `web/`:

```sh
npm test
```

Set `AEGIS_TEST_DOCKER=1` to include the container test. Two engine tests cover the tool that makes the model's training data. They pass on Linux but don't run on Windows yet. Real checks don't use that tool.

---

Built for ForgeHacks December 2026.
