// AniFlow (api.aniflow.cc) — anime, every server and every audio language.
//
// AniFlow publishes an open player API ("pull clean HLS .m3u8 manifests") keyed
// by AniList id, so no scraping or token is needed. Catalogue and episode
// counts come from AniList's public GraphQL API.
//
//   search / home / detail : graphql.anilist.co
//   streams                : GET /api/anime/play?anilistId=ID&episode=N&audio=ja
//                            -> one call returns EVERY server (Katana sub/dub/
//                               multi, Yuri, Zuri…) with its audio tracks and
//                               subtitle languages.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'aniflow';
var SITE = 'https://api.aniflow.cc';
var ANILIST = 'https://graphql.anilist.co';
var UA = YL.UA;

function getInfo() {
  return { name: 'AniFlow', lang: 'multi', baseUrl: SITE,
    logo: SITE + '/logo.svg', type: 'anime', version: '1.0.0' };
}

var _trim = YL.trim;

// ── AniList ─────────────────────────────────────────────────────────────────
var _MEDIA = 'id title{romaji english} coverImage{extraLarge large} '
  + 'bannerImage format status episodes';

function _gql(query, variables) {
  var body = JSON.stringify({ query: query, variables: variables || {} });
  return YL.getJson(ANILIST, { method: 'POST', body: body,
    headers: { 'Content-Type': 'application/json' }, ttl: 60000 });
}

function _title(m) {
  var t = (m && m.title) || {};
  return _trim(t.english || t.romaji || '');
}

function _card(m) {
  if (!m || !m.id) return null;
  var url = 'aniflow://anime/' + m.id;
  var c = m.coverImage || {};
  return { id: url, title: _title(m), url: url,
    cover: c.extraLarge || c.large || null, type: 'anime', sourceId: SOURCE_ID };
}

function _cards(j) {
  var list = (j && j.data && j.data.Page && j.data.Page.media) || [];
  return list.map(_card).filter(function (c) { return c && c.title; });
}

function _page(sort, page, extra) {
  var q = 'query($p:Int,$s:[MediaSort]){Page(page:$p,perPage:24){media(type:ANIME,'
    + 'isAdult:false,sort:$s' + (extra || '') + '){' + _MEDIA + '}}}';
  return _gql(q, { p: page || 1, s: sort }).then(_cards);
}

var _ROWS = [
  { id: 'trending', title: 'Trending Now', sort: ['TRENDING_DESC'], extra: '' },
  { id: 'airing', title: 'Airing This Season', sort: ['POPULARITY_DESC'],
    extra: ',status:RELEASING' },
  { id: 'popular', title: 'All-Time Popular', sort: ['POPULARITY_DESC'], extra: '' },
  { id: 'top', title: 'Top Rated', sort: ['SCORE_DESC'], extra: '' },
  { id: 'movies', title: 'Anime Movies', sort: ['POPULARITY_DESC'],
    extra: ',format:MOVIE' }
];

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

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var gql = 'query($q:String,$p:Int){Page(page:$p,perPage:24){media(type:ANIME,'
    + 'isAdult:false,search:$q,sort:SEARCH_MATCH){' + _MEDIA + '}}}';
  return _gql(gql, { q: q, p: page || 1 }).then(_cards).catch(function () { return []; });
}

function _anilistId(url) {
  var m = String(url).match(/anime\/(\d+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var id = _anilistId(url);
  if (!id) return Promise.resolve(null);
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){' + _MEDIA
    + ' description(asHtml:false) genres studios(isMain:true){nodes{name}} '
    + 'nextAiringEpisode{episode} streamingEpisodes{title thumbnail} '
    + 'idMal}}';
  return _gql(gql, { id: parseInt(id, 10) }).then(function (j) {
    var m = j && j.data && j.data.Media;
    if (!m) return null;
    var released = m.nextAiringEpisode && m.nextAiringEpisode.episode
      ? m.nextAiringEpisode.episode - 1 : (m.episodes || 0);
    if (!released && m.format === 'MOVIE') released = 1;
    var titles = {};
    (m.streamingEpisodes || []).forEach(function (s) {
      var mm = String(s.title || '').match(/Episode\s+(\d+)\s*-\s*(.+)$/i);
      if (mm) titles[mm[1]] = { name: mm[2], thumb: s.thumbnail };
    });
    var eps = [];
    for (var n = 1; n <= released; n++) {
      var t = titles[n] || {};
      eps.push({ id: 'ep-' + n, number: n, url: 'aniflow://anime/' + id + '/' + n,
        title: t.name ? ('Episode ' + n + ' – ' + t.name) : ('Episode ' + n),
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'aniflow://anime/' + id, url: 'aniflow://anime/' + id,
      title: _title(m), cover: c.extraLarge || c.large || null,
      banner: m.bannerImage || null,
      description: _trim(String(m.description || '').replace(/<[^>]+>/g, ' ')),
      status: m.status === 'RELEASING' ? 'ongoing' : 'completed',
      genres: m.genres || [],
      studios: ((m.studios && m.studios.nodes) || []).map(function (s) { return s.name; }),
      type: 'anime', sourceId: SOURCE_ID, episodes: eps };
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

// Map one AniFlow play payload to every playable stream it lists.
function _toSources(d, fallbackLang) {
  var top = _subs(d.subtitles);
  var out = [];
  (d.sources || []).forEach(function (s) {
    var url = YL.abs(SITE, s.videoUrl || s.m3u8);
    if (!url || s.isHls === false) return;
    var type = String(s.audio || s.type || '').toLowerCase();
    var kind = type === 'dub' ? 'dub' : (type === 'raw' ? 'raw' : 'sub');
    var tracks = s.audioTracks || [];
    var def = tracks.filter(function (t) { return t['default']; })[0] || tracks[0];
    var lang = YL.langCode(s.language) || (def && YL.langCode(def.lang))
      || (kind === 'dub' ? 'en' : (fallbackLang || 'ja'));
    var multi = !s.language && tracks.length > 1;
    var tag = s.language ? s.language
      : (multi ? 'Multi-audio' : (kind === 'dub' ? 'Dub' : 'Sub'));
    var own = _subs(s.subtitles);
    out.push({ url: url, quality: YL.quality(s.quality),
      label: (s.serverName || s.server || 'AniFlow') + ' · ' + tag,
      container: 'hls', kind: kind, audioLang: lang,
      subtitles: own.length ? own : top });
  });
  return out;
}

function getVideoSources(episodeUrl, opts) {
  var m = String(episodeUrl).match(/anime\/(\d+)\/(\d+)/);
  if (!m) return Promise.resolve([]);
  var api = SITE + '/api/anime/play?anilistId=' + m[1] + '&episode=' + m[2] + '&audio=ja';
  return YL.getJson(api, { timeoutMs: 6500, retries: 0 }).then(function (d) {
    if (!d || !d.success) return [];
    return _toSources(d, 'ja');
  });
}

// Health probe: resolves {ok, ms, sources}. Used by tests and the app's source checks.
function getHealth() {
  var t = Date.now();
  return YL.getJson(SITE + '/api/anime/play?anilistId=16498&episode=1&audio=ja', { timeoutMs: 20000, retries: 0 }).then(function (d) {
    var n = d && d.success && d.sources ? d.sources.length : 0;
    return { ok: n > 0, ms: Date.now() - t, sources: n };
  });
}
