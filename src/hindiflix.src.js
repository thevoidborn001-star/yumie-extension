// HindiFlix (hindiflix.cc) — Hindi-dubbed anime as direct MP4.
// Catalogue from AniList (so the id is exact); streams scraped per episode,
// with the series chosen by title similarity + season and every file probed
// with a range request before it is offered.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'hindiflix';


var ANILIST = 'https://graphql.anilist.co';
var BASE = 'https://hindiflix.cc';
var STORAGE = 'https://storage.hindiflix.cc';
var DEF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

function getInfo() {
  return { name: 'HindiFlix', lang: 'hi', baseUrl: BASE,
    logo: BASE + '/favicon.ico', type: 'anime', version: '1.0.0' };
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
  var url = 'hindiflix://anime/' + m.id;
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
        url: 'hindiflix://anime/' + id + '/' + n,
        title: t.name ? 'Episode ' + n + ' – ' + t.name : 'Episode ' + n,
        cover: t.thumb || null });
    }
    var c = m.coverImage || {};
    return { id: 'hindiflix://anime/' + id, url: 'hindiflix://anime/' + id,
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


// ── Scraping: hindiflix.cc (direct MP4, Hindi dub) ───────────────────────────
function _norm(v) {
  return String(v || '').toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(hindi|dub|dubbed|sub|subbed|english|watch online|download)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '');
}

function _sim(a, b) {
  var l = _norm(a), r = _norm(b);
  if (!l || !r) return 0;
  if (l === r) return 100;
  if (l.indexOf(r) >= 0 || r.indexOf(l) >= 0) return 82 - Math.min(25, Math.abs(l.length - r.length));
  var lt = l.split(' ').filter(function (t) { return t.length > 1; });
  var rt = r.split(' ').filter(function (t) { return t.length > 1; });
  if (!lt.length || !rt.length) return 0;
  var shared = 0;
  lt.forEach(function (t) { if (rt.indexOf(t) >= 0) shared++; });
  return Math.round(shared / Math.max(lt.length, rt.length) * 70);
}

function _seasonOf(v) {
  var t = String(v || '').toLowerCase().replace(/_/g, ' ');
  var m = t.match(/season[\s-]*(\d+)/) || t.match(/(\d+)(?:st|nd|rd|th)[\s-]*season/) || t.match(/\bs(\d{1,2})\b/);
  return m ? Number(m[1]) : null;
}

function _clean(title) {
  return String(title || '').replace(/\s*\((?:TV|Dub|Sub|Hindi[^)]*)\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '').replace(/\b(?:season|part)\s*\d+\b/gi, '')
    .replace(/\s+/g, ' ').replace(/^ | $/g, '');
}

function _live(url) { return /\/00Allseries\/|\/english-seasons\/|hollywood|web-series/i.test(url); }

function _html(url, ref) {
  return fetch(url, { headers: { 'User-Agent': DEF_UA, 'Referer': ref || (BASE + '/') },
    timeoutMs: 8000 }).then(function (r) {
    return (r.status >= 200 && r.status < 300) ? String(r.body || '') : '';
  }).catch(function () { return ''; });
}

function _slugTitle(url) {
  var s = String(url).split('/watch/')[1] || url;
  s = s.replace(/\/$/, '');
  try { s = decodeURIComponent(s); } catch (e) {}
  return s.replace(/-/g, ' ');
}

function _links(html, re) {
  var out = [], seen = {}, m;
  while ((m = re.exec(html))) { if (!seen[m[1]]) { seen[m[1]] = 1; out.push(m[1]); } }
  return out;
}

function _searchSeries(query, season, wanted) {
  return _html(BASE + '/?s=' + encodeURIComponent(query)).then(function (html) {
    var links = _links(html, /href=["'](https:\/\/hindiflix\.cc\/watch\/[^"']+)["']/gi);
    var scored = links.map(function (link) {
      var t = _slugTitle(link);
      var score = Math.max(_sim(wanted, t), _sim(query, t));
      var ls = _seasonOf(link);
      if (season != null) {
        if (ls === season) score += 8; else if (ls != null) score -= 20;
        if (season === 1 && ls == null) score += 4;
      } else {
        score -= Math.max(1, ls || 1) * 2;
      }
      if (/hindi-dub\/?$/i.test(link)) score += 1;
      return { url: link, score: score };
    }).filter(function (e) { return e.score >= 50; })
      .sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
    return scored.map(function (e) { return e.url; });
  });
}

function _direct(html) {
  var ifr = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  var src = ifr && ifr[1].match(/[?&]source=([^&"']+)/i);
  if (!src) return null;
  var url;
  try { url = decodeURIComponent(src[1]); } catch (e) { return null; }
  if (/^https?:\/\/hindiflix\.cc\/all_videos\//i.test(url)) {
    url = url.replace(/^https?:\/\/hindiflix\.cc\//i, STORAGE + '/');
  }
  return url;
}

function _playable(url) {
  return fetch(url, { headers: { 'User-Agent': DEF_UA, 'Range': 'bytes=0-1' }, timeoutMs: 6000 })
    .then(function (r) { return r.status === 200 || r.status === 206; })
    .catch(function () { return false; });
}

function _episodeUrl(seriesUrl, ep) {
  return _html(seriesUrl).then(function (html) {
    if (!html) return null;
    var links = _links(html, /href=["'](https:\/\/hindiflix\.cc\/[^"']+)["']/gi);
    var n = Math.floor(ep);
    var pats = [new RegExp('episode[-_/]0*' + n + '(?:[-_/]|$)', 'i'),
      new RegExp('\\bep(?:isode)?[-_.]?0*' + n + '(?:[-_.]|$)', 'i'),
      new RegExp('/0*' + n + '/?$', 'i')];
    var cands = links.filter(function (l) { return pats.some(function (p) { return p.test(l); }); }).slice(0, 3);
    function tryAt(i) {
      if (i >= cands.length) {
        if (n === 1) {
          var d = _direct(html);
          if (d && !_live(d)) return _playable(d).then(function (ok) { return ok ? d : null; });
        }
        return Promise.resolve(null);
      }
      return _html(cands[i], BASE + '/').then(function (h) {
        var d = _direct(h);
        if (d && !_live(d)) return _playable(d).then(function (ok) { return ok ? d : tryAt(i + 1); });
        return tryAt(i + 1);
      });
    }
    return tryAt(0);
  });
}

// Titles AniList knows the show by — english, romaji and synonyms, so a title
// the site spells differently still matches.
function _titles(anilistId) {
  var gql = 'query($id:Int){Media(id:$id,type:ANIME){title{english romaji} synonyms}}';
  return _gql(gql, { id: parseInt(anilistId, 10) }).then(function (j) {
    var m = j && j.data && j.data.Media;
    if (!m) return [];
    var t = m.title || {};
    var list = [t.english, t.romaji].concat(m.synonyms || []).filter(Boolean);
    var seen = {};
    return list.filter(function (x) { var k = x.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; })
      .slice(0, 4);
  });
}

function getVideoSources(episodeUrl, opts) {
  var mm = String(episodeUrl).match(/anime\/(\d+)\/(\d+)/);
  if (!mm) return Promise.resolve([]);
  var ep = parseInt(mm[2], 10);
  return _titles(mm[1]).then(function (titles) {
    function nextTitle(i) {
      if (i >= titles.length) return Promise.resolve(null);
      var raw = titles[i];
      var season = _seasonOf(raw);
      var queries = [raw];
      var c = _clean(raw);
      if (c && c !== raw && c.length >= 2) queries.push(c);
      function nextQuery(q) {
        if (q >= queries.length) return nextTitle(i + 1);
        return _searchSeries(queries[q], season, raw).then(function (series) {
          function nextSeries(s) {
            if (s >= series.length) return nextQuery(q + 1);
            return _episodeUrl(series[s], ep).then(function (u) { return u || nextSeries(s + 1); });
          }
          return nextSeries(0);
        });
      }
      return nextQuery(0);
    }
    return nextTitle(0);
  }).then(function (url) {
    if (!url) return [];
    return [{ url: url, quality: '', label: 'HindiFlix · Hindi Dub', container: 'mp4',
      kind: 'dub', audioLang: 'hi', headers: { 'Referer': BASE + '/' }, subtitles: [] }];
  }).catch(function () { return []; });
}

function getHealth() {
  var t = Date.now();
  return _html(BASE + '/').then(function (h) {
    return { ok: h.length > 0, ms: Date.now() - t, sources: h.length > 0 ? 1 : 0 };
  });
}
