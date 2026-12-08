// ZinManga — https://www.zinmanga.net
// Source: Seanime-contributions/Seanime-Providers (MIT)

class Provider {
  constructor() {
    this.api = 'https://www.zinmanga.net';
  }

  getSettings() {
    return { supportsMultiLanguage: false, supportsMultiScanlator: false };
  }

  getMangaId(url) {
    if (typeof url !== 'string') return '';
    const m = url.match(/\/manga\/([^/?#]+)/i);
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch(_) { return m[1]; }
  }

  getChapterNumber(chapter) {
    const v = chapter && chapter.chapter_num;
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) return String(v);
    const text = ((chapter && chapter.chapter_name) || '') + ' ' + ((chapter && chapter.chapter_slug) || '');
    const m = text.match(/chapter[\s-]*(\d+(?:[.-]\d+)?)/i);
    return m ? m[1].replace('-', '.') : '0';
  }

  _decode(v) {
    return String(v||'').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"')
      .replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').trim();
  }

  _strip(v) { return this._decode(String(v||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim(); }

  async search(opts) {
    const url = this.api + '/?s=' + encodeURIComponent(opts.query) + '&post_type=wp-manga&op=&author=&artist=&release=&adult=';
    try {
      const response = await fetch(url);
      if (!response.ok) return [];
      const html = await response.text();
      const mangas = []; const seen = {};
      // Madara/wp-manga theme: one result card per `c-tabs-item__content` block.
      const blockPat = /c-tabs-item__content[\s\S]*?(?=c-tabs-item__content|$)/gi;
      const blocks = html.match(blockPat) || [];
      for (const block of blocks) {
        const titleM = block.match(/post-title[\s\S]*?<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!titleM) continue;
        const href = this._decode(titleM[1]);
        const title = this._strip(titleM[2]);
        const mangaId = this.getMangaId(href);
        if (!title || !mangaId || seen[mangaId]) continue;
        seen[mangaId] = true;
        const imgM = block.match(/tab-thumb[\s\S]*?<img\b[^>]*>/i);
        let image;
        if (imgM) {
          const tag = imgM[0];
          const srcM = tag.match(/data-src=["']([^"']+)["']/i)
            || tag.match(/data-lazy-src=["']([^"']+)["']/i)
            || tag.match(/data-backup=["']([^"']+)["']/i)
            || tag.match(/\bsrc=["']([^"']+)["']/i);
          if (srcM) image = this._decode(srcM[1]);
        }
        mangas.push({ id: mangaId, title: title, image: image });
      }
      return mangas;
    } catch(e) { return []; }
  }

  async findChapters(mangaId) {
    const perPage = 50; const maxPages = 100;
    const chapters = [];
    try {
      for (var page = 1; page <= maxPages; page++) {
        const url = this.api + '/api/comics/' + encodeURIComponent(mangaId) + '/chapters?page=' + page + '&per_page=' + perPage + '&order=desc';
        const response = await fetch(url);
        if (!response.ok) break;
        const result = await response.json();
        const data = result && result.data;
        if (!result || !result.success || !Array.isArray(data && data.chapters)) break;
        const self = this;
        data.chapters.forEach(function(chapter) {
          const slug = chapter.chapter_slug;
          if (typeof slug !== 'string' || !slug) return;
          const number = self.getChapterNumber(chapter);
          chapters.push({ id: mangaId + '|' + slug,
            url: self.api + '/manga/' + encodeURIComponent(mangaId) + '/' + encodeURIComponent(slug),
            title: chapter.chapter_name || ('Chapter ' + number), chapter: number, index: 0 });
        });
        const cur = Number(data.current_page) || page;
        const last = Number(data.last_page);
        if (data.chapters.length === 0 || (last > 0 && cur >= last)) break;
        if (!(last > 0) && data.chapters.length < perPage) break;
      }
      var map = {};
      chapters.forEach(function(c) { map[c.id] = c; });
      const unique = Object.values(map);
      unique.sort(function(a, b) { return Number(a.chapter) - Number(b.chapter); });
      unique.forEach(function(c, i) { c.index = i; });
      return unique;
    } catch(e) { return []; }
  }

  async findChapterPages(chapterId) {
    const sep = chapterId.lastIndexOf('|');
    if (sep < 1 || sep === chapterId.length - 1) return [];
    const mangaId    = chapterId.substring(0, sep);
    const chapterSlug = chapterId.substring(sep + 1);
    const url = this.api + '/manga/' + encodeURIComponent(mangaId) + '/' + encodeURIComponent(chapterSlug);
    try {
      const response = await fetch(url);
      if (!response.ok) return [];
      const html = await response.text();
      const pages = []; const seen = {};
      const imgPat = /<img\b[^>]*class=["'][^"']*\bwp-manga-chapter-img\b[^"']*["'][^>]*>/gi;
      let m;
      while ((m = imgPat.exec(html)) !== null) {
        const tag = m[0];
        const srcM = tag.match(/data-src=["']([^"']+)["']/i) || tag.match(/\bsrc=["']([^"']+)["']/i);
        const imgUrl = srcM ? this._decode(srcM[1]) : '';
        if (!imgUrl || seen[imgUrl]) continue;
        seen[imgUrl] = true;
        pages.push({ url: imgUrl, index: pages.length, headers: { 'Referer': this.api + '/' } });
      }
      return pages;
    } catch(e) { return []; }
  }
}

// ── Yumie host adapter ───────────────────────────────────────────────────────
// Yumie's JS runtime calls plain top-level functions (getInfo/search/
// getDetail/getEpisodes/getPages); this shim wraps the class above, whose
// scraping logic (search/findChapters/findChapterPages) is unchanged except
// that `search`/`findChapterPages` now parse HTML with regex instead of the
// Seanime-only `LoadDoc` DOM helper, which Yumie's runtime doesn't provide.
var __p = new Provider();

function getInfo() {
  return { name: 'ZinManga', lang: 'en', baseUrl: __p.api, type: 'manga', version: '1.0.1' };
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
