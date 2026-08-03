# Independent Review of Qobuz Research Reports

**Reviewer**: Independent, no prior context
**Date**: 2026-07-25
**Scope**: Both REPORT.md files (research/qobuz-movian-plugin/ and research/qobuz-api-v2/) and all findings files (findings/, research/*/findings/)

---

## (a) Claims Lacking Citations That Need One

### research/qobuz-movian-plugin/REPORT.md

1. **Line 17**: "Movian uses a Duktape (ES5.1) ECMAScript engine with a page-based UI." — No citation. Should cite [14] or [16] (Movian source).

2. **Line 18**: "region-locking by account `country_code`" listed as a key risk — No citation. No findings file documents region-locking behavior for Qobuz accounts.

3. **Line 18**: "Hi-Res FLAC (24/192) may not be viable on constrained hardware (PS3)" — No citation. The PS3 hardware constraint is asserted without source. F4[10] mentions geo-restriction but not hardware capability limits.

4. **Line 58-61**: "For an MVP, hardcoding credentials is unreliable" — No citation. Reasonable inference from Section 1.3 evidence, but should cite [1][2][3] for the rotation evidence that supports this conclusion.

5. **Lines 346-348**: Individual API properties (`page.metadata.title`, `page.loading`, `page.asyncPaginator`) listed without per-item citations. Acceptable for a documentation section cited generally via [14][15], but `page.asyncPaginator` is not demonstrated in any findings file or reference plugin — only `page.appendItem` and `page.Route` are concretely shown in F6[11].

### research/qobuz-api-v2/REPORT.md

6. **Line 31**: "Movian uses a Duktape 1.8.0 (ES5.1) ECMAScript engine" — No citation. References `[brief.md]` which is not available in the repository.

7. **Line 112**: "Free accounts are rejected: if `user.credential.parameters` is null/falsy, clients raise an error" — Cited only to F3[7] (qobuz-dl). Single-source claim presented without qualification.

8. **Line 134**: "user_auth_token (as query param per qobuz-rest-api; or as header per other clients)" — The parenthetical acknowledges disagreement but F8.md (root findings) already resolved this conflict. The report should cite F8 instead of leaving it ambiguous.

### findings/ (root)

9. **F5.md finding [8]**: "Every request requires `app_id` as a GET parameter" — No citation needed (it's a finding), but this claim contradicts F6[10] ("header-only") and is directly contradicted by F8[2] which proves minim sends header-only. This finding is stale and superseded by F8.

10. **F6.md finding [10]**: "The app_id travels as the `X-App-Id` HTTP header, not a query parameter" — This absolute statement ("not a query parameter") contradicts F1[10] which says both are required, and F5[8] which says GET param is required. The truth (per F8) is that both work but header-only is sufficient. The finding overstates the case.

---

## (b) Spot-Check of 5 Random Citations

### 1. Citation [1] — qobuz-movian-plugin/REPORT.md
**Claim**: Bundle credential extraction from qbz Rust source
**URL**: https://github.com/vicrodh/qbz/blob/main/crates/qbz-qobuz/src/bundle.rs
**Verdict**: URL exists in findings/F1.md [1] from research/qobuz-movian-plugin. The quote and description match. **PASS**

### 2. Citation [5] — qobuz-movian-plugin/REPORT.md
**Claim**: Kodi plugin.audio.qobuz with XOR secret derivation
**URL**: https://github.com/tidalf/plugin.audio.qobuz/blob/master/resources/lib/qobuz/api/raw.py
**Verdict**: URL exists in findings/F2.md [8] from research/qobuz-movian-plugin with matching quote about `s3b = 'Bg8HAA5XAFBYV15UAlVVBAZYCw0MVwcKUVRaVlpWUQ8='`. However, F7.md [7] from research/qobuz-movian-plugin states "Kodi plugin.audio.qobuz does not appear on GitHub — zero search results." This is a contradiction within the same research pass — the URL works when accessed directly but the GitHub search didn't find it. The citation is valid but the search failure in F7 should note this. **PASS with note**

### 3. Citation [7] — qobuz-api-v2/REPORT.md
**Claim**: spotify2qobuz hardcodes app_id "798273057"
**URL**: https://github.com/lievencardoen/spotify2qobuz/blob/main/src/qobuz_client.py
**Verdict**: URL exists in findings/F2.md [7] from research/qobuz-api-v2 with quote confirming `"X-App-Id": "798273057"`. **PASS**

### 4. Citation [12] — qobuz-movian-plugin/REPORT.md
**Claim**: minim Qobuz API library
**URL**: https://github.com/bbye98/minim/blob/main/src/minim/qobuz.py
**Verdict**: URL referenced in findings/F5.md [1], [2], [5], [8], [9], [10], [11], [12], [14] from research/qobuz-movian-plugin, and in F6.md [7] (root findings). Multiple corroborating references. **PASS**

### 5. Citation [14] — qobuz-api-v2/REPORT.md
**Claim**: minim catalog endpoints
**URL**: https://github.com/bbye98/minim/blob/main/src/minim/qobuz.py
**Used as**: [14:9], [14:3], [14:4], [14:5], [14:6], [14:11], [14:12], [14:13], [14:14]
**Verdict**: The sub-reference notation [14:n] is non-standard — it mixes source citations with finding-file notation. Source [14] is a single URL (minim qobuz.py), but the sub-references [14:3] through [14:14] appear to reference specific line ranges or code sections. These are plausible but not verifiable against the findings files which don't use this notation. The notation is confusing but the underlying claims about minim are well-supported by research/qobuz-movian-plugin/findings/F5.md. **PASS with notation concern**

---

## (c) Conclusions Stronger Than the Evidence

### research/qobuz-movian-plugin/REPORT.md

1. **"No hardcoded credentials exist"** (executive summary bullet 1) — Overstated. The evidence shows all *major maintained* open-source clients extract dynamically. This doesn't prove no hardcoded credentials exist anywhere. Should be: "No maintained clients use hardcoded credentials; all extract them dynamically."

2. **"Request signing is NOT sorted-parameter-based"** (executive summary bullet 2) — The claim is qualified by "for `/track/getFileUrl`" later in the body, but the executive summary states it absolutely. F1[1] and F1[2] from root findings document that a generic sorted-parameter algorithm DOES exist for catalog/search endpoints. The executive summary conflates the track-specific template with the entire signing system.

3. **"Login is GET, not POST"** (executive summary bullet 3) — Well-supported (4+ independent clients). Appropriate confidence. **No issue.**

4. **"Streaming returns plain unencrypted files for format_id 5/6/7"** (executive summary bullet 4) — Well-supported by F4[5], F10[3]. **No issue.**

5. **"Catalog browsing requires no auth — only app_id"** (executive summary bullet 5) — Supported by minim documentation (F5[9]) and qobuz-rest-api. **No issue.**

### research/qobuz-api-v2/REPORT.md

6. **"Definitive transport protocol for Movian plugin"** (executive summary point 3) — The word "definitive" is strong but backed by 4 independent client analyses. However, the qobuz-api-v2 workspace only produced one new finding (F2.md); the rest relies on the sibling research pass. The confidence is appropriate given cross-validation, but the word "definitive" overstates what a single-pass research effort can establish.

7. **"Request signing algorithm uses a fixed template (NOT sorted parameters)"** (executive summary point 5) — Explicitly flagged as `[**single source** from prior research pass — not validated in this workspace's findings]`. The hedging is appropriate. **No issue.**

8. **Executive summary point 9**: "format_id 27 may fall back to AES-CTR encrypted segmented streaming via `/session/start` + `/file/url`" — Well-supported by F4[7] and F10[1]. **No issue.**

### findings/ (root)

9. **F1 finding [9]**: "Login endpoint uses a simpler signing: POST to /user/login" — **INCORRECT**. The heading says POST but the code quote `self.session.request(method, url, **kwargs)` is method-agnostic. F3 findings from research/qobuz-movian-plugin conclusively establish GET across 4 independent clients. This finding contains an error in its heading.

10. **F5 finding [8]**: "Every request requires `app_id` as a GET parameter" — **Overstated**. The qobuz-rest-api source this comes from does send app_id as query param, but this is the source's implementation choice, not an API requirement. F8 proves header-only works (minim).

11. **F6 finding [10]**: "The app_id travels as the `X-App-Id` HTTP header, **not** a query parameter" — **Overstated**. The negation ("not a query parameter") is contradicted by F1[10] and F8[3] which show streamrip sends both. The truth is header-only is sufficient, but query param also works.

---

## (d) Executive Summary Consistency with Body

### research/qobuz-movian-plugin/REPORT.md — **CONSISTENT**

All 6 executive summary bullets map directly to sections 1-6. Each claim in the summary has a corresponding body section with supporting evidence. The only minor issue is the "NOT sorted-parameter-based" absolute claim in the summary, which the body later qualifies to the track-specific endpoint.

### research/qobuz-api-v2/REPORT.md — **MOSTLY CONSISTENT**

10 executive summary points map to body sections. One minor inconsistency:
- **Executive summary point 4**: States "app_id value 798273057 is the current web player app_id" — this specific value does not appear in the body text, only in citation [7]. The body discusses credential extraction conceptually but doesn't repeat the concrete value.

All other points are consistent. The report appropriately flags single-source claims with `[**single source**]` markers.

---

## Internal Contradictions Across Findings Files

The root `findings/` directory contains contradictory claims that are resolved by F8.md but not cross-referenced:

| Finding | Claim | Contradicted by |
|---------|-------|-----------------|
| F1[9] | Login uses POST | F3[1], F3[3], F3[4] (all say GET) |
| F5[8] | app_id required as GET param | F6[10] (header only), F8[2] (header sufficient) |
| F6[10] | app_id header only, not query | F1[10] (both required), F5[8] (GET param required) |

F8.md explicitly resolves the app_id transport conflict but doesn't correct the other findings. The REPORT.md files correctly synthesize the resolved state.

---

## Summary of Findings

| Category | Count | Severity |
|----------|-------|----------|
| Claims missing citations | 10 | Low-Medium |
| Citation verification failures | 0 | — |
| Conclusions stronger than evidence | 6 | Low-Medium |
| Executive summary inconsistencies | 2 | Low |
| Internal contradictions in findings | 3 pairs | Low (resolved by F8) |
| Errors in findings files | 2 (F1[9] POST claim, F5[8] absolute) | Medium |

**Overall assessment**: The reports are well-researched with strong cross-validation across multiple independent sources. The executive summaries are largely accurate. The main weaknesses are: (1) a few uncited claims in introductory/risk text, (2) the generic signing algorithm mentioned in F1[1]-[2] is not reflected in either report's executive summary, which only mentions the track-specific template, and (3) two findings files contain stale/incorrect claims that were superseded by F8 but not corrected.
