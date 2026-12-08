// Megavid (megavid.buzz) — anime, sub and dub.
//
// Clean JSON API — no scraping, no decryption:
//   GET /ani/{anilistId}/{ep}/{sub|dub}/source?axsv=loli
//        → { status: "ok", source: "https://…/master.m3u8",
//             type: "hls",
//             tracks: [{kind:"captions", file, label, default}] }
//   Fallback:
//   GET /mal/{malId}/{ep}/{sub|dub}/source?axsv=loli
//
// Catalogue from AniList GraphQL (public, no key required).

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'megavid';
var BASE = 'https://megavid.buzz/';
var ANILIST = 'https://graphql.anilist.co';
var MOB_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36';

function getInfo() {
  return { name: 'Megavid', lang: 'multi', baseUrl: BASE,
    logo: BASE + 'favicon.ico', type: 'anime', version: '1.0.0' };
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
  var url = 'megavid://anime/' + m.id;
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
        url: 'megavid://anime/' + id + '/' + n,
        title: t.name ? 'Episode ' + n + ' – ' + t.name : 'Episode ' + n,
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'megavid://anime/' + id, url: 'megavid://anime/' + id,
      title: _title(m), cover: c.extraLarge || c.large || null,
      banner: m.bannerImage || null,
      description: YL.trim(String(m.description || '').replace(/<[^>]+>/g, ' ')),
      status: m.status === 'RELEASING' ? 'ongoing' : 'completed',
      genres: m.genres || [],
      studios: ((m.studios && m.studios.nodes) || []).map(function (s) { return s.name; }),
      type: 'anime', sourceId: SOURCE_ID, episodes: eps };
  }).catch(function () { return null; });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d ? d.episodes : []; });
}

// ── MAL id helper ─────────────────────────────────────────────────────────────
function _getMalId(anilistId) {
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){idMal}}';
  return _gql(gql, { id: parseInt(anilistId, 10) })
    .then(function (j) {
      var v = j && j.data && j.data.Media && j.data.Media.idMal;
      return v ? String(v) : null;
    });
}

// ── Stream resolution ────────────────────────────────────────────────────────
function _reqJson(url) {
  return fetch(url, {
    headers: { 'User-Agent': MOB_UA, 'Referer': BASE, 'Accept': 'application/json' },
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  });
}

function _subs(tracks) {
  return YL.subs(BASE, tracks || [], function (t) {
    if (!t || t.kind !== 'captions' || !t.file) return null;
    return { url: t.file, lang: t.label || '', label: t.label || '', isDefault: !!t['default'] };
  });
}

function _resolveOne(anilistId, malId, ep, audio) {
  // Try AniList endpoint first, then MAL fallback
  var candidates = [
    BASE + 'ani/' + anilistId + '/' + ep + '/' + audio + '/source?axsv=loli'
  ];
  if (malId) candidates.push(BASE + 'mal/' + malId + '/' + ep + '/' + audio + '/source?axsv=loli');

  function tryNext(i) {
    if (i >= candidates.length) return Promise.resolve(null);
    return _reqJson(candidates[i]).then(function (data) {
      if (data && data.status === 'ok' && data.source) return data;
      return tryNext(i + 1);
    }).catch(function () { return tryNext(i + 1); });
  }

  return tryNext(0).then(function (data) {
    if (!data) throw new Error('Megavid: no source');
    return {
      url: data.source,
      quality: '',
      label: 'Megavid · ' + (audio === 'dub' ? 'Dub' : 'Sub'),
      container: data.type === 'hls' || /\.m3u8/i.test(data.source) ? 'hls' : 'mp4',
      kind: audio === 'dub' ? 'dub' : 'sub',
      audioLang: audio === 'dub' ? 'en' : 'ja',
      headers: { 'Referer': BASE },
      subtitles: _subs(data.tracks)
    };
  });
}

function getVideoSources(episodeUrl, opts) {
  var m = String(episodeUrl).match(/anime\/(\d+)\/(\d+)/);
  if (!m) return Promise.resolve([]);
  var anilistId = m[1];
  var ep = m[2];

  return _getMalId(anilistId).then(function (malId) {
    return Promise.all(['sub', 'dub'].map(function (audio) {
      return _resolveOne(anilistId, malId, ep, audio).catch(function () { return null; });
    }));
  }).then(function (results) {
    return results.filter(Boolean);
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return getVideoSources('megavid://anime/16498/1', {}).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  });
}
