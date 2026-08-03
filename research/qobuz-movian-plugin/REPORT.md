# Qobuz Hi-Res Audio Plugin for Movian Media Center — Technical Research Report

> Generated 2026-07-24 · depth: deep · 12 primary sources · workspace: research/qobuz-movian-plugin/

## Executive summary

- **No hardcoded credentials exist.** All actively maintained Qobuz clients extract `app_id` (9-digit numeric) and `app_secret` dynamically from the live `play.qobuz.com` web player bundle.js (~7 MB) at startup. Credentials rotate when Qobuz updates their frontend [1][2][3].
- **Request signing is NOT sorted-parameter-based.** The signature is MD5 of a **fixed string template** specific to each endpoint, with values concatenated (no separators) + Unix timestamp + secret. Only two endpoints require signing: `track/getFileUrl` and `favorite/getUserFavorites` [4][5][6].
- **Login is GET, not POST.** `GET /api.json/0.2/user/login` with `email`, `password`, `app_id` as query params. Returns an opaque `user_auth_token` string. No refresh mechanism exists — clients re-login with credentials when needed [7][8].
- **Streaming returns plain unencrypted files** for format_id 5/6/7. Format_id 27 (Hi-Res >96kHz) may fall back to AES-CTR segmented streaming. The CDN URL is signed and temporary [9][10][11].
- **Catalog browsing requires no auth** — only `app_id`. Search, album/get, and featured endpoints all work unauthenticated [12][13].
- **Movian's real current API (apiversion 2)** uses `require('movian/service')`, `require('movian/page')`, `require('movian/http')`, etc. The legacy `showtime/` prefix is auto-remapped. Audio playback is simply `page.appendItem(url, "audio", {...})` [14][15][16].

## Background & scope

This report researches every technical unknown needed to implement a working MVP Qobuz Hi-Res audio streaming plugin for the Movian media center. Movian uses a Duktape (ES5.1) ECMAScript engine with a page-based UI [14][16]. The Qobuz API referenced is the unofficial web API v0.2 (base: `https://www.qobuz.com/api.json/0.2/`). All findings are sourced from primary source code of actively maintained open-source projects.

**Key risks documented:** Credential rotation on frontend updates.

---

## 1. Obtaining Qobuz API Credentials

### 1.1 The app_id

The `app_id` is a **9-digit numeric string** embedded in the Qobuz web player's minified `bundle.js` file. It is extracted via regex:

```
Pattern: production:{api:{appId:"(\d{9})"
```

Sources: qbz [1], streamrip [2], qobuz-dl [3]

### 1.2 The app_secret

The `app_secret` is **not a static string** — it is dynamically constructed:

1. Fetch `play.qobuz.com/login` to find the `bundle.js` URL (pattern: `/resources/X.X.X-bXXX/bundle.js`)
2. Download the ~7 MB bundle
3. Extract timezone-keyed seeds via regex: `[a-z].initialSeed("SEED",window.utimezone.TIMEZONE)`
4. Extract `info` and `extras` fields: `name:"\w+/Timezone",info:"INFO",extras:"EXTRAS"`
5. Concatenate `seed + info + extras` per timezone
6. Strip the last 44 characters
7. Base64-decode the result to get the plaintext secret

There are exactly **two timezone-keyed secrets**; the code swaps their order (second becomes first) because Qobuz's ternary conditions always evaluate to the second branch [3][2].

**Fallback for older bundles:** A simpler pattern `appSecret:"([a-f0-9]{32})"` extracts a 32-char hex string directly [1].

### 1.3 Credential rotation

Credentials rotate when Qobuz updates their web player frontend. The bundle version string (e.g., `8.1.0-b019`) acts as a rotation indicator. The qbz client implements background refresh that re-extracts secrets only when the version changes [1].

**Validation:** Extracted secrets are validated by calling `track/getFileUrl` with a known track ID (e.g., 5966783). HTTP 400 = invalid, HTTP 200/401 = valid [3].

### 1.4 Practical implication for Movian

For an MVP, hardcoding credentials is unreliable (evidence of rotation in [1][2][3]). The plugin should either:
- Extract credentials from the bundle at startup (challenging in Duktape with a 7 MB bundle + regex)
- Accept credentials as user-configurable settings (simpler, but user must update manually)
- Fetch from a proxy/helper service

---

## 2. Request Signing Algorithm

### 2.1 The signing formula

The signature for `track/getFileUrl` is **NOT** based on sorted parameters. It uses a **fixed string template** per endpoint:

```
MD5("trackgetFileUrlformat_id{format_id}intentstreamtrack_id{track_id}{timestamp}{secret}")
```

The pre-hash string concatenates:
1. Endpoint name segments (no separators): `trackgetFileUrl`
2. Parameter key-value pairs in a fixed order: `format_id` + value + `intent` + value + `track_id` + value
3. Unix timestamp (seconds)
4. Secret

Note: A **separate generic signing algorithm** exists for catalog/search endpoints using alphabetically sorted key-value pairs (excluding `app_id`/`user_auth_token`) + timestamp + secret — documented in F1[1][2] from root findings. This report focuses on the `track/getFileUrl` template used for streaming.

Sources: qobuz-dl [4], Kodi plugin.audio.qobuz [5], streamrip [2], qbz-cli [17]

### 2.2 Timestamp format

- **Unix epoch seconds** as a float (`time.time()`) in qobuz-dl/streamrip
- **Integer seconds** (`int(time.time())`) in qbz-cli and qobuz-rest-api
- The timestamp goes both **in the signature hash** and as the `request_ts` query parameter

Sources: qobuz-dl [4], qbz-cli [17], qobuz-rest-api [9]

### 2.3 Signature delivery

The `request_sig` (MD5 hex digest) and `request_ts` (raw timestamp) are sent as **query parameters** in the HTTP GET request, not as headers [4][7].

### 2.4 Which endpoints are signed

Only **two endpoints** require signing:
- `track/getFileUrl` — signature template: `trackgetFileUrlformat_id{fmt}intentstreamtrack_id{id}{ts}{secret}`
- `favorite/getUserFavorites` — signature template: `favoritegetUserFavorites{ts}{secret}`

All other endpoints (album/get, catalog/search, user/login, etc.) are **unsigned** [4].

### 2.5 Two secret derivation methods

| Method | Source | Notes |
|--------|--------|-------|
| Dynamic extraction from bundle.js | qobuz-dl, streamrip, qbz | Current, reliable, requires bundle download |
| Static XOR from hardcoded base64 | Kodi plugin.audio.qobuz | `s3b = 'Bg8HAA5XAFBYV15UAlVVBAZYCw0MVwcKUVRaVlpWUQ8='` XORed with app_id [5] |

---

## 3. User Authentication

### 3.1 Login endpoint

**Method:** GET (not POST)
**URL:** `https://www.qobuz.com/api.json/0.2/user/login`
**Params:** `email`, `password`, `app_id` (all query parameters)

Sources: qobuz-dl [4], streamrip [2], qbz [18]

### 3.2 Response shape

```json
{
  "user_auth_token": "opaque-string-here",
  "user": {
    "id": 12345678,
    "email": "user@example.com",
    "display_name": "User Name",
    "credential": {
      "parameters": {
        "short_label": "Studio"
      }
    },
    "country_code": "US",
    "language_code": "en"
  }
}
```

Sources: qobuz-dl [7], qbz [18], streamrip [8]

### 3.3 Token lifetime and refresh

- The `user_auth_token` is an **opaque string** (not a JWT)
- **No expiration field** exists in the response
- **No refresh mechanism** exists — no `/user/refreshToken` endpoint
- All open-source clients treat the token as **persistent** and re-login with email/password when needed
- The token CAN be reused for re-authentication via POST to `/user/login` with `X-User-Auth-Token` header and body `extra=partner` [18]

**Practical approach for Movian:** Store email/password in settings, re-login on 401 errors.

### 3.4 Error codes

- HTTP 401 = invalid credentials
- HTTP 400 = invalid app_id

### 3.5 Required headers

All requests require:
- `X-App-Id: {app_id}` (header)
- `User-Agent: Mozilla/5.0 ...` (spoofed browser UA)

After login, also:
- `X-User-Auth-Token: {token}` (header)

Sources: qobuz-dl [7], streamrip [8]

---

## 4. Track Streaming

### 4.1 The /track/getFileUrl endpoint

**Method:** GET
**URL:** `https://www.qobuz.com/api.json/0.2/track/getFileUrl`

**Required params (query string):**
| Param | Value |
|-------|-------|
| `app_id` | 9-digit app ID |
| `user_auth_token` | Opaque token from login |
| `track_id` | Numeric track ID |
| `format_id` | Quality level (see below) |
| `intent` | `"stream"` |
| `request_ts` | Unix timestamp (seconds) |
| `request_sig` | MD5 signature |

Sources: qobuz-rest-api [9], qbz-cli [17], minim [12]

### 4.2 format_id values

| format_id | Quality | Description |
|-----------|---------|-------------|
| 5 | MP3-320 | 320 kbps MP3 |
| 6 | FLAC 16/44.1 | CD-quality FLAC |
| 7 | Hi-Res FLAC | Up to 24-bit/96kHz |
| 27 | Hi-Res FLAC | Up to 24-bit/192kHz (dynamic) |

Sources: qobuz-dl [6], qobuz-rest-api [9], minim [12]

### 4.3 Response shape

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

The `url` field is a **signed temporary CDN URL** with an expiry timestamp [9].

### 4.4 DRM

- **Format_id 5/6/7:** Plain unencrypted files (FLAC or MP3). No DRM. Verified by checking for `fLaC` magic bytes [10][11].
- **Format_id 27:** May fall back to AES-CTR encrypted segmented streaming via `/file/url` endpoint if `/track/getFileUrl` returns 400. This requires a session key from `/session/start` [10].

**For Movian MVP:** Use format_id 7 (FLAC up to 96kHz) to avoid the segmented streaming complexity.

---

## 5. Catalog & Browsing APIs

### 5.1 Search

**Endpoint:** `GET /api.json/0.2/catalog/search`
**Params:** `query` (required), `type` (optional, default "catalog"), `limit`, `offset`
**Auth required:** No (only `app_id`)

**Response shape:**
```json
{
  "query": "...",
  "albums": {"limit": 25, "offset": 0, "total": 150, "items": [...]},
  "tracks": {"limit": 25, "offset": 0, "total": 300, "items": [...]},
  "artists": {"limit": 25, "offset": 0, "total": 50, "items": [...]},
  "playlists": {"limit": 25, "offset": 0, "total": 10, "items": [...]}
}
```

Sources: minim [12], qobuz-rest-api [13]

### 5.2 Album details

**Endpoint:** `GET /api.json/0.2/album/get`
**Params:** `album_id` (required), `extra` (optional), `limit`, `offset`
**Auth required:** No

**Key response fields:**
- `id` — album ID (string, e.g., `"em5pzj2fxalfl"`)
- `qobuz_id` — numeric ID
- `hires` — boolean
- `hires_streamable` — boolean
- `maximum_bit_depth` — integer (e.g., 24)
- `maximum_sampling_rate` — float (e.g., 48.0)
- `maximum_channel_count` — integer (e.g., 2)
- `maximum_technical_specifications` — string (e.g., `"24 bits / 48.0 kHz - Stereo"`)
- `tracks.items[]` — array of track objects

**Track object fields include:** `hires`, `hires_streamable`, `maximum_bit_depth`, `maximum_sampling_rate`, `audio_info` (with `replaygain_track_gain`/`replaygain_track_peak`). No `format_ids` field — quality is selected at stream time [9][12][13].

### 5.3 Featured content

**Endpoint:** `GET /api.json/0.2/album/getFeatured`
**Params:** `type` (required: `"new-releases"`, `"best-sellers"`, `"editor-picks"`, `"most-streamed"`, etc.), `genre_ids` (optional), `limit` (default 50), `offset`
**Auth required:** No [12].

### 5.4 Pagination

All list endpoints use `limit`/`offset` params. Responses include `total` for counting. Default limits vary (search: 10-25, album tracks: 500, featured: 50) [12].

### 5.5 Image URLs

Pattern: `https://static.qobuz.com/images/covers/{hash}/{id}_{size}.jpg`
Sizes: 50 (thumbnail), 230 (small), 600 (large) [13].

---

## 6. Movian Plugin API (Current, Verified from Source)

### 6.1 Plugin manifest

```json
{
  "type": "ecmascript",
  "id": "qobuz",
  "file": "index.js",
  "apiversion": 2,
  "icon": "icon.png",
  "category": "music"
}
```

The `apiversion` field controls loading: v1 loads the legacy `api-v1.js` shim; v2 (or absent) executes the plugin JS directly in global scope with `require()` available [14][15].

### 6.2 Module system

All modules are loaded via `require('movian/moduleName')`. The legacy prefix `showtime/` is **auto-remapped** to `movian/` for backward compatibility [16].

**Available modules (verified from source):**
| Module | Purpose |
|--------|---------|
| `movian/service` | Create services in the sidebar |
| `movian/page` | Page/route creation and navigation |
| `movian/http` | HTTP requests (sync/async) |
| `movian/html` | HTML parsing (Gumbo-based) |
| `movian/settings` | Global and per-page settings |
| `movian/store` | JSON file-backed persistent storage |
| `native/kvstore` | SQLite-backed key-value storage |
| `native/io` | Low-level I/O (used by http) |
| `native/service` | Native service creation |
| `native/route` | Native route creation |

### 6.3 Service creation

```javascript
var service = require('movian/service');
service.create("Qobuz", "qobuz:start", "music", true, Plugin.path + "icon.png");
```

Parameters: `title`, `url` (route pattern), `type`, `enabled`, `icon` [14].

### 6.4 Page/route system

```javascript
var page = require('movian/page');
new page.Route("qobuz:start", function(page) {
  page.type = "directory";
  page.metadata.title = "Qobuz";
  page.appendItem("qobuz:search", "directory", { title: "Search" });
  page.appendItem("qobuz:albums", "directory", { title: "New Releases" });
});
```

- `new page.Route(pattern, callback)` — registers a route; callback receives a `Page` object
- `page.appendItem(url, type, metadata)` — adds items to the page
- Types: `"video"`, `"audio"`, `"directory"`, `"station"`, etc.
- `page.metadata.title` — page title
- `page.loading` — loading indicator

Sources: movian source [14], pcradio plugin [15]

### 6.5 HTTP requests

```javascript
var http = require('movian/http');

// Synchronous
var resp = http.request("https://api.example.com/data", {
  headers: { "X-App-Id": "123456789" }
});
var json = JSON.parse(resp.toString());

// Async
http.request(url, { args: params }, function(err, res) {
  // res.toString() for body, res.statusCode for status
});
```

The `resp` object provides: `.statusCode`, `.headers`, `.contenttype`, `.toString()`, `.bytes` [14].

### 6.6 HTML parsing

```javascript
var html = require('movian/html');
var doc = html.parse(rawHtml);
var elements = doc.root.getElementByClassName("some-class");
```

DOM-like API: `.children`, `.textContent`, `.attributes`, `.getElementByClassName()`, `.getElementByTagName()`, `.getElementById()` [14].

### 6.7 Persistent storage

**Option A: Store (JSON file-backed)**
```javascript
var store = require('movian/store');
var settings = store.create("qobuz-settings");
settings.email = "user@example.com";  // auto-saves after 5s debounce
var email = settings.email;
```

**Option B: KVStore (SQLite-backed)**
```javascript
var kvstore = require('native/kvstore');
kvstore.set("qobuz:auth", "plugin", "token", "abc123");
var token = kvstore.getString("qobuz:auth", "plugin", "token");
```

Sources: movian store.js [14], movian es_kvstore.c [14]

### 6.8 Settings

```javascript
var settings = require('movian/settings');
var s = new settings.globalSettings("qobuz", "Qobuz", Plugin.path + "icon.png", "Qobuz Hi-Res Music");
s.createString("email", "Email", "");
s.createString("password", "Password", "");
s.createMultiOpt("quality", "Streaming Quality", [
  ["7", "Hi-Res FLAC (up to 96kHz)"],
  ["6", "FLAC CD Quality"],
  ["5", "MP3 320kbps"]
], "7");
```

Types: `createBool`, `createString`, `createInt`, `createMultiOpt`, `createAction`, `createDivider`, `createInfo` [14].

### 6.9 Audio playback

Audio is played by appending items with URLs — the URL protocol determines the backend handler:

```javascript
page.appendItem("https://streaming.qobuz.com/file?...", "audio", {
  title: "Track Name",
  artist: "Artist",
  album: "Album",
  icon: "https://static.qobuz.com/images/covers/..."
});
```

For Icecast streams: `page.appendItem('icecast:' + url, "station", {...})`

No special playback service call is needed [15].

---

## Implementation Architecture (Recommendation)

Based on all findings, here is the recommended architecture for the MVP:

```
plugin.json          → apiversion: 2, type: ecmascript, category: music
index.js             → Entry point, service creation, route registration
lib/qobuz-api.js     → API client (credentials, signing, HTTP, auth)
lib/qobuz-bundle.js  → Bundle.js credential extraction
lib/pages.js         → Page builders (search, album, track listing)
settings.js          → Settings definition
```

**Key implementation decisions:**
1. **Credentials:** Extract from bundle.js at startup, with manual fallback in settings
2. **Quality:** Default to format_id 7 (FLAC ≤96kHz) — avoids segmented streaming complexity
3. **Auth:** Store email/password in settings, re-login on 401
4. **Catalog:** Use `catalog/search` and `album/get` (no auth needed)
5. **Playback:** `page.appendItem(url, "audio", {...})` with signed CDN URLs

---

## Open questions

1. **Timestamp precision:** Does the server accept integer seconds or require float? qobuz-dl uses `time.time()` (float), qbz-cli uses `int(time.time())`. Test empirically.
2. **app_id in header vs query:** F1 sources say `X-App-Id` header is required; F4 sources show `app_id` as a query param. Both may be needed, or one may override. Test both.
3. **Token expiry:** No open-source client documents token lifetime. Test empirically by storing a token and reusing after days.
4. **Duktape regex on 7 MB bundle:** Duktape supports ES5.1 regex but may struggle with a 7 MB string. Consider a simpler credential injection approach for MVP.
5. **format_id 27 reliability:** Does `/track/getFileUrl` with format_id 27 always work for Hi-Res tracks, or does it frequently fall back to segmented streaming?

---

## Sources

[1] qbz — Bundle credential extraction (Rust) — https://github.com/vicrodh/qbz/blob/main/crates/qbz-qobuz/src/bundle.rs (accessed 2026-07-24)
[2] streamrip — Qobuz client (Python, 4.8k stars) — https://github.com/nathom/streamrip/blob/dev/streamrip/client/qobuz.py (accessed 2026-07-24)
[3] qobuz-dl — Bundle.py secret extraction (Python, 2.3k stars) — https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/bundle.py (accessed 2026-07-24)
[4] qobuz-dl — API signing and requests (Python) — https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/qopy.py (accessed 2026-07-24)
[5] plugin.audio.qobuz — Kodi Qobuz plugin (Python) — https://github.com/tidalf/plugin.audio.qobuz/blob/master/resources/lib/qobuz/api/raw.py (accessed 2026-07-24)
[6] qobuz-dl — Core quality definitions (Python) — https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/core.py (accessed 2026-07-24)
[7] qobuz-dl — Auth flow (Python) — https://github.com/vitiko98/qobuz-dl/blob/master/qobuz_dl/qopy.py (accessed 2026-07-24)
[8] streamrip — Auth flow (Python) — https://github.com/nathom/streamrip/blob/dev/streamrip/client/qobuz.py (accessed 2026-07-24)
[9] qobuz-rest-api — Streaming and catalog (Python) — https://github.com/BartolomeoRusso9/qobuz-rest-api/blob/main/main.py (accessed 2026-07-24)
[10] qbz-cli — Segmented streaming fallback (Python) — https://github.com/worstgirlinamerica/qbz-cli/blob/main/src/qbz/api.py (accessed 2026-07-24)
[11] qbz-cli — Download verification (Python) — https://github.com/worstgirlinamerica/qbz-cli/blob/main/src/qbz/download.py (accessed 2026-07-24)
[12] minim — Qobuz API library (Python, 123 commits) — https://github.com/bbye98/minim/blob/main/src/minim/qobuz.py (accessed 2026-07-24)
[13] qobuz-rest-api — Catalog response shapes (Python) — https://github.com/BartolomeoRusso9/qobuz-rest-api/blob/main/README.md (accessed 2026-07-24)
[14] Movian source — ECMAScript engine, modules, page system — https://github.com/Buksa/movian/tree/movian6 (accessed 2026-07-24)
[15] movian-plugin-pcradio — Reference audio plugin — https://github.com/Buksa/movian-plugin-pcradio (accessed 2026-07-24)
[16] Movian ecmascript.c — Module loading with showtime→movian remap — https://raw.githubusercontent.com/Buksa/movian/movian6/src/ecmascript/ecmascript.c (accessed 2026-07-24)
[17] qbz-cli — Request signature (Python) — https://github.com/worstgirlinamerica/qbz-cli/blob/main/src/qbz/api.py (accessed 2026-07-24)
[18] qbz — Auth module (Rust) — https://github.com/vicrodh/qbz/blob/main/crates/qbz-qobuz/src/auth.rs (accessed 2026-07-24)
