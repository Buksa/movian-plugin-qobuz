/**
 * Extract app_id and app_secret from the live Qobuz web-player bundle.
 *
 * This mirrors what the maintained desktop clients do. The bundle is ~9 MB, so
 * this is deliberately a user-triggered action rather than something that runs
 * at plugin load, and it will be heavy on memory-constrained targets.
 *
 * ES5.1 only (Duktape 1.8.0).
 */

var http = require('movian/http');

var PLAYER_LOGIN = 'https://play.qobuz.com/login';
var PLAYER_ROOT = 'https://play.qobuz.com';

// A track known to exist, used only to tell a good secret from a bad one.
var PROBE_TRACK_ID = '5966783';

function fetchText(url) {
  var res = http.request(url, { noFail: true, compression: true });
  if(res.statuscode < 200 || res.statuscode > 299)
    throw new Error('Fetching ' + url + ' failed with HTTP ' + res.statuscode);
  return res.toString();
}

/**
 * Locate the versioned bundle URL from the player's login page.
 */
function bundleUrl() {
  var html = fetchText(PLAYER_LOGIN);
  var m = /\/resources\/[^"']*?bundle\.js/.exec(html);
  if(!m)
    throw new Error('Could not find bundle.js on the Qobuz player page');
  return PLAYER_ROOT + m[0];
}

/**
 * The app_id lives in the bundle's `production` environment config.
 */
function extractAppId(bundle) {
  var m = /production:\{api:\{appId:"(\d+)"/.exec(bundle);
  if(!m)
    throw new Error('Could not find appId in the Qobuz bundle');
  return m[1];
}

/**
 * Rebuild the timezone-keyed secret candidates.
 *
 * Each candidate is `seed + info + extras` with the trailing 44 characters
 * dropped, base64-decoded. Only one of them is the live signing key, so they
 * are returned as a list for the caller to validate.
 *
 * Note: the plainly visible `appSecret:"…"` in the bundle's env config is NOT
 * the signing key — it is rejected with "Invalid Request Signature".
 */
function extractSecrets(bundle) {
  var seeds = {};
  var re = /[a-z]\.initialSeed\("([\w=]+)",window\.utimezone\.([a-z]+)\)/g;
  var m;
  while((m = re.exec(bundle)) !== null)
    seeds[m[2].toLowerCase()] = m[1];

  var infos = {};
  var re2 = /name:"\w+\/([A-Za-z]+)",info:"([\w=]+)",extras:"([\w=]+)"/g;
  while((m = re2.exec(bundle)) !== null)
    infos[m[1].toLowerCase()] = { info: m[2], extras: m[3] };

  var out = [];
  for(var tz in seeds) {
    if(!infos.hasOwnProperty(tz))
      continue;

    var joined = seeds[tz] + infos[tz].info + infos[tz].extras;
    if(joined.length <= 44)
      continue;

    try {
      var secret = String(Duktape.dec('base64', joined.substring(0, joined.length - 44)));
      if(/^[a-f0-9]{32}$/.test(secret))
        out.push(secret);
    } catch(e) {
      // A malformed candidate is expected for some timezones; skip it.
    }
  }

  if(out.length === 0)
    throw new Error('Could not derive any app secret from the Qobuz bundle');

  return out;
}

/**
 * Download the bundle and pull both credentials out of it.
 *
 * @return { appId: String, secrets: [String] }
 */
exports.extract = function() {
  var bundle = fetchText(bundleUrl());
  return {
    appId: extractAppId(bundle),
    secrets: extractSecrets(bundle)
  };
};

/**
 * Pick the candidate the API actually accepts.
 *
 * Signing is only exercised by track/getFileUrl, and that endpoint needs a user
 * token, so this requires an authenticated client. A wrong secret answers HTTP
 * 400 "Invalid Request Signature".
 *
 * @param client   a configured qobuz.Client
 * @param secrets  candidates from extract()
 * @return the accepted secret
 */
exports.pickSecret = function(client, secrets) {
  var saved = client.config.appSecret;
  var lastError = null;

  for(var i = 0; i < secrets.length; i++) {
    client.config.appSecret = secrets[i];
    try {
      client.fileUrl(PROBE_TRACK_ID, '5');
      return secrets[i];
    } catch(e) {
      lastError = e;

      // Only a signature rejection proves the secret itself is wrong. Anything
      // else (track unavailable, region block, expired token) means the
      // signature was accepted, so this candidate is the right one.
      if(!/signature/i.test(String(e.message || e)))
        return secrets[i];
    }
  }

  client.config.appSecret = saved;
  throw new Error('None of the ' + secrets.length + ' derived secrets was accepted' +
                  (lastError ? ' (' + lastError.message + ')' : ''));
};
