# layer 1 — the system map

verified dec 13, 2026, against code and config on disk, not memory.
where the two disagreed, this file trusts disk and says so (§10).
key stamps: deploy-budget @ `c6e349c` (registry.json: 34 projects;
service/ssr-projects.json: 22 toggle projects), docs-site @ `75df1d9`,
preview-host @ `40ba1f2`, retention-pond @ `a084f86`,
wake-trigger @ `b511e59`, cads-api @ `6cdba99`, casu-mcp @ `5a22a3c`.
working trees are shared with other chats and may carry uncommitted
work; this map describes what is on disk, which is not always what
is live. live-ness claims below come from registry notes and driver
records, and are labeled as such.

this is the shared machinery, explained once. per-project chapters
will assume it and only explain what a project does differently.

## 1. the one-sentence version

casuconsulto.click is not one app. it is ~34 registered properties
plus a tail of unregistered services, fronted mostly by Vercel,
backed by two small boxes (cloudzy and ec2) running stdlib-python
systemd services behind Caddy, glued together by one deployment
driver, one ledger, one prod/preview switch, and a shared theme
contract — with the muse vm as the workshop where code is written
and deploys are fired from, not a production host.

## 2. topology: five places code runs

### 2.1 Vercel — the front doors

almost every canonical subdomain is a Vercel project (scope `ozmos`).
what "a Vercel project" contains varies by era, and the era matters:

- **classic** (hub, daily, game, ozmos-343, living-wiki-explorer,
  wiki): the deploy set is the site — `index.html`, `assets/`, maybe
  `api/` serverless functions. Vercel serves files and runs functions.
  changing content means a Vercel deployment.
- **shell** (16 projects, §4): the deploy set shrank to little more
  than `vercel.json` rewrites. Vercel is a signpost; the actual page
  comes from the ssr router on ec2. gigglebitch's entire prod deploy
  set is one file: `vercel-apps/gigglebitch/vercel.json`.
- **middleware** (tunes, docs, themes, journal, essays, aohell): the
  full site still deploys to Vercel and its functions render prod,
  but a `middleware.js` at the edge asks the budget service which
  mode the project is in before each page request (§4).

why Vercel at all: free static hosting + functions + tls per
subdomain, zero box maintenance. the cost is the deployment budget
(§5): 100 deployments per rolling 24h across *all* projects on the
free tier, which is the scarcity the whole deployment system exists
to manage.

### 2.2 cloudzy — the 1gb box of long-lived things

one small ubuntu box (`cloud.casuconsulto.click`, 1gb ram) running
systemd services behind Caddy. this is where stateful, always-on,
or preview things live:

- **preview hosting**: wildcard dns `*.preview.casuconsulto.click`
  points here. the generic preview-host service
  (`~/workspace/preview-host/preview_host.py`, loopback :8013)
  routes by Host header and serves static files from
  `/srv/preview/<label>/dist/`. a label with nothing deployed serves
  an honest placeholder page naming the rsync target. projects that
  outgrow static get their own shim service and port (trackist
  :8010, docs :8011, tunes, aohell preview/prod origins).
- **bownser + tcpbot**: the irc bouncer daemon and bot for
  #tcpdirect. the web face (hardchats) is on the hub; the daemon
  that actually holds the irc connection lives here.
- **up-service** (`up.casuconsulto.click`): media/text uploads,
  files on box disk.
- **ransom, aohell instances, kinesys-service**: python services
  with sqlite/blobs on box disk, Caddy vhosts in front.
- **retention-pond** machinery and preview origins generally.

the box is explicitly not trusted to be permanent. anything whose
loss would hurt is supposed to also exist elsewhere (§7).

### 2.3 ec2 — the api box

`api.casuconsulto.click` is an ec2 box running a family of
stdlib-python services behind Caddy path handles, each its own
systemd unit and loopback port. the pattern is documented in
`~/workspace/cads-api/README.md`: plain `http.server`, no framework,
sqlite beside the code. known members: deploy-budget itself
(budget + ingest + ssr router, one process, :8008), cads-api
(:8006), agenda-api, digest-api, bidipoqo/wake-trigger (:8004),
tasks (:8005, per cads-api's readme; not independently verified
for this map), kinesys api pieces (:8001/:8002, same caveat).

why two boxes: cloudzy is the cheap always-on utility box (irc,
previews, uploads); ec2 holds the api family that other things
depend on programmatically. that split is historical as much as
architectural — treat it as fact, not doctrine.

### 2.4 the muse vm — the workshop

where tacitus runs: every repo checkout under `~/workspace`, the
deployment driver, cron jobs, agents. it also runs a retention-pond
delegate (an egress that youtube hasn't walled). it is not a
production host: vm replacement has wiped `/root` and `/tmp` before,
and nothing canonical depends on it staying up. if the vm vanished,
the sites would keep serving; the ability to change them would not.

### 2.5 the browser — a real runtime here

several projects are browser-only by design: state in
localStorage/cookies, compute client-side (rng rolls, ipa playground,
the incremental game, trackist's tracker engine, gigglebitch's
frontend dsl). "deployed" for these means static files shipped;
there is no server half to break. the theme cookie (§6) and the
env-override cookie (§4) also live here and are load-bearing.

## 3. dns and naming

- canonical: `<label>.casuconsulto.click`, hub at the apex.
  dns is porkbun; adding records is tacitus's job, via the browser.
- preview: `<label>.preview.casuconsulto.click`, wildcard record to
  cloudzy, so a new project's preview name resolves before anything
  exists. label = root subdomain (tunes, glitch, barback), hub is
  the apex exception (`hub.preview...`).
- `preview.casuconsulto.click/<label>/` is the same tree through a
  prefix door.
- `api.casuconsulto.click` (ec2) and `mcp.casuconsulto.click`
  (casu-mcp) are service hosts, not properties.
- two registry entries have no canonical subdomain yet and live on
  `*.vercel.app` only: baph and retention-pond-page. both also have
  no source dir on disk — the registry carries nulls rather than
  inventions, and the driver refuses to deploy them until filled in.

## 4. the prod/preview switch and the ssr router

the single most important mechanism to internalize, because it
changed what "prod" means in dec 2026.

### 4.1 who owns what

the ssr/budget layer (the deploy-budget service on ec2) owns switch
state, the flip api, the ledger, visitor-override semantics, the
preview badge, and preview origins. a project's own code never
decides mode; it only asks. contract: `deploy-budget/docs/toggle.md`;
implementation: `deploy-budget/service/toggle.py` (switch storage,
`resolve_mode()`, badge injection) inside `service/app.py`;
per-project wiring: `deploy-budget/service/ssr-projects.json`
(22 projects as of this writing).

switch state is a row per project in the budget service's sqlite
(`env_switches`: slug, mode, updated_at, updated_by, reason),
read per request in the same process. a flip is effective on the
next request — no cache, no redeploy. never flipped = `prod`.
every flip is ledger-recorded (`channel=switch`) with a reason.
flip via `deploy-budget/driver/switch.py flip <slug> preview
--reason "..."`.

standing rule: new projects deploy to both prod and preview and
the switch defaults to **preview** while iterating; flipping to
prod is the deliberate release act. (the code default for a
never-flipped project is still `prod` — the preview default is
achieved by flipping at birth, e.g. aohell, dashboard.)

### 4.2 mechanism one: shell + ssr router (static projects)

16 projects: rng, trackist, dashboard, wordspace, glitch, barback,
suno, plates, lyrics, recomp, ipa, orchestration, cybergnosis,
music, markus, kinesys.

```
canonical url
  -> Vercel shell (vercel.json rewrites; api routes stay Vercel)
  -> api.casuconsulto.click/ssr/<slug>/<path>   (ec2)
  -> switch read server-side, per request
  -> prod:    active ingest bundle for the project
     preview: fetched from <label>.preview.casuconsulto.click,
              badge injected, noindex stripped
```

prod content is an **ingest bundle** (§5.3), not a Vercel
deployment. shipping prod content is `driver/ingest.py ship`
(unbudgeted); the Vercel shell deploy becomes rare (rewrite or api
changes only). files that would shadow the rewrite must leave the
deploy set — Vercel's filesystem wins over rewrites, which is both
the trap (a stray `index.html` silently serves stale prod) and a
tool (trackist's fonts/chiptunes trees stay shell-static and serve
in both modes; preview changes to them do not toggle).

### 4.3 mechanism two: Vercel middleware (function-rendered projects)

6 projects: tunes, docs, themes, journal, essays, aohell.

`middleware.js` runs at the Vercel edge on page requests. it asks
the public mode endpoint (`GET /budget/switch/<slug>/mode`, mode
only — the record and ledger stay bearer-gated). prod = pass
through, functions render as always. preview = rewrite the request
to the ssr router, which fetches the preview origin, injects the
badge, strips noindex. these projects carry `prod_bundle: null`
plus a `prod_fallback_url` in ssr-projects.json: there is no bundle
because prod never leaves Vercel.

aohell is the odd one: its middleware rewrites directly to its
prod/preview origin services on cloudzy, because the ssr-router
detour broke POST/streaming. badge via shell cookie instead of
injection. same switch, different plumbing — labeled in its
registry notes.

correction worth knowing: middleware was never banned. an earlier
misrecord said so and briefly steered design wrong on dec 13; the
ssr layer was built partly to make middleware possible. toggle.md
carries the correction at the top.

### 4.4 visitor override and serving rules

- `?env=preview` / `?env=prod` on any canonical url wins for that
  visitor and sticks via cookie `casu-env-<slug>` (30 days,
  SameSite=Lax, js-readable on purpose). `?env=clear` drops it.
  precedence: query > cookie > switch. invalid values are ignored,
  never an error page.
- every router response carries `x-served-from:
  prod|preview|prod-fallback` and `x-env-source:
  query|cookie|switch`. when in doubt about what served you, read
  the headers, not the url.
- preview html served canonically gets the shared badge injected
  before `</body>` (bottom-left pill; tap = `?env=clear`) and its
  `x-robots-tag: noindex` stripped. og/canonical urls inside the
  content still point at prod.
- **fail-open**: preview origin error/timeout/5xx in preview mode
  serves prod with `x-served-from: prod-fallback`. a preview 404 is
  content truth and passes through. middleware fetch failure also
  falls open to prod pass-through. the system would rather show
  prod than an error — which means a broken preview can look like
  "my change didn't deploy" until you check headers.
- `/.deploy-token` serves the token of whichever surface actually
  served, so driver verification stays truthful per mode. known
  wrinkle: on some shell projects Vercel static shadows that path
  and canonical serves the shell token in both modes (rng, trackist);
  the preview token then verifies at the preview vhost.
- passcode gates are untouched by the router: it serves what the
  surfaces serve, adds no gate, removes none.

## 5. deployment: one driver, one ledger, tokens or it didn't happen

contract: `deploy-budget/docs/driver.md` + `docs/ingest.md`;
executor: `deploy-budget/driver/deploy.py` (stdlib python, ~2,500
lines); manifests: `deploy-budget/registry.json`.

### 5.1 manifests only, no per-project scripts

each registry entry is a declarative deployment manifest
(`manifest_version: 1`): source dir, deploy set (the exact items
staged), preview label/mode, verify urls/checks, and for service
projects the unit/caddy/env spec. manifests say *what* and *where*,
never *how*. `validate_manifest()` in the driver refuses, exit 6,
any `*_script` key at any depth, any shell-string build command
(build steps are argv lists), unknown channels/modes/schema keys.
there is no script execution path in the driver. old scripts still
sitting in repos (`deploy-hub.sh`, `deploy-daily.sh`) are fossils;
their facts were extracted into manifests dec 11, 2026.

the deploy set is the contract: a missing item aborts before
anything ships, and a directory missing from the set is a route
missing from the site. this rule exists because the hub deploy set
was hand-copied wrong four times in nov/dec 2026, each time
404-ing live routes.

### 5.2 channels

every deployment, any channel, requires three reason fields
(`--what`, `--why-prod`, `--verified`) and lands in the same
ledger. channels:

- **prod** (budgeted): stage deploy set + `.vercel` linkage in a
  clean temp dir, inject token, `vercel deploy --prod` via the
  local cli. on Vercel's per-file upload rate limit
  (`api-upload-free`) the driver retries exactly once with
  `--archive=tgz`; other failures are not retried.
- **preview** (unbudgeted): generic mode rsyncs the staged set to
  `/srv/preview/<label>/dist/` on cloudzy; service mode executes
  the manifest's `preview_service` spec (build, stage, rsync, unit,
  caddy snippets, verify); manual mode refuses clearly.
- **service** (unbudgeted): executes the manifest's `service` spec
  on its box — sync sets rsynced (box data like sqlite dbs is never
  in a sync set, so redeploys cannot overwrite it), `.env`
  assembled on the box from secret files (mode 600, values never
  printed), systemd unit installed/restarted, caddy handles
  inserted idempotently with backup-first validate-or-restore,
  health checks run. deploy-budget deploys itself this way.
- **ingest** (unbudgeted): §5.3.
- **switch** flips also ledger, charge unbudgeted.

preview-first, prod batched (oz, dec 12): everything goes to
preview first; prod is a deliberate batched release of
preview-verified work, hotfixes excepted. the driver warns loudly
(`preview-first violation`) if no preview of the same project
deployed within 14 days — warn and record, never block, in shadow
mode. auto-deploy crons: morning only; daytime prod deploys need
oz's approval. deploys are tacitus's job, never oz's step.

### 5.3 ingest bundles: content ships without Vercel

a bundle is a tar.gz with `manifest.json` at its root describing
every file (sha256 + bytes), its kind (`data`, `template`,
`assets`, `fragment`), entrypoints, verify checks, and mandatory
provenance (requester, reasons, test results). the ingester
(`service/ingest.py`, same process as the budget api) enforces the
form exactly: tar contents must match the manifest, no extra or
missing files, no absolute/`..` paths, size caps, credential-shape
scan (no secrets in bundles, ever), template-kind bundles require
a green parity diff.

bundle id = sha256 of the canonical manifest. files store
content-addressed by sha256 under the ingest root on ec2.
uploading does not activate; activation flips the project's active
pointer atomically, runs the bundle's verify checks against live
urls, and flips back exactly if they fail. rollback is the same
call in reverse. this is what shell projects serve as prod, and
the general direction for everything: content/data/templates ship
through ingest at whatever pace work moves; Vercel deployments
shrink to rare shell/router/code releases.

### 5.4 deploy tokens: the success criterion

every deployment mints `<label>-<128-bit base32>`, recorded in the
ledger at request time and injected as `/.deploy-token`. after
deploying, the driver fetches it back cache-busted from the live
surface and compares. **a deployment is successful only when its
minted token is observed live.** mismatch or absence = outcome
`unverified`, exit 7, however green the command looked. the token
is a public proof-of-deployment nonce, not a credential. bypass
deployments have no token; that absence is how reconciliation
against Vercel's deployment list flags them as unaccounted.

### 5.5 the budget and shadow mode — enforcement is NOT on

Vercel free tier: 100 deployments / rolling 24h, all projects
combined (`LIMIT = 100` in `service/app.py`). dec 11, 2026 made
103, which is why this exists. the service splits an allocatable
pool of 90 into per-project allotments, holds a reserve for defect
fixes, allows borrowing only from unused allotment with oz's
confirmation and written justification, and reconciles against
Vercel's list so bypasses are charged and flagged.

**shadow mode is the current state**: the driver creates the
request, reports the gate decision it *would* make, and does not
block — `needs_borrow` and `hard_gated` deploy anyway with a loud
warning recorded in the ledger. api unreachable in shadow also
deploys, logging to a local pending file that syncs on the next
invocation. gate mode (blocking, exit 2/3/4) exists in code and
flips on one env var, on oz's word, after the exit criterion:
ledger matches Vercel's count three consecutive days. do not
describe the budget as gating anything today. it is a ledger with
opinions.

new projects start deploy-ready: `driver/new-project.py <label>`
creates the registry manifest, the cloudzy preview dir, and the
caddy vhost block. preview vhost + registry entry + driver deploys
from day one, switch defaulting to preview (§4.1).

## 6. system-level conventions

- **programmatic-first** (oz, dec 11): content and interfaces are
  populated from a registry/database/api and rendered on demand,
  presenting as static endpoints where the no-js rule applies.
  hand-editing baked content and redeploying to change it is the
  anti-pattern; it happens only when named as an exception with
  suspicion attached. the registry is site-wide: a project writes
  its own records and reads everyone's; the hub is one consumer
  among many, not the owner. the deliberate no-js family (essays,
  journal, wiki, lyrics, plates, suno track pages, gigglebitch
  presets, queue snapshot, player pages) stays static in
  presentation by design — server-rendered per slug satisfies it.
- **themes/palettes/fonts are a shared resource**
  (`vercel-apps/themes/`, contract in its `CONTRACT.md`). a theme
  is a reskin, a palette is a color scheme inside a theme, font
  follows theme unless locked. 14 themes defined as json in
  `themes/themes/`, generated to css by `generate.py`, vendored
  per project for first paint; the selector component is served
  always-fresh from themes.casuconsulto.click with a vendored
  fallback. one cookie, `casu-theme`, scoped to
  `.casuconsulto.click`, carries the preference across every
  subdomain; a tiny inline boot snippet reads it before first
  paint. every new property ships the selector; trackist is
  excluded from the shared component (own design language, must
  include a hub theme); the hub's selector is an easter egg behind
  poking the pet mini-glitch. note: two themes trees exist on
  disk (`~/workspace/themes` and `~/workspace/vercel-apps/themes`);
  the registry points at the latter.
- **lowercase typography site-wide**, including `<title>`,
  og:title, headings. proper nouns in body copy keep casing;
  display copy does not get title case. (some older titles on disk
  still violate this; the rule is younger than the pages.)
- **opengraph treatment on every subdomain**: description, og:*
  and twitter:* tags, unique 1200×630 `og-image.png` per property
  served from its own assets, title/description from the page's
  own copy. verified live with curl, not assumed.
- **mobile interface early**: phone layout + touch targets from
  the start, verified at phone width. **drag and drop** on every
  upload surface. **no `autocomplete="off"` anywhere** (§7).
- **repos**: every project gets a GitHub repo under ozmos343,
  public and code-first unless it actually contains sensitive
  information; data is ingested afterwards and lives outside git.
  granular commits from the start. specs land in the specs history
  repo the same turn they're written. documentation and tests are
  first-class: public surfaces get docstrings, tests live in the
  repos, oz's failing test is the spec.
- **voice**: docs.casuconsulto.click is the technical operators
  manual, wiki.casuconsulto.click the personal/vibes face, one
  codebase (`~/workspace/docs-site`) serving both by mode. seriously
  silly, humor first-class, dry only where boilerplate earns it.

## 7. auth shapes

there is no unified auth. there are four shapes, per property:

- **passcode properties**: a single shared passcode per property
  (player, hardchats/hub, dashboard, ransom apis, la.playa login),
  checked server-side against a hash (`_auth.js` modules in the
  Vercel api dirs; hash files/env on boxes, never in git, never in
  this primer). a session cookie follows. this gates *oz-shaped*
  actions (now-playing writes, dispatch, deletes); public reads
  stay public.
- **Bitwarden pattern** (proven dec 11): autofill works when
  Bitwarden itself detects and saves the login on first manual
  login. a manually created vault entry only offers copy, never
  autofill, even with a correct form. per property: log in once by
  hand, let Bitwarden save it, then it autofills. supporting rule:
  passcode fields get `autocomplete="current-password"`, and
  `autocomplete="off"` is banned everywhere — it was the original
  blocker.
- **bearer tokens for machine callers**: budget/ingest/switch apis,
  cads, agenda, digest ingest, casu-mcp endpoints, bouncer daemon
  ↔ hub api. tokens live in env files / secure vault, assembled
  onto boxes by the driver; the ledger and switch state are never
  public (only the mode endpoint is).
- **signed events**: bidipoqo publishers sign with ed25519; the
  signature is the auth, payloads are transparent.

**shared auth is a parked concept, not a system**
(`~/workspace/shared-auth-service/parked-concept.md`, dec 10): one
auth service at the api that everything calls instead of rolling
its own passcode check. no build, no code, no deploy. any chapter
claiming a unified login is describing the future, wrongly.

## 8. data and state: where things actually live

| shape | lives where | survives | examples |
|---|---|---|---|
| sqlite on a box | beside the service, never in sync sets | redeploys; not box loss unless backed up | budget ledger + switches + ingest records (ec2), cads, aohell canon (separate db per instance), ransom corpus db, tcpbot |
| content-addressed bundle store | ec2 ingest root, files by sha256 | redeploys; backed up hourly (§8.1) | shell-project prod surfaces, hub registry data |
| Vercel functions + kv | function env + upstash kv | deploys; kv is the state | hardchats messages/outbox, player now-playing, dashboard state, iop state |
| baked static / no-js | files in the deploy set or bundle | everything; changes need a shipment | essays, journal, lyrics, plates, suno pages |
| browser state | localStorage + cookies | until browser clears it | game progress, rng config, theme cookie, env cookie |
| box files | cloudzy disk | redeploys; not box loss | up-service uploads, ransom blobs/renders, preview dist trees |
| git | GitHub + vm checkouts | box/vm loss | all code, specs, this primer's source |

rules that fall out of the table: code is in git and reproducible;
data is ingested afterwards and lives outside git; secrets live in
env files (mode 600) and the vault, never in repos or bundles.
a redeploy must never be able to overwrite state — that is why
sync sets exclude data dirs by construction.

### 8.1 backup

the deployment system's state backs up hourly from ec2 to **both**
s3 and cloudflare r2, same layout, either sufficient to restore
(`deploy-budget/docs/backup.md`; s3 live dec 12, r2 live dec 13).
ledger sqlite snapshot, bundle objects (incremental,
content-addressed, never deleted), activation pointers, config
snapshots, run manifests with hash verification. premise, oz
dec 12: cloud boxes aren't guaranteed permanent, so the system's
memory lives outside them. other boxes' state (cloudzy uploads,
irc logs) does not all have this treatment — per-project chapters
must say so where true.

## 9. every project, one line each

chapter status: only gigglebitch (pilot, chapters/gigglebitch.md).
everything else: not written. "runs" uses §2/§4 vocabulary:
shell = Vercel signpost + ssr bundle prod; middleware = Vercel
functions prod, preview detours; classic = Vercel serves the site;
service = systemd on a box via driver manifest.

### 9.1 the registry (34, `deploy-budget/registry.json`)

| project | what it is | runs | code |
|---|---|---|---|
| agenda | calendar extras api for the dashboard (birthdays, one-offs) | service, ec2 | `~/workspace/agenda-api` |
| aohell | dial-up/aol hallucinated-web reverse proxy; slice 0+1 | middleware front; prod+preview origin services, cloudzy | `~/workspace/aohell` |
| art-plates | art plates gallery | shell | `vercel-apps/art-plates` |
| baph | unknown from disk; vercel.app only, no source found | classic? unverified | none on disk |
| cybergnosis | roguelite pwa | shell | `vercel-apps/cybergnosis` |
| daily | daily lifelog/cads face, ssr-templated | classic (not yet toggle-onboarded) | `vercel-apps/daily` |
| dashboard | oz's dash: sections from live apis, dispatch box, switch consumer | shell (api routes stay Vercel) | `vercel-apps/dashboard` |
| deploy-budget | budget + ingest + ssr router + switch; the machinery in §4–5 | service, ec2 | `~/workspace/deploy-budget` |
| digest-api | daily tech digest editions api | service, ec2 | `~/workspace/digest-api` |
| docs | technical operators manual | middleware | `~/workspace/docs-site` |
| essays-reader | essays & compendiums reader | middleware | `vercel-apps/essays-reader` |
| game | incremental game: the site itself waking up; canonical liveness unverified | classic | `~/workspace/incremental-game` |
| gigglebitch | glitch layer composer (glitch.casuconsulto.click) | shell; engine in gigglebitch-core/api | `vercel-apps/gigglebitch` |
| ipa-playground | ipa/phonetics playground | shell | `vercel-apps/ipa-playground` |
| journal-reader | journal reader | middleware | `vercel-apps/journal-reader` |
| kinesys | upload a track, get a lyric video | shell front; kinesys-service behind it | `vercel-apps/kinesys` |
| living-wiki-explorer | living wiki explorer; claims wiki host — see §10 | classic | `vercel-apps/living-wiki-explorer` |
| lyrics-database | lyrics database | shell | `vercel-apps/lyrics-database` |
| markus-mirror | markus, the mirror/dossier of oz | shell | `vercel-apps/markus-mirror` |
| music | every track oz actually made, catalog face | shell | `vercel-apps/music` |
| orchestration | multi-agent orchestration page | shell | `vercel-apps/orchestration` |
| ozmos-343 | 343 visualizer/datamosh studio; source-vs-canonical title unresolved (§10) | classic | `vercel-apps/ozmos-343` |
| player | la.playa, the web media player (tunes.casuconsulto.click) | middleware; preview shim service, cloudzy | `vercel-apps/player` |
| projects-hub | casuconsulto.click apex: hub, hardchats face, cad-pems, bidipoqo face | classic; deploy set is the contract | `vercel-apps/projects-hub` |
| ransom | audio ransom note say-driver ui; prod dns owed per registry, preview verified | service, cloudzy (one service, both vhosts) | `~/workspace/audio-ransom-note` |
| recomp-launcher | decomp/static-recomp catalog + launcher | shell | `vercel-apps/recomp-launcher` |
| renoise-tracker | trackist, renoise-style tracker in the browser | shell; preview shim :8010, cloudzy | `~/workspace/trackist-themes-build/renoise-tracker` |
| retention-pond-page | pond landing page; vercel.app only, no source found | classic? unverified | none on disk |
| rhymecrafter | rhyme tool, served as barback.casuconsulto.click | shell | `vercel-apps/rhymecrafter` |
| rng | random website generator — roll a website, destroy it; first toggle project | shell | `vercel-apps/rng` |
| suno-explorer | full suno catalog explorer | shell | `vercel-apps/suno-explorer` |
| themes | theme/palette/font definitions + selector service | middleware | `vercel-apps/themes` |
| wiki | personal/vibes face of docs-site; mode flip not yet in manifest | classic (docs-site code, wiki mode) | `~/workspace/docs-site` |
| wordspace | etymography explorer | shell | `vercel-apps/wordspace` |

### 9.2 load-bearing, not in the registry

| system | what it is | runs | code |
|---|---|---|---|
| hardchats / bownser | web irc client face on the hub + daemon holding the #tcpdirect connection; tcpbot beside it | hub api (Vercel) + daemon/bot, cloudzy | `vercel-apps/projects-hub/hardchats` + `api/bouncer/`; daemon on box, vm copies in `~/workspace/cloud-box` |
| retention-pond | music download/tag service; master/delegate protocol, delegates on vm + ec2 egresses | service + delegates; exact master host not verified for this map | `~/workspace/retention-pond` |
| bidipoqo | wake-trigger pub-sub: signed events wake tacitus via hook spool | service, ec2 | `~/workspace/wake-trigger` |
| trackist | = renoise-tracker above; in the registry under that slug | shell + shim | see above |
| daw-engine | daw engine work; no deployment found on disk | vm only, as far as verified | `~/workspace/daw-engine` |
| 343-engine | visualizer engine/embed source behind ozmos-343 | vm source; embed consumed elsewhere | `~/workspace/343-engine` |
| up-service | generic upload service, clean urls per modality | service, cloudzy, behind Caddy | `~/workspace/up-service` |
| casu-mcp | shared mcp server, one endpoint per property, bearer auth | service (mcp.casuconsulto.click); host not verified for this map | `~/workspace/casu-mcp` |
| cads-api | recovery measurements api + ssr faces | service, ec2 | `~/workspace/cads-api` |
| kinesys-service | render/pipeline service behind the kinesys front | service, box (per its unit files) | `~/workspace/kinesys-service` |
| preview-host | generic preview vhost server (§2.2) | service, cloudzy :8013 | `~/workspace/preview-host` |
| gigglebitch-core / -api | glitch engine (python + rust port) and its api; the chapter pilot's subject | library/service; front is registry gigglebitch | `~/workspace/gigglebitch-core`, `~/workspace/gigglebitch-api` |

not in either table: spec-stage and dormant work (euthymia, caps,
poop-structures, shared-auth, endless runner, audio-hud). they get
short honest chapters later, labeled spec-only. also not listed:
the long tail of `vercel-apps/player-*` feature-branch checkouts —
those are worktrees of player, not projects.

## 10. discrepancies found while verifying (memory/docs vs disk)

- the phase 3/4 toggle batch is **shipped**, not pending: registry
  notes and deploy-budget @ `c6e349c` record 15 prod deploys +
  proof-flips approved dec 13 ~04:11 cst. 22 projects are in
  ssr-projects.json. toggle.md's "next candidates" list is stale.
- player `middleware.js` still carries a comment saying it is "not
  in the deploy set yet"; the registry deploy set includes it. the
  comment is stale, the manifest is truth.
- `docs/driver.md` says the registry has 29 entries; it has 34.
- registry notes for deploy-budget call r2 backup "optional until
  oz supplies token"; `docs/backup.md` records r2 live dec 13
  ~04:23 cst, first backup landed both destinations.
- up-service's readme still shows a `:8443` url; the service moved
  to clean no-port urls dec 9. readme stale.
- wiki host has two claimants in the registry: `wiki`
  (docs-site code) and `living-wiki-explorer`, both naming
  wiki.casuconsulto.click. which one canonical actually serves was
  not verified for this map; treat as an open registry duplicate.
- ozmos-343 source title reads "Infinity Datamosh Studio" while
  canonical has read "343·Eternity Engine"; which is truth is oz's
  pending call, and the project was held out of the toggle batch
  for exactly this.
- ransom's registry verify urls are preview-only and its notes say
  prod dns is owed, while memory records prod dns kicked dec 12.
  canonical liveness unverified here.

## 11. vocabulary (feeds the mechanism index)

- **deploy token** — `<label>-<128-bit base32>` minted per
  deployment, injected at `/.deploy-token`, fetched back live as
  the only success criterion. verify: `docs/driver.md` §deploy tokens.
- **manifest** — declarative registry entry saying what stages
  where; the driver is the only executor. verify: `registry.json`,
  `validate_manifest()` in `driver/deploy.py`.
- **deploy set** — exact items staged for prod; missing item =
  abort, missing dir = missing route. verify: registry entry.
- **shell** — Vercel project reduced to rewrites (+ api routes);
  page content comes from the ssr router. verify:
  `vercel-apps/gigglebitch/vercel.json`.
- **ssr router** — ec2 endpoint `api.casuconsulto.click/ssr/<slug>/`
  that reads the switch per request and serves bundle or preview
  origin. verify: `service/app.py`, `service/ssr-projects.json`.
- **middleware detour** — edge middleware rewrites page requests to
  the ssr router in preview mode, passes through in prod. verify:
  `vercel-apps/player/middleware.js`.
- **switch** — per-project prod/preview row in budget sqlite,
  flipped with a reason, ledger-recorded. verify:
  `service/toggle.py`, `driver/switch.py`.
- **visitor override** — `?env=` + `casu-env-<slug>` cookie beating
  the switch for one visitor. verify: `resolve_mode()` in
  `service/toggle.py`.
- **preview origin** — `<label>.preview.casuconsulto.click` on
  cloudzy, fetched server-side when canonical serves preview.
  verify: ssr-projects.json, `preview-host/README.md`.
- **ingest bundle** — tar.gz + manifest with hashes/provenance,
  content-addressed, atomically activated, verify-or-rollback.
  verify: `docs/ingest.md`, `service/ingest.py`.
- **active bundle / pointer** — the bundle a shell project serves
  as prod right now; flipping it is the release. verify:
  `docs/ingest.md` §api.
- **ledger** — one record of every deployment/flip/ingest with
  reasons; bypasses reconcile as unaccounted. verify:
  `service/app.py`.
- **shadow mode** — budget records and warns, never blocks; gate
  mode exists but is off. verify: `docs/driver.md` §modes.
- **allotment / borrow / reserve** — per-project share of the 90
  allocatable daily deploys; borrowing needs oz's words; reserve
  is for defect fixes. verify: `service/app.py` constants.
- **preview-first violation** — prod deploy with no preview of the
  same project in 14 days; loud warning, not a block. verify:
  `docs/driver.md` §channels.
- **theme / palette / font lock** — reskin / color scheme inside a
  theme / font override that sticks until next theme change.
  verify: `vercel-apps/themes/CONTRACT.md`.
- **casu-theme cookie** — one `.casuconsulto.click` cookie carrying
  theme state to every subdomain. verify: themes `CONTRACT.md`.
- **no-js family** — properties static in presentation by design,
  server-rendered per slug. verify: §6 above.
- **passcode property** — single-passcode gate + session cookie
  for oz-shaped actions. verify: `api/*/_auth.js` in player/hub.
- **fail-open** — preview/middleware failure serves prod, labeled
  `x-served-from: prod-fallback`, rather than erroring. verify:
  `docs/toggle.md` §serving rules.

## 12. not true

- **"preview urls are just branches."** no. preview is a separate
  origin on cloudzy with its own deploy channel, and canonical can
  be switched to serve it to everyone. branches are a git concept;
  the switch doesn't know they exist.
- **"deploying = pushing."** no. pushing changes git. deploying is
  the driver staging a manifest's deploy set, minting a token, and
  observing it live. plenty of pushed code is not deployed, and
  bundle shipments deploy content with no Vercel deployment at all.
- **"canonical always serves prod."** no. new projects default to
  preview at the canonical url, dashboard and aohell included, and
  any visitor with `?env=preview` or the cookie sees preview
  regardless of the switch. check `x-served-from`.
- **"the budget will stop me."** not yet. shadow mode warns and
  records; it blocks nothing. the 100/day Vercel limit is the only
  hard wall, and it does not care about allotments.
- **"Vercel hosts the sites."** half true and shrinking. for shell
  projects Vercel hosts a rewrite; ec2 serves the page. for
  middleware projects Vercel hosts prod but not preview.
- **"the hub owns the registry."** no. the registry is site-wide
  infrastructure; the hub is one consumer. projects write their
  own records and read everyone's.
- **"there's one login."** no. passcodes per property, bearer
  tokens per api, signed events for bidipoqo. shared auth is a
  parked concept with a markdown file and no code.
- **"state is in the repo."** no, deliberately. repos are
  code-first and public; data and secrets live outside git, in
  sqlite, kv, bundle stores, env files, and browsers.
- **"if the command went green, it deployed."** no. token observed
  live or it is `unverified`, exit 7. green commands have lied
  before; that is why the token exists.
- **"preview 404 means preview is down."** no. 404 is content truth
  and passes through. transport failure is what triggers
  fail-open to prod — silently, unless you read the headers.

## 13. dec 14, 2026 update — what changed since this map was verified

this section supersedes counts and claims above where they conflict.
verified dec 14, 2026 by the chapter writers against code + live
curls; each system named here has its own chapter with stamps.

- **registry grew 34 → 51 manifests** (deploy-budget registry.json
  on disk; working tree carried another chat's onboarding edits at
  verification, so 51 is disk truth, labeled as such in the
  deploy-budget chapter). new since §9: blog + blog-api(+preview),
  agent-onboarding, hardchats, registry(+preview), tasks(+preview),
  discourse(+preview), ransom-preview, player-api(+preview),
  roland-rack, preview-host, tacitus. preview/api variants are
  separate manifests for the same code, so 51 manifests ≠ 51
  properties. ssr-projects.json grew 22 → 29 slugs.
- **agent-onboarding is live and flipped to prod** (dec 14):
  agent.casuconsulto.click/WELCOME.md (+ byte-identical .txt twin,
  served text/plain because a foreign fetcher rejected
  text/markdown) is the paste-into-any-ai front door: generated
  welcome + tier-reduced map + state snapshot + knowledge packs,
  classifier-gated exports (public/operator/private tiers),
  append-only proposal inbox, authority manifest + grants/audit
  logs, and mechanical enforcement at the propose and driver doors
  (non-operator preview deploys need a scoped grant; prod refuses
  non-operators always). chapter: agent-onboarding.md.
- **blog exists**: blog.casuconsulto.click + api, draft gate,
  generated daily post ~05:00 america/chicago, lessons loop feeding
  the daily, static fallback variant maintained locally. canonical
  was serving preview by switch at verification. chapter: blog.md.
- **discord is a property now**: casu-discord-admin go service
  (141 tools via casu-mcp's discord module, hash-chained audit,
  structure-apply dry-run/idempotent/never-deletes) administering a
  casuconsulto.click server with gigglebitch as one section; mu
  gained /ransom. chapter: discord-admin.md.
- **hardchats has its own subdomain + the go bouncer is live**:
  hardchats.casuconsulto.click (hub /hardchats 307s there), daemon
  ported to go, ansi viewer + shadow model, /ai chaining into
  bidipoqo. chapter: hardchats-bownser.md.
- **laplaya has a desktop daemon**: go daemon (mp3-only) + c# wpf
  bar + bubbletea tui, json-lines local protocol on
  127.0.0.1:47831; the earlier go-gui and powershell generations
  are retired in-tree. chapter: laplaya-daemon.md.
- **themes: 24, material, animated**. catalogue is 24 themes with
  material tokens (not palette swaps), living-background texture
  kind, and per-theme animation slots (ambient/enter/hover/press/
  focus/open-close/select-toggle) across the catalogue; reduced
  motion kills all of it. §6's "14 themes" is stale. chapter:
  themes.md.
- **hub renders at runtime from the registry** (api/hub-runtime.js:
  registry → last-good → bundled snapshot → static, never blank);
  canonical was serving preview by switch, 37 projects + 40 github
  rows live vs 36/36 on disk. chapter: projects-hub.md.
- **middleware pattern is the default for new projects** (dec 13):
  canonical subdomain fronted by a vercel project whose middleware
  asks the ssr/budget layer for mode per request; new projects
  deploy prod+preview and the switch defaults to preview (dev)
  until oz flips it. user-facing wording is dev/development, pill
  reads "(under development)", fixed bottom-right (supersedes
  §4.4's bottom-left), `?env=dev|development` aliases accepted.
  flipping a switch to prod is oz's decision, never tacitus's.
- **static fallback rule** (dec 13): every project that can have a
  meaningful static variant maintains a local one — same renderer,
  standalone, stamped, bannered — explicitly not deployed.
- **calendar is canonical for events** (dec 13): dated/timed
  commitments live as google calendar events; tasks link both ways
  (tasks-api calendar_event_id/calendar_html_link/starts_at/due_at;
  event extendedProperties + description footer). dashboard
  calendar pull code exists but agenda oauth provisioning was
  incomplete at verification (googleProvisioned: false) — see
  dashboard.md / agenda-digest.md.
- **tacitus corner exists** (tacitus.casuconsulto.click, registry
  slug tacitus, one-renderer/two-outputs build, lessons.json);
  canonical curl from the vm returned empty reply twice at
  verification while preview origin served 200 — unverified from
  vm, not declared down. chapter: tacitus-corner.md.
- **known-red / debt found while verifying chapters** (details in
  chapters): tasks-api seed_if_empty column/tuple mismatch at head;
  themes test suite 2 errors (test table lags animation migration);
  dashboard node tests 31/32; daily live code ahead of repo
  (untracked files); baph vercel.app 404 and retention-pond-page
  live with no source home — registry debt, both named in
  spec-stage.md.
- **chapter status**: layer 2 is written — 37 chapter files
  covering every registry property (some combined) plus
  load-bearing non-registry systems; layer 3 mechanism index is
  02-mechanism-index.md, generated from chapter vocabulary sections.
