// MangaFreak — https://ww2.mangafreak.me
// Source: Pal-droid/Seanime-Providers (MIT)
// Interface: search(opts), findChapters(mangaId), findChapterPages(chapterId)

class Provider {
  constructor() {
    this.api = 'https://ww2.mangafreak.me';
  }

  getSettings() {
    return { supportsMultiLanguage: false, supportsMultiScanlator: false };
  }

  async search(opts) {
    const url = this.api + '/Find/' + encodeURIComponent(opts.query);
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' }
      });
      if (!response.ok) return [];
      const html = await response.text();
      const mangas = [];
      const blockPat = /<div\b[^>]*class=["'][^"']*\bmanga_search_item\b[^"']*["'][^>]*>([\s\S]*?)(?=<div\b[^>]*class=["'][^"']*\bmanga_search_item\b|$)/gi;
      let bm;
      while ((bm = blockPat.exec(html)) !== null) {
        const block = bm[1];
        const titleM = block.match(/<h3\b[^>]*>[\s\S]*?<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!titleM) continue;
        const href = titleM[1];
        const title = titleM[2].replace(/<[^>]*>/g,'').trim();
        const mangaId = href.split('/Manga/')[1];
        if (!title || !mangaId) continue;
        const imgM = block.match(/<img\b[^>]+src=["']([^"']+)["']/i);
        const rawImg = imgM ? imgM[1] : '';
        const proxied = 'https://images.weserv.nl/?url=' + rawImg.replace(/^https?:\/\//, '');
        mangas.push({ id: mangaId, title: title, image: proxied });
      }
      return mangas;
    } catch(e) { return []; }
  }

  async findChapters(mangaId) {
    const url = this.api + '/Manga/' + mangaId;
    try {
      const response = await fetch(url);
      const html = await response.text();
      var chapters = [];
      var self = this;

      function extractChapter(href, text) {
        var fullUrl = href;
        var chapId  = fullUrl.split('/')[1];
        var parts   = text.split(' - ');
        var num     = '0';
        if (parts.length > 0) { var m = parts[0].match(/(\d+(\.\d+)?)/); if (m) num = m[0]; }
        return { id: chapId, url: self.api + fullUrl, title: text, chapter: num, index: 0 };
      }

      // `chapter-link` is the site's own, unambiguous class for a chapter
      // anchor — scanning for it directly (rather than scoping through the
      // surrounding table/div structure) avoids picking up nav/footer links
      // that happen to sit inside a similarly-named container.
      const linkPat = /<a\b[^>]*\bclass=["'][^"']*\bchapter-link\b[^"']*["'][^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let lm;
      while ((lm = linkPat.exec(html)) !== null) {
        chapters.push(extractChapter(lm[1], lm[2].replace(/<[^>]*>/g,'').trim()));
      }

      var seen = {};
      var unique = chapters.filter(function(c) { if (!c.id || !c.title || seen[c.id]) return false; seen[c.id] = true; return true; });
      unique.sort(function(a, b) { return parseFloat(a.chapter) - parseFloat(b.chapter); });
      unique.forEach(function(c, i) { c.index = i; });
      return unique;
    } catch(e) { return []; }
  }

  async findChapterPages(chapterId) {
    const url = this.api + '/' + chapterId;
    try {
      const response = await fetch(url);
      const html = await response.text();
      var pages = [];
      const slidePat = /<div\b[^>]*class=["'][^"']*\bmySlides\b[^"']*\bfade\b[^"']*["'][^>]*>([\s\S]*?)(?=<div\b[^>]*class=["'][^"']*\bmySlides\b|$)/gi;
      let sm;
      while ((sm = slidePat.exec(html)) !== null) {
        const imgM = sm[1].match(/<img\b[^>]+src=["']([^"']+)["']/i);
        if (imgM) pages.push({ url: imgM[1], index: pages.length, headers: { 'Referer': url } });
      }
      return pages;
    } catch(e) { return []; }
  }
}

// ── Yumie host adapter ───────────────────────────────────────────────────────
// Yumie's JS runtime calls plain top-level functions (getInfo/search/
// getDetail/getEpisodes/getPages); this shim wraps the class above, whose
// scraping logic is unchanged except that it now parses HTML with regex
// instead of the Seanime-only `LoadDoc` DOM helper, which Yumie's runtime
// doesn't provide.
var __p = new Provider();

function getInfo() {
  return { name: 'MangaFreak', lang: 'en', baseUrl: __p.api, type: 'manga', version: '1.0.4' };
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
