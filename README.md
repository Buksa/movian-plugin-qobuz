# Qobuz plugin for Movian (MVP)

Unofficial Qobuz Hi-Res music streaming plugin for Movian, built against the
Qobuz web API v0.2.

## ⚠️ Disclaimer

This is a personal, experimental hobby project created
for educational and research purposes.

I am not a professional software developer.
This project is developed with extensive assistance
from AI coding tools and agents.

The software may contain bugs, incomplete features,
security vulnerabilities, and unexpected behavior.

- Provided "AS IS", without any warranties.
- Use at your own risk.
- No guarantees of stability, security, or compatibility.
- No obligation to provide support, maintenance, or updates.
- Always back up your data before using this software.

To the fullest extent permitted by applicable law,
the author accepts no liability for any damages or
data loss resulting from the use of this software.

Contributions, improvements, and feedback are welcome.

**Status: MVP.** Browse featured albums, search, open an album, play a track.
Not yet tested against the live Qobuz API — see [Verification status](#verification-status).

## Requirements

- Movian 5.0+ (ECMAScript plugin API version 2)
- A **paid** Qobuz subscription — free accounts carry no `credential.parameters`
  and are rejected at sign-in
- A valid Qobuz `App ID` and `App Secret` pair

## Install

Copy this directory into Movian's plugin folder, or load it as a development
plugin:

```
movian --plugin-repo <path-to-parent-dir>
```

## Configuration

Open **Settings → Qobuz** and fill in:

| Field | Notes |
|---|---|
| App ID / App Secret | Press **Fetch App ID / Secret from Qobuz** to fill both automatically |
| User Auth Token | Copy the `X-User-Auth-Token` an API request sends from a signed-in play.qobuz.com session |
| Streaming quality | `6` (FLAC 16/44.1) by default |

Then use **Sign in now**. The resulting `user_auth_token` is cached in the
plugin's store and survives restarts; **Sign out** clears it.

### The Fetch button

`lib/bundle.js` reproduces what the maintained desktop clients do: it finds the
versioned `bundle.js` on the player's login page, downloads it, pulls `appId`
out of the `production` env config, and rebuilds the timezone-keyed secret
candidates (`seed + info + extras` → drop the trailing 44 chars →
base64-decode).

Measured on a real Movian debug build: **~25 s** for the ~9 MB bundle, which is
why it is a button and not something that runs at startup. Expect it to be
heavier still on constrained hardware such as PS3.

Only one candidate is the live signing key. Instead of probing up front (which
would need a valid token), all candidates are kept and `lib/qobuz.js` rotates to
the next one whenever the API answers `Invalid Request Signature`, pinning the
one that works. Typing a secret in by hand overrides the candidate list.

Re-run Fetch whenever requests start failing — Qobuz rotates these values when
it updates the web player.

## Quality levels

| `format_id` | Quality |
|---|---|
| 5 | MP3 320 kbps |
| 6 | FLAC 16 bit / 44.1 kHz — **default**, widest hardware support |
| 7 | FLAC 24 bit up to 96 kHz |
| 27 | FLAC 24 bit up to 192 kHz |

Format 27 can fail with HTTP 400 and require a CMAF segmented-streaming
fallback (AES-CTR, `/session/start` + `/file/url`). **That fallback is not
implemented** — if 27 fails, drop to 7 or 6.

## Architecture

```
plugin.json      manifest — apiversion 2 (required; absent means 1, the legacy shim)
qobuz.js         settings, routes, service registration
lib/qobuz.js     Qobuz API client: signing, auth, endpoints
lib/inspector.js global HTTP header injector (browser mimicry)
```

Headers are attached by a global request inspector
(`io.httpInspectorCreate`), the same pattern the HDRezka plugin uses, rather
than per-request `headers:`. That way they also cover the media URLs the player
opens directly, which never pass through this plugin's code. Two constraints
come with it:

- the two inspector patterns must be **mutually exclusive** — Movian stops at
  the first match (`fa_http.c:1029`) and the list is head-inserted, so a broad
  CDN pattern registered last will shadow the API one and strip its credentials;
- callers must not pass `noAuth: true`, which makes Movian skip inspectors
  entirely (`fa_http.c:3115`);
- the callback **must** fail the request when `req.authFailed` is set, or a
  persistent 401 spins forever — see below.

### Core bug: an inspector turns 401 into an unbounded retry loop

Claiming a request sets `hf_ext_auth`, after which `authenticate()` takes the
"handled by an external inspector" branch and returns *retry* unconditionally
(`fa_http.c:1501-1506`). Nothing counts those retries: `redircount` guards
redirects only. So an expired or missing token makes Movian re-issue the same
request forever.

Measured with a deliberately invalid token: **13 requests in 12 s and still
climbing** without a guard, **1** with it. The fix is in `lib/inspector.js` —
`req.authFailed` is set from `hf_auth_failed`, so seeing it means this is
already a retry, and the request is failed with a readable message instead of
being fed back into the loop.

This is worth reporting upstream: any Movian plugin that registers an inspector
for a token-authenticated API inherits the loop.

Page layout is chosen by `model.contents` (`glwskins/flat/pages/directory.view:47`):
`album` renders through the skin's `album.view`, `albums` through the cover-art
grid. No custom GLW view is needed.

Routes:

| Route | Purpose |
|---|---|
| `qobuz:start` | Root page |
| `qobuz:featured:<type>` | Featured album lists, paginated |
| `qobuz:search:<query>` | Album search, paginated |
| `qobuz:album:<id>` | Album track listing |
| `qobuz:track:<id>` | Resolves a signed CDN URL, then redirects to it |

Track URLs are resolved lazily at activation time rather than when the album
page is built, because the signed CDN URL carries a short expiry.

## Protocol notes

- `app_id` is sent as the `X-App-Id` header, `user_auth_token` as
  `X-User-Auth-Token`. Header-only transport is sufficient.
- Only `track/getFileUrl` and `favorite/getUserFavorites` are signed. The
  pre-hash string is the endpoint name without its slash, followed by each
  signed parameter as key+value in alphabetical key order, then the Unix
  timestamp, then the app secret; MD5 of that is `request_sig`, sent together
  with `request_ts` as query parameters.
- Login is HTTP **GET** to `user/login` with `email`, MD5-hashed `password`,
  and `app_id`.
- Catalog endpoints (`catalog/search`, `album/get`, `album/getFeatured`) need
  no auth token — only `app_id`.

Full research with sources: `research/qobuz-api-v2/REPORT.md`, reviewed in
`research/qobuz-api-v2/REVIEW.md`.

## Verification status

The **Movian API surface** used here was verified line-by-line against the
Movian source tree (`research/qobuz-movian-plugin/VERIFICATION.md`): module
paths, `service.create`, `page.Route`/`appendItem`/`redirect`/`paginator`,
`settings.globalSettings` and its `createMultiOpt` tuple-default convention,
`store.create` persistence, `http.request` options and its lowercase
`statuscode` field, and MD5 via `native/crypto` + `Duktape.enc('hex', …)`.

The **plugin itself** was run on a real Movian debug build (`mdev`, 2026-07-24)
and confirmed working end to end up to the point where Qobuz refuses the
request:

- plugin loads under `apiversion 2`; all five routes register; `lib/qobuz`
  resolves as a plugin-local module
- settings persist and reload; `formatId` defaults to `6`, confirming the
  `createMultiOpt` tuple-default convention
- outgoing requests verified on the wire: `X-App-Id`, the browser `User-Agent`,
  and the exact query parameters are sent as intended
- failures propagate to Movian's error page (`type=openerror`) with a readable
  message

The **Qobuz protocol is verified end to end against the live API**, using a
`user_auth_token` captured from a signed-in web-player session:

- `catalog/search`, `album/get`, `album/getFeatured` → HTTP 200 with the
  documented response shapes
- `track/getFileUrl` → HTTP 200 with a valid signature, proving the signing
  algorithm in `lib/qobuz.js` is correct
- in Movian: featured list rendered 50 albums, the album page rendered all 13
  tracks with artist and duration, and activating a track redirected to the
  signed CDN URL, which Movian probed as mp3 and **started playing**

The one part **not** working is `user/login` — see below.

Still unresolved: integer vs float `request_ts` (this plugin sends integer
seconds and the API accepts it) and `user_auth_token` lifetime.

## Live-API findings

Checked 2026-07-24 against the live API and the current web-player bundle
(`play.qobuz.com/resources/8.2.0-b034/bundle.js`). These **correct the research
report**:

| Report claim | Reality |
|---|---|
| Catalog endpoints need no auth, only `app_id` | **False** — `catalog/search`, `album/get` and `album/getFeatured` all return 401 without a `user_auth_token`; with one they return 200 |
| Login is HTTP GET | **False** — the bundle calls `postForm("user/login", …)`, i.e. a form-encoded POST |
| `app_secret` requires seed/info/extras derivation from the bundle | **True** — and required. The `appSecret` sitting in plain sight in the bundle's env config (`05a4851e…`) is *not* the signing key; it is rejected with `Invalid Request Signature` |
| `app_id` 798273057 has rotated | **Still current** — it is the `production` value in bundle 8.2.0-b034 and works |

### The signing secret

The derivation in the report is correct. From bundle `8.2.0-b034`, three
timezone-keyed candidates come out of
`seed + info + extras → strip last 44 chars → base64-decode`:

| timezone | candidate | result |
|---|---|---|
| london | `f69a7734…` | rejected |
| abidjan | `806331c3…` | rejected |
| **berlin** | `abb21364…` | **accepted** |

So only one of the three is the live signing key — try each against
`track/getFileUrl` and keep the one that returns 200, exactly as the
open-source clients do.

### The real login chain

Confirmed two ways: captured from the browser here, and cross-checked against
[qobine](https://github.com/SofusA/qobine) (Rust, 251★, updated 2026-07-25),
the most recently maintained client found.

`user/login` is **not** the credential entry point. Sign-in is browser OAuth:

1. Open `https://www.qobuz.com/signin/oauth?ext_app_id=<appId>&redirect_url=<url>`
   in a browser and sign in.
2. The browser is redirected to `<url>?code_autorisation=<code>`.
3. `GET /api.json/0.2/oauth/callback?code=<code>&private_key=6lz8C03UDIC7`
   (with `X-App-Id`) returns the `user_auth_token`.

That is exactly what `qobuz-client/src/client.rs:199-288` does — it binds a
local port, opens the browser, and catches the redirect, with a manual
"paste the code" fallback for headless use. **No maintained client performs the
credential step programmatically**, so the plugin does not try to either: paste
the code into **Authorization code** and press **Redeem authorization code**.

Reproducing the underlying web login outside a browser was attempted and
abandoned: `POST /signin/login/check` with the scraped `_token` CSRF value and
the `qobuz-session` cookie reaches HTTP 500 with the correct Symfony field names
(`_username`, `_password`), and steps 2-3 were never reached.

Note `https://www.qobuz.com/signin` is not usable standalone — opening it
directly redirects to `/us-en/discover`; the form only renders inside the OAuth
flow.

### Independent confirmation of the signing key

qobine hardcodes `RNG_INIT = "abb21364945c0583309667d13ca3d93a"`
(`qobuz-client/src/client.rs:41`) — byte-for-byte the candidate this plugin's
bundle derivation selects, and the one the live API accepts. `OAUTH_PRIVATE_KEY
= "6lz8C03UDIC7"` (`client.rs:1200`) likewise matches the browser capture. Both
ship as defaults in `lib/qobuz.js`, so a fresh install works before the Fetch
button is ever pressed.

### Account state

The test account has **no active streaming subscription**: `track/getFileUrl`
succeeds but answers with `sample: true`, `duration: 30`, `format_id: 5` and
`restrictions: [{"code": "UserUncredentialed"}]` — a 30-second MP3 preview
regardless of the requested `format_id`. Full-quality playback needs a paid
plan; the plugin's request path is otherwise proven.

### Movian core limitation found

`noFail` (`FA_CONTENT_ON_ERROR`) does not apply to HTTP 401. In
`src/fileaccess/fa_http.c:3193`, `case 401` is handled ahead of the `default`
branch that honours the flag, and is routed into `authenticate()`. Qobuz
returns 401 without a `WWW-Authenticate` header, so `authenticate()` bails at
`fa_http.c:1515` and the entire request is raised as
`"Authentication without realm"` — the status code and the JSON error body
never reach the plugin. Any Movian plugin talking to a modern token-based API
hits this. `lib/qobuz.js` translates that specific message back into a
meaningful error.

## Known limitations

- No CMAF/encrypted-stream fallback for `format_id` 27
- No favorites, playlists, or artist pages
- Search covers albums only
- No `logo.png` shipped yet — the manifest and settings reference one
- Credentials are stored in Movian's plugin settings store in plaintext, as
  with other Movian plugins

## License

Unofficial, for personal use. Qobuz API access is subject to Qobuz's terms.
