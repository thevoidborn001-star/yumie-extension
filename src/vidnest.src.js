// VidNest (vidnest.fun) — movies, TV shows, and anime.
//
// Scraping flow (reverse-engineered from walterwhite-69/Vidnest-Decryptor):
//
//   Backend base: https://new.vidnest.fun
//   Custom alphabet base64 encoding with alphabet:
//     "RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/="
//
//   Movie:  GET /moviebox/movie/{tmdbId}
//   TV:     GET /moviebox/tv/{tmdbId}/{season}/{episode}
//   Anime:  GET /{hianime|animepahe}/{anilistId}/{episode}/1/{sub|dub}
//
//   Response shape:
//     { encrypted: false, ... }  → plain JSON with stream data
//     { encrypted: true, data: "<custom-b64-encoded-string>" }
//       → decode with custom alphabet → JSON.parse → stream data
//
//   Decoded stream data contains:
//     { url: "https://…/master.m3u8", subtitles: [{url,language}] }
//     or { sources: [{file, label}], tracks: [{file, kind, label}] }
//
//   Subtitles:  GET /subtitles/{tmdbId}             (movie)
//               GET /subtitles/{tmdbId}/{s}/{e}      (tv)
//
// Catalogue: TMDB (movies/TV) and AniList (anime).

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'vidnest';

var VN_BASE  = 'https://new.vidnest.fun';
var ANILIST  = 'https://graphql.anilist.co';
var TMDB_API = 'https://api.themoviedb.org/3';
var POSTER   = 'https://image.tmdb.org/t/p/w500';

// Custom alphabet used by VidNest's base64 variant
var VN_ALPHA = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';
var VN_TABLE = (function () {
  var t = {};
  for (var i = 0; i < VN_ALPHA.length; i++) t[VN_ALPHA[i]] = i;
  return t;
}());

var MOB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
var VN_HEADERS = { 'User-Agent': MOB_UA, 'Origin': 'https://vidnest.fun', 'Referer': 'https://vidnest.fun/' };

function getInfo() {
  return { name: 'VidNest', lang: 'multi', baseUrl: VN_BASE,
    logo: 'https://vidnest.fun/favicon.ico', type: 'movie', version: '1.0.0' };
}

// ── Custom base64 decoder ────────────────────────────────────────────────────
function _decodeVN(data) {
  var input = String(data || '');
  var result = [];
  var i = 0;
  while (i < input.length) {
    var chunk = input.slice(i, i + 4);
    while (chunk.length < 4) chunk += '=';
    i += 4;
    var l0 = VN_TABLE[chunk[0]] != null ? VN_TABLE[chunk[0]] : 64;
    var l1 = VN_TABLE[chunk[1]] != null ? VN_TABLE[chunk[1]] : 64;
    var l2 = VN_TABLE[chunk[2]] != null ? VN_TABLE[chunk[2]] : 64;
    var l3 = VN_TABLE[chunk[3]] != null ? VN_TABLE[chunk[3]] : 64;
    result.push((l0 << 2) | (l1 >> 4));
    if (l2 !== 64) result.push(((l1 & 15) << 4) | (l2 >> 2));
    if (l3 !== 64) result.push(((l2 & 3) << 6) | l3);
  }
  // UTF-8 decode
  var out = '';
  for (var j = 0; j < result.length;) {
    var b = result[j++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
    } else if (b >= 0xc2 && b <= 0xdf) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (result[j++] & 0x3f));
    } else if (b >= 0xe0 && b <= 0xef) {
      var b2 = result[j++]; var b3 = result[j++];
      out += String.fromCharCode(((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if (b >= 0xf0 && b <= 0xf4) {
      var b2 = result[j++]; var b3 = result[j++]; var b4 = result[j++];
      var cp = ((b & 7) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else { j++; } // skip invalid byte
  }
  return out;
}

function _vnFetch(url) {
  return fetch(url, { headers: VN_HEADERS, timeoutMs: 20000 })
    .then(function (r) {
      if (r.status < 200 || r.status >= 300) return null;
      var raw;
      try { raw = JSON.parse(r.body || 'null'); } catch (e) { return null; }
      if (!raw) return null;
      if (raw.encrypted && raw.data) {
        try { return JSON.parse(_decodeVN(raw.data)); } catch (e) { return null; }
      }
      return raw;
    }).catch(function () { return null; });
}

// ── Source normalisation ─────────────────────────────────────────────────────
function _subs(list) {
  return YL.subs(VN_BASE, list || [], function (t) {
    if (!t) return null;
    var url = t.url || t.file;
    if (!url) return null;
    return { url: url, lang: t.language || t.lang || t.label || '', label: t.label || t.language || '', isDefault: !!t['default'] };
  });
}

function _toSources(data, label) {
  if (!data) return [];
  var out = [];

  // Shape 1: { url, subtitles[] }
  if (data.url && /\.(m3u8|mp4)/i.test(data.url)) {
    out.push({ url: data.url, quality: '', label: label, container: /\.mp4/i.test(data.url) ? 'mp4' : 'hls',
      kind: 'sub', audioLang: 'en', headers: { 'Referer': 'https://vidnest.fun/' },
      subtitles: _subs(data.subtitles) });
  }

  // Shape 2: { sources: [{file, label}], tracks: [{file, kind, label}] }
  (data.sources || []).forEach(function (s) {
    var url = s.file || s.url;
    if (!url) return;
    var subs = _subs((data.tracks || []).filter(function (t) { return t.kind === 'captions'; }));
    out.push({ url: url, quality: s.label || '', label: label + (s.label ? ' · ' + s.label : ''),
      container: /\.mp4/i.test(url) ? 'mp4' : 'hls', kind: 'sub', audioLang: 'en',
      headers: { 'Referer': 'https://vidnest.fun/' }, subtitles: subs });
  });

  return out;
}

// ── TMDB helpers ─────────────────────────────────────────────────────────────
function _tmdb(path) {
  return YL.getJson(TMDB_API + path, { ttl: 120000 });
}

function _tmdbCard(it, kind) {
  if (!it || !it.id) return null;
  kind = kind || (it.media_type === 'tv' ? 'tv' : 'movie');
  if (it.media_type && it.media_type !== 'movie' && it.media_type !== 'tv') return null;
  var title = YL.trim(it.title || it.name); if (!title) return null;
  var url = 'vidnest://' + kind + '/' + it.id;
  return { id: url, title: title, url: url, type: 'movie', sourceId: SOURCE_ID,
    cover: it.poster_path ? POSTER + it.poster_path : null };
}

function _tmdbCards(j, kind) {
  return ((j && j.results) || []).map(function (it) { return _tmdbCard(it, kind); }).filter(Boolean);
}

var _ROWS = [
  { id: 'trending', title: 'Trending Today',   path: '/trending/all/day',  kind: null },
  { id: 'movies',   title: 'Popular Movies',    path: '/movie/popular',     kind: 'movie' },
  { id: 'shows',    title: 'Popular TV Shows',  path: '/tv/popular',        kind: 'tv' },
  { id: 'now',      title: 'In Theatres',       path: '/movie/now_playing', kind: 'movie' },
];

function getHome(opts) {
  return Promise.all(_ROWS.map(function (r) {
    return _tmdb(r.path + '?page=1').then(function (j) {
      return { title: r.title, id: r.id, items: _tmdbCards(j, r.kind) };
    }).catch(function () { return { title: r.title, id: r.id, items: [] }; });
  })).then(function (rows) { return rows.filter(function (r) { return r.items.length; }); });
}

function getHomePage(rowId, page, opts) {
  var r = _ROWS.filter(function (x) { return x.id === rowId; })[0];
  if (!r || page < 2) return Promise.resolve([]);
  return _tmdb(r.path + '?page=' + page).then(function (j) { return _tmdbCards(j, r.kind); })
    .catch(function () { return []; });
}

function search(query, page, opts) {
  var q = YL.trim(query); if (!q) return Promise.resolve([]);
  return _tmdb('/search/multi?include_adult=false&query=' + encodeURIComponent(q) + '&page=' + (page || 1))
    .then(function (j) { return _tmdbCards(j, null); }).catch(function () { return []; });
}

function _parse(url) {
  var m = String(url).match(/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?/);
  return m ? { kind: m[1], id: m[2], season: m[3] || '1', episode: m[4] || '1' } : null;
}

function getDetail(url, opts) {
  var p = _parse(url); if (!p) return Promise.resolve(null);
  var tv = p.kind === 'tv';
  return _tmdb('/' + p.kind + '/' + p.id).then(function (info) {
    if (!info) return null;
    var base = { id: 'vidnest://' + p.kind + '/' + p.id,
      url: 'vidnest://' + p.kind + '/' + p.id,
      title: YL.trim(info.title || info.name),
      cover: info.poster_path ? POSTER + info.poster_path : null,
      description: YL.trim(info.overview), type: 'movie', sourceId: SOURCE_ID, episodes: [] };
    if (!tv) {
      base.episodes = [{ id: 'movie', number: 1, title: base.title,
        url: 'vidnest://movie/' + p.id }];
      return base;
    }
    var seasons = (info.seasons || []).filter(function (s) { return s.season_number > 0; });
    return Promise.all(seasons.map(function (s) {
      return _tmdb('/tv/' + p.id + '/season/' + s.season_number).then(function (sj) {
        return { n: s.season_number, eps: (sj && sj.episodes) || [] };
      }).catch(function () { return { n: s.season_number, eps: [] }; });
    })).then(function (all) {
      var today = new Date().toISOString().slice(0, 10);
      var eps = [];
      all.forEach(function (s) {
        s.eps.forEach(function (e) {
          if (e.air_date && e.air_date > today) return;
          eps.push({ id: 's' + s.n + 'e' + e.episode_number, season: s.n,
            number: e.episode_number,
            title: YL.trim(e.name) || ('Episode ' + e.episode_number),
            url: 'vidnest://tv/' + p.id + '/' + s.n + '/' + e.episode_number });
        });
      });
      base.episodes = eps;
      return base;
    });
  }).catch(function () { return null; });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d ? d.episodes : []; });
}

// ── Stream resolution ────────────────────────────────────────────────────────
function getVideoSources(episodeUrl, opts) {
  var p = _parse(episodeUrl);
  if (!p) return Promise.resolve([]);

  var apiUrl;
  if (p.kind === 'movie') {
    apiUrl = VN_BASE + '/moviebox/movie/' + p.id;
  } else {
    apiUrl = VN_BASE + '/moviebox/tv/' + p.id + '/' + p.season + '/' + p.episode;
  }

  return _vnFetch(apiUrl).then(function (data) {
    return _toSources(data, 'VidNest');
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return getVideoSources('vidnest://movie/438631', {}).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  });
}
