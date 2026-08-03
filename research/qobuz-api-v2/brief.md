# Research Brief: Qobuz Web API v0.2 Wire Protocol

**Date**: 2026-07-24
**Depth**: deep
**Target runtime**: Movian media center plugin (Duktape 1.8.0, ES5.1)

## Question

Determine the exact, implementation-ready wire protocol of the unofficial Qobuz web API v0.2 (base `https://www.qobuz.com/api.json/0.2/`) for a read-only music streaming client.

## Scope

### In scope
1. Request-signing algorithm for `track/getFileUrl` and `favorite/getUserFavorites` — pre-hash string construction, parameter sorting vs fixed template, which parameters are included, timestamp unit (int vs float seconds), whether `request_ts`/`request_sig` travel as query params or headers
2. Whether `app_id` travels as `X-App-Id` header, `app_id` query param, or both; same for `user_auth_token` as `X-User-Auth-Token` header vs query param
3. `user/login` — HTTP method, parameter set, full JSON response shape, token lifetime/invalidation, refresh endpoint existence
4. `track/getFileUrl` — parameter set and full JSON response shape for format_id 5, 6, 7, 27; plain vs encrypted vs segmented-streaming distinction; conditions under which format_id 27 fails
5. `catalog/search`, `album/get`, `album/getFeatured` — parameter sets, pagination semantics, full JSON response shapes, guaranteed vs optional fields
6. How `app_id` and `app_secret` are obtained from the play.qobuz.com bundle — regex patterns, seed/info/extras concatenation, base64 derivation, rotation frequency, whether any stable public pair still works

### Out of scope
- Movian plugin API (already settled)
- Authentication flow beyond login/token mechanics
- Audio decoding or playback

## Assumptions
- Prior research pass is unreliable and must be validated from scratch
- Prefer reading actual client source code (streamrip, qobuz-dl, qbz, Kodi plugin.audio.qobuz, minim) over documentation
- Every finding must be concrete enough to translate into ES5.1 code

## Angles

### A1: Request signing algorithm
Research the exact signing algorithm used by Qobuz clients — the pre-hash string template, parameter inclusion, timestamp format, and transport mechanism (query params vs headers). Focus on streamrip, qobuz-dl, and minim source code.

### B1: Authentication transport (app_id and token delivery)
Determine definitively whether app_id and user_auth_token travel as headers, query parameters, or both. Resolve disagreement between sources by reading actual HTTP request construction in working clients.

### C1: User login endpoint
Document the exact HTTP method, parameters, and full JSON response of `user/login`. Determine token lifetime, invalidation behavior, and refresh mechanism.

### D1: Track getFileUrl endpoint and format IDs
Document the exact parameter set and full JSON response shape for format_id 5, 6, 7, and 27. Understand what distinguishes direct-file from encrypted/streaming responses and when format_id 27 fails.

### E1: Catalog search, album get, album getFeatured
Document parameter sets, pagination, and full JSON response shapes for catalog/search, album/get, and album/getFeatured.

### F1: app_id and app_secret extraction from play.qobuz.com
Research how app_id and app_secret are currently obtained from the JavaScript bundle — regex patterns, derivation steps, rotation frequency, and whether any stable public pair still works.

### G1: Cross-client comparison and conflict resolution
Compare findings across multiple clients (streamrip, qobuz-dl, qbz, Kodi plugin, minim) to identify which implementation is most likely current and resolve disagreements.
