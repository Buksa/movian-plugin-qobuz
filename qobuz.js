/**
 * Qobuz plugin for Movian — MVP.
 *
 * apiversion 2 (declared in plugin.json): this file runs directly in the global
 * scope with require() available. Omitting apiversion would default to 1 and
 * load the legacy shim instead — see src/plugins.c:687.
 */

var page = require('movian/page');
var service = require('movian/service');
var settings = require('movian/settings');
var store = require('movian/store');
var popup = require('movian/popup');
var qobuz = require('lib/qobuz');
var inspector = require('lib/inspector');
var bundle = require('lib/bundle');

var PREFIX = 'qobuz';
var LOGO = Plugin.path + 'logo.png';

// Token and derived account state survive restarts here; the user-entered
// fields live in the settings store instead.
var state = store.create('session');

var config = {
  appId: null,
  appSecret: null,
  token: state.token || null,
  appSecretCandidates: null,
  formatId: '6'
};

var credentials = { email: '', password: '' };

var client = new qobuz.Client(config);

// Must be installed before any request: it owns every Qobuz-bound header,
// including those on media URLs the player opens without going through this
// plugin.
inspector.install(config);

function notify(msg) {
  popup.notify(msg, 5);
}

// -------------------------------------------------------------------------
// Settings
// -------------------------------------------------------------------------

var s = new settings.globalSettings(PREFIX, 'Qobuz', LOGO,
                                    'Qobuz Hi-Res music streaming');

s.createInfo('help', LOGO,
  'Qobuz signs in through a browser OAuth flow. On any machine open ' +
  'https://www.qobuz.com/signin/oauth?ext_app_id=798273057&redirect_url=http://localhost ' +
  'and sign in; the browser is then sent to a URL containing ' +
  'code_autorisation=... . Paste that code (or the whole URL) into ' +
  '"Authorization code" below and press "Redeem authorization code". ' +
  'A paid subscription is required for streaming.');

var appIdSetting = s.createString('appId', 'App ID', qobuz.KNOWN_APP_ID, function(v) {
  config.appId = v;
});

var appSecretSetting = s.createString('appSecret', 'App Secret', qobuz.KNOWN_APP_SECRET, function(v) {
  config.appSecret = v;
  if(v && config.appSecretCandidates &&
     config.appSecretCandidates.indexOf(v) === -1)
    config.appSecretCandidates = null;   // hand-entered key wins
});

// Downloads the ~9 MB player bundle (~25 s), so it is an explicit user action.
s.createAction('fetchCreds', 'Fetch App ID / Secret from Qobuz', function() {
  try {
    notify('Qobuz: downloading player bundle, this takes a while…');
    var found = bundle.extract();

    // Only one derived candidate is the live signing key. The client rotates
    // through them on a signature rejection, so no authenticated probe is
    // needed here.
    config.appId = found.appId;
    config.appSecretCandidates = found.secrets;
    appIdSetting.value = found.appId;
    appSecretSetting.value = found.secrets[0];

    notify('Qobuz: App ID ' + found.appId + ' and ' + found.secrets.length +
           ' secret candidates saved');
  } catch(e) {
    notify('Qobuz fetch failed: ' + e.message);
  }
});

// Preferred path: paste the code_autorisation the OAuth redirect carries and
// let the plugin exchange it for a token.
var authCode = '';

s.createString('authCode', 'Authorization code', '', function(v) {
  authCode = v;
});

s.createAction('redeemCode', 'Redeem authorization code', function() {
  try {
    if(!authCode)
      throw new Error('Paste the code_autorisation value first');

    // Accept either the bare code or the full redirect URL.
    var code = authCode;
    var at = code.indexOf('code_autorisation=');
    if(at !== -1)
      code = code.substring(at + 'code_autorisation='.length).split(/[&# ]/)[0];

    var session = client.exchangeCode(code);
    state.token = session.token;
    state.account = session.userId ? 'user ' + session.userId : 'signed in';
    notify('Qobuz: signed in');
  } catch(e) {
    notify('Qobuz code exchange failed: ' + e.message);
  }
});

// Escape hatch: a token lifted straight from a signed-in session's API headers.
s.createString('authToken', 'User Auth Token (alternative)', '', function(v) {
  if(v) {
    config.token = v;
    state.token = v;
  }
});

s.createString('email', 'Email (legacy sign-in)', '', function(v) {
  credentials.email = v;
});

s.createString('password', 'Password (legacy sign-in)', '', function(v) {
  credentials.password = v;
});

// The default is marked by the third element of the tuple, not by a fourth
// argument — see res/ecmascript/modules/movian/settings.js:223.
s.createMultiOpt('formatId', 'Streaming quality', [
  ['6', 'FLAC 16 bit / 44.1 kHz (recommended)', true],
  ['5', 'MP3 320 kbps'],
  ['7', 'FLAC 24 bit up to 96 kHz'],
  ['27', 'FLAC 24 bit up to 192 kHz (may be unavailable)']
], function(v) {
  config.formatId = v;
});

// Kept as a best-effort path: Qobuz currently answers 401 to user/login for
// the web player's app_id, having moved sign-in to /signin/oauth.
s.createAction('login', 'Sign in with email (legacy, usually fails)', function() {
  try {
    if(!client.isConfigured())
      throw new Error('Set the App ID and App Secret first');
    if(!credentials.email || !credentials.password)
      throw new Error('Enter your email and password first');

    var session = client.login(credentials.email, credentials.password);

    state.token = session.token;
    state.account = session.displayName +
      (session.tier ? ' (' + session.tier + ')' : '');

    notify('Qobuz: signed in as ' + state.account);
  } catch(e) {
    notify('Qobuz sign-in failed: ' + e.message);
  }
});

s.createAction('logout', 'Sign out', function() {
  config.token = null;
  state.token = null;
  state.account = null;
  notify('Qobuz: signed out');
});

// -------------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------------

/**
 * Run a page builder, turning any thrown error into Movian's error page rather
 * than an unhandled exception.
 */
function guard(pageObj, fn) {
  try {
    fn();
  } catch(e) {
    pageObj.error(e.message);
  }
}

function requireLogin() {
  if(!client.isConfigured())
    throw new Error('Qobuz is not configured — set the App ID and App Secret in settings');
  if(!config.token)
    throw new Error('Not signed in — use "Sign in now" in the Qobuz settings');
}

function albumMetadata(album) {
  var meta = {
    title: album.title,
    artist: qobuz.artistName(album),
    icon: qobuz.coverUrl(album.image)
  };

  var quality = qobuz.qualityLabel(album);
  if(quality)
    meta.description = quality;

  return meta;
}

function appendAlbum(pageObj, album) {
  if(!album || !album.id)
    return;
  pageObj.appendItem(PREFIX + ':album:' + album.id, 'directory',
                     albumMetadata(album));
}

function appendTrack(pageObj, track, album) {
  if(!track || !track.id)
    return;

  var art = album ? album.image : (track.album ? track.album.image : null);

  pageObj.appendItem(PREFIX + ':track:' + track.id, 'audio', {
    title: track.title,
    artist: qobuz.artistName(track) ||
            (album ? qobuz.artistName(album) : ''),
    album: album ? album.title : (track.album ? track.album.title : ''),
    icon: qobuz.coverUrl(art),
    duration: track.duration
  });
}

/**
 * Build a limit/offset paginator over an endpoint that returns one of Qobuz's
 * {limit, offset, total, items} blocks.
 *
 * `fetch(offset, limit)` must append the items it received and return the block
 * so the running offset can be advanced against the reported total.
 */
function makePaginator(fetch) {
  var offset = 0;
  var total = null;
  var PAGE_SIZE = 50;

  return function() {
    if(total !== null && offset >= total)
      return false;

    var block = fetch(offset, PAGE_SIZE);
    if(!block)
      return false;

    total = block.total;
    offset += (block.items || []).length;

    // Guard against an endpoint that keeps returning an empty page.
    if((block.items || []).length === 0)
      return false;

    return total === null || offset < total;
  };
}

/**
 * Load the first batch eagerly, then hand the rest to Movian's on-demand
 * pagination. Assigning `paginator` also flags that more items may exist — see
 * res/ecmascript/modules/movian/page.js:184.
 */
function installPaginator(pageObj, fetch) {
  var loadMore = makePaginator(fetch);
  var more = loadMore();

  pageObj.loading = false;

  if(more)
    pageObj.paginator = loadMore;
  else
    pageObj.haveMore(false);
}

// -------------------------------------------------------------------------
// Routes
// -------------------------------------------------------------------------

new page.Route(PREFIX + ':start', function(pageObj) {
  pageObj.type = 'directory';
  pageObj.metadata.title = 'Qobuz';
  pageObj.metadata.logo = LOGO;

  guard(pageObj, function() {
    if(!client.isConfigured()) {
      pageObj.appendPassiveItem('label', '',
        { title: 'Open Settings → Qobuz and enter your App ID and App Secret' });
      pageObj.loading = false;
      return;
    }

    if(!config.token)
      pageObj.appendPassiveItem('label', '',
        { title: 'Not signed in — use "Sign in now" in the Qobuz settings' });
    else if(state.account)
      pageObj.appendPassiveItem('label', '',
        { title: 'Signed in as ' + state.account });

    pageObj.appendItem(PREFIX + ':featured:new-releases', 'directory',
                       { title: 'New releases' });
    pageObj.appendItem(PREFIX + ':featured:best-sellers', 'directory',
                       { title: 'Best sellers' });
    pageObj.appendItem(PREFIX + ':featured:editor-picks', 'directory',
                       { title: "Editor's picks" });
    pageObj.appendItem(PREFIX + ':featured:most-streamed', 'directory',
                       { title: 'Most streamed' });

    pageObj.loading = false;
  });
});

new page.Route(PREFIX + ':featured:(.*)', function(pageObj, type) {
  pageObj.type = 'directory';
  // `contents` selects the skin's cover-art grid instead of a plain list; it is
  // not exposed on the Page object, so it is set on the model directly — see
  // glwskins/flat/pages/directory.view:47.
  pageObj.model.contents = 'albums';
  pageObj.metadata.title = type.replace(/-/g, ' ');

  guard(pageObj, function() {
    installPaginator(pageObj, function(offset, limit) {
      var res = client.featured(type, limit, offset);
      var block = res.albums;
      if(!block)
        return null;

      var items = block.items || [];
      for(var i = 0; i < items.length; i++)
        appendAlbum(pageObj, items[i]);

      return block;
    });
  });
});

new page.Route(PREFIX + ':album:(.*)', function(pageObj, albumId) {
  pageObj.type = 'directory';
  // Renders through the skin's dedicated album.view (cover + track listing).
  pageObj.model.contents = 'album';

  guard(pageObj, function() {
    var album = client.album(albumId);

    pageObj.metadata.title = album.title;
    pageObj.metadata.icon = qobuz.coverUrl(album.image);
    pageObj.metadata.artist = qobuz.artistName(album);

    var tracks = (album.tracks && album.tracks.items) || [];
    for(var i = 0; i < tracks.length; i++)
      appendTrack(pageObj, tracks[i], album);

    if(tracks.length === 0)
      pageObj.appendPassiveItem('label', '',
        { title: 'This album has no playable tracks' });

    pageObj.loading = false;
  });
});

new page.Route(PREFIX + ':search:(.*)', function(pageObj, query) {
  var decoded = decodeURIComponent(query);

  pageObj.type = 'directory';
  pageObj.model.contents = 'albums';
  pageObj.metadata.title = decoded;

  guard(pageObj, function() {
    installPaginator(pageObj, function(offset, limit) {
      var res = client.search(decoded, 'albums', limit, offset);
      var block = res.albums;
      if(!block)
        return null;

      var items = block.items || [];
      for(var i = 0; i < items.length; i++)
        appendAlbum(pageObj, items[i]);

      return block;
    });
  });
});

/**
 * Resolve a track to a signed CDN URL at activation time.
 *
 * The signed URL carries a short expiry, so it is fetched here rather than when
 * the album page was built. The navigator follows the redirect to the real
 * media URL — see src/navigator.c:881.
 */
new page.Route(PREFIX + ':track:(.*)', function(pageObj, trackId) {
  guard(pageObj, function() {
    requireLogin();
    var file = client.fileUrl(trackId, config.formatId);
    pageObj.redirect(file.url);
  });
});

// -------------------------------------------------------------------------
// Search integration and sidebar entry
// -------------------------------------------------------------------------

new page.Searcher('Qobuz', LOGO, function(pageObj, query) {
  try {
    if(!client.isConfigured())
      return;

    var res = client.search(query, 'albums', 50, 0);
    var block = res.albums;
    if(!block)
      return;

    var items = block.items || [];
    for(var i = 0; i < items.length; i++)
      appendAlbum(pageObj, items[i]);

    pageObj.entries = items.length;
  } catch(e) {
    // A failing searcher must not break the aggregated search page.
    console.log('Qobuz search failed: ' + e.message);
  }
});

service.create('Qobuz', PREFIX + ':start', 'music', true, LOGO);


