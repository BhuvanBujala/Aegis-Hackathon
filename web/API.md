# Connecting a backend

The site never talks to a backend directly. Every screen uses the `Backend`
interface in [`src/backend/types.ts`](src/backend/types.ts), through an adapter:

| Adapter | File | What it does |
| --- | --- | --- |
| Sample | `src/backend/sample.ts` | Made-up packages in the browser. The default. |
| HTTP | `src/backend/http.ts` | Calls a server that follows this page. |

**To use the HTTP adapter**, open Connection in the app and enter the address, or
build with `VITE_API_URL=https://your-server npm run build`. If the backend fails,
the site shows the error. It never falls back to sample data.

**To connect something that works differently**, write another adapter with the same
interface, return it from `createBackend` in `src/backend/index.ts`, and add it to
`src/backend/contract.test.ts`, which every adapter must pass.

## Endpoints

All bodies are JSON. Field types are in `types.ts`; checks are in `parse.ts`. A
response that doesn't match is refused, and the message names the wrong field.

| Request | Response |
| --- | --- |
| `GET /info` | `BackendInfo` |
| `GET /repositories/{owner}/{name}/versions` | `{ "versions": PackageVersion[] }`, newest first |
| `GET /investigations` | `{ "investigations": Summary[] }`, newest first |
| `POST /investigations` with `NewInvestigation` | `Investigation` |
| `GET /investigations/{id}` | `Investigation` |
| `POST /investigations/{id}/cancel` | `Investigation` |
| `GET /benchmark` | `Benchmark`, or 404 if none has been run |

Errors use any 4xx or 5xx status with `{ "error": { "message": "..." } }`. The
message is shown to the user, so write it for them and leave out internal details.

## An investigation over time

`status` goes from `queued` to `running`, then `done`, `failed` or `cancelled`.

- `queued`, `running`: send `progress`. The site asks again every 1.5 seconds.
- `done`: send `report` (see `README.md`) and the same `verdict` as the report.
- `failed`: send `error`, saying what went wrong and what to try.

Example while running:

```json
{
  "id": "inv_42", "repository": "owner/name", "baseline": "1.4.2", "candidate": "1.4.3",
  "status": "running", "createdAt": "2026-12-23T10:00:00Z", "verdict": null, "headline": null,
  "progress": {
    "stage": "run_new",
    "runs": {
      "baseline": { "done": 10, "total": 10 },
      "candidate": { "done": 4, "total": 10 },
      "ablated": { "done": 0, "total": 10 }
    }
  },
  "report": null, "error": null
}
```

## For whoever builds the server

- Allow the site's address with CORS, including the `Content-Type` header.
- The site has no sign-in and sends no credentials. Anyone who can reach the server
  can start runs, so keep it on localhost or a private network until that is added.
- Check `repository`, versions and `runs` again on the server. The site's checks
  are only there to help the user.
