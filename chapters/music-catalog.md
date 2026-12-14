# music catalog — music + suno-explorer + lyrics-database

*verified dec 14, 2026 against `~/workspace/vercel-apps/music`, `~/workspace/vercel-apps/suno-explorer`, and `~/workspace/vercel-apps/lyrics-database` (vercel-apps tree @ `84a6cf68`) and their deploy-budget registry entries. live check the same day: https://music.casuconsulto.click/, https://suno.casuconsulto.click/, and https://lyrics.casuconsulto.click/ all 200, all answering `x-served-from: prod` / `x-env-source: switch` — all three are toggle shells (dec 13 batch) whose canonical traffic rewrites to the ssr router, page surface in the prod ingest bundle, preview sets carrying the full file list. counts below are from the data files on disk dec 14, which are snapshots with dates, not live queries. this is one chapter for three properties because they are one catalog viewed three ways — soundcloud archive, suno library, lyric sheets — cross-linked by matching data. sections 1–9 repeat compactly per property where the mechanism differs. shared machinery is chapter 01.*

## music — every track oz actually made

### 1. what it is
the soundcloud archive as a browsable, playable catalog: 626 downloaded tracks across 28 accounts (per `build.py`'s assertions), grouped by account, filterable, each track with its own page (`/track/<sc_id>/`, 626 directories on disk), audio streamed from `audio.casuconsulto.click`, and a public notes/description field per track that anyone can write. description-free by design: only manifest fields are used; what the catalog knows about a track beyond title/duration/account is what gets written into its notes.

### 2. where it lives
`~/workspace/vercel-apps/music`: `build.py` (492 lines, the generator), `index.html` (995 lines, generated), `data.json` (627 entries on disk — see gotchas), `track/` (626 generated track pages), `api/music/` (the notes api: `router.js` dispatching to `_notes.js`, `_counts.js`, `_auth.js`, shared `_lib.js`, known-id set `_ids.js`), `assets/` (css, theme css, vendored fonts), `tests/` (`router.test.js`, theme-adoption test). canonical music.casuconsulto.click, preview music.preview.casuconsulto.click. registry: prod deploy set is shell `vercel.json` + `api`; page surface in ingest bundle + preview set.

### 3. one request, end to end
build time: `build.py` reads the soundcloud downloads manifest (`~/workspace/incoming/soundcloud-downloads-manifest-2026-11-27.json` — outside the project tree, dated, the catalog's source of truth), keeps `status == downloaded`, asserts exactly 626 tracks / 28 accounts, and generates the index (accounts grouped, filter box), one page per track (audio element pointing at `audio.casuconsulto.click/<account>/<file>`, permalink back to soundcloud, notes/description textareas), `data.json`, and the css (the css template lives inside `build.py` — edit there, not in the generated file; theme boot snippet and vendored theme css ride along, dec 13 adoption). run time: a track page loads its notes from `GET /api/music/notes?sc_id=…` (public, no auth) and saves with POST to the same route. the api is one serverless function (`router.js`) dispatching to underscore-prefixed handlers — vercel's hobby plan caps a project at 12 functions, and underscore files don't become functions — backed by upstash kv over its rest api (zero dependencies, no persistent socket): key `music:notes:<sc_id>` → `{notes, description, updatedAt}`. writes are public by oz's dec 7 ruling (the catalog is his, the notes are for whoever's listening); the guardrail is that `sc_id` must be one of the known 626 (`_ids.js`) and fields are strings under 20,000 chars. `GET /api/music/counts` scans the notes keys and counts non-empty fields, for catalog-progress display. an auth handler exists (`_auth.js`, session cookie machinery in `_lib.js`) but notes don't use it — public write is the design, not an oversight.

### 4. core abstractions
**manifest → generated static site**: the catalog is a build artifact; the manifest is truth, html is projection. **track identity is the soundcloud id**: slug, url, kv key, and known-id set all key off `sc_id`, so notes survive rebuilds. **notes as the only mutable layer**: everything else is snapshot; annotations accumulate in kv, keyed by identity, independent of regeneration.

### 5. design choices and why
static generation over a database-backed app: the archive changes when oz downloads more, not per-request, so pages are baked and only notes are live. public notes writes (oz, dec 7) trade spam risk for zero-friction annotation, bounded by the known-id allowlist and length caps. one router function instead of many functions is a platform-cap adaptation, documented in the router header. audio lives on its own host (`audio.casuconsulto.click`), not in the deploy — the site is metadata and links, the bytes are elsewhere.

### 6. invariants and gotchas
`build.py` asserts 626/28 and will refuse to build a different catalog until the assertions are updated deliberately — that's a feature (silent catalog shrinkage should be loud) and a tripwire (legitimate growth requires editing asserts, `_ids.js`, and regenerating). **count drift already present**: `data.json` on disk has 627 entries while `build.py`, `_ids.js`, and `track/` say 626 — one entry exists in data that has no page and no notes identity; which is right needs a manifest check before the next build/deploy. regenerating overwrites `index.html`/`track/`/css: hand edits to generated files are lost, edit `build.py`. kv unconfigured → api returns 503 and pages degrade to no-notes, not errors. notes are public-write: anyone can overwrite anyone's note on a known track; last writer wins, `updatedAt` is the only history.

### 7. vocabulary
- **manifest** — the dated soundcloud downloads json `build.py` consumes; source of truth.
- **sc_id** — soundcloud track id; catalog identity everywhere.
- **notes/description** — the two public per-track text fields in kv; description is catalog copy, notes are annotation, both editable.
- **counts** — kv scan reporting how many tracks have notes/descriptions; annotation progress.

### 8. verify / change safely
`node tests/router.test.js` + theme-adoption test; rebuild via `python3 build.py` (assertions must pass — resolve the 627-vs-626 drift first); curl canonical (200, prod via switch dec 14) and one track page + notes GET before claiming live. adding tracks = new manifest + assert updates + `_ids.js` regeneration + rebuild + driver deploy (shell + api prod, surface in bundle).

### 9. not true
- **"it's his soundcloud page, mirrored."** no — it's a downloaded archive catalog (28 accounts, including collaborations and side accounts) with local audio hosting and an annotation layer soundcloud doesn't have.
- **"notes need an account."** no — public read/write by ruling; the auth code present is not on the notes path.
- **"data.json is the database."** no — it's a generated projection; manifest + kv are the stores.

## suno-explorer — the full suno catalog

### 1. what it is
the entire suno library as an explorable snapshot: `assets/data.json` (built 2026-12-09) holds 2,466 complete songs — 606 public, 1,860 private/unpublished — plus 252 drive lyric sheets, 1,092 lyric↔clip matches, and youtube match lists (131 matched, 46 unmatched). the page itself states the posture plainly: this lists the whole library, published and unpublished alike; unpublished tracks were never posted to the public profile, but suno serves them to anyone holding the link, and every entry links to the live track. that is a deliberate publishing decision baked into the page copy, recorded here so it reads as a choice, not a leak nobody noticed. if that posture ever changes, this property is where it changes.

### 2. where it lives
`~/workspace/vercel-apps/suno-explorer`: `index.html` (1,118 lines — markup, styles, and the whole app inline), `static.css`, `assets/data.json` (the snapshot; a trail of `data.json.bak-*` files beside it records rebuilds, including a takedown and a regression — the backups are the changelog), `assets/covers/` (featured covers), `tracks/` (2,467 generated per-track pages, one per clip id), `tests/test-theme-adoption.mjs`. canonical suno.casuconsulto.click, preview suno.preview.casuconsulto.click. registry: prod deploy set shell + `assets` + `tracks` (static stays shell-served), surface in bundle.

### 3. one request, end to end
the page fetches `assets/data.json` once and does everything client-side: filter by visibility/model/origin/search, group takes by title (same-title clips are siblings; a detail view lists takes with liked/unpublished markers, dates, model, duration, clip id), and cross-reference lyric sheets (matches carry method; a lyric with no clips says so — draft never generated) and youtube uploads. each take links out three ways: the suno song page, direct CDN files by predictable pattern (`cdn1.suno.ai/<id>.mp3` / `.mp4`), and — for published tracks with a local copy — an in-page audio element with download. origins are tagged (cover/remix/etc.) but sources aren't: suno never returns which source clip a cover was made from, and the page says so wherever it matters instead of guessing. per-track static pages under `tracks/<id>.html` give every clip a durable url on this property. there is no api and no write path; the snapshot date is the freshness contract, and the page copy carries its own provenance (snapshot date, library range, cross-check dates) — copy that is now older than the dec 9 data build, so read the data's `built` field, not the prose, for currency.

### 4. core abstractions
**snapshot as database**: one json, fetched whole, filtered in memory — 2,466 songs is small enough that an api would be ceremony. **takes grouped by title**: the unit of browsing is the song-idea, clips are takes of it. **matches as first-class data**: lyric↔clip and clip↔youtube joins are precomputed into the snapshot with methods, not computed in the browser.

### 5. design choices and why
whole-library publishing (above) is the load-bearing choice; everything else follows. precomputed joins over runtime matching: matching is fuzzy, expensive, and judgment-laden, so it happens at build time where it can be inspected, and the browser only displays results with their method attached. predictable-CDN links over stored urls: suno's pattern is stable, so mp3/mp4 links are derived from id, not stored per track. backups beside data (`data.json.bak-*`) over git-only history: rebuilds are frequent and occasionally regressive; the bak trail makes rollback a file copy.

### 6. invariants and gotchas
the snapshot is only as fresh as its `built` date (dec 9); new suno work is invisible until a rebuild, and rebuild tooling lives outside this tree (the property consumes data, it doesn't produce it — where the builder lives should be recorded here when next touched; currently a gap). private clips are in the shipped json with playable links: removing them from the ui filter would not unpublish them; posture changes mean rebuilding data without them. `tracks/` page count (2,467) vs songs (2,466) is off by one — an index or a stale page; check before regenerating. page prose dates lag data dates. theme adoption test exists; there are no data tests — a malformed snapshot fails as a blank explorer.

### 7. vocabulary
- **take** — one clip; same-title clips are takes of one song-idea.
- **visibility** — public (published on suno) vs private (unpublished, link-playable); the explorer shows both, filterable.
- **origin** — suno's tag for how a clip was made (cover etc.); source clip is never provided.
- **match** — precomputed lyric↔clip or clip↔youtube join with a method label.

### 8. verify / change safely
curl canonical (200, prod via switch dec 14); check `built` date and counts in `assets/data.json` before quoting catalog size; theme test via node. data rebuilds happen outside this tree — land new data as data.json + bak of the old, regenerate `tracks/` if ids changed, deploy through the driver. any visibility-posture change is a data rebuild, not a ui tweak, and is oz's call.

### 9. not true
- **"only published songs are listed."** no — the whole library, unpublished included, by stated design.
- **"it's live from suno."** no — a dated snapshot (dec 9 build); suno is linked, not queried.
- **"covers link to their sources."** no — suno doesn't expose source ids; the page documents the absence.

## lyrics-database — the lyric sheets

### 1. what it is
the written catalog: 252 lyric sheets (161 `ozmos` collection, 91 `cito-nihil-old`) plus 8 seeds, browsable/searchable, with tags, synopses, finished-state, and a review-prompt workflow — check fragments, compose a prompt, queue it for review. it is the text counterpart to the two audio catalogs, and the source the suno matches join against (252 drive lyrics there = these sheets). a port: the original needed a server; this version runs on bundled data + localStorage equivalents, and says so in its own ui where it matters.

### 2. where it lives
`~/workspace/vercel-apps/lyrics-database`: `index.html` (280 lines), `app.js` (797 lines, the whole app), `data.json` (`lyrics` + `seeds`; each lyric: id, title, collection, track, sourceFile, folder, kind, body, synopsis, tags, status), `lyrics/` (261 generated static no-js pages), `audio/` (a few local recordings), `build/gen.py` (static page generator, shared with art-plates), `assets/` (site css/js, shared living-background, fonts), `tests/test-theme-adoption.mjs`. canonical lyrics.casuconsulto.click, preview lyrics.preview.casuconsulto.click. registry: prod shell only, surface in bundle + preview set.

### 3. one request, end to end
`app.js` loads `data.json` and merges three layers into one item list (`allItems`): bundled lyrics and seeds, localStorage overrides (edits, finished state, descriptions, tags for bundled items — bundled data itself is never mutated), and local-only items (dumps and recordings created in-browser). filtering searches title/body/tags/description fields; the list renders capped at 200 with counts by kind/collection; detail view shows body, provenance (collection/source file), tags (click to filter), finished toggle, and pair/prompt actions. checking items and submitting composes a review prompt from the selected fragments and stores it in a localStorage review queue — the server original's `review_queue` table, emulated locally, which means the queue lives and dies in that browser. static per-lyric pages under `lyrics/<slug>.html` (generated by `build/gen.py` from the same data, no-js readable) give each sheet a durable url independent of the app. edits are explicitly labeled in-ui as browser-only where they apply.

### 4. core abstractions
**bundled base + local overlay**: immutable shipped data, mutable localStorage layer on top, merged at read. **unified item list**: lyrics, seeds, dumps, recordings are one list with kinds, not four apps. **static twins**: every sheet also exists as a generated no-js page; the app is for working, the pages are for linking/reading.

### 5. design choices and why
localStorage emulation over reviving the server: the property is a reading/working surface for one person; per-browser state is acceptable and the ui is honest about it, at the cost of no cross-device sync. generated static pages over app-only routing: durable urls, no-js readability, same pattern as music track pages and suno track pages — the catalog family shares the instinct that every item deserves a url. data.json as the join surface: suno-explorer's matches reference these sheets, so ids/titles here are load-bearing elsewhere.

### 6. invariants and gotchas
local edits/queue/dumps exist in one browser only — clearing storage loses them, and nothing syncs back into `data.json`; promoting an edit to canonical means editing the source data and regenerating. static pages (261) outnumber lyrics (252): seeds/extra pages included — regenerate via `build/gen.py` after data changes or pages and app disagree. renaming a lyric id/title can break suno match references; treat ids as stable. list render caps at 200 — a filter matching more silently truncates display (counts still show totals).

### 7. vocabulary
- **sheet** — one lyric entry with body/synopsis/tags/status/provenance.
- **seed** — fragment/prompt item kind alongside full lyrics.
- **dump / recording** — local-only item kinds created in-browser.
- **override** — localStorage patch over a bundled item; base data untouched.
- **review queue** — localStorage list of composed review prompts from checked fragments.

### 8. verify / change safely
curl canonical (200, prod via switch dec 14); node theme test; after data changes run `build/gen.py` and confirm page count vs data count. app behavior (merge/filter/queue) has no automated tests — manual browser check is the proof level, phone width included.

### 9. not true
- **"edits save to the database."** no — there is no database; edits are localStorage overlays in one browser, labeled as such in the ui.
- **"the review queue goes somewhere."** no — it queues locally, emulating the old server table. nothing is sent.
- **"252 is the whole writing catalog."** no — it's the two collections bundled here; seeds, dumps, and recordings add local items, and other writing lives in other properties.

## the three together

the family resemblance is the architecture: dated snapshot data (manifest, library build, lyric bundle) → generated static surface with a durable url per item → thin live layer only where mutability earns it (music notes in kv; lyrics overlays in localStorage; suno none). cross-links are precomputed joins (lyrics↔suno matches, youtube matches), not runtime queries. all three adopted the shared theme contract dec 13 and became toggle shells the same batch; all three serve prod through the switch as of dec 14. the shared failure mode is snapshot drift — prose dates lagging data dates, counts disagreeing by one, builders living outside the property trees — so the freshness ritual for any of them is: check the data file's own date/counts, regenerate the static twins, deploy through the driver, curl the canonical and one item page.
