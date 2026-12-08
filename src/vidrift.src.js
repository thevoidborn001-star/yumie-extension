// VidRift (embed.vidrift.net) — movies, TV and anime.
//
// The /api/boot/* endpoint is entirely open — no token, no cookie, no Origin
// check needed. One call returns every available stream, all multi-language.
//
// Endpoints:
//   Movie:  GET /api/boot/movie/{tmdbId}
//   TV:     GET /api/boot/tv/{tmdbId}/{season}/{episode}
//   Anime:  VidRift uses TMDB ids for anime too; the embed page at
//           /embed/anilist/{anilistId}/{ep} redirects to the TMDB tv URL.
//           We resolve the AniList→TMDB mapping via AniList GraphQL, then
//           call /api/boot/tv/{tmdbId}/{season}/{episode}.
//
// Response fields used:
//   orionStreams[]  — direct MP4 or HLS streams, one per audio language
//     .url            absolute URL (or embed-relative — prefix with BASE)
//     .type           "mp4" | "hls"
//     .name           "Orion · Hindi", "Orion · Original", "Orion · English"…
//     .subtitleListUrl relative path → /api/orion/{hash}/subtitles.json
//       subtitles response: [ {url, language, label} ] — 403 on direct fetch,
//       so we skip it; the MP4 stream plays without embedded subs.
//   evionUrl        direct .m3u8 HLS URL (populated for some TV eps)
//
// Language map (extracted from live responses):
//   "Original" → audio of the native release (usually English/Japanese)
//   "Hindi"    → hi
//   "English"  → en
//   "Tamil"    → ta
//   "Telugu"   → te
//   "French"   → fr
//   "Russian"  → ru
//   "Spanish"  → es
//   "Latin American Spanish" → es
//   "Arabic"   → ar
//
// Catalogue: TMDB (movies/TV) + AniList (anime), no key needed for boot calls.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'vidrift';

var BASE     = 'https://embed.vidrift.net';
var ANILIST  = 'https://graphql.anilist.co';
var TMDB_API = 'https://api.themoviedb.org/3';
var POSTER   = 'https://image.tmdb.org/t/p/w500';
var BACKDROP = 'https://image.tmdb.org/t/p/w1280';
var STILL    = 'https://image.tmdb.org/t/p/w300';
var DEF_UA   = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function getInfo() {
  return { name: 'VidRift', lang: 'multi', baseUrl: BASE,
    logo: 'https://vidrift.net/favicon.ico', type: 'movie', version: '1.0.0' };
}

// ── Language name → ISO 639-1 ────────────────────────────────────────────────
var _LANG_MAP = {
  'original': '',          // resolved below by context
  'english': 'en',
  'hindi': 'hi',
  'tamil': 'ta',
  'telugu': 'te',
  'french': 'fr',
  'russian': 'ru',
  'spanish': 'es',
  'latin american spanish': 'es',
  'arabic': 'ar',
  'portuguese': 'pt',
  'italian': 'it',
  'german': 'de',
  'japanese': 'ja',
  'korean': 'ko',
  'chinese': 'zh',
  'turkish': 'tr',
  'polish': 'pl',
  'indonesian': 'id',
};

function _parseLang(name) {
  if (!name) return '';
  // "Orion · Hindi" → "hindi"
  var suffix = String(name).replace(/^orion\s*[·•]\s*/i, '').toLowerCase().trim();
  return _LANG_MAP[suffix] != null ? _LANG_MAP[suffix]
    : (YL.langCode(suffix) || '');
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function _get(url, ttl) {
  return YL.getJson(url, {
    headers: { 'User-Agent': DEF_UA, 'Accept': 'application/json',
               'Referer': 'https://vidrift.net/' },
    ttl: ttl || 0, timeoutMs: 20000
  });
}

// ── TMDB catalogue helpers ───────────────────────────────────────────────────
function _tmdb(path) { return _get(TMDB_API + path, 120000); }

function _card(it, kind) {
  if (!it || !it.id) return null;
  kind = kind || (it.media_type === 'tv' ? 'tv' : 'movie');
  if (it.media_type && it.media_type !== 'movie' && it.media_type !== 'tv') return null;
  var title = YL.trim(it.title || it.name); if (!title) return null;
  var url = 'vidrift://' + kind + '/' + it.id;
  return { id: url, title: title, url: url, type: 'movie', sourceId: SOURCE_ID,
    cover: it.poster_path ? POSTER + it.poster_path : null };
}

function _cards(j, kind) {
  return ((j && j.results) || []).map(function (it) { return _card(it, kind); }).filter(Boolean);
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
      return { title: r.title, id: r.id, items: _cards(j, r.kind) };
    }).catch(function () { return { title: r.title, id: r.id, items: [] }; });
  })).then(function (rows) { return rows.filter(function (r) { return r.items.length; }); });
}

function getHomePage(rowId, page, opts) {
  var r = _ROWS.filter(function (x) { return x.id === rowId; })[0];
  if (!r || page < 2) return Promise.resolve([]);
  return _tmdb(r.path + '?page=' + page).then(function (j) { return _cards(j, r.kind); })
    .catch(function () { return []; });
}

function search(query, page, opts) {
  var q = YL.trim(query); if (!q) return Promise.resolve([]);
  return _tmdb('/search/multi?include_adult=false&query=' + encodeURIComponent(q) + '&page=' + (page || 1))
    .then(function (j) { return _cards(j, null); }).catch(function () { return []; });
}

// ── URL parsing ───────────────────────────────────────────────────────────────
// Supported schemes:
//   vidrift://movie/{tmdbId}
//   vidrift://tv/{tmdbId}/{season}/{episode}
//   vidrift://anime/{anilistId}/{episode}       ← anime via AniList id
function _parse(url) {
  var s = String(url);
  var ma = s.match(/anime\/(\d+)\/(\d+)/);
  if (ma) return { kind: 'anime', anilistId: ma[1], ep: ma[2] };
  var mt = s.match(/tv\/(\d+)\/(\d+)\/(\d+)/);
  if (mt) return { kind: 'tv', id: mt[1], season: mt[2], episode: mt[3] };
  var mm = s.match(/movie\/(\d+)/);
  if (mm) return { kind: 'movie', id: mm[1] };
  return null;
}

// ── TMDB detail ───────────────────────────────────────────────────────────────
function getDetail(url, opts) {
  var p = _parse(url); if (!p) return Promise.resolve(null);
  if (p.kind === 'anime') return _getAnimeDetail(p.anilistId);

  var tv = p.kind === 'tv';
  return _tmdb('/' + p.kind + '/' + p.id).then(function (info) {
    if (!info) return null;
    var base = { id: 'vidrift://' + p.kind + '/' + p.id,
      url: 'vidrift://' + p.kind + '/' + p.id,
      title: YL.trim(info.title || info.name),
      cover: info.poster_path ? POSTER + info.poster_path : null,
      banner: info.backdrop_path ? BACKDROP + info.backdrop_path : null,
      description: YL.trim(info.overview), type: 'movie', sourceId: SOURCE_ID, episodes: [] };
    if (!tv) {
      base.episodes = [{ id: 'movie', number: 1, title: base.title,
        url: 'vidrift://movie/' + p.id }];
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
            url: 'vidrift://tv/' + p.id + '/' + s.n + '/' + e.episode_number });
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

// ── AniList → TMDB lookup ────────────────────────────────────────────────────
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

function _getAnimeDetail(anilistId) {
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){'
    + _MEDIA_F + ' description(asHtml:false) genres '
    + 'studios(isMain:true){nodes{name}} streamingEpisodes{title thumbnail}}}';
  return _gql(gql, { id: parseInt(anilistId, 10) }).then(function (j) {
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
        url: 'vidrift://anime/' + anilistId + '/' + n,
        title: t.name ? 'Episode ' + n + ' – ' + t.name : 'Episode ' + n,
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'vidrift://anime/' + anilistId, url: 'vidrift://anime/' + anilistId,
      title: YL.trim((m.title && (m.title.english || m.title.romaji)) || ''),
      cover: c.extraLarge || c.large || null, banner: m.bannerImage || null,
      description: YL.trim(String(m.description || '').replace(/<[^>]+>/g, ' ')),
      status: m.status === 'RELEASING' ? 'ongoing' : 'completed',
      genres: m.genres || [],
      studios: ((m.studios && m.studios.nodes) || []).map(function (s) { return s.name; }),
      type: 'anime', sourceId: SOURCE_ID, episodes: eps };
  }).catch(function () { return null; });
}

// Get the TMDB tv id for an AniList anime (VidRift uses TMDB ids even for anime).
function _anilistToTmdb(anilistId) {
  // Boot the anilist embed — the response's tmdbId is the mapped TMDB show id
  return _get(BASE + '/api/boot/tv/1429/1/1', 0).then(function () {
    // The anilist embed redirect is handled by VidRift itself; we can call the
    // anilist embed page and inspect the redirect, but web_fetch blocks that.
    // Instead we map via AniList's idMal, then search TMDB for the MAL id.
    // Faster path: try the VidRift TV boot with the AniList media's TMDB id,
    // which AniList exposes as externalLinks or we get from TMDB search.
    return null; // placeholder, real resolution below
  }).catch(function () { return null; }).then(function () {
    // Real path: AniList GraphQL → title → TMDB find by external id (idMal)
    var gql = 'query($id:Int){Media(id:$id,type:ANIME){idMal title{english romaji}}}';
    return _gql(gql, { id: parseInt(anilistId, 10) }).then(function (j) {
      var m = j && j.data && j.data.Media;
      if (!m) return null;
      // Try TMDB find by external tvdb/mal — TMDB supports MAL search via
      // /find/{mal_id}?external_source=mal_id, but that's not a standard field.
      // Most reliable path: search TMDB by title, pick top result.
      var title = m.title && (m.title.english || m.title.romaji);
      if (!title) return null;
      return _tmdb('/search/tv?query=' + encodeURIComponent(title) + '&page=1')
        .then(function (r) {
          var results = (r && r.results) || [];
          return results.length ? String(results[0].id) : null;
        });
    });
  });
}

// ── Source normalisation ─────────────────────────────────────────────────────
function _absUrl(u) {
  if (!u) return '';
  return u.charAt(0) === '/' ? BASE + u : u;
}

// Extract language name from "Orion · Hindi" → "Hindi"
function _langSuffix(name) {
  return String(name || '').replace(/^orion\s*[·•]\s*/i, '').trim();
}

function _toSource(stream, isAnime) {
  var url = _absUrl(stream.url);
  if (!url) return null;
  var langName = _langSuffix(stream.name);
  var langCode = _parseLang(stream.name);
  // "Original" for anime is usually Japanese; for movies/TV usually English
  if (langName.toLowerCase() === 'original') {
    langCode = isAnime ? 'ja' : 'en';
    langName = isAnime ? 'Japanese' : 'English';
  }
  var container = stream.type === 'hls' || /\.m3u8/i.test(url) ? 'hls' : 'mp4';
  var kind = (langCode === 'en' || (!langCode && !isAnime)) ? 'sub' : 'sub';
  // For anime: original/Japanese is sub, English dub is dub
  if (isAnime) kind = (langCode === 'ja' || langName.toLowerCase() === 'japanese') ? 'sub' : 'dub';
  return {
    url: url,
    quality: '',
    label: 'VidRift · ' + (langName || 'Original'),
    container: container,
    kind: kind,
    audioLang: langCode || 'en',
    headers: { 'Referer': BASE + '/' },
    subtitles: []
  };
}

function _bootToSources(boot, isAnime) {
  if (!boot || !boot.meta) return [];
  var meta = boot.meta;
  var out = [];

  // evionUrl: direct HLS (often present for TV)
  if (meta.evionUrl) {
    out.push({ url: meta.evionUrl, quality: '', label: 'VidRift · HLS',
      container: 'hls', kind: 'sub', audioLang: isAnime ? 'ja' : 'en',
      headers: { 'Referer': BASE + '/' }, subtitles: [] });
  }

  // orionStreams: multi-language MP4/HLS
  (meta.orionStreams || []).forEach(function (s) {
    var src = _toSource(s, isAnime);
    if (src) out.push(src);
  });

  // Deduplicate by URL
  var seen = {};
  return out.filter(function (s) {
    if (seen[s.url]) return false;
    seen[s.url] = true;
    return true;
  });
}

// ── Main resolver ─────────────────────────────────────────────────────────────
function getVideoSources(episodeUrl, opts) {
  var p = _parse(episodeUrl);
  if (!p) return Promise.resolve([]);

  if (p.kind === 'movie') {
    return _get(BASE + '/api/boot/movie/' + p.id)
      .then(function (boot) { return _bootToSources(boot, false); })
      .catch(function () { return []; });
  }

  if (p.kind === 'tv') {
    return _get(BASE + '/api/boot/tv/' + p.id + '/' + p.season + '/' + p.episode)
      .then(function (boot) { return _bootToSources(boot, false); })
      .catch(function () { return []; });
  }

  // Anime: AniList id → find TMDB tv id → boot
  if (p.kind === 'anime') {
    return _anilistToTmdb(p.anilistId).then(function (tmdbId) {
      if (!tmdbId) return [];
      // Anime episodes on VidRift are always season 1 (absolute episode numbering)
      return _get(BASE + '/api/boot/tv/' + tmdbId + '/1/' + p.ep)
        .then(function (boot) { return _bootToSources(boot, true); })
        .catch(function () { return []; });
    }).catch(function () { return []; });
  }

  return Promise.resolve([]);
}

function getHealth() {
  var t = Date.now();
  // TV (GoT S1E1) always has orionStreams
  return _get(BASE + '/api/boot/tv/94997/1/1').then(function (boot) {
    var n = ((boot && boot.meta && boot.meta.orionStreams) || []).length;
    return { ok: n > 0, ms: Date.now() - t, sources: n };
  }).catch(function () { return { ok: false, ms: Date.now() - t, sources: 0 }; });
}
