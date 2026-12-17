# Misinfo Shorts

A web platform for online experiments on short fact-checks. Participants meet a
claim in a mock search engine, a mock AI chat or a mock social feed, and a
fact-check appears there as a video, a carousel, an infographic or plain text.
The platform assigns conditions, runs the questionnaires, logs interactions and
exports the data. A small Chrome extension shows the same fact-check unit on real
Google results.

This repository holds the software. Every topic, text, photo, video and survey
question in it is a placeholder.

## Quick start

Needs Node 23.6 or newer.

```bash
npm install
npm run dev      # http://localhost:3000
```

The placeholder content is picked up automatically. To see single parts, open
`/dev/unit`, `/dev/serp`, `/dev/chat` or `/dev/feed`.

The admin page and test mode need a key in `app/.env.local`:

```bash
echo "ADMIN_KEY=$(openssl rand -hex 24)" > app/.env.local
```

Then open `/admin?key=<ADMIN_KEY>`. It shows participant totals, the balance of
conditions, CSV downloads and a test-run link per condition. Test runs prefill
every form and write no study data.

## Using your own content

Put real content in `private/`. Git ignores the folder, and the app uses it
instead of the placeholders as soon as `private/packs/` exists.

```bash
cp -r content/demo private
```

| Path | What |
|---|---|
| `packs/<id>/` | One topic. `pack.json` (schema in `content/schema.ts`) plus its media |
| `topics.json` | Topic ids in canonical order, listing every pack once |
| `survey.json` | The questionnaires |
| `feed/` | The pool of filler posts for the feed |
| `prompts/` | The writing prompt for `write-script.mjs`, if you use it |

npm copies the active content into the app before `dev`, `build`, `test` and
`e2e`. Set `CONTENT_SET=demo` to get the placeholders while `private/` exists.

## Layout

- `app/` is the Next.js experiment platform, with SQLite logging.
- `content/` holds the pack schema, the placeholder content and the tools.
- `extension/` is the Chrome extension (see `extension/README.md`).

## Content tools

| Task | Command |
|---|---|
| Browse fact-checked claims in [claimreview-data](https://github.com/MartinoMensio/claimreview-data) | `node --max-old-space-size=4096 content/tools/hydrate-packs.mjs --release <tag> --browse` |
| Create a pack from one fact-check | `node --max-old-space-size=4096 content/tools/hydrate-packs.mjs --release <tag> --create <id> --from <url>` |
| Draft the texts with a language model | `node content/tools/write-script.mjs --pack <id>` |
| Draw cards and the infographic | `node content/tools/gen-cards.mjs` |
| Render a video | `render-cheap.mjs`, `render-replicate.mjs` or `render-heygen.mjs` in `content/tools/` |
| Check all packs | `npm run validate:packs` |
| Rebuild the placeholders | `npm run make:demo` |

Each tool describes its options at the top of its file. API keys are read from
the environment or `app/.env.local`, which git ignores. Data from
claimreview-data is licensed CC BY-NC-SA 4.0.

On a VPN that drops IPv6, Node can hang on network calls. Prefix the command with
`NODE_OPTIONS=--no-network-family-autoselection`.

## Running a study

Participants enter at
`/?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`.

| Variable | What |
|---|---|
| `ADMIN_KEY` | Opens the admin page and test mode. Both are off without it |
| `DB_PATH` | Where the SQLite file lives. Put it on a persistent volume |
| `NEXT_PUBLIC_PROLIFIC_COMPLETION_URL` | Return link, read at build time |
| `ALLOW_FORCE_CONDITION` | Set to `1` to allow `?forceCondition=serp:video` in production |

The `Dockerfile` builds the app with whichever content is active. On Railway, use
`npm run deploy:study`, which uploads `private/` too and stops if it is missing.
Run a single instance, since the data sits in one SQLite file.

`node app/scripts/export.mjs` writes `participants.csv` and `events.csv`.

## Tests

```bash
npm test                                       # unit tests
npm run e2e -w app                             # browser tests
node extension/build.mjs && node extension/smoke.mjs
```

## Licence

MIT, see `LICENSE`.
