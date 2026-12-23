# Aegis web

A static site: a landing page (`/`) and the app (`/app/`), where you start, follow
and read investigations.

The site has no backend code. It reaches one through an adapter: see [API.md](API.md).

```bash
npm install
npm run dev      # http://localhost:5173
npm test
npm run build    # output in dist/, works on any static host
```

## The report format

A finished investigation carries one report. It is typed and checked in
`src/report.ts`, and `src/backend/samples/colorkit.json` is a full example. A bad
report is refused with the name of the first wrong field. To test one without a
backend, use "Open a report file" in the app. The file stays in your browser.

| Field | What the engine writes |
| --- | --- |
| `provenance` | `recorded` for real runs. `sample` shows the sample data banner. |
| `verdict` | `PASS`, `REVIEW`, `BLOCK` or `INCONCLUSIVE`, decided by rules, not by an AI. |
| `runs` | One entry per run. `variant` is `baseline` (old), `candidate` (new) or `ablated` (new, with the suspect change removed). Set `completed: false` for runs that failed. |
| `behaviors` | Everything seen in any run. Runs refer to these by `id`. The site works out the counts and what is new. |
| `attribution` | `isolated`, `inconclusive` or `not_run`, with the changed lines. |
| `evidence` | Sources. Every `evidenceId` elsewhere must match one. |
| `timeline`, `graph` | Commits, releases and how they connect. |
| `contributorSignals` | Context only. Never use these for the verdict. |
| `narrative` | AI-written explanation, or `null`. Always shown as a hypothesis. |

Everything in `src/backend/samples/` is made up. No package was run to produce it.
