# preview-host

*verified dec 14, 2026 against preview-host @ `dca3fe3`. live check the same day: `https://rng.preview.casuconsulto.click/` → 200, `server: preview-host`, `x-robots-tag: noindex, nofollow`, `cache-control: no-cache, must-revalidate` — this service, answering. the switch/router machinery that fetches these origins canonically is the deploy-budget chapter; this chapter is the landlord underneath it.*

## 1. what it is

preview-host is the generic per-project preview vhost server for casuconsulto.click: one stdlib-python process on the cloudzy box that routes by Host header and serves static files from `/srv/preview/<label>/dist/`. oz's dec 11, 2026 ruling behind it: every project gets its preview vhost created up front, ready to be deployed to, instead of standing one up mid-incident while the Vercel quota burns. a label with nothing deployed serves an honest placeholder page naming the rsync target. it is deliberately the smallest thing in the infrastructure cluster: 247 lines, no dependencies, no state of its own. the box has no node; this is what fits.

## 2. where it lives

- **repo — `~/workspace/preview-host`** (github ozmos343/preview-host). `preview_host.py` is the server; the `LABELS` dict in it (29 labels on disk dec 14, each mapped to its canonical url) is the registry of who gets a room. `preview-host.service` is the systemd unit (runs as tacitus, loopback 127.0.0.1:8013, restart on failure). `Caddyfile.cloudzy` is the live caddy config snapshot, kept in-repo for rebuild. `tests/test_preview_host.py` covers host routing, placeholder, static serve, traversal, and noindex (12 test methods).
- **where it runs**: cloudzy, behind Caddy. wildcard dns `*.preview.casuconsulto.click` points at the box, so a new project's preview name resolves before anything exists — dns has been pre-forgiven, no per-project dns step ever. Caddy holds one explicit site block per label proxying to :8013; the prefix host `preview.casuconsulto.click/<label>/` proxies here too, same tree, two doors one closet. preview label is the project's root subdomain (canonical and preview differ by one label; hub is the apex exception), and two labels have vhosts before they have canonical subdomains.
- **who is not served here**: projects that outgrow static (api handlers, og injection) graduate to their own shim service and port, and their caddy block gets repointed — trackist, docs, and tunes already work that way. preview-host serves the generic static majority.

## 3. one request, end to end

the operation: `GET https://rng.preview.casuconsulto.click/some/path`, and its canonical-mode cousin where the ssr router fetches this origin server-side in preview mode.

1. **Caddy terminates tls and proxies by site block** to `127.0.0.1:8013`, preserving the Host header. that header is the entire routing table.
2. **`resolve_label(host, path)`** strips the port, lowercases, and checks the shape: host ending `.preview.casuconsulto.click` with a single-label prefix present in `LABELS` → that label, path unchanged. the prefix host instead takes the label from the first path segment and strips it. anything else — unknown label, dotted label, foreign host — is `(None, path)` and a plain 404. no fuzzy matching, no default room.
3. **`safe_join(dist, inner)`** maps the url path under `/srv/preview/<label>/dist/`: percent-decode, normalize, join, then verify the result is the root or under it. traversal spellings return `None` and a 400. the check is on the normalized filesystem path, not on the url string, which is the only version of this check that works.
4. **serve, placeholder, or spa fallback.** a directory path serves its `index.html`; an existing file serves with `content_type()` (explicit table for js/css/json/svg/fonts/manifest — and `.md` as `text/plain; charset=utf-8`, see §5); if the dist has no `index.html` at all, nothing is deployed yet, so root gets the placeholder page at 200 and everything else gets the placeholder at 404; if an index exists and the path is extensionless, the shell serves (spa shape); otherwise honest 404. every response carries `x-robots-tag: noindex, nofollow`; html is `no-cache, must-revalidate`, everything else `no-cache`. previews are for us, not search engines, and never for a stale cache's opinion.
5. **the deploy-token door.** `preview.casuconsulto.click/.deploy-token` on the prefix host serves preview-host's *own* driver token from `TOKEN_FILE` — the service-channel proof for this service itself, distinct from any project's `/.deploy-token` inside its dist tree, which is just a file the driver rsynced there. two tokens, two scopes, one path shape; §6.

deploying into a room is the driver preview channel: stage the set, inject the token, rsync `--delete` to `/srv/preview/<label>/dist/`, fetch the token back live. no restart, no caddy edit — the directory is read per request, which is why a preview deploy is seconds and why the placeholder flips to real content the moment files land.

## 4. core abstractions

there is really one abstraction — **the label** — and everything hangs off it. a label is simultaneously a dns name (wildcard, free), a caddy site block (explicit, hand-added with backup + validate + graceful reload), a `LABELS` entry (label → canonical url, used for routing and the placeholder's canonical link), a directory (`/srv/preview/<label>/dist/`), and the driver's preview target. adding a project is one entry in each: three small chores, no ceremony. the label is also the switch system's preview origin host — `ssr-projects.json` in deploy-budget points at `<label>.preview.casuconsulto.click` — so this service is what canonical preview mode actually fetches for generic projects, badge injection and noindex stripping happening in the router, not here. preview-host serves the origin truthfully (noindex and all); the router decides what canonical visitors see. 

the second abstraction is **reproducible-by-design**. preview dists are not backed up; they are rebuildable, and that is the durability strategy. if cloudzy dies: dns to the new box, caddy plus this repo's deploy, install `Caddyfile.cloudzy`, recreate the label dirs (placeholder serves until first deploy), redeploy previews that matter through the driver. canonical sites are unaffected throughout — prod bundles serve from ec2, and preview-mode flips fail open to prod while cloudzy is down. 

## 5. design choices and why

- **wildcard dns + explicit caddy blocks.** the wildcard makes names free; the explicit blocks make routing a decision. a label resolves instantly but serves only when someone added the block, the `LABELS` entry, and the directory — pre-provisioned, not accidental.
- **placeholder as honest state.** an empty vhost that 404s looks broken; one that says "nothing deployed yet, rsync target is X, canonical is Y" is documentation that serves itself at the exact moment of confusion. the placeholder is generated from `LABELS`, so it can't drift from the routing table.
- **no-cache everywhere.** preview exists to show the latest deploy; a cached preview is a rumor. html must-revalidate, assets no-cache, and the driver token check cache-busts on top.
- **`.md` as text/plain (dec 14, drill finding).** the agent-onboarding cold-agent drill found a foreign fetcher rejecting `text/markdown` outright; the fix is one line in `EXTRA_TYPES` here (and its twin in the ingest layer), with the reason in a comment. content types are interface, especially for agent-facing surfaces. the same incident carries the ordering lesson: a syntax error in this file took all preview vhosts down for ~2 minutes because tests ran after commit instead of before.
- **stdlib, loopback, threaded, tiny.** `ThreadingHTTPServer` on 127.0.0.1, Caddy in front, journald gets one line per request. no framework because there is nothing for a framework to do: route by host, join safely, serve file, set three headers.

## 6. invariants and gotchas

- **`LABELS`, caddy blocks, and directories must agree.** a label in `LABELS` without a caddy block resolves but never reaches the service; a caddy block without a `LABELS` entry reaches it and 404s; a missing dist dir serves the placeholder, which at least confesses. adding a project is all three, every time — `driver/new-project.py` scaffolds the manifest, preview dir, and caddy block so the chores happen together.
- **this service's own deploy path is the bootstrap still owed.** the readme is candid: preview-host has no deploy-budget registry entry of its own in the version of record it describes, so `deploy.sh` (rsync code + unit, create label dirs, restart, local curl check; caddy deliberately untouched) stands as the spec a future manifest would encode. the cobbler's own shoes. the prefix-host `/.deploy-token` door exists so a service-channel manifest has something to verify against when it lands. (a `preview-host` entry does exist in deploy-budget's registry on disk dec 14 — whether it is the sanctioned path yet is exactly the kind of thing to check before relying on either story.)
- **spa fallback can mask missing assets.** extensionless paths get the shell, so a typo'd route renders the app instead of 404ing — intended for client-side routing, but it means "the preview loads" proves less than it looks like. paths with extensions 404 honestly; check an asset, not just the root.
- **one process, every generic preview.** a crash or a bad deploy here is all labels at once (the dec 14 two-minute outage, systemd start-limit and all). restart-on-failure helps with crashes, not with syntax errors that fail every start. tests before commit is the whole mitigation, plus the fact that canonical prod never depends on this service — only preview mode does, and it fails open.
- **graduates leave quietly.** when a project's caddy block repoints to its shim, its `LABELS` entry and dist dir may linger. harmless — nothing routes here for that label anymore — but a reader auditing `LABELS` will over-count who this service actually serves. caddy is the truth; `LABELS` is the guest list.

## 7. vocabulary

- **label** — a project's preview name: dns label, caddy block, `LABELS` key, `/srv/preview/<label>/dist/` directory, driver target, all one word.
- **generic preview** — static dist served by this service; the default shape every project starts in.
- **shim / graduate** — a project that outgrew static and got its own service/port/caddy repoint (trackist, docs, tunes); no longer served here.
- **placeholder** — the generated "nothing deployed yet" page naming the rsync target and canonical url; 200 at root, 404 elsewhere.
- **prefix host** — `preview.casuconsulto.click/<label>/`, the same tree through a path door; also where this service's own deploy token lives.
- **preview origin** — what the ssr router fetches server-side when canonical serves preview mode; for generic projects, this service.

## 8. verify / change safely

suite: `python3 -m unittest discover -s tests -v` — host routing (both doors, unknown/dotted labels), placeholder behavior, static serve, traversal rejection, noindex headers. run them *before* committing; dec 14 is why that sentence exists. changes to `LABELS` or content types are small diffs with system-wide preview blast radius, so verify live after deploy: a known label 200 with `server: preview-host` and the noindex header, an undeployed label placeholder, and the prefix-host token door. adding a label: `LABELS` entry, caddy block (backup, `caddy validate`, graceful reload — by hand, the deploy script deliberately doesn't touch caddy), mkdir the dist, then a driver preview deploy to prove the room works. rebuild-from-scratch is the `Caddyfile.cloudzy` snapshot plus this repo; if that sequence ever stops working, the reproducible-by-design claim is void and previews need actual backups.

## 9. not true

- **"preview urls are Vercel preview deployments."** no Vercel involvement at all: wildcard dns to cloudzy, Caddy, this process, files on disk. Vercel's deployment budget is precisely what this exists to avoid spending.
- **"each project has its own preview server."** the generic majority share this one process and differ only by label and directory. only graduates have their own shim, and they are the exception the readme names.
- **"an empty preview means the vhost isn't set up."** inverted: the placeholder *is* the set-up state, waiting for a first deploy. a 404 from an unknown label is the not-set-up signal.
- **"previews are backed up."** deliberately not. they are reproducible from repos through the driver, and the rebuild runbook is the durability plan. anything that exists only in a preview dist exists on borrowed time by design.
- **"the noindex header keeps preview content private."** noindex is a request to search engines, not access control. preview origins are public urls; canonical preview mode serves the same content to everyone with the badge on. anything secret-shaped does not belong in a preview dist, same as a bundle.
- **"preview-host decides prod vs preview."** it decides nothing; it serves its tree truthfully to whoever asks. the switch, override, badge, and fail-open all live in the ssr router. this is the landlord, not the thermostat.
