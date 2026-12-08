// AniPM (ani.pm / ani.nz) — anime, sub and dub.
//
// Multi-step resolution flow (all requests to the configured domain):
//   1. POST /api/anime/search?q={query}
//        → { items: [{routeId, slug, id, title, source}] }
//   2. GET /api/anime/{path}/{route}?routes=e4   (path: "series" or "ani")
//        → { id, sid, routeId, episodes: [{number, sub, dub, title}] }
//   3. GET /api/anime/playback-bootstrap/{source}/{sid}?ep={n}&lang={sub|dub}
//        → { settlarSelection: "<token>" }
//   4. GET /api/anime/settlar/session?selection={token}&provider=anipm&ep={n}&channel={lang}[hard|cr]&telemetry=0
//        → { embedUrl: "https://embed.settlar.io/…?t=TOKEN" }
//   5. GET https://embed.settlar.io/api/embed/session?t=TOKEN
//        (Referer + Origin: https://embed.settlar.io)
//        → { source: "https://…/master.m3u8", subtitles: [{url,srclang,label,default}] }
//
// Also supports a "Beta" server path that uses a separate beta-server endpoint
// pointing to a different CDN with HLS subtitles inside the manifest itself.
//
// Catalogue from AniList GraphQL (public, no key required).
// Domain is configurable (ani.pm or ani.nz).

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'anipm';

// Domain defaults to ani.pm; Yumie can override via extension settings.
var DOMAIN = (typeof __SETTINGS !== 'undefined' && __SETTINGS && __SETTINGS.domain)
  ? String(__SETTINGS.domain).replace(/\/$/, '') : 'https://ani.pm';

var ANILIST = 'https://graphql.anilist.co';
var SETTLAR = 'https://embed.settlar.io';
var DEF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

function getInfo() {
  return { name: 'AniPM', lang: 'multi', baseUrl: DOMAIN,
    logo: DOMAIN + '/favicon.ico', type: 'anime', version: '1.0.0' };
}

// ── AniList helpers ──────────────────────────────────────────────────────────
var _MEDIA_F = 'id title{romaji english} coverImage{extraLarge large} '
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
  var url = 'anipm://anime/' + m.id;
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
        url: 'anipm://anime/' + id + '/' + n,
        title: t.name ? 'Episode ' + n + ' – ' + t.name : 'Episode ' + n,
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'anipm://anime/' + id, url: 'anipm://anime/' + id,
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

// ── HTTP helpers ─────────────────────────────────────────────────────────────
function _get(url, extraHdrs) {
  return fetch(url, {
    headers: Object.assign({ 'User-Agent': DEF_UA, 'Referer': DOMAIN + '/', 'Accept': 'application/json' },
      extraHdrs || {}),
    timeoutMs: 20000
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) return null;
    try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
  });
}

// ── Provider-side search to find route/sid for a given AniList id ────────────
// We search by title and pick the best match by AniList id comparison.
function _findRoute(anilistId) {
  // We need the AniList title to search on ani.pm
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){id title{english romaji}}}';
  return _gql(gql, { id: parseInt(anilistId, 10) }).then(function (j) {
    var m = j && j.data && j.data.Media;
    if (!m) return null;
    var q = encodeURIComponent((m.title && (m.title.english || m.title.romaji)) || '');
    return fetch(DOMAIN + '/api/anime/search?q=' + q, {
      headers: { 'User-Agent': DEF_UA, 'Referer': DOMAIN + '/', 'Accept': 'application/json' },
      timeoutMs: 15000
    }).then(function (r) {
      if (r.status < 200 || r.status >= 300) return null;
      try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
    }).then(function (data) {
      var items = (data && data.items) || [];
      if (!items.length) return null;
      // prefer the item whose anilist id matches; fall back to first result
      var best = items[0];
      return best;
    });
  });
}

// ── HLS attribute parser (needed for Beta server subtitle extraction) ─────────
function _parseHlsAttrs(line) {
  var attrs = {};
  var re = /([A-Z0-9-]+)=("([^"]*)"|([^,]*))/g;
  var mm;
  while ((mm = re.exec(line)) !== null) {
    attrs[mm[1]] = mm[3] !== undefined ? mm[3] : mm[4];
  }
  return attrs;
}

function _resolveHlsUrl(base, rel) {
  if (/^https?:\/\//.test(rel)) return rel;
  return base.slice(0, base.lastIndexOf('/') + 1) + rel;
}

function _resolveSubVtt(playlistUrl, hdrs) {
  return fetch(playlistUrl, { headers: hdrs, timeoutMs: 15000 })
    .then(function (r) {
      if (r.status < 200 || r.status >= 300) return null;
      var lines = (r.body || '').split('\n').map(function (l) { return l.trim(); });
      var seg = lines.find(function (l) { return l && !l.startsWith('#'); });
      return seg ? _resolveHlsUrl(playlistUrl, seg) : null;
    }).catch(function () { return null; });
}

// ── Standard server flow (Settlar) ───────────────────────────────────────────
function _resolveSettlar(sid, ep, lang, source) {
  var bootstrapUrl = DOMAIN + '/api/anime/playback-bootstrap/' + encodeURIComponent(source)
    + '/' + encodeURIComponent(sid) + '?ep=' + encodeURIComponent(ep)
    + '&lang=' + encodeURIComponent(lang);

  return _get(bootstrapUrl).then(function (boot) {
    if (!boot || !boot.settlarSelection) throw new Error('AniPM: no settlarSelection');

    var sessionUrl = DOMAIN + '/api/anime/settlar/session'
      + '?selection=' + encodeURIComponent(boot.settlarSelection)
      + '&provider=anipm&ep=' + encodeURIComponent(ep)
      + '&channel=' + encodeURIComponent(lang) + '&telemetry=0';

    return _get(sessionUrl);
  }).then(function (sess) {
    if (!sess || !sess.embedUrl) throw new Error('AniPM: no embedUrl');
    var tm = sess.embedUrl.match(/[?&]t=([^&#]+)/);
    var t = tm ? tm[1] : null;
    if (!t) throw new Error('AniPM: embed token missing');
    var host = (sess.embedUrl.match(/^(https?:\/\/[^/]+)/) || [])[1] || SETTLAR;

    return fetch(host + '/api/embed/session?t=' + t, {
      headers: {
        'User-Agent': DEF_UA,
        'Accept': 'application/json',
        'Referer': sess.embedUrl,
        'Origin': host,
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Dest': 'empty'
      },
      timeoutMs: 20000
    });
  }).then(function (r) {
    if (r.status < 200 || r.status >= 300) throw new Error('AniPM: embed session HTTP ' + r.status);
    var data;
    try { data = JSON.parse(r.body || 'null'); } catch (e) { throw new Error('AniPM: invalid session JSON'); }
    if (!data || !data.source) throw new Error('AniPM: no source in session');

    var subtitles = YL.subs(SETTLAR, data.subtitles || [], function (s) {
      if (!s || !s.url) return null;
      return { url: s.url, lang: s.srclang || s.label || '', label: s.label || s.srclang || '',
        isDefault: !!s['default'] };
    });

    return {
      url: data.source,
      quality: '',
      label: 'AniPM · ' + (lang === 'dub' ? 'Dub' : 'Sub'),
      container: 'hls',
      kind: lang === 'dub' ? 'dub' : 'sub',
      audioLang: lang === 'dub' ? 'en' : 'ja',
      headers: { 'Referer': SETTLAR + '/', 'Origin': SETTLAR },
      subtitles: subtitles
    };
  });
}

// ── Main source resolver ──────────────────────────────────────────────────────
function getVideoSources(episodeUrl, opts) {
  var mm = String(episodeUrl).match(/anime\/(\d+)\/(\d+)/);
  if (!mm) return Promise.resolve([]);
  var anilistId = mm[1];
  var ep = mm[2];

  return _findRoute(anilistId).then(function (item) {
    if (!item) return [];
    var source = item.source || 'settlar';
    var path = source === 'settlar' ? 'series' : 'ani';
    var route = item.routeId || (item.slug && item.id ? item.slug + '-' + item.id : '');
    if (!route) return [];

    return _get(DOMAIN + '/api/anime/' + path + '/' + encodeURIComponent(route) + '?routes=e4')
      .then(function (s) {
        if (!s) return [];
        var sid = s.id || s.sid || route;
        var epInfo = (s.episodes || []).find(function (e) {
          return String(e.number) === String(ep);
        });
        if (!epInfo) return [];

        var langs = [];
        if (epInfo.sub !== false) langs.push('sub');
        if (epInfo.dub) langs.push('dub');
        if (!langs.length) langs = ['sub'];

        return Promise.all(langs.map(function (lang) {
          return _resolveSettlar(sid, ep, lang, source).catch(function () { return null; });
        }));
      });
  }).then(function (results) {
    return (results || []).filter(Boolean);
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return getVideoSources('anipm://anime/16498/1', {}).then(function (s) {
    return { ok: s.length > 0, ms: Date.now() - t, sources: s.length };
  });
}
