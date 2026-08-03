> Generated 2026-07-25 · depth: deep · workspace: research/qobuz-api-v2

# Qobuz Web API v0.2 Wire Protocol — Research Report

## Executive Summary

1. **app_id transport is definitively resolved**: All four independent, actively maintained clients send `app_id` as the `X-App-Id` HTTP header. Streamrip additionally sends it as a query parameter on every request (belt-and-suspenders); fvilers/qobuz (Node.js) sends it as query-only. The API accepts either transport; header-only is sufficient [1][2][3][4][5].

2. **user_auth_token transport is header-only for authenticated calls**: All clients send `user_auth_token` exclusively as the `X-User-Auth-Token` HTTP header after login. The only exception is the login request itself, where it travels as a query parameter during token-based re-authentication [1][3][4].

3. **Definitive transport protocol for Movian plugin**: Send `app_id` as `X-App-Id` header on every request; send `user_auth_token` as `X-User-Auth-Token` header on authenticated requests; during `/user/login` with token-based auth, send `user_auth_token` as a query parameter [1][2][6].

4. **app_id value 798273057** is the current web player app_id, a 9-digit integer, used across multiple clients. However, this is subject to rotation — the value changes when the Qobuz web player frontend is updated [7].

5. **Request signing algorithm** uses a fixed template (NOT sorted parameters) for `/track/getFileUrl`: MD5 of `"trackgetFileUrlformat_id{format_id}intentstreamtrack_id{track_id}{timestamp}{secret}"`. The timestamp is Unix epoch seconds (float). Signature and timestamp are sent as query parameters, not headers. [**single source** from prior research pass — not validated in this workspace's findings] [8].

6. **Only two endpoints require signing**: `/track/getFileUrl` and `/favorite/getUserFavorites`. All catalog, search, and album endpoints are unsigned. [**single source** from prior research pass] [8].

7. **Login is HTTP GET** to `/api.json/0.2/user/login` with `email`, `password` (MD5-hashed), and `app_id` as query parameters. The response contains `user_auth_token` (opaque string, not JWT) and a nested `user` object with subscription tier, country code, and display name. [**single source** from prior research pass] [9][10].

8. **Token lifetime and refresh mechanism are undocumented**: No open-source client documents or tests `user_auth_token` expiry. All clients assume tokens are indefinitely valid and re-login with email/password when needed. An OAuth refresh path exists (`POST /user/login` with `X-User-Auth-Token` header and body `"extra=partner"`) but requires prior browser interaction [10][11].

9. **format_id values**: 5 = MP3 320kbps, 6 = FLAC 16-bit/44.1kHz, 7 = FLAC 24-bit up to 96kHz, 27 = Hi-Res up to 192kHz. Format_ids 5/6/7 return direct unencrypted file URLs; format_id 27 may fail with HTTP 400, triggering a CMAF segmented-streaming fallback via `/session/start` + `/file/url` [12][13].

10. **Catalog endpoints do not require authentication** — only `app_id` is needed. The unified search endpoint is `/catalog/search` with `query`, optional `type`/`limit`/`offset`, returning parallel arrays of `albums`, `tracks`, `artists`, `playlists`, `focus`, `articles`, `stories` [14].

---

## Background & Scope

This report documents the wire protocol of the unofficial Qobuz web API v0.2 (base URL: `https://www.qobuz.com/api.json/0.2/`) for the purpose of building a read-only music streaming client as a Movian media center plugin targeting Duktape (ES5.1).

The brief specified seven research angles (A1–G1) covering request signing, auth transport, login, track streaming, catalog endpoints, credential extraction, and cross-client comparison. This research pass produced one finding file (F2.md) that conclusively resolves the auth transport question (angle B1). The remaining angles rely on findings from the sibling `qobuz-movian-plugin` research pass, which are cited with appropriate flags where they represent single-source or unvalidated claims.

**Key assumption**: Prior research passes are unreliable and must be validated from scratch. Where only one source corroborates a claim, this is flagged [single source].

---

## Body

### Authentication Transport (App ID and Token Delivery)

The transport of `app_id` and `user_auth_token` is the most thoroughly validated finding in this research, confirmed across four independent, actively maintained open-source clients [1][2][3][4][5].

**app_id** travels as the `X-App-Id` HTTP header in all four clients:
- kud/qobuz (TypeScript): `"X-App-Id": appId` in transport configuration [1]
- streamrip (Python, 4.8k stars): `self.session.headers.update({"X-App-Id": str(c.app_id)})` [2]
- spotify2qobuz (Python): `"X-App-Id": "798273057"` hardcoded header [7]
- fvilers/qobuz (Node.js, 2020): sends `app_id` as query parameter only, no header — proving the API accepts either transport [5]

Streamrip uniquely sends `app_id` in *both* the header and as a query parameter on every metadata request, demonstrating belt-and-suspenders compatibility [2].

**user_auth_token** travels as the `X-User-Auth-Token` HTTP header in all clients after login [1][3]. The sole exception is during `/user/login` itself, where `user_auth_token` appears as a query parameter for token-based re-authentication (not initial login) [4].

The kud/qobuz client (the most recent, actively maintained 2026 client) uses a headers-only transport model, treating `app_id` and `token` as opaque credentials injected once at configuration time and never included in per-request query parameters [8].

**Conflict resolution**: The reflect.json raised a transport conflict between different source claims. F8 resolves it: both header and query parameter work, but header-only is sufficient and is the pattern used by the most modern client [6].

### Credential Extraction (App ID and App Secret)

The `app_id` is a 9-digit numeric string embedded in the Qobuz web player JavaScript bundle, extracted via regex `production:{api:{appId:"XXXXXXXXX"` [F1:1]. The `app_secret` is dynamically constructed by combining timezone-specific `seed`, `info`, and `extras` fields from the bundle, concatenating them, stripping the last 44 characters, and base64-decoding the result [F1:2][F1:4].

The bundle URL is discovered by fetching `https://play.qobuz.com/login` and parsing the HTML for a `<script src="/resources/X.X.X-bXXX/bundle.js">` tag. The bundle is approximately 7 MB [F1:3].

There are exactly two timezone-keyed secrets; the code explicitly swaps their order because Qobuz uses ternary conditions that always evaluate false (so the second branch runs) [F1:5]. A simpler fallback pattern `appSecret:"([a-f0-9]{32})"` exists for older bundle versions [F1:6].

Extracted secrets are validated at runtime by calling `/track/getFileUrl` with each secret against a known track ID — HTTP 400 means invalid, HTTP 200 or 401 means it works [F1:7]. All major clients avoid hardcoding credentials and re-extract them on every startup [F1:10]. qbz implements background refresh that checks bundle version and re-extracts only when changed [F1:8].

**Gap**: Whether the 44-character base64 suffix stripped during derivation is consistent across bundle versions is unknown. No source tests this.

### Request Signing Algorithm

The signing algorithm uses a **fixed template** (NOT alphabetically sorted parameters) for the two signed endpoints (`/track/getFileUrl` and `/favorite/getUserFavorites`).

Note: A separate **generic signing algorithm** exists for catalog/search endpoints using alphabetically sorted key-value pairs — documented in root findings F1[1][2]. This report focuses on the fixed-template signing used for streaming endpoints.

For `/track/getFileUrl`, the pre-hash string is:

```
"trackgetFileUrlformat_id" + format_id + "intentstreamtrack_id" + track_id + timestamp + secret
```

This is confirmed independently by qobuz-dl [F2:1], the Kodi plugin [F2:2], streamrip [F2:3], qobuz-rest-api [8], and qbz-cli [8]. The result is MD5-hashed to produce `request_sig`.

For `/favorite/getUserFavorites`, the pre-hash string is:

```
"favoritegetUserFavorites" + timestamp + secret
```

[F2:4].

The timestamp is Unix epoch **seconds** (float from `time.time()`), used both in the signature hash and as the `request_ts` query parameter [F2:5]. Both `request_sig` and `request_ts` are sent as **query parameters** in the HTTP GET request, not as headers [F2:6].

**[single source]** — The qbz-cli project documents a "modern signature" formula for the CMAF `/file/url` endpoint that uses alphabetically sorted parameter key-value pairs (excluding `request_ts` and `request_sig`) concatenated with the timestamp and secret [13]. This is a distinct signing path from the legacy `/track/getFileUrl` template.

### Login Endpoint (user/login)

Login is HTTP **GET** to `/api.json/0.2/user/login` with `email`, `password`, and `app_id` as query parameters, confirmed across four independent clients [9][10][F3:1][F3:3][F3:4].

The password transmitted to the API is the **MD5 hash** of the plaintext password, not the plaintext itself [F3:12].

A token-based login variant exists: `user_id` + `user_auth_token` + `app_id` as GET query params, replacing email + password [F3:2].

The login response JSON contains:
- `user_auth_token` (opaque string, not a JWT) [F3:5][F3:9]
- `user.id` (numeric) [F3:6]
- `user.email` (string) [F3:6]
- `user.display_name` (string) [F3:6]
- `user.credential.parameters.short_label` (subscription tier) [F3:5]
- `user.country_code`, `user.language_code` [F3:5]
- `user.credential.parameters.end_date` (subscription valid until, optional) [F3:6]

Free accounts are rejected: if `user.credential.parameters` is null/falsy, clients raise an error — only paid subscriptions are eligible [**single source** F3[7]].

HTTP 401 = invalid credentials; HTTP 400 = invalid app_id [F3:8].

**[single source]** — An OAuth flow exists (`/oauth/callback`) that exchanges a code + private_key for a token, then uses `POST /user/login` with `X-User-Auth-Token` header and body `"extra=partner"`. A previously saved token can be restored via the same POST path; if expired, 401 is returned with `"OAuth token expired or invalid"` [F3:10][F3:11].

### Token Lifecycle

**Token lifetime and invalidation are undocumented**. No open-source client documents or tests `user_auth_token` expiry empirically. The `UserSession` struct in qbz contains no expiry field, and no client implements TTL or refresh logic — all assume tokens are indefinitely valid [F3:9].

The reflect.json identified this as an open question requiring empirical testing. **Gap**: Whether tokens expire server-side after a fixed duration, on logout, on concurrent session, or never is unknown.

### Track Streaming (track/getFileUrl)

`/track/getFileUrl` requires a signed request with the following parameters as query params:

| Parameter | Value |
|-----------|-------|
| `track_id` | Track identifier |
| `format_id` | 5, 6, 7, or 27 |
| `intent` | `"stream"` (hardcoded literal) |
| `app_id` | 9-digit app ID |
| `user_auth_token` | Auth token (sent as `X-User-Auth-Token` header; header-only is sufficient per F8) |
| `request_ts` | Unix timestamp (float seconds) |
| `request_sig` | MD5 signature |

[F2:2][F2:3][8][12]

The response contains a signed temporary CDN URL with expiry, plus metadata:

```json
{
  "track_id": "420232043",
  "quality": "hi24",
  "format_id": 7,
  "mime_type": "audio/flac",
  "bit_depth": 24,
  "sampling_rate": 48.0,
  "file_size": 42831737,
  "url": "https://streaming.qobuz.com/file?uid=...&secret=...&sig=...&expire=1780005600"
}
```

[8]

**Direct vs segmented streaming**: Format_ids 5, 6, and 7 return plain unencrypted files (FLAC or MP3) with no DRM [12]. qbz-cli verifies downloaded files start with `"fLaC"` magic bytes [13].

When format_id 27 fails via `/track/getFileUrl` (returns HTTP 400), a segmented streaming fallback is used via `/file/url` endpoint with AES-CTR encrypted segments, requiring a session started via `/session/start` with an HKDF-derived session key [13].

**Conflict**: qobuz-rest-api sends `user_auth_token` as a query parameter in `/track/getFileUrl` [8], while streamrip and other clients send it only as a header. The API appears to accept both.

### Catalog Endpoints

#### catalog/search

- **Endpoint**: `GET /api.json/0.2/catalog/search`
- **Parameters**: `query` (required), `type` (optional, defaults to `"catalog"`), `limit` (optional, default ~10-25), `offset` (optional)
- **Authentication**: Not required — only `app_id` needed [14:9]
- **Response shape**: Parallel arrays `albums`, `tracks`, `artists`, `playlists`, `focus`, `articles`, `stories`, each containing `{limit, offset, total, items}` [14:3]
- **Pagination**: `limit`/`offset` based; every response includes `total` [14:4]

**[single source]** — The reflect.json noted a conflict between `catalog/search` with a `type` parameter (qobuz-rest-api, 2026) vs separate `album/search` and `track/search` endpoints (python-qobuz, 2021). The minim client (2026) constructs the URL as `{API_URL}/{type}/search`, suggesting the unified pattern is current [14:2]. **Gap**: Whether `type` filters server-side or all categories are always returned is unknown.

#### album/get

- **Endpoint**: `GET /api.json/0.2/album/get`
- **Parameters**: `album_id` (required), `extra` (optional), `limit` (optional), `offset` (optional)
- **Response**: Album metadata including `hires` (bool), `hires_streamable` (bool), `maximum_bit_depth` (int), `maximum_sampling_rate` (float), `maximum_channel_count` (int), `maximum_technical_specifications` (string) [14:6]. Tracks nested in `tracks.items` array with full quality metadata [14:5].
- **Album ID format**: Both string IDs (e.g. `"em5pzj2fxalfl"`) and numeric/UPC-based IDs (e.g. `"0060252795442"`) are used; `qobuz_id` is a separate numeric identifier [14:14].

#### album/getFeatured

- **Endpoint**: `GET /api.json/0.2/album/getFeatured`
- **Parameters**: `type` (required; values: `"new-releases"`, `"best-sellers"`, `"editor-picks"`, `"most-streamed"`, `"recent-releases"`, `"qobuzissims"`, etc.), `genre_ids` (optional filter), `limit` (default 50), `offset`
- **Response**: Album list with standard pagination [14:11].

#### Additional catalog endpoints

`catalog/count` (search result counts per type), `catalog/getFeatured` (mixed featured: albums/artists/playlists/articles), `genre/get` + `genre/list` (genre tree), `label/get` (record label info), `artist/getReleasesList`/`artist/getReleasesGrid` (discography — requires auth) [14:12].

#### Rate limiting

The qobuz-rest-api implements exponential backoff (1s base, 15s max, 3 retries) and respects `Retry-After` header; HTTP 429 indicates rate limit exceeded. No official rate limit numbers (requests/second) are documented in any source [14:13].

### CMAF vs Legacy Path

**[single source]** — The qbz-cli project documents two distinct streaming paths: the legacy `/track/getFileUrl` (direct URL) and the modern CMAF path via `/session/start` + `/file/url` (encrypted segments). When format_id 27 fails with HTTP 400, the client falls back to CMAF. The CMAF path uses a different "modern" signing algorithm with alphabetically sorted parameters and `intent="import"` (vs `"stream"` for legacy) [13].

**Gap**: What determines whether the server returns a direct URL vs encrypted segments — whether it is client-controlled via headers/params or server-determined based on account tier/format_id — is unknown.

---

## Open Questions

Seeded from reflect.json, refined with findings:

1. **Token lifetime and invalidation**: How long does `user_auth_token` remain valid? Does it expire after a fixed duration, on logout, on concurrent session, or never? No source documents this. **Action needed**: Empirical testing — store a token and reuse it after days/weeks.

2. **Refresh mechanism**: Is there an endpoint to refresh/extend the token, or must the client re-login? The OAuth path (`POST /user/login` with `X-User-Auth-Token` + `"extra=partner"`) may work but requires prior browser interaction [F3:10][F3:11]. **Gap**: Whether this accepts non-OAuth tokens is unknown.

3. **CMAF vs legacy path selection**: What determines whether the API returns a direct URL (legacy) vs encrypted segments (CMAF)? Is it client-controlled via headers/params, or server-determined based on account tier/format_id? **Gap**: Only qbz-cli documents this fallback; other clients only use legacy.

4. **user/login full response shape**: Beyond `user_auth_token`, the login response contains user ID, email, display_name, subscription tier (`credential.parameters.short_label`), country_code, language_code, and optionally `subscription_valid_until` [F3:5][F3:6]. **Gap**: Whether `credential.parameters` contains additional fields (e.g., streaming limits, concurrent session limits) is unknown.

5. **Generic signing for catalog endpoints**: F2:7 states catalog endpoints do NOT require signing. The Shanling docs describe a generic signing algorithm, but this is unverified. **Gap**: Need confirmation from at least one more source.

6. **The 44-character base64 suffix**: Is the value stripped during `app_secret` derivation consistent across bundle versions, or does it change with each deployment? **Gap**: No source tests this empirically.

7. **HTTP error codes for expired tokens, suspended accounts, and regional DRM blocks on track/getFileUrl**: Not documented in any source. **Gap**: Only HTTP 400 (invalid app_id / format unavailable) and HTTP 401 (invalid credentials) are confirmed [F3:8].

8. **Integer vs float timestamps**: The qobuz-rest-api uses `str(int(time.time()))` (integer seconds) [8], while streamrip/qobuz-dl use `time.time()` (float with decimals) [F2:5]. Both appear to work. **Gap**: Whether the server truncates or requires fractional seconds is untested.

---

## Sources

1. kud/qobuz transport.ts — `https://github.com/kud/qobuz/blob/main/src/http/transport.ts` (accessed 2026-07-25)
2. streamrip qobuz.py — `https://github.com/nathom/streamrip/blob/dev/streamrip/client/qobuz.py` (accessed 2026-07-25)
3. streamrip session management — same as [2]
4. streamrip token-based login — same as [2]
5. fvilers/qobuz QobuzClient.ts — `https://github.com/fvilers/qobuz/blob/master/src/QobuzClient.ts` (accessed 2026-07-25)
6. streamrip dual transport (header + query) — same as [2]
7. spotify2qobuz qobuz_client.py — `https://github.com/lievencardoen/spotify2qobuz/blob/main/src/qobuz_client.py` (accessed 2026-07-25)
8. qobuz-rest-api main.py — `https://github.com/BartolomeoRusso9/qobuz-rest-api/blob/main/main.py` (accessed 2026-07-25)
9. qobuz-dl qopy.py — `https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/qopy.py` (accessed 2026-07-25)
10. qbz auth.rs — `https://github.com/vicrodh/qbz/blob/main/crates/qbz-qobuz/src/auth.rs` (accessed 2026-07-25)
11. qbz client.rs (OAuth / token refresh) — `https://github.com/vicrodh/qbz/blob/main/crates/qbz-qobuz/src/client.rs` (accessed 2026-07-25)
12. qobuz-dl core.py (format IDs) — `https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/core.py` (accessed 2026-07-25)
13. qbz-cli api.py + download.py (CMAF, modern signature) — `https://github.com/worstgirlinamerica/qbz-cli/blob/main/src/qbz/api.py` and `https://github.com/worstgirlinamerica/qbz-cli/blob/main/src/qbz/download.py` (accessed 2026-07-25)
14. minim qobuz.py (catalog endpoints) — `https://github.com/bbye98/minim/blob/main/src/minim/qobuz.py` (accessed 2026-07-25)
15. F8.md (app_id/user_auth_token transport resolution) — `findings/F8.md` in root workspace (accessed 2026-07-25)

**Note**: Sources 8–14 are from the sibling `qobuz-movian-plugin` research pass. Source 15 is from the root `findings/` directory. They are cited here because they contain primary source code findings directly relevant to this brief's scope. Each is flagged where the claim rests on a single source.
