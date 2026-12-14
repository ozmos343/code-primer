# up-service

*verified dec 14, 2026 against `~/workspace/up-service/main.py` (304 lines, no git repo in the vm copy — the box copy is the live one), its consumers in hardchats @ `0b8f0d0` and casu-mcp @ `40e2447`, and live curl: `https://up.casuconsulto.click/health` returned `{"ok":true}`. one discrepancy named up front: the vm copy of `main.py` is the dec 9 image-only version, while the live service and both consumers speak the expanded modality version (audio/video/text, clean urls, opt-in describe, preserve-filename). where they differ, this chapter describes the live contract and says so; the vm copy needs syncing from the box.*

## 1. what it is

up is a small generic upload service: post a file with a short-lived token, get back a clean public url and a metadata sidecar. it exists because uploads should not transit Vercel — serverless body limits are too small for phone photos — so browsers and agents post directly to the box that stores the file. hardchats is the founding consumer (attach, drop, or paste a file in chat; the url lands as a message), casu-mcp's `/up` endpoint is the agent consumer (upload by url or raw text), and the shape is deliberately generic: modality urls (`/img/<id>`, `/audio/<id>`, `/vid/<id>`, `/txt/<id>`), type sniffed from magic bytes never the filename, original stored as-is and never modified. for images it can also ask the 343-harness for a one-sentence description — opt-in, off by default, and a describe failure never fails the upload.

## 2. where it lives

single-file FastAPI service (`main.py`) on the cloudzy box behind caddy at `https://up.casuconsulto.click` (clean no-port url since dec 9; the readme and vm copy still say `:8443`, stale). systemd unit, loopback bind, env file mode 600 holding the upload-token secret and paths. files live on box disk under the service's files dir, one stored file plus one `<id>.json` sidecar per upload. consumers: hardchats (`api/bouncer/_upload-token.js` mints tokens for the ui session; `app.js` posts the file cross-origin) and casu-mcp (`modules/up.py` fetches a url server-side or takes text, mints the same token shape server-side). the token secret is a twin: same value in up's env, the hardchats Vercel env, and casu-mcp's env. state is box files only — no database, no backup treatment beyond the box itself, which chapter 01 flags as the general cloudzy caveat: uploads are durable against redeploys, not against box loss.

## 3. one request, end to end

the operation: oz pastes a photo into hardchats with describe on.

1. **token first.** the ui asks `GET /api/bouncer/upload-token` (ui session verified); the api mints a compact token — base64url json `{"exp": now+600}`, hmac-sha256 signature over the payload with the shared secret, no padding — and returns it with the upload url. without a session it 401s; without the secret configured it 503s rather than minting unsigned.
2. **direct post.** the browser posts multipart `{file, token, describe, preserve_name?}` straight to `https://up.casuconsulto.click/upload`, bypassing Vercel entirely. cors allows exactly the hardchats origin to read the response — a multipart post is safelisted so the file would land without cors, but the browser would refuse the page the response, and the response carries the url the ui needs to post into chat.
3. **verify, sniff, cap.** up verifies signature and expiry (bad or expired: 401), reads at most cap+1 bytes, and sniffs the real type from magic bytes. live caps by modality: image 10mb, audio 50mb, video 100mb, text 5mb; over cap is 413, unrecognized type 415, empty 400. the extension and modality come from the sniffed type, never the user filename — a renamed executable is just an unrecognized file. accepted families: jpeg/png/webp/gif/heic images; mp3/wav/ogg/m4a/wma audio; mp4/webm/mov video; txt/json text.
4. **store as-is, sidecar beside.** the file lands under a random 16-hex id (optionally preserving the original filename in the url when oz opted in — a persisted ui toggle, off by default, dec 13); the sidecar json records id, description, describe error, original name, content type, size, uploaded-at. the stored original is never modified: any downscaling happens in memory, for the describe call only.
5. **describe, if asked.** for images with describe on, up makes a downscaled jpeg copy in memory (longest side 1568px, quality 85) and asks the 343-harness on loopback. the vision model is negotiated at runtime from the harness model list — vision-capable families by id pattern, cheapest input cost first, up to three candidates, no model name hardcoded. refusal-shaped replies ("cannot view", "no image provided") are treated as failures and the next candidate tries, because a fake description must never ship; the marker list biases broad since a false positive only costs another candidate. total failure returns `description: null` with a `describe_error` note and the upload still succeeds. the description is a bonus, never a blocker.
6. **url back, message out.** the response carries the clean modality url plus description and metadata. hardchats posts `<url> — <description>` as a chat message when describe produced one, just the url otherwise (always just the url for non-images). several dropped or pasted files go one at a time, one message per file. serving is `GET /<modality>/<id>` (and the legacy `/<id>.<ext>` shape) with year-long immutable cache and nosniff; `GET /<id>.json` serves the sidecar, which is what casu-mcp's `up_sidecar` reads.

the agent path differs only at the front: `up_upload_url` fetches a public http/https url server-side (private/loopback/link-local/reserved hosts refused after dns resolution, 100mb fetch cap, redirects followed) because large files do not belong base64'd through tool calls, then posts multipart with a server-minted token. `up_upload_text` posts text/json directly under the 5mb cap — agent-generated reports and logs get clean `/txt/` urls.

## 4. core abstractions

**short-lived hmac token as the whole auth.** no accounts, no sessions on up itself: whoever mints tokens (hardchats api for ui sessions, casu-mcp for agents) does the authorization, and up verifies signature plus expiry. ten minutes, single purpose, secret twin across three envs. up fails closed at startup if the secret is unset.

**modality urls.** the url says what kind of thing it is (`/img/`, `/audio/`, `/vid/`, `/txt/`) and nothing else — no filename by default, no query, immutable caching because the id is random and the content never changes. preserve-filename is the opt-in exception for when the name is part of the point.

**sidecar as metadata.** one json file per upload beside the blob: description, error, original name, type, size, timestamp. no database to migrate; the filesystem is the index, and the sidecar is publicly readable by id like the file itself.

**describe as negotiated bonus.** runtime model negotiation (cheapest vision candidate first), refusal detection, three tries, null-plus-error on failure. the upload contract never depends on a model being up.

## 5. design choices and why

- **direct-to-box uploads.** the founding constraint: Vercel body limits versus phone photos. minting a token through the authenticated api and posting the bytes straight to the box keeps auth where the session lives and bytes where the disk lives.
- **sniff, never trust the name.** extension, modality, and content type all derive from magic bytes. the filename is metadata (sidecar, opt-in url), never evidence.
- **original untouched.** downscale/convert only in memory for describe. what was uploaded is what is served, byte for byte, forever — which is also why cache headers can be immutable.
- **generic over chat-shaped.** up knows modalities, not hardchats. the same contract serves the ui, agents, and future consumers; chat-specific behavior (message posting, toggles) lives in hardchats.
- **accidents, labeled.** the vm copy and readme are the dec 9 image-only version with the old `:8443` url and always-describe behavior; live behavior (modalities, clean urls, opt-in describe, preserve-filename) is verified through consumers and health, not through that copy. syncing the box source back to the vm is owed. cors in the vm copy names the old hub origin; the live allowlist must include the hardchats subdomain for the current ui flow — another reason the box copy is the truth to sync from.

## 6. invariants and gotchas

- **the secret is a three-way twin.** rotate it in one env only and uploads 401 from that consumer while others keep working. all three or none.
- **urls are public by id.** anyone with the url can fetch the file and sidecar; the random id is the only obscurity. do not upload anything whose url must stay secret.
- **caps are per modality and enforced on bytes read.** the service reads cap+1 and rejects; a file exactly at cap passes, one byte over is 413. casu-mcp's fetch cap (100mb) can reject before up sees the file.
- **describe can be slow, upload is not blocked by its failure.** vision calls have generous timeouts and up to three candidates; the ui shows a describing state. a null description with a `describe_error` is a successful upload.
- **box disk is the durability boundary.** no database, no object storage, no hourly backup like the deploy system. box loss is upload loss; chat messages would keep urls that 404.
- **heic depends on the box.** sniffing recognizes it; describing it needs the heif opener installed. the vm copy's error message distinguishes the two states.

## 7. vocabulary

- **modality url** — clean public url by kind: `/img/`, `/audio/`, `/vid/`, `/txt/` plus random id.
- **sidecar** — `<id>.json` metadata beside each stored file, publicly readable.
- **upload token** — 10-minute hmac-signed expiry payload, minted by an authenticated consumer, verified by up.
- **describe** — opt-in one-sentence image description via harness-negotiated vision model; failure is null plus error, never a failed upload.
- **preserve filename** — opt-in ui toggle keeping the original name in the upload url; off by default.
- **sniffing** — magic-byte type detection; the filename is never trusted.

## 8. verify / change safely

- **tests:** `test_upload.py` in the vm copy drives the live-shaped flow against a base url (token from env, never printed). consumer-side: hardchats upload tests (preserve-filename, paste/drop staging) and casu-mcp `test_up_module.py` against fake fetch/post.
- **live proof:** `GET /health` ok, then a real upload through each consumer path returning a modality url that fetches back, plus sidecar read. describe proof is a description in the response with the toggle on, and null-plus-error (not failure) with the harness down.
- **deploy:** box service restart with env preserved; sync the box source to the vm copy first so the repo stops lying about modalities. token-secret changes are three-env coordinated changes.
- **adding a modality:** sniff rule, cap, url prefix, consumer accept lists (hardchats staging validation, casu-mcp descriptions), sidecar unchanged. the accept list exists in three places; update all of them or uploads reject at staging before up is consulted.

## 9. not true

- **"uploads go through hardchats."** only the token does. bytes post directly to up.casuconsulto.click; that is the point.
- **"the filename determines the type."** magic bytes do. the name is sidecar metadata and an opt-in url decoration.
- **"describe is part of upload."** opt-in, images only, failure-tolerant. an upload with `description: null` succeeded.
- **"up is image-only."** the vm copy is; the live service takes audio, video, and text under modality caps. trust the consumers and health over the stale copy.
- **"the url is private because it is unlisted."** unlisted and unguessable are different properties; the id is random, but anyone holding the url holds the file.
