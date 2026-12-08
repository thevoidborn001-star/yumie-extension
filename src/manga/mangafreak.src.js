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
      const doc = LoadDoc(await response.text());
      const mangas = [];
      doc('div.search_result div.manga_search_item').each(function(index, element) {
        const titleEl = element.find('h3 a').first();
        const imgEl   = element.find('img').first();
        const title   = titleEl.text().trim();
        const href    = titleEl.attrs()['href'] || '';
        const mangaId = href.split('/Manga/')[1];
        const rawImg  = imgEl.attrs()['src'] || '';
        const proxied = 'https://images.weserv.nl/?url=' + rawImg.replace(/^https?:\/\//, '');
        if (title && mangaId) mangas.push({ id: mangaId, title: title, image: proxied });
      });
      return mangas;
    } catch(e) { return []; }
  }

  async findChapters(mangaId) {
    const url = this.api + '/Manga/' + mangaId;
    try {
      const response = await fetch(url);
      const doc = LoadDoc(await response.text());
      var chapters = [];
      var self = this;

      function extractChapter(linkEl) {
        var fullUrl  = linkEl.attrs()['href'] || '';
        var text     = linkEl.text().trim();
        var chapId   = fullUrl.split('/')[1];
        var parts    = text.split(' - ');
        var num      = '0';
        if (parts.length > 0) { var m = parts[0].match(/(\d+(\.\d+)?)/); if (m) num = m[0]; }
        return { id: chapId, url: self.api + fullUrl, title: text, chapter: num, index: 0 };
      }

      doc('div.manga_series_list table tr').each(function(i, el) {
        if (i === 0) return;
        var linkEl = el.find('td:first-child a').first();
        if (linkEl && linkEl.attrs && linkEl.attrs()['href']) chapters.push(extractChapter(linkEl));
      });
      doc('div.series_sub_chapter_list div a').each(function(i, el) {
        if (el && el.attrs && el.attrs()['href']) chapters.push(extractChapter(el));
      });

      var seen = {};
      var unique = chapters.filter(function(c) { if (seen[c.id]) return false; seen[c.id] = true; return true; });
      unique.sort(function(a, b) { return parseFloat(a.chapter) - parseFloat(b.chapter); });
      unique.forEach(function(c, i) { c.index = i; });
      return unique;
    } catch(e) { return []; }
  }

  async findChapterPages(chapterId) {
    const url = this.api + '/' + chapterId;
    try {
      const response = await fetch(url);
      const doc = LoadDoc(await response.text());
      var pages = [];
      doc('div.mySlides.fade img').each(function(i, el) {
        var imgUrl = el.attrs()['src'];
        if (imgUrl) pages.push({ url: imgUrl, index: i, headers: { 'Referer': url } });
      });
      return pages;
    } catch(e) { return []; }
  }
}
