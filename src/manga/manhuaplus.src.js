// ManhuaPlus — https://manhuaplus.top
// Source: Pal-droid/Seanime-Providers (MIT)

class Provider {
  constructor() {
    this.api = 'https://manhuaplus.top';
    this.ua  = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  }

  getSettings() {
    return { supportsMultiLanguage: false, supportsMultiScanlator: false };
  }

  async _html(url, referer) {
    const r = await fetch(url, { headers: { 'User-Agent': this.ua,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Referer': referer || this.api + '/' } });
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return r.text();
  }

  async _json(url, referer) {
    const r = await fetch(url, { headers: { 'User-Agent': this.ua,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': referer || this.api + '/' } });
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return r.json();
  }

  _decode(v) {
    return String(v||'').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"')
      .replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
      .replace(/&nbsp;/gi,' ').replace(/&#(\d+);/g,function(_,c){return String.fromCharCode(Number(c));})
      .replace(/&#x([\da-f]+);/gi,function(_,c){return String.fromCharCode(parseInt(c,16));});
  }

  _attr(tag, name) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const m = tag.match(new RegExp('\\b'+esc+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))','i'));
    return m ? this._decode(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]) : '';
  }

  _strip(v) {
    return this._decode(String(v||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
  }

  _abs(v) {
    if (!v) return '';
    const s = v.replace(/^http:\/\//i,'https://');
    try { return new URL(s, this.api+'/').toString(); } catch(_) { return ''; }
  }

  _findAnchorWithClass(html, cls) {
    const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi) || [];
    return anchors.find(function(a) {
      const tag = (a.match(/^<a\b[^>]*>/i)||[''])[0];
      return tag && this._attr(tag,'class').split(/\s+/).includes(cls);
    }.bind(this)) || '';
  }

  async search(opts) {
    try {
      const q = String(opts && opts.query || '').trim(); if (!q) return [];
      const enc = encodeURIComponent(q).replace(/%20/g,'+');
      const html = await this._html(this.api + '/search?keyword=' + enc);
      const figures = html.match(/<figure\b[^>]*>[\s\S]*?<\/figure\s*>/gi) || [];
      const results = []; const seen = {};
      for (const fig of figures) {
        const titleA = this._findAnchorWithClass(fig,'jtip');
        const anchor = titleA || (fig.match(/<a\b[^>]*>[\s\S]*?<\/a\s*>/i)||[''])[0];
        const tag  = (anchor.match(/^<a\b[^>]*>/i)||[''])[0];
        const href = this._attr(tag,'href');
        let mangaURL;
        try { mangaURL = new URL(href, this.api+'/'); } catch(_) { continue; }
        const mangaPath = mangaURL.pathname.replace(/^\/+|\/+$/g,'');
        if (!/^manga\//i.test(mangaPath) || seen[mangaPath]) continue;
        const title = this._attr(tag,'title') || this._strip(anchor.replace(/^<a\b[^>]*>/i,'').replace(/<\/a\s*>$/i,''));
        if (!title) continue;
        const imgTag = (fig.match(/<img\b[^>]*>/i)||[''])[0];
        const image  = this._abs(this._attr(imgTag,'data-original')||this._attr(imgTag,'data-src')||this._attr(imgTag,'src'));
        results.push({ id: mangaPath, title: this._decode(title).trim(), image: image });
        seen[mangaPath] = true;
      }
      return results;
    } catch(e) { return []; }
  }

  _mangaURL(id) {
    const v = String(id||'').trim(); if (!v) return '';
    if (/^https?:\/\//i.test(v)) return v;
    const path = /^manga\//i.test(v) ? v : 'manga/' + v.replace(/^\/+/,'');
    try { return new URL(path, this.api+'/').toString(); } catch(_) { return ''; }
  }

  _parseChapNum(title, href) {
    const ft = String(title||'').match(/(?:chapter|ch\.?)[\s:#-]*(\d+(?:\.\d+)?)/i);
    const fh = String(href||'').match(/\/chapter-(\d+(?:\.\d+)?)(?:[-/?#]|$)/i);
    return (ft && ft[1]) || (fh && fh[1]) || '0';
  }

  async findChapters(mangaId) {
    try {
      const mangaURL = this._mangaURL(mangaId); if (!mangaURL) return [];
      const html = await this._html(mangaURL);
      const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a\s*>/gi) || [];
      const chapters = []; const seen = {};
      for (const anchor of anchors) {
        const tag  = (anchor.match(/^<a\b[^>]*>/i)||[''])[0];
        const href = this._attr(tag,'href');
        const cm   = href.match(/\/manga\/([^/?#]+)\/chapter-(\d+(?:\.\d+)?)(?:[-/?#]|$)/i);
        if (!cm) continue;
        const expectedSlug = (new URL(mangaURL).pathname.match(/\/manga\/([^/]+)/i)||['',''])[1];
        if (expectedSlug && cm[1].toLowerCase() !== expectedSlug.toLowerCase()) continue;
        const apiId   = this._attr(tag,'data-id');
        const chapURL = this._abs(href);
        const chapter = this._parseChapNum(this._attr(tag,'title'), href);
        const content = anchor.replace(/^<a\b[^>]*>/i,'').replace(/<\/a\s*>$/i,'')
          .replace(/<i\b[^>]*class\s*=\s*["'][^"']*\btime\b[^"']*["'][^>]*>[\s\S]*?<\/i\s*>/gi,' ');
        const title   = this._attr(tag,'title') || this._strip(content) || ('Chapter '+chapter);
        if (!apiId || !chapURL) continue;
        const id = apiId + ':::' + chapURL;
        if (seen[id]) continue;
        chapters.push({ id: id, url: chapURL, title: title, chapter: chapter, index: chapters.length });
        seen[id] = true;
      }
      chapters.sort(function(a,b){const d=Number(a.chapter)-Number(b.chapter);return isNaN(d)||d===0?a.index-b.index:d;});
      chapters.forEach(function(c,i){c.index=i;});
      return chapters;
    } catch(e) { return []; }
  }

  async findChapterPages(chapterId) {
    try {
      const v   = String(chapterId||'');
      const sep = v.indexOf(':::');
      const apiId   = sep===-1 ? v : v.slice(0,sep);
      const chapURL = sep===-1 ? this.api+'/' : v.slice(sep+3);
      if (!apiId) return [];
      const endpoint = this.api + '/ajax/image/list/chap/' + encodeURIComponent(apiId);
      const resp = await this._json(endpoint, chapURL);
      if (!resp || resp.status === false || typeof resp.html !== 'string') return [];
      const imageTags = resp.html.match(/<img\b[^>]*>/gi) || [];
      const foundPages = [];
      for (const tag of imageTags) {
        const imgVal = this._attr(tag,'data-src')||this._attr(tag,'data-original')||this._attr(tag,'src');
        const imgURL = this._abs(imgVal); if (!imgURL) continue;
        const rawIdx = this._attr(tag,'data-index');
        const idx    = rawIdx && Number.isFinite(Number(rawIdx)) ? Number(rawIdx) : foundPages.length+1;
        foundPages.push({ url: imgURL, pageIndex: idx });
      }
      foundPages.sort(function(a,b){return a.pageIndex-b.pageIndex;});
      return foundPages.map(function(p,i){return {url:p.url,index:i,headers:{'Referer':chapURL||this.api+'/'}};}.bind(this));
    } catch(e) { return []; }
  }
}

// ── Yumie host adapter ───────────────────────────────────────────────────────
// Yumie's JS runtime calls plain top-level functions (getInfo/search/
// getDetail/getEpisodes/getPages); this shim wraps the class above, whose
// scraping logic (search/findChapters/findChapterPages) is unchanged.
var __p = new Provider();

function getInfo() {
  return { name: 'ManhuaPlus', lang: 'en', baseUrl: __p.api, type: 'manga', version: '1.0.1' };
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
