// Atsumaru (atsu.moe) — English manga
// Source: Pal-droid/Seanime-Providers (MIT)

class Provider {
  constructor() {
    this.api    = 'https://atsu.moe';
    this.imgCdn = 'https://cdn.atsu.moe';
    this.ua     = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  }

  getSettings() {
    return { supportsMultiLanguage: false, supportsMultiScanlator: false };
  }

  _hdrs(referer) {
    return { 'Referer': referer || this.api+'/', 'User-Agent': this.ua };
  }

  async search(opts) {
    const url = this.api + '/collections/manga/documents/search?q=' + encodeURIComponent(opts.query)
      + '&query_by=title%2CenglishTitle%2CotherNames';
    try {
      const r = await fetch(url, { headers: this._hdrs() });
      if (!r.ok) return [];
      const data = await r.json();
      if (!data.hits || !Array.isArray(data.hits)) return [];
      return data.hits.filter(function(h){return h.document;}).map(function(h){
        const d = h.document;
        const image = d.posterMedium ? this.imgCdn+d.posterMedium : d.poster ? this.imgCdn+d.poster : undefined;
        return { id: d.id, title: d.title, image: image };
      }.bind(this));
    } catch(e) { return []; }
  }

  async findChapters(mangaId) {
    const url = this.api + '/api/manga/allChapters?mangaId=' + encodeURIComponent(mangaId);
    try {
      const r = await fetch(url, { headers: this._hdrs() });
      if (!r.ok) return [];
      const data = await r.json();
      if (!data.chapters || !Array.isArray(data.chapters)) return [];
      var chapters = data.chapters.map(function(c) {
        return { id: mangaId+'|'+c.id, url: this.api+'/read/'+mangaId+'/'+c.id,
          title: c.title || ('Chapter '+c.number), chapter: String(c.number), index: c.index };
      }.bind(this));
      chapters.sort(function(a,b){return parseFloat(a.chapter)-parseFloat(b.chapter);});
      var seen = {};
      chapters = chapters.filter(function(c){if(seen[c.chapter])return false;seen[c.chapter]=true;return true;});
      chapters.forEach(function(c,i){c.index=i;});
      return chapters;
    } catch(e) { return []; }
  }

  async findChapterPages(chapterId) {
    const sep    = chapterId.indexOf('|');
    const mangaId = chapterId.substring(0, sep);
    const chapId  = chapterId.substring(sep + 1);
    const url     = this.api + '/api/read/chapter?mangaId=' + encodeURIComponent(mangaId) + '&chapterId=' + encodeURIComponent(chapId);
    const referer = this.api + '/read/' + mangaId + '/' + chapId;
    try {
      const r = await fetch(url, { headers: this._hdrs(referer) });
      if (!r.ok) return [];
      const data = await r.json();
      if (!data.readChapter || !Array.isArray(data.readChapter.pages)) return [];
      const imgCdn = this.imgCdn;
      return data.readChapter.pages.map(function(p) {
        return { url: p.image.startsWith('http') ? p.image : imgCdn+p.image,
          index: p.number, headers: { 'Referer': referer } };
      });
    } catch(e) { return []; }
  }
}

// ── Yumie host adapter ───────────────────────────────────────────────────────
// The class above is the original Seanime-style provider (search/findChapters/
// findChapterPages on a `Provider` instance). Yumie's JS runtime calls plain
// top-level functions instead (getInfo/search/getDetail/getEpisodes/getPages),
// so this thin shim is what Yumie actually invokes; it wraps the same class
// without touching its scraping logic.
var __p = new Provider();

function getInfo() {
  return { name: 'Atsumaru', lang: 'en', baseUrl: __p.api, type: 'manga', version: '1.1.3' };
}

async function search(query) {
  var results = await __p.search({ query: query });
  return results.map(function (r) {
    return { id: r.id, title: r.title, url: r.id, cover: r.image, type: 'manga' };
  });
}

async function getDetail(url) {
  return { id: url, title: url, url: url, genres: [], episodes: [] };
}

async function getEpisodes(url) {
  var chapters = await __p.findChapters(url);
  return chapters.map(function (c) {
    return { id: c.id, title: c.title, number: parseFloat(c.chapter) || 0, url: c.id };
  });
}

async function getPages(chapterUrl) {
  var pages = await __p.findChapterPages(chapterUrl);
  return pages.map(function (p) { return { url: p.url, headers: p.headers }; });
}
