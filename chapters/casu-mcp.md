# casu-mcp

*verified dec 14, 2026 against casu-mcp @ `40e2447` and the connector helpers in `~/workspace/custom-connectors/custom.casu-mcp/`, plus live curls the same day: `https://mcp.casuconsulto.click/` 200 (landing), `https://mcp.casuconsulto.click/healthz` 200 listing nine properties — bouncer, cads, discord, gigglebitch, kinesys, player, pond, tasks, up. shared machinery is chapter 01; this is the agent-facing tool surface that sits on top of several of those properties.*

## 1. what it is

casu-mcp is one shared MCP server for oz's properties: `https://mcp.casuconsulto.click/<property>`, one streamable-http endpoint per property, authenticated, each endpoint exposing that property's verbs as MCP tools. it exists because of a constraint found in the dec 11, 2026 MCP audit: muse's MCP client speaks streamable http on 443 only, keeps credentials in a secure vault, and allowlists tools by exact name. the naive shape — a server, a registration, and a credential per property — multiplies all three. so instead: one chassis, one credential story, per-property modules. the readme's framing is the accurate one: this is the verb registry. the hub registry is for content; this is for capabilities. properties register tools here the way they register records there. one door, many rooms, every room with its own lock. crucially, modules wrap each property's existing api and never reimplement its logic — the property stays the source of truth, and casu-mcp is a translation and guardrail layer, not a second implementation that can drift.

## 2. where it lives

repo `~/workspace/casu-mcp`, running on the ec2 api box behind caddy (tls on 443), uvicorn on loopback `:8007`, systemd `casu-mcp.service`. entry points that matter:

- **`casu_mcp/app.py`** (167 lines) — the chassis. a Starlette app: landing page at `/`, `/healthz`, oauth metadata/register/authorize/token routes, and `PropertyDispatcher`, which routes exact `/<property>` paths to each property's FastMCP sub-app. exactness is load-bearing: Starlette `Mount` would 307 `/tasks` to `/tasks/`, and the muse MCP client follows no redirects, so endpoints must answer at the exact path. each sub-app is streamable-http, stateless, json responses. `PROPERTIES` is the registry dict — name to module `build()` — and adding a property is one module plus one line there.
- **`casu_mcp/auth.py`** (73 lines) — `BearerAuthMiddleware` and `authorized()`: a request carries either a live oauth access token or the static bearer, compared constant-time; neither valid means 401 json with an RFC 9728 resource-metadata challenge so oauth clients can discover the authorization server. public paths are only landing, health, og image, and the oauth endpoints, which do their own gating. fails closed: no credential configured, every MCP request rejected.
- **`casu_mcp/oauth.py`** (537 lines) — the server is its own oauth2 authorization server. the largest file in the chassis and the reason no secret ever transits a human (below).
- **`casu_mcp/clients.py`** (80 lines) — `PropertyClient`, the shared http helper modules use to call property apis: base url and token from env, json in/out, upstream errors returned as `{ok:false, status, error}` in the property's own words. tools return data; they do not raise transport noise.
- **`casu_mcp/modules/<property>.py`** — nine modules. eight are thin wrappers (60–232 lines each); `discord.py` is 840 lines because it mirrors 141 tools. tool names are `<property>_<verb>`, and tool descriptions carry the property's model rules so any chat can use them cold with zero local context — the description is part of the guardrail, not documentation garnish.
- **connector helpers — `~/workspace/custom-connectors/custom.casu-mcp/bin/<property>.py`** — one client per endpoint on the muse side, each with an exact-name `ALLOWED_TOOLS` set, plus `CONNECTOR.md` carrying the usage rules. this is the second lock: a tool added server-side stays blocked on the muse side until it is allowlisted by exact name in the helper and reviewed in the connector doc. that is a feature, stated as such in the readme's adding-a-property recipe.

state: oauth clients/codes/tokens in sqlite under `state/` (directory mode 700, file 600, everything hashed at rest). property tokens live only in the service env file on the box (mode 600), copied from each property's own env by the deploy path, never printed, never in git. the chassis itself holds no property data.

## 3. one request, end to end

the operation: an agent calls `bouncer_history` to read recent channel messages, then — separately, only if oz asked — `bouncer_send`. the read shows the plumbing; the send shows the guardrails.

1. **discovery and consent happen once, before any tool.** an unauthenticated MCP request gets 401 with a `www-authenticate` challenge pointing at `/.well-known/oauth-protected-resource`. the client reads the protected-resource and authorization-server metadata, dynamically registers itself (`POST /register`, RFC 7591: public client with PKCE S256, or confidential with a secret), and sends oz to `GET /authorize`, a consent page gated by his passcode verified against its sha256 hash. oz consents in a browser — phone is enough — and the client exchanges the single-use, ≤5-minute code at `POST /token` with its PKCE verifier for an opaque access token (1h) and a rotating refresh token (30d). the vault holds the tokens. no secret was read off the box and pasted anywhere, which was the entire point: the static bearer was generated on the box, and registering it meant oz transcribing it into a capture page. the static bearer still works alongside oauth for box loopback tooling.
2. **the call arrives at the exact path.** `POST /bouncer` with the bearer credential hits `BearerAuthMiddleware` first — constant-time static-bearer check, else oauth token lookup by hash in sqlite — then `PropertyDispatcher` rewrites the path to `/` and hands the request to the bouncer FastMCP sub-app. stateless http means no session affinity to manage; each call is self-contained json-rpc.
3. **the module translates, the property decides.** `bouncer_history` in `modules/bouncer.py` calls the hardchats api (`/api/bouncer/messages` and friends) through `PropertyClient` with a dedicated mcp bearer — a separate credential from the daemon's and the ui's, revocable without touching either. validation, kv reads, message shapes: all hardchats'. if the upstream errors, the tool returns the property's status and words under `{ok:false, ...}` rather than paraphrasing or raising.
4. **the send path shows where rules live.** `bouncer_send` posts as oz, in his own nick, indistinguishable from him typing — so the guardrails are layered. the tool description gates it to oz's explicit ask in the current conversation, exact wording, one single-line message. the connector doc repeats that as a usage rule. and the one mechanical rule is enforced server-side in the module, not trusted to the caller: every send ends with ` -- tacitus`, appended if missing, never doubled, body truncated to the 500-char cap with the tag never truncated (`apply_tacitus_tag` in `modules/bouncer.py`). description for judgment, code for invariants.
5. **discord calls take one extra hop.** `discord_*` tools do not call discord; the module hmac-signs the request (`timestamp.nonce.method.path.body`, sha256, fresh nonce per call, 90s client timeout because discord 429 `retry_after` can outlive 30s) to the casu-discord-admin go service on loopback, which holds the bot token and enforces confirm gates and audit. casu-mcp never sees the discord token. that service has its own chapter; the seam is the point here.

## 4. core abstractions

**property module.** `build(client=None) -> FastMCP`, tools named `<property>_<verb>`, descriptions carrying model rules, tests against a fake client asserting tool surface and call shapes. the fake-client seam is what makes "no destructive tool sneaking in" a test rather than a hope.

**the endpoint table** (nine live, dec 14):

| endpoint | wraps | surface shape |
|---|---|---|
| `/tasks` | task store api (loopback) | list/get/create/patch/check/dispatch/history — deliberately no export, no delete; tasks are never deleted |
| `/cads` | personal check-in api (loopback) | record/today/recent/latest/measures — oz's own check-ins only, privacy boundary in the descriptions |
| `/player` | la.playa | search/now/stats/playlists/play/queue/control — no playlist delete; playback drives oz's logged-in session via a send-only command channel (~5s poll, 60s expiry, so queued means queued, not heard) |
| `/up` | up-service | upload by url / upload text / health / sidecar — server fetches the url (public http/https only, private-ip hosts refused, 100mb cap), mints the short-lived upload token server-side |
| `/kinesys` | lyric-video service (loopback) | jobs/timings/alignment/plan/submit/render/validate/prims/strategies |
| `/gigglebitch` | gigglebitch api (loopback) | validate/effects/cheat-sheet/presets/primitives — reads and validation only, no writes |
| `/pond` | retention-pond (loopback) | status/library/queue/history/search/add/add_batch/cancel/retry — no delete; single urls enqueue by id without lookup |
| `/bouncer` | hardchats api + kv | channels/history/search/send — predominantly read-only by oz's design; send gated as above |
| `/discord` | casu-discord-admin (loopback, hmac) | 141 `discord_*` tools mirroring the go service; destructive confirm+reason enforced there, structure apply dry-run unless confirmed |

the pattern across the table is deliberate subtraction: no deletes where deletion is irreversible or meaningless (tasks, playlists, pond library), no writes where reads suffice (gigglebitch), send-shaped tools gated hardest because they speak as oz or as tacitus in public. skipped on purpose, per the readme: suno and github (official MCP servers exist), bidipoqo (working connector already), themes/digest/dashboard (a push tool would cement the snapshot pattern).

**two allowlists, two directions.** server-side, `PROPERTIES` plus each module's tool definitions bound what exists. client-side, each helper's `ALLOWED_TOOLS` bounds what muse may call, by exact name. a new tool must be added in both places and documented in `CONNECTOR.md` before any agent can reach it. the discord helper's allowlist is generated from the go service's endpoint table (`tools/generate_mirror.py` in that repo) so the three surfaces — go tools, python mirror, helper allowlist — cannot drift silently.

**oauth store.** clients, codes, tokens as sqlite tables, sha256 hashes only; codes deleted on presentation, valid or not, so replay is impossible by construction; refresh tokens rotate on use; authorize failures rate-limited per source ip (10 failures per 10 minutes); redirect uris must be https or localhost http, no fragments; scope is the single value `mcp`. small, complete, boring — which is what an authorization server should be.

## 5. design choices and why

- **one chassis because the client constraint is singular (dec 11 audit).** streamable http on 443, vault credentials, exact-name allowlists: one server satisfies all three once, and each property becomes a module instead of an integration project. the audit queue (tasks, cads, player, up, kinesys, gigglebitch, pond) all went live the same day; bouncer joined that evening on oz's explicit call after the audit had skipped hardchats as impersonation-shaped — he overrode with guardrails in the send description, and the tag enforcement followed.
- **oauth with dynamic registration over pasted bearers.** the static bearer worked but required a human to transcribe a box-generated secret into a vault. making the server its own authorization server means muse registers itself and oz only consents. the passcode hash is seeded from an existing property's hash and preserved across deploys; plaintext is never stored. the static bearer remains for loopback tooling that cannot do the dance.
- **wrap, never reimplement.** every module calls the property's real api with the property's real token, held server-side. if la.playa changes its playlist semantics, the tool inherits the change. the cost is that casu-mcp availability is the sum of its upstreams', and error shapes are inherited too — accepted, and surfaced honestly via `{ok:false, status, error}`.
- **descriptions are guardrails.** tool descriptions state the rules (explicit-ask, exact wording, never delete, privacy boundary) because the caller is a model reading them cold. mechanical invariants additionally live in code (tag append, confirm gates downstream, allowlists). neither layer alone is trusted.
- **stateless, json, exact paths.** no sessions, no redirects, no sse stream to babysit. the transport is as dumb as MCP allows, which is why the chassis is 167 lines.
- **accidents, labeled.** the landing page copy still says "tasks first" and lists properties in accretion order. the deploy story has a known gap: the readme says deploys go through the deployment driver, then admits this service has no registry entry yet, so there is no slug and `deploy.sh` remains the encoded spec of what a future manifest must do. a deploy without a driver token is, by the house rule, a rumor — casu-mcp deploys are currently exactly that, verified by live 401/list-tools/real-call instead. the registry bootstrap is owed, not invented.

## 6. invariants and gotchas

- **exact path or 404.** `/tasks/` is not `/tasks`. clients that normalize trailing slashes will fail in a way that looks like auth. the dispatcher tolerates a trailing slash by stripping, but the contract is the exact path; do not build on the tolerance.
- **adding a tool is a three-place change.** module definition, helper allowlist, connector doc (plus readme table). miss the allowlist and the tool exists but is unreachable — by design, and confusing if you forget.
- **tokens are twins.** each property token in casu-mcp's env must equal the property's own env value. rotate one side only and that endpoint 401s upstream while healthz stays green — healthz proves the chassis, not the rooms.
- **oauth state is the credential.** losing `state/oauth.db` invalidates every registered client and refresh token; muse re-registers and oz re-consents. annoying, not catastrophic. the file is mode 600 for a reason: hashes only, but still.
- **upstream timeouts are per-module facts.** discord's 90s exists because 429 retry-after outlived 30s. a module with a slow upstream and a default timeout will report unreachable for work that later succeeds — check the module before debugging the property.
- **send tools speak as someone.** bouncer sends as oz (tagged), discord sends as the tacitus account (untagged, own voice — oz, dec 14). the tag rules differ per surface on purpose; do not unify them by reflex.
- **the ec2 horizon.** the box has a roughly six-month horizon per the readme; the service is deliberately trivial to move (python 3.12, tls proxy, systemd, env). anything that makes it less movable is a regression.

## 7. vocabulary

- **chassis** — `app.py` + `auth.py` + `oauth.py` + `clients.py`: transport, auth, landing, health. owns no property logic.
- **property module** — `modules/<property>.py` with `build()` returning a FastMCP instance; wraps one property's api.
- **verb registry** — the framing: hub registry for content, casu-mcp for capabilities.
- **exact-name allowlist** — per-helper `ALLOWED_TOOLS` set on the muse side; new tools are blocked until listed.
- **dynamic client registration** — RFC 7591 `POST /register`; muse registers itself, oz consents, no pasted secrets.
- **consent gate** — passcode-verified `/authorize` page; the human step in oauth.
- **twin token** — a property credential copied into casu-mcp's env; must match the property's own env.
- **model rules in descriptions** — usage constraints written into tool descriptions for cold-start model callers.

## 8. verify / change safely

- **tests:** `python -m pytest tests -q` from a clean checkout (venv, `requirements-dev.txt`; pytest is dev-only, production installs `requirements.txt`). chassis auth/isolation/landing, oauth flow, per-module tool surface and call shapes against fake upstreams. `tests/live_verify.py` is the deploy-time check.
- **live proof:** unauthenticated request 401 with challenge, `/healthz` lists the property, `list-tools` through the helper shows exactly the allowlisted names, one real read call returns data. send-shaped tools are verified by unit test and call shape, not by posting test messages as oz.
- **adding a property:** module with `build()`, one `PROPERTIES` line, credential env copied server-side by the deploy path (never printed), fake-client tests including a no-destructive-tool assertion, readme table row, connector helper + allowlist + doc section, then deploy and live-verify. until the registry entry exists, deploy follows the `deploy.sh` spec and verification is the live checks above, named as such.
- **changing auth:** oauth changes want `test_oauth.py` green plus a fresh registration/consent/token round trip; breaking refresh rotation logs every client out on its next refresh, which is a visible but recoverable failure.

## 9. not true

- **"casu-mcp is nine servers."** one process, one port, nine FastMCP sub-apps behind one dispatcher and one auth middleware.
- **"the tools are the property."** tools wrap apis; the property's own validation, storage, and semantics decide outcomes. a tool returning `{ok:false}` is usually the property talking.
- **"allowlisted means safe to call freely."** the allowlist bounds reachability, not judgment. send and destructive tools carry explicit-ask rules in descriptions and the connector doc, and confirm gates where the downstream enforces them.
- **"oauth replaced the bearer."** both work. oauth is the muse path; the static bearer is loopback tooling. either credential opens every room — per-property authorization is the allowlist's job, not the token's.
- **"healthz green means tools work."** healthz proves the chassis and lists properties. twin-token mismatches and dead upstreams only show on a real call.
- **"deploys are driver-verified."** not yet — no registry entry, no deploy token. live checks substitute until the bootstrap lands, and the readme says so plainly.
