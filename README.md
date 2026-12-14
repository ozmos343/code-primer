# code primer — outline and pilot shape

status: complete dec 14, 2026 on oz's 'do the whole thing and push it to docs' — layer 1 system map (with dec 14 update §13), 37 layer-2 chapters covering every registry property plus load-bearing non-registry systems, layer 3 mechanism index (02-mechanism-index.md, generated from chapter vocabularies). published unlisted on docs: https://docs.casuconsulto.click/assets/code-primer.html (pilot url serves the same full page) — static file under docs-site/assets/, no manifest/nav/index entry, noindex/nofollow. rebuild with tools/build-docs-html.js after editing markdown, then redeploy docs preview-then-prod through the driver. personal-system chapters are mechanism-only by construction. freshness: chapters stamped verified commit/date; update the chapter in the same pass as a substantial project change.
source of the ask (oz, dec 13, 2026 ~04:49 cst): he has a vibes understanding of his projects, which is basically okay, but things like the jpeg_corrupt mechanism in gigglebitch were unknown to him until an ai surfaced them. he wants a primer for all of his projects, oriented around the code perspective, readable as he gets time: architecture, design choices, etc., so he can reference mechanisms like that without an ai surfacing them.

## the problem this solves, precisely

not "learn to code" and not "read every line." the gap is mechanism-level knowledge of his own systems: what actually happens, in what order, in which process, touching what data, and which choices were deliberate vs accidental. vibes knowledge answers "what is it for." this primer answers "how does it actually work, and where would i look to check."

## scope reality check

- 34 projects in the deploy-budget registry alone (agenda, aohell, art-plates, baph, cybergnosis, daily, dashboard, deploy-budget, digest-api, docs, essays-reader, game, gigglebitch, ipa-playground, journal-reader, kinesys, living-wiki-explorer, lyrics-database, markus-mirror, music, orchestration, ozmos-343, player, projects-hub, ransom, recomp-launcher, renoise-tracker, retention-pond-page, rhymecrafter, rng, suno-explorer, themes, wiki, wordspace).
- plus load-bearing things outside that registry: hardchats/bownser, retention-pond proper, bidipoqo, trackist, daw-engine, 343-engine, up-service, casu-mcp, cads-api, and the shared ssr/registry layer.
- so "all my projects" is roughly 45-55 chapters if done naively. one giant document will rot and won't get read. the shape below is built to avoid both.

## proposed shape: three layers

### layer 1 — the system map (read first, ~1 sitting)
the shared machinery every project sits on, explained once so chapters don't repeat it:
- the casuconsulto.click topology: vercel front doors, cloudzy box services, ec2 (bidipoqo/pond delegates), the vm, browser-only projects.
- middleware prod/preview switch, ssr router, deploy-budget driver + deploy tokens, preview-first/batched-prod.
- the shared registry / programmatic-first rule, themes/palettes/fonts as a shared resource.
- auth shapes: passcode properties, bitwarden-detected logins, shared-auth concept (parked).
- data shapes: where state actually lives per class of project (sqlite on box, vercel functions + blob/kv, baked static, browser local state).
- a table: every project, one line each — what it is, where it runs, where its code lives, chapter status.

### layer 2 — per-project chapters (read as time allows, any order)
one chapter per project, same template every time (below), each stamped with the commit/date it was verified against so staleness is visible instead of silent.

### layer 3 — the mechanism index (the reference layer)
an alphabetical index of named mechanisms across all projects — jpeg_corrupt, deploy token, caps handshake, retention pond tombstone, middleware detour, etc. — each entry: two-to-five sentences on what it actually does, which project/chapter, and the exact file to open to verify. this is the layer that replaces "ask an ai what that thing was."

## chapter template

1. **what it is** — one paragraph, no marketing.
2. **where it lives** — repo, entry points (the 3-6 files that matter), where it runs, canonical + preview urls.
3. **one request, end to end** — walk a single real operation through the code: input, processes, data touched, output. this is the spine of the chapter.
4. **core abstractions** — the handful of concepts the code is organized around, in the code's own names.
5. **design choices and why** — deliberate choices, tradeoffs, and known accidents/hacks labeled as such. provenance where known: oz's call vs tacitus's proposal vs emerged.
6. **invariants and gotchas** — things that must stay true, failure modes, "if you change x, y breaks."
7. **vocabulary** — project-specific terms defined in one line each, feeding layer 3.
8. **verify / change safely** — test suite, how to run it, deploy path, what proof looks like.
9. **not true** — plausible misconceptions about the project, corrected. (the vibes-vs-code delta, named.)

depth rule: mechanism-level, code-anchored (real file paths, real function names), no line-by-line narration, no programming-basics padding. assume a solutions architect reading about his own systems.

## pilot entry, to calibrate depth: jpeg_corrupt (gigglebitch)

verified against ~/workspace/gigglebitch-core/gigglebitch/filters/glitch.py (class JpegCorrupt) dec 13, 2026.

- what it is: the one gigglebitch effect that is real databending rather than pixel arithmetic. most effects transform the pixel array directly; jpeg_corrupt attacks the encoded file.
- mechanism: the current layer's image (a float array, 0-1) is converted to 8-bit rgb, encoded as an actual jpeg at quality 92 into an in-memory buffer, then `hits` × (1-3) random bytes are overwritten with random values at random offsets in the window [400, len-300) — past the header, before the tail, so the file stays decodable-ish — and the wreckage is decoded back to an array. if decoding throws, the input array is returned untouched: the corruption is allowed to fail, the render is not.
- parameters: `hits`, range 1-100 in the dsl (gigglebitch/dsl.py), default 12 in the class. shipped presets use roughly 2-25 (jpeg_last_rites is the showcase: hits 10-25, normal blend).
- design choices: quality 92 keeps the pre-corruption encode near-lossless so the damage you see is the byte flips, not compression mush. the offset window is the whole trick — flip bytes in the header and the file won't open at all; flip them in the scan data and the decoder produces torn blocks, color shifts, and partial rows. fallback-to-input means high hits degrade to "no effect" instead of an error, which is why the param audit could safely widen hits to 100.
- where else it lives: primitives.json (registry entry), presets.py + shipped_presets/*.glitch (usage), legacy-js-engine/index.html (the original js implementation, same mechanism), rust/gigglebitch-core/src/effects/glitch1.rs + src/jpeg.rs (rust port; behaviour must match, encoded bytes need not — different encoder, different corruption landing spots).
- not true: it does not simulate jpeg artifacts with math, and it does not corrupt the user's original file — it re-encodes the in-flight layer and corrupts that copy.

## prioritization proposal

tier 1 (daily load-bearing + most mechanism-dense): gigglebitch (pilot), player/la.playa, hardchats/bownser, deploy-budget + middleware/ssr, retention-pond, trackist, themes.
tier 2 (live properties): hub, daily, docs/wiki, rng, wordspace/etymography, kinesys, 343-engine, aohell, ransom, lyrics, journal, essays, suno-explorer, ipa, cybergnosis, recomp, rhymecrafter, markus, orchestration, music, plates, game, dashboard, agenda, digest-api, casu-mcp, bidipoqo, up-service, daw-engine.
tier 3 (spec-stage / dormant): one short chapter each, honest about being spec-only — poop-structures, euthymia, caps, etc.

## open calls for oz

1. home: docs.casuconsulto.click is public; some chapters (cads, dashboard, agenda) touch personal systems. proposal: primer source stays private (this workspace / a private repo) and publishable chapters get promoted to docs deliberately, per chapter. or: public from the start, personal projects excluded.
2. pilot first: write layer 1 (system map) + the full gigglebitch chapter, oz reads and calibrates depth, then the rest follow the template. vs. generate everything and calibrate after (faster, but 50 chapters at the wrong depth is 50 rewrites).
3. reading surface: markdown chapters here, a docs-site section, pdf/epub export for phone reading, or all three from one source.
4. freshness: chapters stamped with verified commit/date, plus a standing rule that a substantial change to a project updates its chapter in the same pass — otherwise this rots like every hand-edited hub card did.
