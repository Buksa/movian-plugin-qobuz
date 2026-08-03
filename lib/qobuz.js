/**
 * Qobuz web API v0.2 client.
 *
 * Protocol facts used here are documented in research/qobuz-api-v2/REPORT.md.
 * Movian API facts are verified in research/qobuz-movian-plugin/VERIFICATION.md.
 *
 * ES5.1 only (Duktape 1.8.0): no let/const, no arrow functions, no template
 * literals.
 */

var http = require('movian/http');
var crypto = require('native/crypto');

var API = 'https://www.qobuz.com/api.json/0.2/';

// Toggled from the entry script for HTTP tracing during development.
exports.debug = false;

// Constant used by the web player's OAuth code exchange; same value the qobine
// client hardcodes (qobuz-client/src/client.rs:1200).
exports.OAUTH_PRIVATE_KEY = '6lz8C03UDIC7';

// The signing key derived from the player bundle for the current release. Kept
// as a fallback so a fresh install works before the Fetch button is used;
// qobine hardcodes the same value (qobuz-client/src/client.rs:41).
exports.KNOWN_APP_SECRET = 'abb21364945c0583309667d13ca3d93a';
exports.KNOWN_APP_ID = '798273057';

// -------------------------------------------------------------------------
// Hashing
// -------------------------------------------------------------------------

/**
 * MD5 as lowercase hex.
 *
 * hashFinalize returns a raw buffer, not a string, so it must be hex-encoded
 * explicitly. This mirrors res/ecmascript/legacy/api-v1.js:3-9.
 */
function md5hex(str) {
  var h = crypto.hashCreate('md5');
  crypto.hashUpdate(h, str);
  return Duktape.enc('hex', crypto.hashFinalize(h));
}

exports.md5hex = md5hex;

// -------------------------------------------------------------------------
// Client
// -------------------------------------------------------------------------

/**
 * @param config  object with appId, appSecret, token, formatId. Read on every
 *                call, so the caller may mutate it from settings callbacks.
 */
function Client(config) {
  this.config = config;
}

exports.Client = Client;

Client.prototype.isConfigured = function() {
  return !!(this.config.appId && this.config.appSecret);
};

Client.prototype.isLoggedIn = function() {
  return this.isConfigured() && !!this.config.token;
};

/**
 * Perform a GET against the API and return the parsed JSON body.
 *
 * app_id travels as the X-App-Id header and user_auth_token as the
 * X-User-Auth-Token header; header-only transport is sufficient and is what
 * the most recent maintained clients use.
 */
Client.prototype.get = function(path, params) {
  if(!this.config.appId)
    throw new Error('App ID is not set — open the Qobuz plugin settings');

  // Headers (including X-App-Id and X-User-Auth-Token) are attached by the
  // global inspector in lib/inspector.js, so they also cover the media URLs the
  // player opens directly. Do NOT pass `noAuth` here: that flag makes Movian
  // skip inspectors entirely (src/fileaccess/fa_http.c:3115).
  //
  // `noFail` (FA_CONTENT_ON_ERROR) makes most error bodies readable instead of
  // raising. It does NOT cover 401: fa_http.c:3193 handles `case 401` ahead of
  // the `default` branch that honours the flag, and routes it into
  // authenticate(). Without an inspector that path dead-ends as
  // "Authentication without realm"; the translation below stays as a safety
  // net for hosts the inspector does not match.
  var res;
  try {
    res = http.request(API + path, {
      args: params || {},
      noFail: true,
      compression: true,
      debug: exports.debug
    });
  } catch(e) {
    if(String(e.message || e).indexOf('Authentication without realm') !== -1)
      throw new Error('Qobuz refused the request (401) — sign in again, or the App ID may no longer be accepted');
    throw e;
  }

  var code = res.statuscode;

  if(exports.debug)
    console.log('qobuz: ' + path + ' -> statuscode=' + code);

  if(code < 200 || code > 299) {
    // Qobuz puts a specific reason in the body; surfacing it verbatim is what
    // lets callers tell "wrong signature" apart from "track unavailable".
    var detail = '';
    try {
      var body = JSON.parse(res.toString());
      if(body && body.message)
        detail = ' — ' + body.message;
    } catch(e) {
      // Non-JSON error body; the status code alone has to do.
    }

    if(code === 401)
      throw new Error('Qobuz rejected the credentials (401)' +
                      (detail || ' — the User Auth Token is missing or expired'));
    if(code === 429)
      throw new Error('Qobuz rate limit reached (429) — try again shortly');

    throw new Error('Qobuz request failed with HTTP ' + code + detail);
  }

  try {
    return JSON.parse(res.toString());
  } catch(e) {
    throw new Error('Qobuz returned a malformed response for ' + path);
  }
};

/**
 * Signed GET. Only track/getFileUrl and favorite/getUserFavorites are signed.
 *
 * The pre-hash string is a fixed per-endpoint template: the endpoint name with
 * its slash removed, followed by each signed parameter as key+value in
 * alphabetical key order, then the timestamp, then the secret.
 */
Client.prototype.getSigned = function(path, signedParams, extraParams) {
  // Deriving the secret from the player bundle yields several timezone-keyed
  // candidates and only one is the live signing key. Rather than requiring an
  // authenticated probe up front, rotate through the candidates on a signature
  // rejection and pin the one that works.
  var candidates = this.config.appSecretCandidates;
  var tries = (candidates && candidates.length) ? candidates.length : 1;

  for(var attempt = 0; attempt < tries; attempt++) {
    try {
      return this.signedAttempt(path, signedParams, extraParams);
    } catch(e) {
      var isSignature = /signature/i.test(String(e.message || e));
      if(!isSignature || !candidates || attempt === tries - 1)
        throw e;

      // Wrong key: pin the next candidate and try again.
      this.config.appSecret = candidates[(candidates.indexOf(this.config.appSecret) + 1) %
                                         candidates.length];
    }
  }
};

Client.prototype.signedAttempt = function(path, signedParams, extraParams) {
  if(!this.config.appSecret)
    throw new Error('App Secret is not set — open the Qobuz plugin settings');

  var ts = Math.floor(Date.now() / 1000);

  var keys = [];
  for(var k in signedParams)
    keys.push(k);
  keys.sort();

  var prehash = path.replace('/', '');
  for(var i = 0; i < keys.length; i++)
    prehash += keys[i] + signedParams[keys[i]];
  prehash += ts + this.config.appSecret;

  var params = {};
  for(var s in signedParams)
    params[s] = signedParams[s];
  for(var e in (extraParams || {}))
    params[e] = extraParams[e];

  params.request_ts = ts;
  params.request_sig = md5hex(prehash);

  return this.get(path, params);
};

// -------------------------------------------------------------------------
// Endpoints
// -------------------------------------------------------------------------

/**
 * Log in with email + password. The API expects the MD5 of the password, never
 * the plaintext. Returns the user_auth_token and stores it on the config.
 */
Client.prototype.login = function(email, password) {
  // Clear any stale token so it is not sent with the login request itself.
  this.config.token = null;

  var res = this.get('user/login', {
    email: email,
    password: md5hex(password),
    app_id: this.config.appId
  });

  if(!res.user_auth_token)
    throw new Error('Qobuz login returned no token');

  // Streaming requires a paid plan; free accounts carry no credential
  // parameters and would fail later at getFileUrl with a confusing error.
  if(!res.user || !res.user.credential || !res.user.credential.parameters)
    throw new Error('This Qobuz account has no active streaming subscription');

  this.config.token = res.user_auth_token;

  return {
    token: res.user_auth_token,
    displayName: res.user.display_name || res.user.email || '',
    tier: res.user.credential.parameters.short_label || '',
    countryCode: res.user.country_code || ''
  };
};

/**
 * Exchange an OAuth authorization code for a user_auth_token.
 *
 * Qobuz moved sign-in to a browser OAuth flow, so email/password cannot be
 * exchanged for a token directly. The user signs in at
 *   https://www.qobuz.com/signin/oauth?ext_app_id=<appId>&redirect_url=<url>
 * and the browser is redirected to `<url>?code_autorisation=<code>`; that code
 * is what this exchanges.
 *
 * Params match the qobine client (qobuz-client/src/client.rs:1216).
 */
Client.prototype.exchangeCode = function(code) {
  var res = this.get('oauth/callback', {
    code: code,
    private_key: exports.OAUTH_PRIVATE_KEY
  });

  var token = res.token || res.user_auth_token;
  if(!token)
    throw new Error('Qobuz returned no token for that authorization code');

  this.config.token = token;

  return {
    token: token,
    userId: res.user_id || null
  };
};

Client.prototype.search = function(query, type, limit, offset) {
  return this.get('catalog/search', {
    query: query,
    type: type || 'albums',
    limit: limit || 50,
    offset: offset || 0
  });
};

Client.prototype.album = function(albumId) {
  return this.get('album/get', { album_id: albumId, extra: 'track_ids' });
};

Client.prototype.featured = function(type, limit, offset) {
  return this.get('album/getFeatured', {
    type: type,
    limit: limit || 50,
    offset: offset || 0
  });
};

/**
 * Resolve a playable, time-limited CDN URL for one track.
 *
 * format_id 5/6/7 return plain unencrypted files. 27 can fail with HTTP 400 and
 * fall back to CMAF segmented streaming, which this MVP does not implement.
 */
Client.prototype.fileUrl = function(trackId, formatId) {
  var res = this.getSigned('track/getFileUrl', {
    format_id: formatId,
    intent: 'stream',
    track_id: trackId
  });

  if(!res.url)
    throw new Error('Qobuz returned no stream URL — the track may be unavailable in your region');

  return res;
};

// -------------------------------------------------------------------------
// Metadata helpers
// -------------------------------------------------------------------------

/**
 * Cover art URL. Qobuz exposes sizes 50, 230 and 600 on the image object;
 * fall back through them since not every payload carries all three.
 */
exports.coverUrl = function(image) {
  if(!image)
    return null;
  return image.large || image.small || image.thumbnail || null;
};

exports.artistName = function(obj) {
  if(!obj)
    return '';
  if(obj.artist && obj.artist.name)
    return obj.artist.name;
  if(obj.performer && obj.performer.name)
    return obj.performer.name;
  if(obj.composer && obj.composer.name)
    return obj.composer.name;
  return '';
};

/**
 * "24 bits / 96.0 kHz" style label, when the payload carries quality metadata.
 */
exports.qualityLabel = function(obj) {
  if(!obj || !obj.maximum_bit_depth || !obj.maximum_sampling_rate)
    return null;
  return obj.maximum_bit_depth + ' bit / ' + obj.maximum_sampling_rate + ' kHz';
};
