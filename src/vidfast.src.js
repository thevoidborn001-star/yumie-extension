// VidFast (vidfast.vc) — movies and TV shows.
//
// Scraping flow (reverse-engineered from yogesh-hacker/MediaVanced + Alas-3/alas-plugins):
//
//   Step 1 — Fetch page, extract encrypted token
//     GET https://vidfast.vc/movie/{imdbId}
//     GET https://vidfast.vc/tv/{imdbId}/{season}/{episode}
//     → HTML contains embedded JSON: "en":"<RAW_DATA>"
//
//   Step 2 — Get route config (Cloudflare Worker, live and public)
//     GET https://vidfast.yogeshkumarjamre1.workers.dev/route-config
//     → { data: { static_path, server_path, stream_path }, headers: { Referer, User-Agent, X-CSRF-Token, X-Requested-With } }
//
//   Step 3 — Generate encrypted payload (delegated to the same worker)
//     POST https://vidfast.yogeshkumarjamre1.workers.dev/generate
//     Body: { siteData: "<RAW_DATA>" }
//     → { payload: "<SERVERS_TOKEN>" }
//
//   Step 4 — Get server list
//     POST https://vidfast.vc/{static_path}/{server_path}/{SERVERS_TOKEN}
//     Headers from route-config
//     → Encrypted response
//
//   Step 5 — Decrypt servers response
//     POST https://vidfast.yogeshkumarjamre1.workers.dev/decrypt
//     Body: { response: "<encrypted>" }
//     → { data: [{ name, data: "<SERVER_ID>" }] }
//
//   Step 6 — Get stream for each server
//     POST https://vidfast.vc/{static_path}/{stream_path}/{SERVER_ID}
//     Headers from route-config
//     → Encrypted response
//
//   Step 7 — Decrypt stream response
//     POST https://vidfast.yogeshkumarjamre1.workers.dev/decrypt
//     Body: { response: "<encrypted>" }
//     → { data: { url: "https://…/master.m3u8", tracks: [{file, label, kind}] } }
//
//   IMDB id: fetched from TMDB /movie/{tmdbId} or /tv/{tmdbId}/external_ids
//   Catalogue: TMDB (public REST API, key injected by host).

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'vidfast';

var VF_SITE    = 'https://vidfast.vc';
var VF_WORKER  = 'https://vidfast.yogeshkumarjamre1.workers.dev';
var TMDB_API   = 'https://api.themoviedb.org/3';
var POSTER     = 'https://image.tmdb.org/t/p/w500';
var BACKDROP   = 'https://image.tmdb.org/t/p/w1280';
var STILL      = 'https://image.tmdb.org/t/p/w300';

function getInfo() {
  return { name: 'VidFast', lang: 'en', baseUrl: VF_SITE,
    logo: VF_SITE + '/favicon.ico', type: 'movie', version: '1.0.0' };
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function _get(url, hdrs) {
  return fetch(url, { headers: Object.assign({ Accept: 'application/json' }, hdrs || {}), timeoutMs: 20000 })
    .then(function (r) {
      if (r.status < 200 || r.status >= 300) return null;
      try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
    }).catch(function () { return null; });
}

function _post(url, body, hdrs) {
  return fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, hdrs || {}),
    body: JSON.stringify(body),
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  }).catch(function () { return null; });
}

function _postText(url, body, hdrs) {
  return fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', Accept: '*/*' }, hdrs || {}),
    body: JSON.stringify(body),
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) return null;
    return r.body || '';
  }).catch(function () { return null; });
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
  var url = 'vidfast://' + kind + '/' + it.id;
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
  { id: 'toprated', title: 'Top Rated Movies',  path: '/movie/top_rated',   kind: 'movie' },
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
    var base = { id: 'vidfast://' + p.kind + '/' + p.id,
      url: 'vidfast://' + p.kind + '/' + p.id,
      title: YL.trim(info.title || info.name),
      cover: info.poster_path ? POSTER + info.poster_path : null,
      banner: info.backdrop_path ? BACKDROP + info.backdrop_path : null,
      description: YL.trim(info.overview),
      type: 'movie', sourceId: SOURCE_ID, episodes: [] };
    if (!tv) {
      base.episodes = [{ id: 'movie', number: 1, title: base.title,
        url: 'vidfast://movie/' + p.id }];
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
            cover: e.still_path ? STILL + e.still_path : null,
            url: 'vidfast://tv/' + p.id + '/' + s.n + '/' + e.episode_number });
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

// ── IMDB id lookup ────────────────────────────────────────────────────────────
function _getImdb(tmdbId, kind) {
  if (kind === 'movie') {
    return _tmdb('/movie/' + tmdbId).then(function (d) { return d && d.imdb_id ? d.imdb_id : null; });
  }
  return _tmdb('/tv/' + tmdbId + '/external_ids').then(function (d) { return d && d.imdb_id ? d.imdb_id : null; });
}

// ── Core stream resolver ──────────────────────────────────────────────────────
function _subs(tracks) {
  return YL.subs(VF_SITE, tracks || [], function (t) {
    if (!t || t.kind !== 'captions' || !t.file) return null;
    return { url: t.file, lang: t.label || '', label: t.label || '', isDefault: false };
  });
}

function _extractToken(html) {
  // Try escaped JSON first: \"en\":\"VALUE\"
  var m = String(html).match(/\\"en\\":\\"([^"]+)\\"/);
  if (m) return m[1];
  // Try plain JSON: "en":"VALUE"
  m = String(html).match(/"en"\s*:\s*"([^"]+)"/);
  return m ? m[1] : null;
}

function _resolveStream(imdbId, isTv, season, episode) {
  // Step 1: get page HTML and extract token
  var pageUrl = isTv
    ? VF_SITE + '/tv/' + imdbId + '/' + Number(season) + '/' + Number(episode)
    : VF_SITE + '/movie/' + imdbId;

  var routeConfig;

  // Steps 2+3+4+5+6+7: use the worker for encryption/decryption
  return fetch(pageUrl, {
    headers: { 'User-Agent': YL.UA, 'Referer': VF_SITE + '/', Accept: 'text/html,*/*' },
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) throw new Error('VidFast: page ' + r.status);
    var token = _extractToken(r.body || '');
    if (!token) throw new Error('VidFast: token not found in page');
    return token;
  }).then(function (siteData) {
    // Step 2: route config
    return _get(VF_WORKER + '/route-config').then(function (cfg) {
      if (!cfg || !cfg.data) throw new Error('VidFast: no route config');
      routeConfig = cfg;
      // Step 3: generate encrypted payload
      return _post(VF_WORKER + '/generate', { siteData: siteData });
    });
  }).then(function (gen) {
    if (!gen || !gen.payload) throw new Error('VidFast: no payload from /generate');
    var rc = routeConfig.data;
    var hdrs = routeConfig.headers || {};
    var serversUrl = VF_SITE + '/' + rc.static_path + '/' + rc.server_path + '/' + gen.payload;
    // Step 4: get encrypted server list
    return _postText(serversUrl, {}, hdrs).then(function (encServers) {
      if (!encServers) throw new Error('VidFast: no servers response');
      // Step 5: decrypt
      return _post(VF_WORKER + '/decrypt', { response: encServers });
    }).then(function (decServers) {
      var servers = (decServers && decServers.data) ? decServers.data : null;
      if (!Array.isArray(servers) || servers.length === 0) throw new Error('VidFast: no servers');

      // Step 6+7: try each server, collect all working streams
      return Promise.all(servers.map(function (serverObj) {
        var serverId = serverObj && serverObj.data;
        if (!serverId) return Promise.resolve(null);
        var streamUrl = VF_SITE + '/' + rc.static_path + '/' + rc.stream_path + '/' + serverId;
        return _postText(streamUrl, {}, hdrs).then(function (encStream) {
          if (!encStream) return null;
          return _post(VF_WORKER + '/decrypt', { response: encStream });
        }).then(function (decStream) {
          var sd = decStream && decStream.data;
          if (!sd || !sd.url) return null;
          return {
            url: sd.url,
            quality: '',
            label: 'VidFast · ' + (serverObj.name || 'Server'),
            container: /\.mp4/i.test(sd.url) ? 'mp4' : 'hls',
            kind: 'sub', audioLang: 'en',
            headers: { 'Referer': VF_SITE + '/' },
            subtitles: _subs(sd.tracks)
          };
        }).catch(function () { return null; });
      }));
    });
  }).then(function (results) {
    return (results || []).filter(Boolean);
  });
}

function getVideoSources(episodeUrl, opts) {
  var p = _parse(episodeUrl);
  if (!p) return Promise.resolve([]);

  return _getImdb(p.id, p.kind).then(function (imdbId) {
    if (!imdbId) return [];
    return _resolveStream(imdbId, p.kind === 'tv', p.season, p.episode);
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return getVideoSources('vidfast://movie/438631', {}).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  });
}
