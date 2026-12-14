# rng — random website generator

*verified dec 14, 2026 against `~/workspace/vercel-apps/rng`, which is its own repo (ozmos343/rng) nested in the vercel-apps tree, @ `20a70f2`, clean working tree. live check the same morning: `https://rng.casuconsulto.click/` 200 (`x-served-from` via the ssr switch, ingest bundle header present); `GET /api/generate?theme=retro` 200 returning a site object; `GET /api/direct?seed=424242&theme=retro` 302 to an absolute `/s/...` url carrying the seed and resolved options; `/?direct=1&seed=424242&theme=retro` 307 to `/api/direct?...` preserving the query. `node scripts/test-gen.js` — all checks passed. one correction up front: the coordinator brief for this chapter mentioned a "guesser model" under rng. there is no guesser in this repo — no such code, route, or model file; the pronunciation guesser in the system is barback's g2p model, covered in the web-toys chapter. this chapter covers what rng actually is.*

## 1. what it is

rng is a slot machine that pays out in websites. you pull the lever (or set options: theme, density, text amount, image count, chaos), it rolls a complete, standalone, faintly unhinged web page — retro homepage, corporate landing, blog, store, or chaotic geocities — at its own real url, and then it hands you the destroy link: the generated site's url fed to Destroy Any Website, where you tear the page apart by touch. roll a website, destroy it. the whole thing is a port of the original random-website-generator space to its own vercel project, faithful in sections, wording, controls, and defaults; the generated copy banks are a re-implementation from the port inventory rather than a byte copy, because the space's source was not readable outside the artifact runtime. behaviour, ranges, defaults, and the destroy-link format are preserved exactly.

## 2. where it lives

- **tool page**: `index.html` + `assets/site.css` + `assets/app.js`. preview, generator options, drive-it-from-the-url, past generations — same sections as the original.
- **generator**: `api/_gen.js` (~370 lines). the shared deterministic core. underscore-prefixed so vercel does not treat it as a function.
- **handlers**: `api/_generate.js`, `api/_site.js`, `api/_direct.js`, consolidated dec 11, 2026 behind one router, `api/router.js` — three functions became one, per the standing consolidation pattern. `vercel.json` rewrites the public paths (`/api/generate`, `/api/site`, `/api/direct`, `/s/:slug`) to the router with a `route` parameter, redirects `/?direct=1` to `/api/direct`, and rewrites everything else to the ssr switch (`api.casuconsulto.click/ssr/rng/`) so the tool page itself rides the prod/preview toggle. note the rewrite carve-out: `/:path((?!api/|s/).*)` — generated sites and api routes never detour through the switch; only the tool page does.
- **themes**: `assets/themes-rng.css` vendored from the themes repo via rng's own adapter (`build-themes.py` regenerates), plus the hosted selector mounted on open and destroyed on close. generated sites, by contrast, carry their own inline css and know nothing of the theme system — they are period pieces, not citizens.
- **urls**: canonical `https://rng.casuconsulto.click/`, preview `rng.preview.casuconsulto.click`, generated sites under `/s/<slug>?seed=...&...`.

## 3. one request, end to end

you open the tool page and roll.

1. **the tool page loads through the switch.** canonical `/` rewrites to the ssr router, which serves prod or preview per the switch and injects the preview pill in preview mode. the page itself is static html/css/js; the boot snippet applies your `casu-theme` cookie pre-paint like everywhere else.
2. **rolling is an api call.** `assets/app.js` collects the options (any of theme/density/text/images/chaos may be `random`) and calls `GET /api/generate?theme=&density=&text=&images=&chaos=`. the handler (`api/_generate.js`) rolls a random 31-bit seed — always; a `seed` parameter sent to `/api/generate` is ignored, verified live — resolves any random/missing fields from that seed, and returns the site object as json: `slug`, `title`, the resolved `theme`/`density`/`textAmount`/`imageCount`/`chaos`, `seed`, absolute `siteUrl`, `destroyUrl`, `createdAt`. nothing is stored. there is no database, no blob, no record of the roll anywhere server-side.
3. **resolution is seeded, not sampled.** `resolveOptions` in `_gen.js` runs `mulberry32(seed)` and picks each unresolved field from the stream in a fixed order; out-of-range values (images outside 0–12, chaos outside 0–10, unknown theme names) are treated as unresolved and rolled. geocities gets a minimum effective chaos of 4, enforced both at resolution and again at render, because a calm geocities page is a contradiction the generator refuses to emit.
4. **the site url is the site.** `siteUrl` is `https://rng.casuconsulto.click/s/<slug>?seed=<seed>&theme=...&density=...&text=...&images=...&chaos=...` — every parameter needed to re-render the page is in the url. `GET /s/<slug>` rewrites to the site handler, which parses seed and options, calls `generateSiteHtml(seed, opts)`, and returns the full standalone html. if the seed is missing or unparseable, it falls back to `hashStr(slug) % 2147483647` (an fnv-style hash), so even a bare slug url renders something stable. same seed + same options = byte-identical page, forever, on any instance. the slug itself (`velvet-otter-x8k2p9` shape: adjective-noun-6 chars) is rolled from the seed at generate time and is decoration — identity lives in the seed and options, not the name.
5. **generation is a pure function with content banks.** `generateSiteHtml` seeds `mulberry32(seed)` and draws everything from the stream: title from per-theme name banks (`xX_PixelCircuit_Xx's Homepage`, `Apex Dynamics Solutions`, `The Wandering Otter Journal`…), nav, shuffled headings/cards/items/products/posts, sentences alternating generic and theme banks, a visitor counter. density scales structure (sections 2/4/7, cards 2/4/8, list items 3/6/12 for sparse/balanced/cluttered); text scales paragraphs (0.6×/1×/1.7×); exactly `imageCount` picsum images are emitted — counted, with any unplaced images appended at the end so the count is exact, using seeded picsum urls (`picsum.photos/seed/<seed>-<n>/...`) so the pictures are as deterministic as the words. chaos 0–10 is a probability scale (`p = chaos/10`) driving tilts, rainbow headings, spin badges (chaos ≥ 5), and marquees (chaos ≥ 7). hero, form, and footer are per-theme set pieces. all css is inline in the generated page; forms and buttons are inert (`onsubmit="return false"`). the page is complete, self-contained, and slightly too pleased with itself, by design.
6. **preview and history are client-side.** the tool page shows the generated site in a scale-to-fit preview (full page visible at phone width), wires the destroy button to `destroyUrl`, and records the generation in the visitor's `localStorage` — last 30, newest first, recorded when a site is displayed, not only when rolled. past generations render rows with preview/open/destroy actions. this differs from the original space, whose history was server-side and shared; vercel has no shared store here, and the port chose local history over inventing one.
7. **destroy is a link, not an integration.** `destroyUrl` is `https://destroy.spritefusion.com/?from=badge&url=<url-encoded siteUrl>`. rng does not call destroy's api, embed it, or know whether you went. the contract is just: a real, fetchable, absolute url that destroy can load and let you wreck. determinism is what makes that safe — destroy fetching the url later gets the same page you previewed.

**the `direct=1` path** deserves its own paragraph because it is the mechanism most likely to be misremembered. `https://rng.casuconsulto.click/?direct=1&theme=&density=&text=&images=&chaos=&seed=` answers with a real server-side redirect chain to a generated site, skipping the tool page entirely: `vercel.json` 307-redirects `/` with `direct=1` to `/api/direct` (a redirect, not a rewrite — changed deliberately in commit `205607d`, because the query must survive into the handler), and `_direct.js` rolls exactly like generate — random 31-bit seed unless a valid seed is supplied, random fields resolved server-side — then 302s to the absolute `/s/` url. server-side is the point: Destroy Any Website (or any fetcher) following the direct url lands on a real generated page without executing javascript. with an explicit seed it is deterministic — same seed, same Location, pinned by test. without `direct=1`, the tool page serves as usual and the handler never runs.

## 4. core abstractions

**the seed is the database.** a generated site is a pure function of (seed, resolved options). storage is replaced by arithmetic: `mulberry32`, a small fast seeded prng, is the only randomness in rendering, and every draw happens in a fixed order from one stream. that is why urls are shareable, destroy can fetch cold, and there is nothing to back up, migrate, or lose. the corollary: changing the order or number of draws in `generateSiteHtml` changes every existing site url's page. the content banks and draw sequence are, in effect, a published format.

**resolved options vs rolled options.** the api boundary speaks in possibly-random fields; everything downstream speaks in resolved ones. `resolveOptions` is the one place randomness-as-choice happens, and the site url carries resolved values, so re-rendering never re-rolls. the chaos word (`zen garden` / `lightly weird` / `spicy` / `unhinged` / `MAXIMUM`) is presentation of the resolved number, not state.

**the slug is a name, not a key.** adjective-noun-tail, rolled from the seed, human-quotable, and load-bearing only as the hash fallback when a url arrives without a seed. two different seeds can theoretically mint the same slug; nothing breaks, because the query string disambiguates.

**one router, three routes.** generate (json), site (html), direct (redirect) share `_gen.js` and differ only in what they do with the roll. consolidation kept the public paths byte-identical; `tests/router.test.js` pins the route table and the `direct=1` redirect chain.

## 5. design choices and why

- **determinism over storage (the port's central choice).** the original space stored generated sites as blobs; those blobs were unreachable from outside the space and could not be migrated, so the port made storage unnecessary instead of recreating it. past generations starting empty was accepted as the cost. the win compounds: no store to secure, no expiry, no cleanup, and destroy integration is a url.
- **faithful port, re-implemented banks.** sections, wording, controls, defaults, ranges, and link formats preserved exactly; sentence banks rewritten from the inventory because the originals were unreadable. behaviour parity is tested; copy parity is explicitly not claimed.
- **exact image counts.** `imageCount` is a promise the tests check across every theme × density × 0/1/12 images. unplaced images go in a tail rather than being dropped — a small mechanism in service of a countable contract.
- **geocities minimum chaos 4**, enforced twice (resolve and render) so even a hand-crafted url cannot produce a sedate geocities page. some invariants are aesthetic and still invariants.
- **local history, capped at 30.** the visitor's rolls are the visitor's data; localStorage is the honest store for it, and the cap keeps it a toy, not an archive.
- **generated sites are not themed citizens.** inline period css, comic sans where appropriate, no selector, no cookie. the tool page adopts the theme system; its output pointedly does not.
- **accidents, labeled.** `/api/generate` ignoring a supplied `seed` while `/api/direct` honors one is an asymmetry a reader will trip on; it is current behaviour, verified live, and arguably correct (generate means roll; direct means land somewhere specific) — but it is undocumented in the readme. the readme also still says the live url is the vercel.app address "until the subdomain DNS lands"; dns landed long ago.

## 6. invariants and gotchas

- **draw order is a published format.** adding a `pick()` call in `generateSiteHtml` re-rolls every downstream choice for every existing url. new features must draw after existing draws, or accept that all shared/destroy urls change their pages.
- **the `s/` and `api/` carve-out in the ssr rewrite must stay.** if generated sites detour through the switch, preview mode would badge them and destroy would fetch a pill-bearing page; if api routes detour, the json contract breaks.
- **`direct=1` must remain a redirect, not a rewrite**, and the 302 target must stay absolute. destroy and other fetchers depend on landing on the canonical site url.
- **seed range is 31-bit.** direct validates `0 ≤ seed < 2147483647` and re-rolls outside it; generate always rolls its own. hand-crafted seeds beyond that do not do what you expect.
- **picsum is a live dependency of generated pages.** the html is deterministic; the images are fetched from picsum.photos at view time. offline, a generated site is text and broken-image icons. the count contract is about `<img>` tags, not loaded pixels.
- **history is per-browser and lossy.** clearing site data erases past generations; there is no server copy to restore from. the urls themselves, if saved elsewhere, still work forever.
- **chaos decorations are probability, not count.** chaos 10 does not guarantee every heading tilts; it sets `p = 1` and thresholds gate badges/marquee. do not write tests that assert a specific decoration at a specific seed unless the seed is pinned.

## 7. vocabulary

- **roll** — one generation: seed + resolved options + the site they determine.
- **seed** — 31-bit integer; with resolved options, the complete identity of a generated site.
- **resolved options** — theme/density/textAmount/imageCount/chaos after random fields are rolled. what the site url carries.
- **slug** — the adjective-noun-tail name in `/s/<slug>`; decoration, plus hash fallback identity.
- **destroy url** — `destroy.spritefusion.com/?from=badge&url=<encoded siteUrl>`; the whole integration.
- **direct=1** — server-side redirect entry point: roll and 302 straight to the site, no tool page, no javascript required of the fetcher.
- **chaos** — 0–10 decoration probability scale; geocities floor of 4; badges at ≥5, marquee at ≥7.
- **past generations** — localStorage history, last 30, recorded on display.
- **mulberry32** — the seeded prng in `api/_gen.js`; the only randomness in rendering.

## 8. verify / change safely

- **tests**: `node scripts/test-gen.js` (determinism, exact image counts across theme × density, handler responses, absolute site/destroy url round-trips, direct 302 + determinism — all passed at verification) and `tests/router.test.js` (route table, direct redirect chain), plus `tests/test-theme-adoption.mjs` for the selector wiring.
- **proof levels**: curl `/api/generate` and check the site object shape; curl `-I` the `direct=1` url and follow the chain to the `/s/` location; fetch a generated site twice and diff for byte-identity. destroy itself is a third-party surface — verify the link format, not their uptime.
- **deploy**: through the deployment driver, preview-first (slug `rng`); success is the driver-minted token observed at `/.deploy-token` on the deployed surface, per the readme and chapter 01. the copy list lives in the driver manifest, not in a hand-staged set.
- **changing the generator**: run test-gen, and think in draw-order terms (§6). changing banks' wording changes pages but not structure; changing bank lengths changes draws. either is allowed; neither is free.

## 9. not true

- **"generated sites are stored somewhere."** nowhere. the url is the site; the server re-derives it from seed + options on every fetch. there is nothing to delete and nothing to leak.
- **"the slug identifies the site."** the seed and options do. the slug is a rolled name, and only becomes identity as a hash fallback when the seed is missing.
- **"past generations are shared / server-side."** that was the original space. the port's history is your browser's localStorage, last 30, gone when site data clears.
- **"`/api/generate?seed=...` rolls that seed."** it ignores the parameter and rolls fresh — verified live. seed-pinning lives on `/api/direct` and in `/s/` urls.
- **"destroy is integrated into rng."** rng emits a link with an encoded url. everything after the click is Destroy Any Website's machinery.
- **"rng has a guesser model."** it does not — no model, no inference, no guessing anywhere in the repo. the system's guesser is barback's g2p pronunciation model (web-toys chapter). rng's only model of the future is mulberry32.
- **"a chaos-0 geocities page exists if you craft the url."** the floor of 4 is enforced at render as well as resolution. the generator will not emit it.
