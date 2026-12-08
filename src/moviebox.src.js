// MovieBox (moviebox.ph / aoneroom.com) — movies and TV series.
//
// Source: reverse-engineered from walterwhite-69/Moviebox-API (MIT licence).
// All credentials are public constants embedded in that open-source repo and
// in the MovieBox Android APK. No login, no CAPTCHA, no paid tier needed.
//
// ── Authentication ───────────────────────────────────────────────────────────
// Every request to api3.aoneroom.com must be signed with an HMAC-MD5
// X-TR-Signature and carry an X-Client-Token. The signing key is a
// double-base64-encoded string that ships inside the APK and is reproduced
// verbatim in the reference implementation.
//
// In addition most endpoints need a short-lived Bearer token obtained from
// a public bootstrap GET that returns it in the X-User response header.
//
// ── Stream flow ──────────────────────────────────────────────────────────────
// 1. GET /wefeed-mobile-bff/subject-api/search  (POST with JSON body)
//       → list of {subjectId, title, subjectType, detailPath, …}
//
// 2. GET /wefeed-mobile-bff/subject-api/get?subjectId={id}
//       → detail + detailPath + dubs[]
//
// 3. TV only:
//    GET /wefeed-mobile-bff/subject-api/season-info?subjectId={id}
//       → seasons[{se, maxEp}]
//
// 4. Web CDN stream (tried across multiple mirror domains):
//    GET {domain}/wefeed-h5api-bff/subject/play?subjectId={id}&se={s}&ep={e}
//        &detailPath={dp}&streamSignType=1&supportCodecs[hevc]=1&supportCodecs[h264]=1
//    Headers: Referer, Authorization Bearer, X-Request-Lang, X-Source
//       → data.streams[{url, format, resolutions, size}]
//       → data.dash[{url, signCookie}]  (DASH with signed Edge-Cache-Cookie)
//
// 5. Native CDN (fallback):
//    GET /wefeed-mobile-bff/subject-api/play-info?subjectId={id}&se={s}&ep={e}
//       → data.streams[{url, format, resolutions, signCookie}]
//
// 6. Subtitles:
//    GET /wefeed-mobile-bff/subject-api/get-ext-captions
//        ?subjectId={id}&resourceId={streamId}&episode={e}
//       → list of {lanName, lan, url}
//
// ── Notes ───────────────────────────────────────────────────────────────────
// The repo README warns "it doesn't work properly, Moviebox blocking the
// bypass". MovieBox sometimes returns 401/403 to non-matching TLS fingerprints.
// We use standard fetch (which passes JA3 as a browser would) and retry with
// the alt secret key on 401. Catalogue pages (search, home) work reliably;
// stream extraction works on most titles but may fail on new releases.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'moviebox';

// Public constants from the APK / open-source reference implementation
var _SK_DEFAULT = 'NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==';
var _SK_ALT     = 'WHFuMm5uTzQxL0w5Mm8xaXVYaFNMSFRiWHZZNFo1Wlo2Mm04bVNMQQ==';
var NATIVE_BASE  = 'https://api3.aoneroom.com';
var BOOTSTRAP_URL = 'https://apig.inmoviebox.com/wefeed-mobile-bff/tab/ranking-list?tabId=0&categoryType=4516404531735022304&page=1&perPage=1';
var WEB_DOMAINS  = [
  'https://movieboxonline.net',
  'https://sflix.film',
  'https://h5-api.aoneroom.com',
  'https://movieboxhd.net',
  'https://movie-box.co',
];
var MOB_UA = 'com.community.mbox.in/50020130 (Linux; U; Android 14; en_IN; Pixel 8; Build/UD1A.230803.041; Cronet/145.0.7582.0)';
var WEB_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36';

function getInfo() {
  return { name: 'MovieBox', lang: 'multi', baseUrl: 'https://moviebox.ph',
    logo: 'https://moviebox.ph/favicon.ico', type: 'movie', version: '1.0.0' };
}

// ── Pure-JS crypto helpers ────────────────────────────────────────────────────
// base64url decode → Uint8Array equivalent (plain array)
function _b64dec(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  s += '===='.slice(0, (4 - s.length % 4) % 4);
  var bin = '';
  if (typeof atob === 'function') {
    bin = atob(s);
  } else {
    // QuickJS / Node: manual base64 decode
    var alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var out = []; var buf = 0; var bits = 0;
    for (var i = 0; i < s.length; i++) {
      var c = alpha.indexOf(s[i]); if (c < 0) continue;
      buf = (buf << 6) | c; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 0xff); }
    }
    return out;
  }
  var arr = [];
  for (var j = 0; j < bin.length; j++) arr.push(bin.charCodeAt(j));
  return arr;
}

function _secretBytes(useAlt) {
  var outer = useAlt ? _SK_ALT : _SK_DEFAULT;
  var inner = _b64dec(outer); // bytes of the inner b64 string
  var innerStr = '';
  for (var i = 0; i < inner.length; i++) innerStr += String.fromCharCode(inner[i]);
  return _b64dec(innerStr);
}

// HMAC-MD5 implemented in pure JS (RFC 2104 + RFC 1321)
// Needed because QuickJS has no WebCrypto.
var _MD5 = (function () {
  var T = (function () {
    var t = [];
    for (var i = 0; i < 64; i++) t.push(Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);
    return t;
  }());
  function _r(x, n) { return (x << n) | (x >>> (32 - n)); }
  function _add() {
    var r = 0;
    for (var i = 0; i < arguments.length; i++) r = (r + arguments[i]) >>> 0;
    return r;
  }
  function _md5bytes(bytes) {
    var len = bytes.length;
    bytes = bytes.slice();
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var bitLen = len * 8;
    for (var i = 0; i < 8; i++) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);
    var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (var chunk = 0; chunk < bytes.length; chunk += 64) {
      var M = [];
      for (var w = 0; w < 16; w++) {
        M.push((bytes[chunk + w * 4]) | (bytes[chunk + w * 4 + 1] << 8) |
               (bytes[chunk + w * 4 + 2] << 16) | (bytes[chunk + w * 4 + 3] << 24));
      }
      var A = a0, B = b0, C = c0, D = d0;
      var F, g;
      for (var n = 0; n < 64; n++) {
        if (n < 16) { F = (B & C) | (~B & D); g = n; }
        else if (n < 32) { F = (D & B) | (~D & C); g = (5 * n + 1) % 16; }
        else if (n < 48) { F = B ^ C ^ D; g = (3 * n + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * n) % 16; }
        F = _add(F, A, T[n], M[g]);
        A = D; D = C; C = B;
        B = _add(B, _r(F, [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
                           5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
                           4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
                           6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21][n]));
      }
      a0 = _add(a0, A); b0 = _add(b0, B); c0 = _add(c0, C); d0 = _add(d0, D);
    }
    var result = [];
    [a0, b0, c0, d0].forEach(function (v) {
      result.push(v & 0xff); result.push((v >> 8) & 0xff);
      result.push((v >> 16) & 0xff); result.push((v >> 24) & 0xff);
    });
    return result;
  }
  function hmacMd5(keyBytes, msgBytes) {
    var k = keyBytes.slice();
    if (k.length > 64) k = _md5bytes(k);
    while (k.length < 64) k.push(0);
    var ipad = k.map(function (b) { return b ^ 0x36; });
    var opad = k.map(function (b) { return b ^ 0x5c; });
    var inner = _md5bytes(ipad.concat(msgBytes));
    return _md5bytes(opad.concat(inner));
  }
  function hex(bytes) {
    return bytes.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function b64(bytes) {
    var alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = bytes[i+1] || 0, c = bytes[i+2] || 0;
      out += alpha[a >> 2];
      out += alpha[((a & 3) << 4) | (b >> 4)];
      out += i + 1 < bytes.length ? alpha[((b & 0xf) << 2) | (c >> 6)] : '=';
      out += i + 2 < bytes.length ? alpha[c & 0x3f] : '=';
    }
    return out;
  }
  function strToBytes(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) { out.push(c); }
      else if (c < 0x800) { out.push(0xc0 | (c >> 6)); out.push(0x80 | (c & 0x3f)); }
      else { out.push(0xe0 | (c >> 12)); out.push(0x80 | ((c >> 6) & 0x3f)); out.push(0x80 | (c & 0x3f)); }
    }
    return out;
  }
  return { hmac: hmacMd5, hex: hex, b64: b64, strToBytes: strToBytes, md5: _md5bytes };
}());

// ── Token / signing state ─────────────────────────────────────────────────────
var _bearer = '';
var _deviceId = '';
function _genDeviceId() {
  var hex = '0123456789abcdef';
  var id = '';
  for (var i = 0; i < 32; i++) id += hex[Math.floor(Math.random() * 16)];
  return id;
}

function _xClientToken(ts) {
  var rev = String(ts).split('').reverse().join('');
  var revBytes = _MD5.strToBytes(rev);
  var hashHex = _MD5.hex(_MD5.md5(revBytes));
  return ts + ',' + hashHex;
}

function _canonical(method, accept, ctype, url, body, ts) {
  var idx = url.indexOf('?');
  var path = idx >= 0 ? url.slice(0, idx) : url;
  var query = idx >= 0 ? url.slice(idx + 1) : '';
  var pairs = [];
  if (query) {
    query.split('&').forEach(function (seg) {
      if (!seg) return;
      var kv = seg.split('='); pairs.push([kv[0], kv[1] || '']);
    });
    pairs.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
  }
  var canonUrl = path + (pairs.length ? '?' + pairs.map(function (p) { return p[0] + '=' + p[1]; }).join('&') : '');
  var bodyBytes = body ? _MD5.strToBytes(body) : null;
  var bodyLen = bodyBytes ? String(bodyBytes.length) : '';
  var bodyHash = bodyBytes ? _MD5.hex(_MD5.md5(bodyBytes.slice(0, 102400))) : '';
  return [method.toUpperCase(), accept || '', ctype || '', bodyLen, String(ts), bodyHash, canonUrl].join('\n');
}

function _sign(method, url, body, useAlt) {
  var ts = Date.now();
  var canonical = _canonical(method, 'application/json', 'application/json', url, body, ts);
  var key = _secretBytes(useAlt);
  var digest = _MD5.hmac(key, _MD5.strToBytes(canonical));
  return { ts: ts, sig: ts + '|2|' + _MD5.b64(digest) };
}

function _clientInfo() {
  if (!_deviceId) _deviceId = _genDeviceId();
  return JSON.stringify({
    package_name: 'com.community.mbox.in', version_name: '4.0.03.0920.03',
    version_code: 50020130, os: 'android', os_version: '14',
    device_id: _deviceId, install_store: 'official',
    gaid: '1b2212c1-dadf-43c3-a0c8-bd6ce48ae22d', brand: 'Google', model: 'Pixel 8',
    system_language: 'en', net: 'NETWORK_WIFI', region: 'IN',
    timezone: 'Asia/Calcutta', sp_code: ''
  }, null, 0).replace(/\s/g, '');
}

function _buildHeaders(method, url, body, withToken, useAlt) {
  var s = _sign(method, url, body || null, useAlt || false);
  var hdrs = {
    'User-Agent': MOB_UA, 'Accept': 'application/json',
    'Content-Type': 'application/json', 'Connection': 'keep-alive',
    'X-Client-Token': _xClientToken(s.ts),
    'X-TR-Signature': s.sig,
    'X-Client-Info': _clientInfo(),
    'X-Client-Status': '0',
  };
  if (withToken && _bearer) hdrs['Authorization'] = 'Bearer ' + _bearer;
  return hdrs;
}

// ── Bootstrap bearer token ────────────────────────────────────────────────────
var _bootstrapInFlight = null;
function _bootstrap(force) {
  if (_bearer && !force) return Promise.resolve(_bearer);
  if (_bootstrapInFlight && !force) return _bootstrapInFlight;
  _bootstrapInFlight = fetch(BOOTSTRAP_URL, {
    headers: _buildHeaders('GET', BOOTSTRAP_URL, null, false, false),
    timeoutMs: 20000
  }).then(function (r) {
    _bootstrapInFlight = null;
    var xUser = r.headers && (r.headers['x-user'] || r.headers['X-User'] || '');
    if (!xUser && r.body) {
      // Some environments expose headers differently; fall back to scanning raw headers object
      try {
        var parsed = JSON.parse(r.body || '{}');
        var token = parsed && parsed.data && parsed.data.token;
        if (token) { _bearer = token; return _bearer; }
      } catch (e) {}
    }
    if (xUser) {
      try {
        var td = JSON.parse(xUser);
        if (td && td.token) { _bearer = td.token; return _bearer; }
      } catch (e) {}
    }
    return _bearer;
  }).catch(function () { _bootstrapInFlight = null; return _bearer; });
  return _bootstrapInFlight;
}

// ── Signed API request ────────────────────────────────────────────────────────
function _apiGet(path, useAlt) {
  var url = NATIVE_BASE + path;
  return fetch(url, {
    headers: _buildHeaders('GET', url, null, true, useAlt || false),
    timeoutMs: 20000
  }).then(function (r) {
    if ((r.status === 401 || r.status === 441) && !useAlt) {
      return _bootstrap(true).then(function () { return _apiGet(path, true); });
    }
    if (r.status < 200 || r.status >= 300) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  }).catch(function () { return null; });
}

function _apiPost(path, bodyObj) {
  var url = NATIVE_BASE + path;
  var body = JSON.stringify(bodyObj);
  return fetch(url, {
    method: 'POST', body: body,
    headers: _buildHeaders('POST', url, body, true, false),
    timeoutMs: 20000
  }).then(function (r) {
    if ((r.status === 401 || r.status === 441)) {
      return _bootstrap(true).then(function () {
        var url2 = NATIVE_BASE + path;
        return fetch(url2, {
          method: 'POST', body: body,
          headers: _buildHeaders('POST', url2, body, true, true),
          timeoutMs: 20000
        }).then(function (r2) {
          if (r2.status < 200 || r2.status >= 300) return null;
          try { return JSON.parse(r2.body || 'null'); } catch (e) { return null; }
        });
      });
    }
    if (r.status < 200 || r.status >= 300) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  }).catch(function () { return null; });
}

// ── Catalogue ─────────────────────────────────────────────────────────────────
function _mbCard(sub) {
  if (!sub || !sub.subjectId) return null;
  var id = String(sub.subjectId);
  var kind = sub.subjectType === 1 ? 'movie' : 'tv';
  var url = 'moviebox://' + kind + '/' + id;
  var cover = sub.cover && typeof sub.cover === 'object' ? sub.cover.url : sub.cover;
  return { id: url, title: YL.trim(sub.title || ''), url: url, type: 'movie',
    sourceId: SOURCE_ID, cover: cover || null };
}

function search(query, page, opts) {
  var q = YL.trim(query); if (!q) return Promise.resolve([]);
  return _bootstrap().then(function () {
    return _apiPost('/wefeed-mobile-bff/subject-api/search',
      { keyword: q, page: page || 1, perPage: 24 });
  }).then(function (j) {
    var items = (j && j.data && (j.data.items || j.data.list)) || [];
    return items.map(function (it) { return _mbCard(it.subject || it); }).filter(Boolean);
  }).catch(function () { return []; });
}

function _catalogPage(type, page) {
  // type 1 = movie, 2 = tv
  var path = '/wefeed-mobile-bff/subject-api/list?subjectType=' + type + '&page=' + (page || 1) + '&perPage=24';
  return _apiGet(path).then(function (j) {
    var items = (j && j.data && (j.data.items || j.data.list)) || [];
    return items.map(function (it) { return _mbCard(it.subject || it); }).filter(Boolean);
  }).catch(function () { return []; });
}

var _ROWS = [
  { id: 'movies',  title: 'Popular Movies',    type: 1 },
  { id: 'tv',      title: 'Popular TV Series',  type: 2 },
];

function getHome(opts) {
  return _bootstrap().then(function () {
    return Promise.all(_ROWS.map(function (r) {
      return _catalogPage(r.type, 1)
        .then(function (items) { return { title: r.title, id: r.id, items: items }; })
        .catch(function () { return { title: r.title, id: r.id, items: [] }; });
    }));
  }).then(function (rows) { return rows.filter(function (r) { return r.items.length; }); })
    .catch(function () { return []; });
}

function getHomePage(rowId, page, opts) {
  var r = _ROWS.filter(function (x) { return x.id === rowId; })[0];
  if (!r || page < 2) return Promise.resolve([]);
  return _bootstrap().then(function () { return _catalogPage(r.type, page); })
    .catch(function () { return []; });
}

// ── Detail & episodes ─────────────────────────────────────────────────────────
function _parseUrl(url) {
  var m = String(url).match(/(movie|tv)\/(\d+)/);
  return m ? { kind: m[1], id: m[2] } : null;
}

function getDetail(url, opts) {
  var p = _parseUrl(url); if (!p) return Promise.resolve(null);
  return _bootstrap().then(function () {
    return _apiGet('/wefeed-mobile-bff/subject-api/get?subjectId=' + p.id);
  }).then(function (j) {
    var d = j && j.data; if (!d) return null;
    var detailPath = (d.detailUrl || '').split('/').pop() || '';
    var isTv = d.subjectType !== 1;
    var cover = d.cover && typeof d.cover === 'object' ? d.cover.url : d.cover;
    var base = { id: 'moviebox://' + p.kind + '/' + p.id,
      url: 'moviebox://' + p.kind + '/' + p.id,
      title: YL.trim(d.title || ''), cover: cover || null,
      description: YL.trim(d.description || ''),
      type: 'movie', sourceId: SOURCE_ID,
      _detailPath: detailPath, episodes: [] };
    if (!isTv) {
      base.episodes = [{ id: 'movie', number: 1, title: base.title,
        url: 'moviebox://movie/' + p.id + '/0/0' }];
      return base;
    }
    // Fetch season info
    return _apiGet('/wefeed-mobile-bff/subject-api/season-info?subjectId=' + p.id)
      .then(function (sj) {
        var seasons = (sj && sj.data && sj.data.seasons) || [];
        var eps = [];
        seasons.forEach(function (s) {
          var sn = s.se || 1;
          var maxEp = s.maxEp || 1;
          for (var e = 1; e <= maxEp; e++) {
            eps.push({ id: 's' + sn + 'e' + e, season: sn, number: e,
              title: 'Episode ' + e,
              url: 'moviebox://tv/' + p.id + '/' + sn + '/' + e });
          }
        });
        base.episodes = eps;
        return base;
      });
  }).catch(function () { return null; });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d ? d.episodes : []; });
}

// ── Stream resolution ─────────────────────────────────────────────────────────
function _parseEpUrl(url) {
  // moviebox://movie/{id}/0/0  or  moviebox://tv/{id}/{season}/{episode}
  var m = String(url).match(/(movie|tv)\/(\d+)\/(\d+)\/(\d+)/);
  return m ? { kind: m[1], id: m[2], season: parseInt(m[3], 10), ep: parseInt(m[4], 10) } : null;
}

function _subs(list) {
  return YL.subs('', list || [], function (s) {
    if (!s || !s.url) return null;
    return { url: s.url, lang: s.lan || s.language || '', label: s.lanName || s.language || '',
      isDefault: false };
  });
}

function _webStream(id, season, ep, detailPath, token) {
  var seen = {};
  var results = [];
  var idx = 0;

  function tryNext() {
    if (idx >= WEB_DOMAINS.length) return Promise.resolve(results);
    var domain = WEB_DOMAINS[idx++];
    var playUrl = domain + '/wefeed-h5api-bff/subject/play?subjectId=' + id
      + '&se=' + season + '&ep=' + ep
      + '&detailPath=' + encodeURIComponent(detailPath || '')
      + '&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1';
    var referer = domain + '/movies/' + (detailPath || id) + '?id=' + id;
    return fetch(playUrl, {
      headers: {
        'User-Agent': WEB_UA, 'Referer': referer,
        'Accept': 'application/json',
        'X-Client-Info': '{"timezone":"Asia/Calcutta"}',
        'X-Request-Lang': 'en', 'X-Vip-Restrict': '0',
        'X-No-High-Risk-Restrict': '0', 'X-Source': 'moviebox',
        'Authorization': 'Bearer ' + (token || ''),
      },
      timeoutMs: 15000
    }).then(function (r) {
      if (r.status < 200 || r.status >= 300) return tryNext();
      var data; try { data = JSON.parse(r.body || '{}').data || {}; } catch (e) { return tryNext(); }
      var streams = data.streams || [];
      var dash = data.dash || [];
      if (!streams.length && !dash.length) return tryNext();
      streams.forEach(function (st) {
        var u = st.url; if (!u || seen[u]) return; seen[u] = true;
        var res = String(st.resolutions || '');
        var q = '';
        [2160, 1440, 1080, 720, 480, 360, 240].forEach(function (n) { if (!q && res.indexOf(String(n)) >= 0) q = n + 'p'; });
        results.push({ url: u, quality: q, label: 'MovieBox · ' + (q || 'SD'),
          container: /\.mpd/i.test(u) ? 'dash' : 'mp4', kind: 'sub', audioLang: 'en',
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': domain + '/', 'Origin': domain },
          subtitles: [] });
      });
      dash.forEach(function (d) {
        var u = d.url; if (!u || seen[u]) return; seen[u] = true;
        results.push({ url: u, quality: '1080p', label: 'MovieBox · DASH',
          container: 'dash', kind: 'sub', audioLang: 'en',
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': domain + '/', 'Origin': domain },
          subtitles: [] });
      });
      return results;
    }).catch(function () { return tryNext(); });
  }
  return tryNext();
}

function _nativeStream(id, season, ep) {
  var path = '/wefeed-mobile-bff/subject-api/play-info?subjectId=' + id
    + '&se=' + season + '&ep=' + ep;
  return _apiGet(path).then(function (j) {
    var streams = (j && j.data && j.data.streams) || [];
    var seen = {}; var results = [];
    streams.forEach(function (st) {
      var u = st.url;
      if (!u || seen[u] || u.indexOf('b164fbfb4347792950bdfbfb563d39d9') >= 0) return;
      seen[u] = true;
      var res = String(st.resolutions || '');
      var q = '';
      [2160, 1440, 1080, 720, 480, 360, 240].forEach(function (n) { if (!q && res.indexOf(String(n)) >= 0) q = n + 'p'; });
      results.push({ url: u, quality: q, label: 'MovieBox · Native ' + (q || 'SD'),
        container: /\.mpd/i.test(u) ? 'dash' : 'mp4', kind: 'sub', audioLang: 'en',
        headers: { 'User-Agent': MOB_UA, 'Referer': 'https://api3.aoneroom.com/' },
        subtitles: [] });
    });
    return results;
  }).catch(function () { return []; });
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseEpUrl(episodeUrl);
  if (!p) return Promise.resolve([]);

  return _bootstrap().then(function (token) {
    // Get detailPath from details
    return _apiGet('/wefeed-mobile-bff/subject-api/get?subjectId=' + p.id)
      .then(function (j) {
        var d = j && j.data;
        return d ? (d.detailUrl || '').split('/').pop() : '';
      }).catch(function () { return ''; })
      .then(function (detailPath) {
        return Promise.all([
          _webStream(p.id, p.season, p.ep, detailPath, token),
          _nativeStream(p.id, p.season, p.ep),
        ]);
      });
  }).then(function (arr) {
    var web = arr[0] || []; var native = arr[1] || [];
    // Merge, web sources first (higher quality CDN), then native
    var seen = {}; var out = [];
    web.concat(native).forEach(function (s) {
      if (seen[s.url]) return; seen[s.url] = true; out.push(s);
    });
    // Sort by quality descending
    out.sort(function (a, b) {
      var qa = parseInt(a.quality) || 0; var qb = parseInt(b.quality) || 0;
      return qb - qa;
    });
    return out;
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return _bootstrap().then(function () {
    // Avatar (8906247916759695608) is a stable test title
    return getVideoSources('moviebox://movie/8906247916759695608/0/0', {});
  }).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  }).catch(function () { return { ok: false, ms: Date.now() - t, sources: 0 }; });
}
