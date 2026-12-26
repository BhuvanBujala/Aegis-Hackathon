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

## Railway frontend

Create a Railway Website from this repository with root directory `/web`, build command `npm run build` and output directory `dist`. The static build serves the landing page at `/` and the app at `/app/`. [Railway Websites](https://docs.railway.com/websites) [Railway monorepo settings](https://docs.railway.com/deployments/monorepo)

The hosted frontend can show sample data and open saved reports while the production API is being set up. Once a production API is available, set `VITE_API_URL` to its HTTPS URL at build time and include the site's exact origin in the backend's `AEGIS_ORIGINS`. Keep `GROQ_API_KEY` and `AEGIS_GITHUB_TOKEN` in the backend runtime. [Backend production requirements](../engine/README.md#railway-production)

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

[DESIGN.md](DESIGN.md) holds the idea, colors, type and the list of things not to do. Read it before changing
how anything looks.

**The film.** The page opens with a film of two metal cases, and scrolling is what moves it. "Play the film"
scrolls the page by itself in about 40 seconds, with music. Any scroll hands control back to the reader. The film is
220 frames rendered in Blender and packed as H.264 in `public/film/`. The page also knows the shape of the scene and
where every part and the camera are at any moment. So instead of fading from one frame to the next, it draws the real
shapes where they are right now and looks up their color in the frames on either side. Every screen refresh gets its
own exact picture, at any scroll speed, forwards or backwards. At the start the leaves outside the window keep moving,
and the camera leans a little with the mouse. Near each caption a more detailed photograph takes over. Phones get a smaller film. Browsers that can't do this get the photographs with captions, and so do readers who
ask for less motion.

| File | What it does |
| --- | --- |
| `src/film/shots.ts` | The captions, labels and effects, and which moment shows at any scroll position. Plain numbers, tested. |
| `src/film/moves.ts` | Where the camera and every part are at any moment. Blender reads the same file. |
| `src/film/stage.ts` | The scene as matrices. A test checks it against Blender's own numbers. |
| `src/film/tape.ts` | Downloads the film in two parts and knows where each frame is. |
| `src/film/reel.ts` | Unpacks the frames that are needed, and draws them over the shapes, with the scanning light, the marker and the red. |
| `src/film/hands.ts` | Picking parts up with the mouse or a finger, and the springs that take them back. |
| `src/film/story.ts` | What the page takes from the sample report. |
| `src/film/Film.tsx` | The words and the controls. |
| `src/sound.ts` | Plays the music. Nothing plays until someone asks. |

To look at one moment while working on it, run `film(12)` in the browser console (development only).

**Changing a shot.** The room, cases, light and camera are code in `tools/film/`, rendered with Blender. Its README
has the steps. The code on the plate is `tools/film/code.json`, and a test checks that it matches the sample report.

**Putting it online.** `npm run build` makes plain files in `dist/` that work on any static host, in any folder. Serve
them over https: browsers only play the film there or on your own machine. Once you know the address, write it in full
in `og:image` in `index.html`, or chat apps won't find the preview picture.

**The music.** Original, written note by note in `tools/sound.py`, which makes `src/film/audio/music.m4a`.

**The app on the landing page** is the real one, in a frame that loads when you get near it. Until then, and on narrow
screens, there is a picture. After changing how the app looks, run `npm run dev` and then `node tools/product.mjs` to
take it again. `src/app/framed.ts` holds what differs inside the frame.

**The thread board** (`src/home/Threads.tsx`, `strings.ts`) draws one thread for each thing each recorded run did, over
a photograph. `tools/film/board.json` says where the camera and the pins are, for Blender and the page alike.

**Things to play with.** Each has a plain version for the keyboard, for screen readers and for less motion.

| File | What it does |
| --- | --- |
| `src/home/lines.ts` | What each line on the plate means, and which one the pointer is on. |
| `src/home/Game.tsx`, `bench.ts` | Would you install it? Four sample updates in sealed cases. Facts come from the sample reports. |
| `src/home/Pile.tsx`, `express.ts` | Everything `npm install express` brings. The list is real, with its date. |
| `src/boxes/` | Cases that fall, stack and can be thrown: the physics, and how they are drawn. The app uses it too. |
| `src/home/Questions.tsx`, `turn.ts` | The turntable. It works out the steps between two pictures from how far away each spot is. |
| `src/home/Lamp.tsx` | The lamp at the end of the page. |
| `src/film/spool.ts` | Unpacks only the pictures that are needed right now, for the turntable and the lamp. |
| `src/graph/story.ts` | The graph told in steps, worked out from any report. |
| `src/app/Stacks.tsx` | One case for every finished run. |

Each section is one file in `src/home/`. Past incidents, with their sources, are in `Cases.tsx`. Their lids
are three short clips, and `lids.ts` knows how to turn around halfway. The logo is
`src/logo.tsx`, traced from the team's artwork. The typeface is in `src/type/`, with its license. With reduced
motion the film is a set of still pictures with captions.
