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
| `timeline`, `graph` | Commits, releases and how they connect. Node types are `account`, `commit`, `file`, `version`, `behavior` and `host`. Give a behavior node a `behaviorId`, so removing the suspect lines can show which behaviors stop. |
| `contributorSignals` | Context only. Never use these for the verdict. |
| `narrative` | AI-written explanation, or `null`. Always shown as a hypothesis. |

Everything in `src/backend/samples/` is made up. No package was run to produce it.

## The look

Two typefaces. Anybody, wide and heavy, for headlines only: its squared curves match the logo.
Special Gothic for everything else. Color is flat, corners are square, and slanted shapes use the
angle of the logo's A.

Colors are at the top of `src/style.css`: `#12151c`, `#191d26` and `#1b222c` for
surfaces, `#661b1c` and `#531516` for anything new or suspicious. A lighter tint of
that red is used only for thin lines and small text, where the palette's reds are
too dark to read.

The landing page opens with a delivery box that unpacks as you scroll. The 3D scene is
`src/box/box.ts` (three.js, loaded after the words) and the words are `src/home/Film.tsx`.
Real past incidents, with their sources, are in `src/home/Why.tsx`. Each later scene is one file
in `src/home/`. The logo is `src/logo.tsx`, traced from the team's artwork, and its slant is
used for marks and wipes across the page. With reduced motion the scenes become plain lists.
