# Verification pass — REPORT.md §6 (Movian Plugin API)

> Checked 2026-07-24 against the real Movian source tree at
> `/home/uzver/orca/workspaces/movian_ag/zCode-smb2-client-parity` (branch `movian6`).
> Scope: **only §6**. Sections 1–5 (Qobuz API) cite external repositories that were
> not re-fetched here and remain **unverified**.

## Why this pass exists

The run produced `REPORT.md` and `findings/F1..F6.md`, but **no `plan.json`, no
`reflect.json`, and no `REVIEW.md`** — the artifacts the `deep-research` workflow
script writes at its Plan, Reflect, and cold-Review phases. `brief.md` also carries
an `## Angles` section that the workflow's own brief prompt explicitly forbids
("Do nothing else. Do not plan angles yet.").

Conclusion: this was a **prompt-level imitation** of deep-research, not the
checkpointed workflow — so the enforced citation spot-check never ran. That is
consistent with the defects found below.

---

## CONFIRMED correct

| Report claim | Verified at |
|---|---|
| `service.create(title, url, type, enabled, icon)` | `res/ecmascript/modules/movian/service.js:27` |
| `settings.globalSettings(id, title, icon, desc)` | `res/ecmascript/modules/movian/settings.js:266` |
| `store.create(name)` | `res/ecmascript/modules/movian/store.js:56` |
| `new page.Route(re, callback)` | `res/ecmascript/modules/movian/page.js:384` |
| `page.appendItem(url, type, metadata)` | `res/ecmascript/modules/movian/page.js:263` |
| `http.request(url, ctrl, callback)` | `res/ecmascript/modules/movian/http.js:75` |
| `page.asyncPaginator` exists | `res/ecmascript/modules/movian/page.js:208` |
| `showtime/` auto-remaps to `movian/` | `src/ecmascript/ecmascript.c:436` |
| Module list (`page`, `http`, `store`, `settings`, `service`, `html`, …) | `res/ecmascript/modules/movian/` |

---

## WRONG — must not be copied into code

### 1. `apiversion` absent does NOT mean v2

Report §6.1 says *"v2 (or absent) executes the plugin JS directly"*. False.

```c
int version = htsmsg_get_u32_or_default(ctrl, "apiversion", 1);
```
— `src/plugins.c:687` and `src/plugins.c:711`

**Absent defaults to 1**, and version 1 loads the legacy shim
(`dataroot://res/ecmascript/legacy/api-v1.js`) and invokes the plugin as a method
(`duk_pcall_method`) — a completely different execution shape
(`src/ecmascript/ecmascript.c:913-940`).

→ `plugin.json` **must state `"apiversion": 2` explicitly**.

Note the seed draft at `~/dev/qobuz/plugin.json` declares `"apiversion": 1`, i.e. the
legacy shim — inconsistent with the `require('movian/...')` style the report recommends.

### 2. `createMultiOpt` default value is not the 4th argument

Report §6.8 example passes `"7"` as the 4th argument. The real signature is:

```js
sp.createMultiOpt = function(id, title, options, callback, persistent)
```
— `res/ecmascript/modules/movian/settings.js:209`

The **default is the third element of an option tuple** (`o[2]`), read at
`settings.js:223-224`:

```js
var opt_default = o[2];
if(initial == null && opt_default) initial = opt_id;
```

Correct form:

```js
s.createMultiOpt("quality", "Streaming Quality", [
  ["7", "Hi-Res FLAC (up to 96kHz)", true],   // <- default marked here
  ["6", "FLAC CD Quality"],
  ["5", "MP3 320kbps"]
], function(v) { store.format_id = v; });     // <- 4th arg is the callback
```

Passing a string where the callback belongs silently falls through to
`options[0][0]` (`settings.js:235-236`).

---

## MISSED — critical gap the report never addresses

**How to compute MD5 inside Movian.** Every signed Qobuz request depends on it
(§2 of the report), yet §6 never says how. The seed draft guessed
`require('native/hash').md5()` — **that module does not exist**.

The real API is `native/crypto` (`src/ecmascript/es_crypto.c:155-162`):

```c
{ "hashCreate",   es_hashCreate,   1 },
{ "hashUpdate",   es_hashUpdate,   2 },
{ "hashFinalize", es_hashFinalize, 1 },
```

`hashFinalize` returns a **raw buffer**, not a hex string
(`es_crypto.c:132-146` — `duk_push_buffer`). Hex encoding is done with
`Duktape.enc('hex', …)` (Duktape 1.8.0 — `ext/duktape/duktape.h:231,239`).

The repo already contains a working recipe, verbatim at
`res/ecmascript/legacy/api-v1.js:3-9`:

```js
var cryptodigest = function(algo, str) {
  var crypto = require('native/crypto');
  var hash = crypto.hashCreate(algo);
  crypto.hashUpdate(hash, str);
  var digest = crypto.hashFinalize(hash);
  return Duktape.enc('hex', digest);
}
// md5 hex:  cryptodigest('md5', str)
```

Use this directly — do not reimplement MD5 in JS.

### Also missed

`exports.Searcher(title, icon, callback)` (`page.js:413`) is the built-in
search-integration hook; the report models search as a hand-rolled route only.

---

## Net effect on §1–§5

Unverified. They rest on external repos (qobuz-dl, streamrip, qbz, Kodi plugin)
that were not re-fetched in this pass. Given that the one section which *could* be
checked contained two wrong claims and one critical omission, treat the Qobuz API
details as **plausible but unconfirmed** — in particular the open questions the
report itself flags (timestamp precision, `app_id` header vs query) should be
settled empirically against the live API before shipping.
