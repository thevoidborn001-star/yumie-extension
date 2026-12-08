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

  async search(opts) {
    const url = this.api + '/?s=' + encodeURIComponent(opts.query) + '&post_type=wp-manga&op=&author=&artist=&release=&adult=';
    try {
      const response = await fetch(url);
      if (!response.ok) return [];
      const doc = LoadDoc(await response.text());
      const mangas = []; const seen = {};
      doc('div.row.c-tabs-item__content').each(function(_, el) {
        const titleEl = el.find('.post-title a').first();
        const title   = titleEl.text().trim();
        const href    = (titleEl.attrs() || {}).href || '';
        const mangaId = this.getMangaId(href);
        if (!title || !mangaId || seen[mangaId]) return;
        seen[mangaId] = true;
        const imgEl   = el.find('.tab-thumb img').first();
        const attrs   = imgEl.attrs() || {};
        const image   = attrs['data-src'] || attrs['data-lazy-src'] || attrs['data-backup'] || attrs.src;
        const altText = el.find('.mg_alternative .summary-content').text();
        const synonyms = altText ? altText.split(',').map(function(v) { return v.trim(); }).filter(Boolean) : undefined;
        mangas.push({ id: mangaId, title: title, synonyms: synonyms, image: image });
      }.bind(this));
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
      const doc = LoadDoc(await response.text());
      const pages = []; const seen = {};
      doc('div.page-break img.wp-manga-chapter-img').each(function(_, el) {
        const attrs = el.attrs() || {};
        const imgUrl = attrs['data-src'] || attrs.src;
        if (!imgUrl || seen[imgUrl]) return;
        seen[imgUrl] = true;
        pages.push({ url: imgUrl, index: pages.length, headers: { 'Referer': this.api + '/' } });
      }.bind(this));
      return pages;
    } catch(e) { return []; }
  }
}
