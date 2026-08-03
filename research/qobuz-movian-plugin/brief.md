# Research Brief: Qobuz Hi-Res Audio Plugin for Movian Media Center

**Date**: 2026-07-24
**Depth**: deep
**Audience**: Developer implementing an MVP plugin immediately after this report

## Question

Build a working MVP audio-streaming plugin for the Movian media center (Duktape/ECMAScript engine, page-based UI) integrating the unofficial Qobuz Hi-Res music API v0.2. Research every technical unknown needed to implement it:

1. How to obtain a working app_id + app_secret for the Qobuz API (extraction from the play.qobuz.com web bundle, or known public values used by open-source clients, and whether they rotate)
2. The exact request-signing algorithm — MD5 of sorted params + app_secret + timestamp — confirm exact parameter serialization format, timestamp placement (query string vs signature only), and timestamp unit
3. User authentication via POST /user/login (required params, response shape, user_auth_token lifetime and refresh mechanism)
4. Track streaming via /track/getFileUrl (format_id values for MP3-320/FLAC/FLAC-HiRes-96/FLAC-HiRes-192, whether user_auth_token goes in query, header, or signature, response URL format, DRM presence)
5. Catalog search (/catalog/search) and album browsing (/album/get) response shapes and pagination via limit/offset
6. Movian's REAL current ECMAScript plugin API for audio playback, page navigation, settings, and persistent storage as actually implemented in the Movian source tree

## Scope Boundaries

**In scope:**
- Qobuz API v0.2 authentication, signing, streaming, catalog endpoints
- Movian plugin API (current, from source — not legacy docs)
- Concrete implementation details: exact params, algorithms, response shapes
- Known risks: credential rotation, region-locking, Hi-Res hardware limits

**Out of scope:**
- Full plugin implementation (this is research only)
- Qobuz official API (only the unofficial web API)
- Movian plugin packaging/distribution

## References to Consult

**Qobuz API clients:**
- QobuzApiSharp (github.com/DJDoubleD/QobuzApiSharp)
- qobuz-api Rust client (github.com/loxoron218/qobuz-api)
- Kodi's plugin.audio.qobuz (github.com/tidalf/plugin.audio.qobuz)
- qobuz-dl Python CLI (github.com/vitiko98/qobuz-dl)

**Movian source:**
- movian6 repo (github.com/Buksa/movian)
- Reference audio plugin: movian-plugin-pcradio (github.com/Buksa/movian-plugin-pcradio)

## Known Risks to Document

- Qobuz app_id/app_secret can go stale when the Qobuz web player updates
- The API is unofficial and region-locked by account country_code
- Hi-Res FLAC (24/192) may not be viable on constrained hardware such as PS3

## Angles

1. **Qobuz API credentials** — How to extract or obtain app_id and app_secret; known public values from open-source clients; rotation/invalidation behavior
2. **Qobuz request signing** — The exact MD5-based signing algorithm; parameter serialization; timestamp format and placement
3. **Qobuz user authentication** — /user/login endpoint details; required params; response shape; token lifetime and refresh
4. **Qobuz streaming** — /track/getFileUrl endpoint; format_id values; auth token placement; response URL format; DRM
5. **Qobuz catalog APIs** — /catalog/search and /album/get response shapes; pagination mechanics
6. **Movian plugin API** — Current ECMAScript API from source tree; audio playback; page navigation; settings; persistent storage
