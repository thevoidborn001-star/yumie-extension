// ZokoAnime (zokoanime.video) — anime, sub and dub.
//
// Scraping flow:
//   1. AniList GraphQL → episode count + MAL id
//   2. GET /stream/mal/{malId}/{ep}/{sub|dub}  (Referer: baseUrl)
//        → HTML contains: window.__P = "<base64-XOR-encoded-payload>"
//   3. Decode: base64 decode → XOR each byte with key "otaku-embed-v1"
//        → UTF-8 decode → JSON.parse → { src: "https://…/master.m3u8", subtitles: [...] }
//
// No authentication, no token, no signing required — the entire flow is
// visible in the page's client JS and is reproducible with plain HTTP.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'zokoanime';
var BASE = 'https://zokoanime.video/';
var ANILIST = 'https://graphql.anilist.co';
var OBF_KEY = 'otaku-embed-v1';
var MOB_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36';

function getInfo() {
  return { name: 'ZokoAnime', lang: 'multi', baseUrl: BASE,
    logo: 'https://zokoanime.video/favicon.ico', type: 'anime', version: '1.0.0' };
}

// ── AniList helpers ──────────────────────────────────────────────────────────
var _MEDIA_F = 'id idMal title{romaji english} coverImage{extraLarge large} '
  + 'bannerImage format status episodes nextAiringEpisode{episode}';

function _gql(query, variables) {
  return YL.getJson(ANILIST, {
    method: 'POST',
    body: JSON.stringify({ query: query, variables: variables || {} }),
    headers: { 'Content-Type': 'application/json' },
    ttl: 60000
  });
}

function _title(m) {
  var t = (m && m.title) || {};
  return YL.trim(t.english || t.romaji || '');
}

function _card(m) {
  if (!m || !m.id) return null;
  var c = m.coverImage || {};
  var url = 'zokoanime://anime/' + m.id;
  return { id: url, title: _title(m), url: url,
    cover: c.extraLarge || c.large || null, type: 'anime', sourceId: SOURCE_ID };
}

function search(query, page, opts) {
  var q = YL.trim(query);
  if (!q) return Promise.resolve([]);
  var gql = 'query($q:String,$p:Int){Page(page:$p,perPage:24){'
    + 'media(type:ANIME,isAdult:false,search:$q,sort:SEARCH_MATCH){'
    + _MEDIA_F + '}}}';
  return _gql(gql, { q: q, p: page || 1 })
    .then(function (j) {
      return ((j && j.data && j.data.Page && j.data.Page.media) || [])
        .map(_card).filter(Boolean);
    })
    .catch(function () { return []; });
}

var _ROWS = [
  { id: 'trending', title: 'Trending Now', sort: ['TRENDING_DESC'], extra: '' },
  { id: 'popular', title: 'All-Time Popular', sort: ['POPULARITY_DESC'], extra: '' },
  { id: 'airing', title: 'Currently Airing', sort: ['POPULARITY_DESC'], extra: ',status:RELEASING' },
  { id: 'top', title: 'Top Rated', sort: ['SCORE_DESC'], extra: '' }
];

function _page(sort, pageNum, extra) {
  var gql = 'query($p:Int,$s:[MediaSort]){Page(page:$p,perPage:24){'
    + 'media(type:ANIME,isAdult:false,sort:$s' + (extra || '') + '){'
    + _MEDIA_F + '}}}';
  return _gql(gql, { p: pageNum || 1, s: sort })
    .then(function (j) {
      return ((j && j.data && j.data.Page && j.data.Page.media) || [])
        .map(_card).filter(Boolean);
    });
}

function getHome(opts) {
  return Promise.all(_ROWS.map(function (r) {
    return _page(r.sort, 1, r.extra)
      .then(function (items) { return { title: r.title, id: r.id, items: items }; })
      .catch(function () { return { title: r.title, id: r.id, items: [] }; });
  })).then(function (rows) {
    return rows.filter(function (r) { return r.items.length; });
  });
}

function getHomePage(rowId, page, opts) {
  var r = _ROWS.filter(function (x) { return x.id === rowId; })[0];
  if (!r || page < 2) return Promise.resolve([]);
  return _page(r.sort, page, r.extra).catch(function () { return []; });
}

function _anilistId(url) {
  var m = String(url).match(/anime\/(\d+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var id = _anilistId(url);
  if (!id) return Promise.resolve(null);
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){'
    + _MEDIA_F + ' description(asHtml:false) genres '
    + 'studios(isMain:true){nodes{name}} streamingEpisodes{title thumbnail}}}';
  return _gql(gql, { id: parseInt(id, 10) }).then(function (j) {
    var m = j && j.data && j.data.Media;
    if (!m) return null;
    var airing = m.nextAiringEpisode && m.nextAiringEpisode.episode;
    var released = airing ? airing - 1 : (m.episodes || 0);
    if (!released && m.format === 'MOVIE') released = 1;
    var titles = {};
    (m.streamingEpisodes || []).forEach(function (s) {
      var mm = String(s.title || '').match(/Episode\s+(\d+)\s*-\s*(.+)$/i);
      if (mm) titles[mm[1]] = { name: mm[2], thumb: s.thumbnail };
    });
    var eps = [];
    for (var n = 1; n <= released; n++) {
      var t = titles[n] || {};
      eps.push({ id: 'ep-' + n, number: n,
        url: 'zokoanime://anime/' + id + '/' + n,
        title: t.name ? 'Episode ' + n + ' – ' + t.name : 'Episode ' + n,
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'zokoanime://anime/' + id, url: 'zokoanime://anime/' + id,
      title: _title(m), cover: c.extraLarge || c.large || null,
      banner: m.bannerImage || null,
      description: YL.trim(String(m.description || '').replace(/<[^>]+>/g, ' ')),
      status: m.status === 'RELEASING' ? 'ongoing' : 'completed',
      genres: m.genres || [],
      studios: ((m.studios && m.studios.nodes) || []).map(function (s) { return s.name; }),
      type: 'anime', sourceId: SOURCE_ID, episodes: eps };
  }).catch(function () { return null; });
}

// We need the MAL id for the stream endpoint. Fetch it from AniList if not cached.
function _getMalId(anilistId) {
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){idMal}}';
  return _gql(gql, { id: parseInt(anilistId, 10) })
    .then(function (j) {
      var v = j && j.data && j.data.Media && j.data.Media.idMal;
      return v ? String(v) : null;
    });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d ? d.episodes : []; });
}

// ── Deobfuscation ────────────────────────────────────────────────────────────
var _B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function _decodeBase64(value) {
  var input = String(value).replace(/\s/g, '');
  if (!input || input.length % 4 !== 0) throw new Error('Invalid base64 length');
  var bytes = [];
  for (var i = 0; i < input.length; i += 4) {
    var a = _B64.indexOf(input[i]);
    var b = _B64.indexOf(input[i + 1]);
    var c = input[i + 2] === '=' ? 0 : _B64.indexOf(input[i + 2]);
    var d = input[i + 3] === '=' ? 0 : _B64.indexOf(input[i + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('Invalid base64 char');
    bytes.push((a << 2) | (b >> 4));
    if (input[i + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2));
    if (input[i + 3] !== '=') bytes.push(((c & 3) << 6) | d);
  }
  return bytes;
}

function _decodeUtf8(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length;) {
    var b = bytes[i++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
    } else if (b >= 0xc2 && b <= 0xdf) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if (b >= 0xe0 && b <= 0xef) {
      var b2 = bytes[i++]; var b3 = bytes[i++];
      var cp = ((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      out += String.fromCharCode(cp);
    } else if (b >= 0xf0 && b <= 0xf4) {
      var b2 = bytes[i++]; var b3 = bytes[i++]; var b4 = bytes[i++];
      var cp = ((b & 7) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      throw new Error('Invalid UTF-8 byte');
    }
  }
  return out;
}

function _deobfuscate(blob) {
  var encoded = _decodeBase64(blob);
  var key = OBF_KEY;
  for (var i = 0; i < encoded.length; i++) {
    encoded[i] = encoded[i] ^ key.charCodeAt(i % key.length);
  }
  return JSON.parse(_decodeUtf8(encoded));
}

// ── Stream resolution ────────────────────────────────────────────────────────
function _fetchPage(url) {
  return fetch(url, {
    headers: { 'User-Agent': MOB_UA, 'Referer': BASE, 'Accept': 'text/html,*/*' },
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) return '';
    return r.body || '';
  });
}

function _extractPayload(html) {
  var m = String(html).match(/window\.__P\s*=\s*["']([A-Za-z0-9+/=]+)["']/);
  return m ? m[1] : null;
}

function _subs(list) {
  return YL.subs(BASE, list || [], function (t) {
    if (!t || !t.src) return null;
    return { url: t.src, lang: t.lang || t.label || '', label: t.label || t.lang || '',
      isDefault: !!t['default'] };
  });
}

function _resolveOne(malId, ep, audio) {
  var pageUrl = BASE + 'stream/mal/' + malId + '/' + ep + '/' + audio;
  return _fetchPage(pageUrl).then(function (html) {
    var blob = _extractPayload(html);
    if (!blob) throw new Error('ZokoAnime: window.__P not found');
    var data = _deobfuscate(blob);
    if (!data || !data.src) throw new Error('ZokoAnime: no src in payload');
    return {
      url: data.src,
      quality: '',
      label: 'ZokoAnime · ' + (audio === 'dub' ? 'Dub' : 'Sub'),
      container: 'hls',
      kind: audio === 'dub' ? 'dub' : 'sub',
      audioLang: audio === 'dub' ? 'en' : 'ja',
      headers: { 'Referer': BASE },
      subtitles: _subs(data.subtitles)
    };
  });
}

function getVideoSources(episodeUrl, opts) {
  var m = String(episodeUrl).match(/anime\/(\d+)\/(\d+)/);
  if (!m) return Promise.resolve([]);
  var anilistId = m[1];
  var ep = m[2];

  return _getMalId(anilistId).then(function (malId) {
    if (!malId) return [];
    return Promise.all(['sub', 'dub'].map(function (audio) {
      return _resolveOne(malId, ep, audio).catch(function () { return null; });
    })).then(function (results) { return results.filter(Boolean); });
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return getVideoSources('zokoanime://anime/16498/1', {}).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  });
}
