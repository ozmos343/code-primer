# journal reader + essays reader

*verified dec 14, 2026 against `~/workspace/vercel-apps` @ `84a6cf68` (the journal-reader and essays-reader directories were clean; unrelated dirty files elsewhere in that shared tree are not part of this chapter). live checks the same day: `https://journal.casuconsulto.click/` and `https://essays.casuconsulto.click/` both 200; `GET /api/search` with no query on both returned 400 json, which is the endpoint's correct empty-query answer and proves the function is deployed. on disk: 46 journal entry pages + 42 scan files, 23 essay pages. the shared machinery (switch, driver, themes) is chapter 01. mechanism only — no entry or essay text, titles, or summaries are reproduced here.*

## 1. what it is

two reading surfaces for two fixed corpora, built to the same doctrine: **the no-js family**. each is a static site of real html pages — an index that lists everything with metadata only, and one page per piece carrying that piece's full text in static markup — so a text browser, a crawler, or a browser with js disabled gets the complete reading experience, and js, where present, only re-asserts state or adds search. the journal reader presents 46 dated entries (merged from 54 corpus files) with source badges, word counts, reading times, optional scan images, prev/next navigation, and server-side full-text search. the essays reader presents 23 undated essays with word counts, reading times, one-sentence summaries on the index, alphabetical prev/next, and the same search shape. neither has a database, an account system, or a write path. the interesting machinery is not serving — Vercel serves files — it is the build: two `build_static.js` scripts that transform a corpus into pages while proving, on every run, that content is byte-faithful and that no page replicates another page's body.

## 2. where it lives

both live in the shared `~/workspace/vercel-apps` tree, as separate Vercel projects with middleware switch detours (slugs `journal` and `essays`; prod passes through to the static files and functions, preview detours page requests to the ssr router — except `/api/search`, which always stays on prod so search works in both modes).

**journal-reader** (`vercel-apps/journal-reader/`):
- `build_static.js` (1,032 lines) — the whole build: corpus parsing, dedup/merge, template filling, scan publishing, and the verification suite. run by hand from the directory: `node build_static.js [corpus-dir]`.
- `index.html` — both template and output. it carries the `ENTRIES` literal (metadata only: slug, title, source, dates, words, reading minutes, scan list, show-scans flag) and the reader js. the build overwrites it in place with the static list + first entry rendered.
- `entries/<slug>.html` — 46 generated pages, each with its own static text and a single `ENTRY` payload for the js re-render.
- `scans/` — only the scan images cleared to show; rebuilt from scratch each run.
- `api/search.js` + `api/_lib.js` — the search function and its kv helpers. `populate-search.js` builds the index. `search-source.json` is build-only input for the populator and is not deployed (though the registry deploy set lists it — see §6).

**essays-reader** (`vercel-apps/essays-reader/`):
- `build_static.js` (261 lines) — smaller, because the source is one json file instead of a corpus directory.
- `essays-source.json` — the source of truth: 23 essays with slug, title, words, summary, excerpt, and markdown body. extracted once from an earlier single-file reader and verified byte-identical against a staged corpus at extraction time.
- `template.html` — build-only page skeleton with `__ESSAYS_META_JSON__` and `__PAGE_SLUG_JSON__` placeholders; never deployed.
- `render.js` — the page's own markdown renderer (`esc`, `renderMarkdown`, `plainText`), extracted verbatim from the original template so build-time rendering and the old client rendering cannot disagree.
- `index.html` + `essays/<slug>.html` — generated output, same shape as the journal.
- `api/search.js`, `populate-search.js` — the same search pair, `essays:search:` key prefix.

both carry the shared theme assets (vendored css/js, self-hosted fonts — google fonts links are a build failure in both scripts) and a theme-adoption test each.

## 3. one request, end to end

the reader's request is deliberately boring; the build is where the system earns its keep. take the journal build first, since it is the stricter of the two.

1. **sources of truth, in order.** the redacted corpus at `~/workspace/journal-public/` is primary: entry text, metadata block, and telemetry section are parsed out of `human/*.txt` files, `stats.json` supplies body-only word counts (telemetry and metadata never count), and `human/index.md` supplies the source type (transcription vs document). the template's `ENTRIES` literal is secondary and metadata-only: display titles, date labels, scan lists — the editorial fields the corpus does not carry. multi-file entries merge per a dedup table in the build script (54 files → 46 entries), and merged text is verified against the corpus parts.
2. **verification before generation.** every entry's parsed text is checked against the embedded data; any mismatch aborts the build instead of shipping a wrong page. new corpus entries not yet in `ENTRIES` are built with derived titles and loudly listed for human review — titles are editorial, and the build warns rather than silently inventing them; their metadata must be appended to the literal by hand.
3. **template filling by exact replacement.** `fillTemplate()` replaces element contents by regex with exactly-one-match enforcement (`replaceElement`, `replaceOnce`): stats line, count note, the nav list (real `<a href>` items, not buttons), and the reader pane rendered by `readerHtml()` — date, title, badges, info panel, text column, scan figures or an honest no-scan note, prev/next links. the index gets the first entry rendered and `ENTRY = null`; each entry page gets its own entry, its own title, and a single `ENTRY` payload carrying only that entry's text/meta/telemetry, with the init script rewritten to `select(slug, false)` so a js browser re-renders the same entry in place.
4. **scans publish by allowlist.** the `scans/` directory is deleted and rebuilt each run, copying only scans whose entry has `showScans` set. a hidden scan is never copied into the site tree at all — not linked, not present, not guessable. stale entry pages for renamed or merged slugs are deleted in the same pass.
5. **the no-replication proof.** after writing, `checkPage()` re-reads every generated file: script blocks must parse, no google fonts, the static entry text must round-trip back to the corpus text (reverse-rendering the inline markdown subset and redaction-bar spans, normalizing table pipes), shown scans must be present as images and hidden scans must not appear anywhere in the page, telemetry must match. then the replication guards: the index must contain zero `"text":` keys (no body at all), each entry page exactly one (its own payload), and the index must link every entry. failure anywhere exits non-zero.
6. **search index emission.** the build writes `search-source.json` (`[{slug, title, text}]`, corpus-verified). `populate-search.js` tokenizes it (lowercase, split on non-alphanumeric) into an inverted index in the shared kv store: `journal:search:<term>` → `[{slug, title, excerpt}]`, excerpt ~140 chars around the term's first occurrence, plus a manifest key listing all terms so a re-run can delete stale keys. at request time `api/search.js` tokenizes the query identically, fetches each term's list, and ANDs them — an entry must contain every term — returning slug, title, and the first term's excerpt. 400 on empty query, 503 when kv is unconfigured, 405 on non-GET.

the essays build is the same doctrine with a simpler source. `essays-source.json` must contain exactly 23 complete entries with unique slugs or the build refuses. summaries (approved metadata) go on the index; excerpts (body openings) deliberately stay off it. pages render through `render.js` — the original page's own renderer — with the first h1 dropped where it duplicates the header title, prev/next by alphabetical title order, and no dates anywhere because the source has none and inventing them is not the build's job. verification mirrors the journal's: scripts parse, index links every essay, each article contains its full text (opening and tail checked against the source markdown), no hash-navigation links remain, and the no-replication probe — a mid-body text slice from each essay must appear in that essay's page only, never in the index, never in another essay's page. navigation is real links throughout; the js `route()` exists only to upgrade old `#/essay/<slug>` links to real pages.

serving, finally: canonical request → middleware resolves the switch → prod passes through to Vercel's static files (the dec 14 state for both) or preview detours to the preview origin with badge. `/api/search` is exempt from the detour. that is the whole runtime. everything else already happened at build time, which is the point.

## 4. core abstractions

**no-replication.** the standing rule both builds enforce: the index holds list + metadata only, each entry page holds just that entry. before this rule, both readers were single-file apps embedding every body in one html literal — convenient, and wrong: every page load replicated the whole corpus, dumb clients saw an empty shell, and any single page leak was a whole-corpus leak. the rule is enforced mechanically (key counting, body probes), not by convention.

**corpus-verified generation.** generated pages are checked against their source on every build, including a round-trip reconstruction of the rendered text. the build is a proof obligation, not a formatter: if it cannot prove the page says what the corpus says, it fails and nothing ships.

**metadata vs body.** word counts, reading times (words ÷ 200, floored or rounded per reader), summaries, badges, and scan lists are metadata and may replicate freely — the essays pages embed `ESSAYS_META` for all 23 to drive list and prev/next. bodies may not. the excerpt/summary distinction in the essays source is this abstraction in miniature: a summary is metadata about the piece; an excerpt is body text and is treated as such.

**the inverted index in kv.** full-text search without a search service: tokenize at populate time, store per-term hit lists with precomputed excerpts, AND at query time. the manifest key makes the index replaceable — stale terms are deleted on re-populate, so removed text stops matching. tokenization is duplicated in populator and endpoint and must match exactly; both files say so in their headers.

**redaction bars as markup.** in the journal corpus, redacted spans render as `<span class="redact">` elements, and the round-trip check maps them back to the corpus bar marker. redaction is therefore structural — present in the static html, visible to no-js readers, and verified not to leak the underlying text into the page.

**dark by default, no external fonts.** plain css `:root` is the dark register, so js-off readers get the intended theme; the paper/light register toggles and persists. system font stacks plus self-hosted woff2; a google fonts reference fails the build in both readers — an external font dependency once broke page loading elsewhere in the system, and these builds refuse to reintroduce it.

## 5. design choices and why

- **static pages over an app (the no-js family rule).** these corpora are fixed and read-only; a client-side app bought nothing and cost dumb-client readability, deep-linkability, and the replication problem. server-rendered-per-slug presentation satisfies the rule even though generation happens at build time rather than request time.
- **build-time proof over runtime trust.** the verification sections are longer than the generation sections in both scripts, deliberately. a static site's failure mode is shipping wrong bytes confidently; the builds spend their complexity on not doing that.
- **search is the one dynamic piece, and it is server-side.** full-text search needs the corpus; putting bodies back into pages to search client-side would break no-replication. the kv inverted index keeps bodies out of pages while keeping search honest. search is js-only enhancement: with js off, list, prev/next, and reading all still work.
- **editorial fields stay human.** display titles, scan visibility, and summaries are not derived silently. the journal build derives a title for a new entry only to flag it for review; scan publishing is an explicit per-entry flag; essay summaries are approved text stored as metadata.
- **the renderer is the page's own.** essays `render.js` was extracted verbatim from the original template, and the journal build extracts the template's `esc()` at runtime and mirrors `renderReader()` assembly. build-time and client-time rendering share code or share exact behaviour, so the static page and the js re-render cannot drift apart.
- **two builds, not one framework.** the journal build is 1,032 lines because its corpus is messy (dedup, scans, telemetry, redaction round-trip); the essays build is 261 because its source is one clean json. a shared abstraction would have to serve both shapes and would mostly serve neither. the doctrine is shared; the code is not, except for the search pair and `_lib.js`, which are near-copies by design.

## 6. invariants and gotchas

- **the template is also the output (journal).** `index.html` is overwritten in place; the `ENTRIES` literal inside it is an input. hand-editing generated regions is futile — the next build replaces them — and hand-editing the literal is required when new entries land. know which region you are touching.
- **canonical index ≠ source index.** both middleware files note the source tree is ahead of what canonical serves until a prod deploy ships it. a rebuilt reader is not a live reader; the driver deploy and token check are the shipping act, and preview shows the new build first.
- **search freshness is a manual second step.** rebuilding pages does not update the kv index; `populate-search.js` must run after, with kv credentials in env (pulled via the Vercel cli into a gitignored `.env.local`, never hand-written). skip it and search answers from the old corpus — including excerpts of text that may have been removed, until the manifest-based stale-key cleanup runs.
- **deploy sets include build inputs.** the registry deploy set for journal-reader includes `build_static.js`, `populate-search.js`, and `search-source.json`; essays includes its source json, template, and render module. the essays build header says build-only files are not deployed — the registry disagrees, and the registry is what ships. harmless (they are inert files on the host) but worth knowing before assuming the source corpus is absent from the deployment.
- **tokenization drift breaks search silently.** if `populate-search.js` and `api/search.js` ever tokenize differently, queries simply stop matching. there is no shared module; the headers warn, and that warning is the mechanism.
- **hidden scans are absent, not unlinked.** the build deletes and rebuilds `scans/` from the allowlist. conversely, flipping `showScans` and rebuilding is the only way a scan appears — and the flag is per entry, so one entry's clearance never publishes another's images.
- **essay count is hardcoded.** the essays build fails unless the source has exactly 23 entries. adding an essay is a deliberate edit to that expectation, which is the intent: corpus size changes should be noticed, not absorbed.

## 7. vocabulary

- **no-js family** — properties static in presentation by design: full content in html on arrival, js as enhancement only. both readers are members; see chapter 01.
- **no-replication rule** — index carries metadata only; each entry page carries exactly its own body. enforced by key-counting (journal) and body probes (essays) in `build_static.js`.
- **corpus** — the source texts a reader is built from: `~/workspace/journal-public/` for the journal, `essays-source.json` for the essays.
- **dedup/merge** — journal build step collapsing 54 corpus files into 46 entries per its table, verified against the parts.
- **ENTRY payload / ESSAYS_META** — the only js data on a generated page: one entry's full payload (journal) or all entries' metadata (essays). never another entry's body.
- **redaction bar** — `<span class="redact">` in static html where corpus text is withheld; round-trip-verified by the build.
- **inverted index** — kv mapping `journal:search:<term>` / `essays:search:<term>` → hit lists with excerpts, plus a manifest key for stale-term cleanup. built by `populate-search.js`, read by `api/search.js`.
- **showScans** — per-entry flag gating whether scan images are copied into the deployed tree at all.

## 8. verify / change safely

- **builds are the test suite.** `node build_static.js` in each directory runs generation plus the full verification section and exits non-zero on any failure. there is no separate unit suite for the readers beyond `tests/test-theme-adoption.mjs` in each directory (theme contract). a green build is the content-fidelity proof; it is not a deploy.
- **proof levels:** canonical `/` and one entry page 200; `/api/search` with no query → 400 (function alive), with a known term → hits with excerpts (index populated); view-source on the index for absence of bodies if the no-replication claim matters. preview origin plus `x-served-from` headers for which build canonical is actually serving.
- **deploy path:** driver, preview-first, token observed live. slugs `journal-reader` / `essays-reader` in the registry, switch slugs `journal` / `essays`. after a corpus change: rebuild, re-populate search, preview deploy, check an entry page and a search, then prod in a batch.
- **changing a corpus safely:** journal — edit the redacted corpus, rebuild, heed any NEW-entry warnings (append metadata to `ENTRIES` by hand, review derived titles), confirm scan flags, re-populate search. essays — edit `essays-source.json`, update the hardcoded count if the corpus size changed, rebuild, re-populate. in both, a build failure is information about corpus/template disagreement; fix the disagreement, never the check.

## 9. not true

- **"the readers are single-page apps."** no — they were, once. now every piece is a real static page with a real url; js re-renders in place or upgrades legacy hash links, nothing more.
- **"the index contains the texts, just hidden."** no — the builds prove the opposite on every run: zero bodies in the index, exactly one body per entry page.
- **"search runs in the browser over embedded data."** no — search is a serverless function over a kv inverted index. bodies never ship to the client for searching.
- **"rebuilding updates the live site."** no — source runs ahead of canonical until a driver prod deploy ships it, and search needs its own re-populate step after that.
- **"hidden scans are just unlinked."** no — they are not copied into the site tree. there is no url to guess.
- **"the essays are dated like the journal."** no — the essays source carries no dates, so the reader emits none. absence of data is rendered as absence, not filled in.
- **"one build script serves both readers."** no — shared doctrine, separate scripts, sized to their corpora. only the search pair and kv helpers are near-copies.
