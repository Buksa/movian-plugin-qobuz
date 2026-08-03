/**
 * Global HTTP header injector for Qobuz hosts.
 *
 * Modelled on the HDRezka plugin's utils/httpInspector.js. A request inspector
 * registered with io.httpInspectorCreate() runs inside Movian's fileaccess
 * layer, so it decorates EVERY request to a matching host — including the
 * media URLs opened by the player, which never pass through this plugin's
 * http.request() calls and therefore cannot carry per-request headers.
 *
 * Two further behaviours matter here:
 *
 *  - A matching inspector sets hf_ext_auth (src/fileaccess/fa_http.c:1030).
 *    authenticate() then takes the "handled by an external inspector" branch
 *    (fa_http.c:1502) and retries instead of failing the request outright with
 *    "Authentication without realm", which is what a bare 401 from Qobuz
 *    produces otherwise.
 *  - Inspectors are skipped entirely when a request sets FA_DISABLE_AUTH
 *    (fa_http.c:3115), i.e. `noAuth: true`. Callers must NOT set that flag.
 */

var io = require('native/io');

// Chrome on Linux, matching what the Qobuz web player itself sends.
var USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/150.0.7871.47 Safari/537.36';

var ORIGIN = 'https://play.qobuz.com';
var REFERER = 'https://play.qobuz.com/';
var ACCEPT_LANGUAGE = 'en-US,en;q=0.9';

var SEC_CH_UA = '"Not;A=Brand";v="8", "Chromium";v="150"';

// These must be mutually exclusive. Movian walks the inspector list and stops
// at the first match (src/fileaccess/fa_http.c:1029), and the list is
// head-inserted, so a broad pattern registered later would shadow the API one
// and strip its credentials. Keep the CDN pattern off qobuz.com/api.
var API_PATTERN = 'https?://(www\\.)?qobuz\\.com(:[0-9]+)?/';
var CDN_PATTERN = 'https?://([A-Za-z0-9-]+\\.)*(akamaized\\.net|static\\.qobuz\\.com)(:[0-9]+)?/';

var installed = false;
var handles = [];

/**
 * Headers every Qobuz request carries, mirroring the web player.
 */
function applyBrowserHeaders(req) {
  req.setHeader('User-Agent', USER_AGENT);
  req.setHeader('Accept-Language', ACCEPT_LANGUAGE);
  req.setHeader('Referer', REFERER);
  req.setHeader('sec-ch-ua', SEC_CH_UA);
  req.setHeader('sec-ch-ua-mobile', '?0');
  req.setHeader('sec-ch-ua-platform', '"Linux"');
}

/**
 * Install the inspectors.
 *
 * @param config  the live plugin config; read on every request so a token
 *                entered later takes effect without re-installing.
 */
exports.install = function(config) {
  if(installed)
    return;
  installed = true;

  // Streaming CDN: browser headers only — no credentials, the URL is signed.
  handles.push(io.httpInspectorCreate(CDN_PATTERN, function(req) {
    applyBrowserHeaders(req);
    req.setHeader('Accept', '*/*');
    req.proceed();
  }, false));
  // API host: browser headers plus the Qobuz credentials.
  handles.push(io.httpInspectorCreate(API_PATTERN, function(req) {
    // Break the core's 401 retry loop.
    //
    // Once an inspector claims a request, Movian sets hf_ext_auth and
    // authenticate() answers "retry" unconditionally (fa_http.c:1501-1506).
    // Nothing counts those retries — redircount only guards redirects — so a
    // persistent 401 (expired or missing token) would re-issue the same request
    // forever. `authFailed` is set from hf_auth_failed, so seeing it means we
    // are already on a retry: fail the request instead of feeding the loop.
    if(req.authFailed) {
      req.fail('Qobuz rejected the credentials (401) — the token is missing or expired');
      return;
    }

    applyBrowserHeaders(req);
    req.setHeader('Origin', ORIGIN);
    req.setHeader('Accept', 'application/json, text/plain, */*');

    if(config.appId)
      req.setHeader('X-App-Id', config.appId);
    if(config.token)
      req.setHeader('X-User-Auth-Token', config.token);

    req.proceed();
  }, false));

};

exports.userAgent = USER_AGENT;
