# daily + discourse

*verified dec 14, 2026 against `~/workspace/vercel-apps` @ `84a6cf68` for daily (note: daily's `api/` tree, tests, and `vercel.json` were untracked in that shared repo at verification — the code described here is on disk and live, but not yet committed there) and `~/workspace/discourse-api` @ `5853b40` (clean) for discourse. live checks the same day: `https://daily.casuconsulto.click/` and `/cad-pems` both 200; `GET https://api.casuconsulto.click/discourse/health` reported `ok: true` with 1 public discourse. the discourse test suite ran green locally: 15 tests. the shared machinery (switch, driver, ssr kit) is chapter 01. this chapter is mechanism only: it describes how records move and render, and contains no record content whatsoever.*

## 1. what it is

two systems that share a chapter because they share a shape: a database-backed record store behind a dumb-client-friendly api, with server-rendered html faces that hold no state of their own. **daily** is a single-page server-rendered face: one Vercel function fetches timestamped records from an api, fetches a secondary json feed, and renders the combined page per request, edge-cached. it owns no data; everything it shows is fetched, and its failure modes are about honest absence. **discourse** is a site-wide annotation layer: a stdlib-python + sqlite service where a *discourse* — a living summary plus an append-only turn-by-turn history — hangs off a subject on some property of the site, private by default, published by explicit act, with visitor commentary retained raw and private until integrated by hand.

## 2. where it lives

**daily** — `~/workspace/vercel-apps/daily/`:
- `vercel.json` — rewrites `/`, `/cad-pems`, and `/cad-pems/` to the one function; everything else (`assets/`, `toys/`, the json files) serves as static files.
- `api/router.js` (36 lines) — wires the vendored ssr kit's `createRouter` to the page handler, with site config (canonical url, og image, css, heading). static literal requires, as everywhere, so the bundler ships the modules.
- `api/_cad-pems-handler.js` (83 lines) — the fetch-and-render glue: network, status codes, cache policy. shared verbatim with the hub's copy of the same page; only the `site` config differs between the two deployments.
- `api/_render-cad-pems.js` (494 lines) — the pure renderer: records in, html out, including an inline svg chart generated from the records. no network, no globals; testable in isolation.
- `api/_ssr/` — the vendored ssr kit: `router.js` (route matching, format negotiation, cache headers, redirects), `fetch.js` (`fetchJson` with a typed `FetchError`), `html.js` (escaping, page shell, theme boot snippet, alternate-link generation).
- `middleware.js` — the prod/preview switch detour, prepared but **not yet shipped**: its header says the preview origin is still a placeholder, so shipping it now would detour `?env=preview` to nothing. daily is not in `ssr-projects.json` and the registry deploy set does not include the middleware. canonical currently serves the function directly, which the dec 14 check confirmed (200, no switch headers).
- `data.json`, `lifelog.json`, `index-static.html`, `toys/` — static companions in the deploy set. the secondary feed the handler fetches defaults to the site's own `lifelog.json`. `index.html` is forbidden in the deploy set by registry note: a source `index.html` would shadow the ssr rewrite, because Vercel's filesystem wins over rewrites.

**discourse** — `~/workspace/discourse-api/`:
- `app.py` (1,090 lines) — the whole service: schema, validation, handlers, fragment rendering, commentary intake. stdlib `http.server` + sqlite, mounted at `api.casuconsulto.click/discourse` on the ec2 box (systemd unit `discourse.service`, port 8010); preview instance `discourse-preview.service` on :8015 with its own database, mounted at `/discourse-preview` via `DISCOURSE_BASE`.
- `redact.py` — serve-time redaction for public reads, near-twin of the blog's.
- `client.py` — the operator cli: pin queue, commentary queue, by-subject lookup. reads the write token from a mode-600 config file.
- `SPEC.md` / `README.md` — design record and operator map. the database (`data/discourse.db` on the box) is never in a deploy sync set.

## 3. one request, end to end

daily first: a reader loads the canonical page.

1. **rewrite to the one function.** `/` rewrites to `api/router.js?route=cad-pems`. the ssr kit's router parses the url, negotiates format, and dispatches to the handler with a context object `{req, res, pathname, query, params, format}`.
2. **format negotiation short-circuits.** `?format=json` or `?format=txt` returns a 307 redirect to the canonical api endpoint (`<api-base>/entries.json` / `.txt`). the page does not render its own twins; the api is the dumb-client surface and the face just points at it.
3. **the primary fetch decides the status code.** the handler fetches `<api-base>/entries.json` (default `https://api.casuconsulto.click/cads`, overridable by `CADS_API_BASE` for fixture testing). on failure it renders the page shell with an error statement and endpoint links, status **502**, `cache-control: no-store` — never fabricated records, never a blank 500, and the error page is never edge-cached. the renderer receives the error as data and renders absence honestly.
4. **the secondary fetch degrades independently.** the secondary json feed (default the site's own `lifelog.json`, overridable by `LIFELOG_URL`) is fetched next. its failure does not fail the page: status stays 200, records render, and the absence is stated on the page. the two sources have different criticality and the handler encodes that asymmetry explicitly — primary failure is a 502, secondary failure is a footnote.
5. **render, then cache at the edge.** `renderCadPemsPage()` is pure: sort records ascending, compute latest readout and per-series statistics, generate the svg chart, group records by day, interleave the secondary feed, emit html through the ssr kit's `pageShell` (theme boot snippet, og tags, alternate links to the api twins). success responses carry `s-maxage=60` with stale-while-revalidate 300: the prebake lives at the cdn edge, refreshed at most once a minute, rather than in the repo or a build step.

now discourse: a discourse is pinned, discussed, and published.

1. **create is private, always.** `POST /discourse` (bearer auth) with a subject — `property + subject_type + subject_id + canonical_url`, plus an optional anchor pinning a finer location (text span, timestamp, page section, image region). `normalize_create()` validates and **refuses** any visibility other than private: publication is a separate explicit act, never a creation parameter. the row lands with status `pinned`, revision 1, and an initial revision snapshot. the id is `dsc_<random>`; the slug is derived and unique.
2. **turns append; summaries revise.** `POST /discourse/<id>/turns` appends a curated turn — speaker, kind (`seed`, `position`, `pushback`, `question`, `evidence`, `distinction`, `refinement`, `concession`, `synthesis`, `correction`, `watch`, `visitor`), optional beat grouping, optional `responds_to` — with a per-discourse sequence number, append-only. corrections are new turns, not edits; the path is the record. `PUT /discourse/<id>` revises the living summary, structured sections (`positions`, `pushback`, `open_questions`, `watch`), status, or subject; each revision bumps the counter, snapshots the prior state into `revisions`, and records `incorporated_turn_seq` — how much of the turn history the summary has absorbed. a subject move leaves the old reference behind as an alias, so existing embeddings keep resolving. visibility changes through `PUT` are refused; they go through publish/unpublish only.
3. **publish is a flip, unpublish is a flip back.** `POST /discourse/<id>/publish` sets visibility public. there is no delete route anywhere in the service: archive status plus unpublish retires a discourse without destroying the record.
4. **public reads see only public, redacted.** `GET /discourse/index.json|.txt`, `/<id>.json|.txt`, `/<id>/turns.json|.txt`, `/property/<slug>.json|.txt`, and `/by-subject?...` serve public discourses through `redact_obj()`. a private discourse is invisible including its existence: unauthenticated reads get the same 404 as a nonexistent id. seed notes, source references, raw visitor commentary, and full prior revisions never serve publicly — the public record shows revision count and timestamps, and the full snapshots are auth-only at `/<id>/revisions.json`. stored text is verbatim; redaction happens at serve time.
5. **the fragment is the embed surface.** `GET /discourse/<id>/fragment.html` returns a no-js html fragment — summary, expandable turns, and (when enabled and public) a commentary form — styled with theme variables so a consuming property can include it and have it dress itself. embedding is proven at the fragment level; wiring a property to fetch-and-include it is per-property work, not done by the service.
6. **visitor commentary is input, not a comment section.** `POST /discourse/<id>/commentary` is the one public write: consent required (the consent text states the raw text is retained privately and may be integrated with attribution), 4,000-character cap, honeypot, rate limit per ip hash (default 5/hour, env-tunable), kill switch `DISCOURSE_COMMENTARY_ENABLED`. submissions land `unprocessed` in `visitor_commentary` with ip stored as hash only, and surface in the auth-only queue. integration is manual: a human reads the queue, folds what earns it into the summary as an attributed revision, and marks the commentary `integrated` / `held` / `declined`. raw commentary never publishes as-is.

## 4. core abstractions

**daily: pure renderer, impure handler.** `_render-cad-pems.js` takes records and returns html; `_cad-pems-handler.js` owns fetching, status codes, and cache headers. the split is what lets the same page deploy on two properties with different site config, and what makes the renderer testable against fixtures (`tests/cad-pems.test.js`, injectable `fetchImpl` in the handler).

**daily: edge cache as prebake.** `s-maxage` + stale-while-revalidate replaces both static generation and per-request origin load. freshness bound is one minute; correctness under failure is protected by `no-store` on the 502 path. the ssr kit's `cacheHeaders()` centralizes the policy so handlers state intent (`{sMaxAge: 60, swr: 300}` or `{cache: false}`) rather than header strings.

**discourse: the subject triple.** `property + subject_type + subject_id` is the address of a discourse — one canonical discourse per subject, a second topic on the same subject needs an explicit distinct slug. `subject_aliases` maps former addresses to the discourse, so subjects can move without breaking embeddings. `/by-subject` is the embedding lookup: a property asks "is there a discourse about this thing of mine" and gets the public one, aliases resolved.

**discourse: living summary over append-only history.** the summary is the artifact that revises in place; turns are the evidence trail that never edits. `incorporated_turn_seq` binds them: a reader can tell whether the summary has absorbed the latest turns or lags behind them. sections keep attribution in separate columns — positions, pushback, open questions, watch items are distinct lists, not prose soup.

**discourse: lifecycle and visibility are orthogonal.** status (`pinned → discussing → open → settled / archived`) tracks where the thinking is; visibility (`private` / `public`) tracks who may read it. creation forces private; status transitions never publish; publish never changes status. the pin queue (`GET /discourse/pins`, auth, oldest first) is the work list of subjects where thinking is owed but not yet had.

**both: dumb-client surfaces.** daily redirects format requests to the api twins; discourse serves manifest, index, record, and turns in json and txt natively, plus the html fragment. neither requires js for reading. the contract is the endpoints; the provider is a detail — both services state this in their headers, and both are stdlib-only so the statement stays true.

## 5. design choices and why

- **daily owns no data.** the face is a renderer over an api and a json feed. state lives in the api's store; the page can be redeployed, moved, or duplicated (the hub runs the same handler) without data migration.
- **honest absence over fake completeness.** primary-source failure is a labeled 502 with endpoint links; secondary failure is a labeled gap in a 200. the alternative — rendering stale or partial data as if whole — is the failure mode the handler's status-code discipline exists to prevent.
- **discourse is private by default, publish is an act.** creation refuses public visibility; the summary publishes only when someone flips it. the raw discussion stays wherever it happened (chat); what the service stores is the curated summary and turn record, not a transcript dump.
- **commentary integrates by hand.** visitor input is retained raw and private, read by a human, and folded into the summary with attribution.
- **no delete, anywhere.** discourse retires by archive + unpublish. daily has no writes at all. records that took thinking to produce are not destroyed by an endpoint.
- **serve-time redaction, verbatim storage.** same discipline as the blog: the store holds what was written, public reads are filtered on the way out, and private material (seed notes, source refs, raw commentary, full revisions) is excluded structurally from public serializers rather than filtered by pattern.
- **preview as second instance.** discourse preview is the same code, separate db/port/mount on the same box — because an api-path service has no preview vhost shape. daily's preview, by contrast, is not yet real: the middleware is written and deliberately unshipped until a preview origin exists, rather than detouring to a placeholder.

## 6. invariants and gotchas

- **daily's code is live but partly uncommitted.** at verification, `api/`, `tests/`, `vercel.json`, and companions were untracked in the shared vercel-apps tree, and several tracked daily files were modified. the chapter describes disk + live behaviour; a fresh clone of that repo would not reproduce the daily face. committing that tree is owed work, and until then the deployment is ahead of the repo.
- **a source `index.html` shadows the daily rewrite.** Vercel serves filesystem before rewrites; the registry forbids `index.html` in the deploy set for exactly this reason (`index-static.html` is the static companion's name). adding one back would silently serve stale static content at `/` while the function stays healthy.
- **the 502 must never cache.** error renders use `cache: false`. if that regresses, the edge will serve the failure page for the cache window after the api recovers — the exact confusion the no-store rule prevents.
- **daily middleware is prepared, not shipped.** flipping a `daily` switch today does nothing, because the middleware is not in the deploy set and daily has no ssr-projects entry. the file's header states the shipping condition: a real preview surface first.
- **discourse ids are capability-shaped but not capabilities.** private discourses 404 to unauthenticated reads even with a correct id; existence itself is protected. conversely, a public discourse's fragment and turns are public to anyone with the id — publish means publish.
- **revision snapshots are auth-only, counts are public.** do not "fix" the public serializer to include prior summary text; the boundary is deliberate. the same applies to seed notes and source references, which never leave through public reads at any visibility.
- **commentary rate state is ip-hash rows.** clearing old commentary resets budgets; the queue is the moderation record, so process by status change, not deletion. there is no delete route to reach for in a panic — the kill switch (`DISCOURSE_COMMENTARY_ENABLED=0`) closes intake while reads stay up.
- **subject moves need the alias path.** revising a discourse's subject through `PUT` records the old triple as an alias automatically; creating a second discourse for the moved subject instead would fork the record and break the one-canonical-discourse invariant.

## 7. vocabulary

- **daily face** — the server-rendered page at daily.casuconsulto.click: one function, fetched records, edge-cached, no owned state. `api/router.js`, `api/_cad-pems-handler.js`.
- **ssr kit** — the vendored `api/_ssr/` modules (router, fetch, html shell) shared across properties; cache doctrine and format negotiation live here.
- **discourse** — one annotation record: subject triple + optional anchor, living summary, sections, append-only turns, lifecycle status, visibility. `discourses` table in `discourse-api/app.py`.
- **subject triple** — `property + subject_type + subject_id`, the canonical address of a discourse; aliases map former triples to it.
- **anchor** — optional finer pin inside a subject: text span, timestamp, page section, or image region.
- **turn** — one curated dialectic move (kind + speaker + optional beat/`responds_to`), append-only, sequence-numbered per discourse.
- **living summary** — the revisable summary artifact; each revision snapshots the prior state and records `incorporated_turn_seq`.
- **pin** — a discourse in `pinned` status: thinking owed, not yet had. the pin queue is the auth-only work list.
- **fragment** — `GET /discourse/<id>/fragment.html`: no-js embeddable summary + turns + commentary form, theme-variable aware.
- **commentary queue** — raw visitor submissions awaiting manual integration; never served publicly as-is.

## 8. verify / change safely

- **tests:** discourse — `python3 -m unittest discover -s tests` in `~/workspace/discourse-api`, 15 tests green dec 14, 2026 (contract suite: lifecycle, visibility, redaction boundary, commentary guards, aliases). daily — `tests/cad-pems.test.js` against the pure renderer and handler with injected fetch; note the untracked-tree caveat in §6 before trusting a clone to contain it.
- **proof levels:** daily — canonical `/` 200, `?format=json` 307 to the api twin, and a fixture-backed local run for the 502 path (never by breaking prod). discourse — `/discourse/health` for liveness and public count, index json/txt for public shape, a private id read unauthenticated expecting 404, fragment html for embed shape.
- **deploy paths:** discourse through the driver, preview instance first (`discourse-preview`, separate db), then prod service, token observed live; box db never in a sync set. daily through the driver as a Vercel project with its registry deploy set — minus `index.html`, always — and the middleware joins the set only when a preview origin exists.
- **changing safely:** daily renderer changes are pure-function changes: fixture in, html out, test asserts. handler changes must preserve the status-code asymmetry (primary 502/no-store, secondary degraded 200). discourse schema changes follow the house pattern — additive tables/columns, serializers decide public shape explicitly, and any new public field needs a redaction decision before it ships.

## 9. not true

- **"daily is a static page regenerated on a schedule."** no — it renders per cache miss from live fetches; the edge cache is the only prebake, with a one-minute freshness bound.
- **"daily stores the records it shows."** no — it owns no data. the api is the store; the face is a renderer that two properties share.
- **"the format twins are rendered by the page."** no — daily redirects `?format=json|txt` to the canonical api endpoints. the twin has one home.
- **"discourse is a comment system."** no — visitor commentary is private input integrated by hand into a curated summary. raw submissions never publish; there is no public thread.
- **"publishing a discourse publishes its history of drafts."** no — prior revisions, seed notes, and source references stay auth-only at every visibility. the public record shows counts and timestamps.
- **"private discourses are unlisted but readable by link."** no — unauthenticated reads 404, existence included. the id is an address, not a key.
- **"deleting is how you retire a discourse."** no — there is no delete route. archive plus unpublish retires it; the record persists.
- **"daily preview works via ?env=preview."** no — the middleware is written but unshipped, awaiting a real preview origin. today canonical always serves the function.
