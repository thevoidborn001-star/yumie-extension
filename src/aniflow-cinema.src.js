// AniFlow Cinema (api.aniflow.cc) — movies and TV in many audio languages.
//
// Same open AniFlow API as the anime provider, keyed by TMDB id:
//   GET /api/movie/play?tmdbId=ID&audio=en
//   GET /api/tv/play?tmdbId=ID&season=S&episode=E&audio=en
// One response lists every server with its audio language (Hindi, Tamil,
// Telugu, Kannada, English, Italian…) and subtitle tracks. Catalogue, artwork
// and episode lists come from TMDB; the host attaches the TMDB key.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'aniflow-cinema';
var SITE = 'https://api.aniflow.cc';
var TMDB = 'https://api.themoviedb.org/3';
var POSTER = 'https://image.tmdb.org/t/p/w500';
var BACKDROP = 'https://image.tmdb.org/t/p/w1280';
var STILL = 'https://image.tmdb.org/t/p/w300';
var UA = YL.UA;

function getInfo() {
  return { name: 'AniFlow Cinema', lang: 'multi', baseUrl: SITE,
    logo: SITE + '/logo.svg', type: 'movie', version: '1.0.0' };
}

var _trim = YL.trim;

function _tj(path) { return YL.getJson(TMDB + path, { ttl: 120000 }); }

function _card(it, kind) {
  if (!it || !it.id) return null;
  kind = kind || (it.media_type === 'tv' ? 'tv' : 'movie');
  if (it.media_type && it.media_type !== 'movie' && it.media_type !== 'tv') return null;
  var title = _trim(it.title || it.name);
  if (!title) return null;
  var url = 'aniflow://' + kind + '/' + it.id;
  return { id: url, title: title, url: url, type: 'movie', sourceId: SOURCE_ID,
    cover: it.poster_path ? POSTER + it.poster_path : null };
}

function _cards(j, kind) {
  return ((j && j.results) || []).map(function (it) { return _card(it, kind); })
    .filter(Boolean);
}

var _ROWS = [
  { id: 'trending', title: 'Trending Today', path: '/trending/all/day', kind: null },
  { id: 'movies', title: 'Popular Movies', path: '/movie/popular', kind: 'movie' },
  { id: 'shows', title: 'Popular TV Shows', path: '/tv/popular', kind: 'tv' },
  { id: 'toprated-m', title: 'Top Rated Movies', path: '/movie/top_rated', kind: 'movie' },
  { id: 'toprated-t', title: 'Top Rated TV', path: '/tv/top_rated', kind: 'tv' },
  { id: 'now', title: 'In Theatres', path: '/movie/now_playing', kind: 'movie' }
];

function getHome(opts) {
  return Promise.all(_ROWS.map(function (r) {
    return _tj(r.path + '?page=1').then(function (j) {
      return { title: r.title, id: r.id, items: _cards(j, r.kind) };
    }).catch(function () { return { title: r.title, id: r.id, items: [] }; });
  })).then(function (rows) {
    return rows.filter(function (r) { return r.items.length; });
  });
}

function getHomePage(rowId, page, opts) {
  var r = _ROWS.filter(function (x) { return x.id === rowId; })[0];
  if (!r || page < 2) return Promise.resolve([]);
  return _tj(r.path + '?page=' + page).then(function (j) { return _cards(j, r.kind); })
    .catch(function () { return []; });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _tj('/search/multi?include_adult=false&query=' + encodeURIComponent(q)
    + '&page=' + (page || 1)).then(function (j) { return _cards(j, null); })
    .catch(function () { return []; });
}

function _parse(url) {
  var m = String(url).match(/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?/);
  return m ? { kind: m[1], id: m[2], season: m[3], episode: m[4] } : null;
}

function getDetail(url, opts) {
  var p = _parse(url);
  if (!p) return Promise.resolve(null);
  var tv = p.kind === 'tv';
  return _tj('/' + p.kind + '/' + p.id).then(function (info) {
    if (!info) return null;
    var base = { id: 'aniflow://' + p.kind + '/' + p.id,
      url: 'aniflow://' + p.kind + '/' + p.id,
      title: _trim(info.title || info.name),
      cover: info.poster_path ? POSTER + info.poster_path : null,
      banner: info.backdrop_path ? BACKDROP + info.backdrop_path : null,
      description: _trim(info.overview),
      status: info.status === 'Ended' || info.status === 'Released' ? 'completed' : 'ongoing',
      genres: (info.genres || []).map(function (g) { return g.name; }),
      studios: (info.production_companies || []).slice(0, 3)
        .map(function (c) { return c.name; }),
      type: 'movie', sourceId: SOURCE_ID,
      tmdbId: parseInt(p.id, 10), tmdbIsTv: tv, episodes: [] };
    if (!tv) {
      base.episodes = [{ id: 'movie', number: 1, title: base.title,
        url: 'aniflow://movie/' + p.id, date: info.release_date || null }];
      return base;
    }
    var seasons = (info.seasons || []).filter(function (s) { return s.season_number > 0; });
    return Promise.all(seasons.map(function (s) {
      return _tj('/tv/' + p.id + '/season/' + s.season_number).then(function (sj) {
        return { n: s.season_number, eps: (sj && sj.episodes) || [] };
      });
    })).then(function (all) {
      var today = new Date().toISOString().slice(0, 10);
      var eps = [];
      all.forEach(function (s) {
        s.eps.forEach(function (e) {
          if (e.air_date && e.air_date > today) return; // unreleased
          eps.push({ id: 's' + s.n + 'e' + e.episode_number, season: s.n,
            number: e.episode_number,
            title: _trim(e.name) || ('Episode ' + e.episode_number),
            cover: e.still_path ? STILL + e.still_path : null,
            description: _trim(e.overview), date: e.air_date || null,
            url: 'aniflow://tv/' + p.id + '/' + s.n + '/' + e.episode_number });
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

// ── Streams ─────────────────────────────────────────────────────────────────
function _subs(list) {
  return YL.subs(SITE, list, function (s) {
    var l = String(s.language || '').toLowerCase();
    return { url: s.url, lang: l === 'other' ? '' : l, label: s.label, isDefault: s['default'] };
  });
}

function _toSources(d) {
  var top = _subs(d.subtitles);
  var out = [];
  (d.sources || []).forEach(function (s) {
    var url = YL.abs(SITE, s.videoUrl || s.m3u8);
    if (!url || s.isHls === false) return;
    var tracks = s.audioTracks || [];
    // A master playlist can carry several audio tracks (the player lists them
    // all); name it for the one the request made default.
    var multi = !s.language && tracks.length > 1;
    var def = tracks.filter(function (t) { return t['default']; })[0] || tracks[0];
    var lang = YL.langCode(s.language) || (def && YL.langCode(def.lang)) || 'en';
    var langName = s.language ? s.language
      : (multi ? 'Multi-audio' : ((def && def.name) || YL.langName(lang)));
    var kind = String(s.audio || s.type || '').toLowerCase() === 'dub' ? 'dub' : 'sub';
    var own = _subs(s.subtitles);
    out.push({ url: url, quality: YL.quality(s.quality),
      label: (s.serverName || s.server || 'AniFlow') + ' · ' + langName
        + (s.isHevc ? ' · HEVC' : ''),
      container: 'hls', kind: kind, audioLang: lang,
      subtitles: own.length ? own : top });
  });
  return out;
}

function getVideoSources(episodeUrl, opts) {
  var p = _parse(episodeUrl);
  if (!p) return Promise.resolve([]);
  var api = p.kind === 'tv'
    ? SITE + '/api/tv/play?tmdbId=' + p.id + '&season=' + p.season + '&episode=' + p.episode + '&audio=en'
    : SITE + '/api/movie/play?tmdbId=' + p.id + '&audio=en';
  return YL.getJson(api, { timeoutMs: 6500, retries: 0 }).then(function (d) {
    if (!d || !d.success) return [];
    return _toSources(d);
  });
}

// Health probe: resolves {ok, ms, sources}. Used by tests and the app's source checks.
function getHealth() {
  var t = Date.now();
  return YL.getJson(SITE + '/api/movie/play?tmdbId=438631&audio=en', { timeoutMs: 20000, retries: 0 }).then(function (d) {
    var n = d && d.success && d.sources ? d.sources.length : 0;
    return { ok: n > 0, ms: Date.now() - t, sources: n };
  });
}
