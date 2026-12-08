// xComic — https://xcomic.me
// Source: Pal-droid/Seanime-Providers (MIT)

class Provider {
  constructor() {
    this.baseURL = 'https://xcomic.me';
    this.ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
  }

  getSettings() {
    return { supportsMultiLanguage: false, supportsMultiScanlator: false };
  }

  async _req(url) {
    const r = await fetch(url, { headers: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'User-Agent': this.ua } });
    if (!r.ok) throw new Error('xComic HTTP ' + r.status);
    return r;
  }

  _abs(url) { try { return new URL(url, this.baseURL).toString(); } catch(_) { return url; } }
  _decode(v) { return v.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>'); }
  _strip(v) { return v.replace(/<[^>]*>/g,''); }

  _isChapterImage(url) { return /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(url); }

  async search(opts) {
    try {
      const params = new URLSearchParams({ word: opts.query.trim(), sortby: 'score', page: '1' });
      const html = await (await this._req(this.baseURL + '/search?' + params.toString())).text();
      const results = []; const seen = {};
      const pat = /<a[^>]+href=["'](\/title\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = pat.exec(html)) !== null) {
        const id = m[1].split('/').filter(Boolean).pop();
        if (!id || seen[id] || /<img\b/i.test(m[2])) continue;
        const title = this._decode(this._strip(m[2]) || id);
        const preceding = html.slice(Math.max(0, m.index - 1200), m.index);
        const imgMatches = [...preceding.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)];
        const imgMatch = imgMatches[imgMatches.length - 1];
        results.push({ id: id, title: title.trim(),
          image: imgMatch ? this._abs(this._decode(imgMatch[1])) : undefined });
        seen[id] = true;
      }
      return results;
    } catch(_) { return []; }
  }

  _parseSources(html) {
    const sources = []; const pat = /<a[^>]+href=["']\/source\/([^"']+)["'][^>]*>/gi;
    const links = []; let m;
    while ((m = pat.exec(html)) !== null) links.push({ id: m[1], index: m.index });
    links.forEach(function(link, i) {
      if (sources.some(function(s){return s.id===link.id;})) return;
      const nextIdx = links[i+1] ? links[i+1].index : html.length;
      const card = html.slice(Math.max(0, link.index - 180), nextIdx);
      const chapM = card.match(/([\d,]+)\s+chapters?/i);
      const flagM = card.match(/([\u{1F1E6}-\u{1F1FF}]{2})/u);
      sources.push({ id: link.id, chapterCount: chapM ? parseInt(chapM[1].replace(/,/g,''),10) : 0,
        language: flagM ? this._langFromFlag(flagM[1]) : undefined });
    }.bind(this));
    return sources;
  }

  _langFromFlag(title) {
    var map = {'🇬🇧':'en','🇺🇸':'en','🇨🇦':'en','🇦🇺':'en','🇪🇸':'es','🇲🇽':'es',
      '🇫🇷':'fr','🇧🇪':'fr','🇩🇪':'de','🇮🇹':'it','🇵🇹':'pt','🇧🇷':'pt',
      '🇯🇵':'ja','🇰🇷':'ko','🇨🇳':'zh','🇹🇼':'zh','🇷🇺':'ru','🇹🇷':'tr',
      '🇮🇩':'id','🇹🇭':'th','🇻🇳':'vi','🇵🇱':'pl','🇮🇳':'hi','🇸🇦':'ar'};
    var flag = (title.match(/([\u{1F1E6}-\u{1F1FF}]{2})/u)||[])[1]; return flag ? (map[flag]||undefined) : undefined;
  }

  _parseSourceChapters(html) {
    const chapters = []; const seen = {};
    const pat = /<a[^>]+href=["']\/chapter\/([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi; let m;
    while ((m = pat.exec(html)) !== null) {
      const id = m[1]; if (seen[id]) continue; seen[id] = true;
      const title = this._decode(this._strip(m[2]).trim());
      const chapM = title.match(/\b(?:ch(?:apter)?\.?)\s*(\d+(?:\.\d+)?)/i)||title.match(/\b(\d+(?:\.\d+)?)/);
      const chapter = chapM ? chapM[1] : '0';
      chapters.push({ id: id, url: this.baseURL+'/chapter/'+encodeURIComponent(id),
        title: 'Chapter '+chapter, chapter: chapter, index: 0 });
    }
    chapters.sort(function(a,b){const v=parseFloat(a.chapter)-parseFloat(b.chapter);return isNaN(v)?Number.MAX_SAFE_INTEGER:v;});
    chapters.forEach(function(c,i){c.index=i;});
    return chapters;
  }

  async findChapters(mangaId) {
    try {
      const html = await (await this._req(this.baseURL+'/title/'+encodeURIComponent(mangaId))).text();
      const sources = this._parseSources(html);
      const enSources = sources.filter(function(s){return s.language==='en';});
      if (!enSources.length) return [];
      enSources.sort(function(a,b){return b.chapterCount-a.chapterCount;});
      const sourcePage = await (await this._req(this.baseURL+'/source/'+encodeURIComponent(enSources[0].id))).text();
      return this._parseSourceChapters(sourcePage);
    } catch(_) { return []; }
  }

  async findChapterPages(chapterId) {
    try {
      const html = await (await this._req(this.baseURL+'/chapter/'+encodeURIComponent(chapterId))).text();
      const pages = []; const seen = {};
      const imgPat = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi; let m;
      while ((m = imgPat.exec(html)) !== null) {
        const url = this._abs(this._decode(m[1]));
        if (!this._isChapterImage(url)||seen[url]) continue;
        seen[url] = true;
        pages.push({ url: url, index: pages.length, headers: {'Referer': this.baseURL+'/chapter/'+encodeURIComponent(chapterId)} });
      }
      const urlPat = /https?:\/\/[^"'\\\s<>]+/gi;
      while ((m = urlPat.exec(html)) !== null) {
        const url = this._abs(this._decode(m[0]).replace(/\\u002F/g,'/'));
        if (!this._isChapterImage(url)||seen[url]) continue;
        seen[url] = true;
        pages.push({ url: url, index: pages.length, headers: {'Referer': this.baseURL+'/chapter/'+encodeURIComponent(chapterId)} });
      }
      return pages;
    } catch(_) { return []; }
  }
}

// ── Yumie host adapter ───────────────────────────────────────────────────────
// Yumie's JS runtime calls plain top-level functions (getInfo/search/
// getDetail/getEpisodes/getPages); this shim wraps the class above, whose
// scraping logic (search/findChapters/findChapterPages) is unchanged.
var __p = new Provider();

function getInfo() {
  return { name: 'xComic', lang: 'en', baseUrl: __p.baseURL, type: 'manga', version: '1.0.1' };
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
