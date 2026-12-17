# Misinfo Shorts Chrome Extension (Research Prototype)

Sideload-only MV3 extension that injects the study's short-form fact-check unit above
Google results when the search query matches one of the bundled topics. It exists
for demos and a possible future field study; the online experiment itself runs in the
web app and does not use this extension.

Do not distribute via the Chrome Web Store. All media is bundled; the extension makes
no network calls.

## Build

```bash
# from the repo root
npm run sync:packs          # copies the active content set into extension/packs
node extension/build.mjs    # bundles to extension/dist
```

## Load in Chrome

1. Open `chrome://extensions`
2. Enable "Developer mode"
3. "Load unpacked" → select `extension/dist`
4. Search Google for a bundled pack's `query`, for example `placeholder claim alpha`

The unit appears above the first result. The toolbar popup switches the demo modality
(video / carousel / infographic / text); the choice applies on the next search.

## Matching

The content script reads the `q` parameter and matches it against each pack's
`queryKeywords` (case-insensitive substring). Two or more keyword hits are required;
the pack with the most hits wins.

## Automated smoke test

```bash
node extension/smoke.mjs
```

Loads `dist/` into Chromium, serves a stubbed SERP at a `google.com/search` URL
(live Google bot-blocks automation), and asserts the unit injects for a matching
query with a working Shadow DOM, and does not inject for an unrelated query.

## Implementation note

The renderer is a plain-element factory with an attached Shadow DOM rather than a
custom element: Chrome does not expose the Custom Elements API to content-script
isolated worlds.
