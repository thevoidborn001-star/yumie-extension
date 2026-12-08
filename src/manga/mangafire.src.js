// MangaFire — https://mangafire.to — multi-language
// Source: Pal-droid/Seanime-Providers / dip-land (MIT)
// Uses a custom VRF signing scheme to authenticate API requests.

class Provider {
  constructor() {
    this.baseURL = 'https://mangafire.to';

    // Signing tables & keys — from public provider.ts (MIT)
    var atob_ = function(data) {
      var alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      var s = String(data).replace(/[^A-Za-z0-9+/=]/g,'');
      s += '===='.slice(0,(4-s.length%4)%4);
      var out=[];
      for(var i=0;i<s.length;i+=4){
        var a=alpha.indexOf(s[i]),b=alpha.indexOf(s[i+1]),c=s[i+2]==='='?0:alpha.indexOf(s[i+2]),d=s[i+3]==='='?0:alpha.indexOf(s[i+3]);
        out.push((a<<2)|(b>>4));
        if(s[i+2]!=='=')out.push(((b&15)<<4)|(c>>2));
        if(s[i+3]!=='=')out.push(((c&3)<<6)|d);
      }
      return out;
    };

    this._tables = {
      1: atob_('yINlmUNho8VYJT+ibTIP+9ESiULpVEtMOoD6U6lRE0R/xwXo/Xp9NrUgC4cw/Lmo33vUyjUE40kUoEWIr/fxfNNcq2s79ShQ5NhNrFnJ4hXPwOu/SuXzIbuTQKGFvfm08E9jvCfqAtoDqvQq3dVWPQFmJjgvkISBeXY3BgANR+yVnjGbcxZ47d6kLNfZPIayTq3/YGySb1KuVZodWp/WGNAO5pfMcpaK53Hhs0allBszaMaxuouOwdxbwgxIw6YunSsXjI05Yi0j9j4eHKfSXR8Ifo/Od+8iamRfCXTyvm7NGRGYdcQ0ywcK/u6RXhrbcCm4t2eCtrDgQVecJGkQ+A=='),
      2: atob_('IUFltCxD3Oc2cwCgkJffthaOg9cgPUb0LgW6H/VtfcF0kc5F25t+aWj6JH9VOhOaY0rAFdUxlDnl5BLNvwEJvQtP5qcw7vdb/K+chnbwnspSHT8mz5lqwz41TezG0hkO06FTjJZhsyNuFLDpD2ZZxQj/QIRcF90zpmQ7Byu483WsQqUE0C342HL+JXngRB6fRzxRyVTaKu83h7UYTJ0QMt6ixFh6S3F8gqkKwrGTL3jHNBsD45UnifK8+RGtishQV2K3rujLKEkiZxpr2dYcudFW4oFsDKhad3CLBvuyTqsCo4B7mL5IKQ1vXo/MOOvq1I1d8ar9X6Ttu5KF4fZgiA=='),
      3: atob_('NQHlu1/wVO5EmkwQymF810qqY2xG1k2obcas4Z9mCsPEIFl9pRIjFxbJ7ybMHbBckT5Ton85E0FOeHezbh/mjlEYpmpnlXOS8dgrqeq2KfxImTh1YK9y0PeMNhzA1OQzSY9brYOJq/l2QnE/hwOeZIhPixVSKIUlDb5vLcH6RWKxkIEMuP0bDwIqQ71AJJaEaMJL7A6YtyIwoRT+L5v4aZzodN/0+3nOGsfblFjgxSfPzVDjNFeNl5P26+kEC/8AHgdrpAbt3hHz3HrRN1Y6e+JHgF7ncFWnoF0y3THL1S71WgWGCa6KtSzTCCG58n68nTyj2T3Sshk7utqCtMi/ZQ=='),
    };
    this._keys = {
      1: atob_('0Ec58JOY3uBzJK9m3zqIOpdlF7UFiax9DmA='),
      2: atob_('AAdjb1iPY8CiDmq9H34tKTBF8a3oDQ=='),
      3: atob_('DELOJgPsVaCcblDtTGMdHzM='),
    };
    this._stages = [
      [this._tables[1], this._keys[1], 0x5a],
      [this._tables[2], this._keys[2], 0x35],
      [this._tables[3], this._keys[3], 0xba],
    ];
  }

  getSettings() {
    return { supportsMultiLanguage: true, supportsMultiScanlator: true };
  }

  _encStage(data, table, key, iv) {
    var out = new Array(data.length); var prev = iv & 0xff; var ks = key.length;
    for (var i = 0; i < data.length; i++) {
      var idx = (data[i] ^ key[i % ks] ^ prev) & 0xff;
      prev = table[idx] & 0xff; out[i] = prev;
    }
    return out;
  }

  _sign(path) {
    // UTF-8 encode path
    var bytes = [];
    for (var i = 0; i < path.length; i++) {
      var c = path.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) { bytes.push(0xc0|(c>>6)); bytes.push(0x80|(c&0x3f)); }
      else { bytes.push(0xe0|(c>>12)); bytes.push(0x80|((c>>6)&0x3f)); bytes.push(0x80|(c&0x3f)); }
    }
    var working = bytes;
    for (var s = 0; s < this._stages.length; s++) {
      working = this._encStage(working, this._stages[s][0], this._stages[s][1], this._stages[s][2]);
    }
    // base64url encode
    var alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var b64 = '';
    for (var j = 0; j < working.length; j += 3) {
      var a = working[j], b = working[j+1]||0, cc = working[j+2]||0;
      b64 += alpha[a>>2]; b64 += alpha[((a&3)<<4)|(b>>4)];
      b64 += j+1<working.length ? alpha[((b&0xf)<<2)|(cc>>6)] : '=';
      b64 += j+2<working.length ? alpha[cc&0x3f] : '=';
    }
    return b64.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }

  _generate(input) {
    var url;
    try { url = new URL(input); } catch(_) { return input; }
    if (!url.pathname.startsWith('/api/')) return url.toString();
    var pairs = [];
    url.searchParams.forEach(function(v,k){ pairs.push([k,v]); });
    pairs.sort(function(a,b){ return a[0]<b[0]?-1:a[0]>b[0]?1:0; });
    var sortedPath = url.pathname.replace(/^\/api/,'');
    if (pairs.length > 0) {
      var lastKey = ''; var idx = 0;
      sortedPath += '?' + pairs.map(function(pair) {
        var k = pair[0], v = pair[1]; var nk = k;
        if (k.endsWith('[]')) { if (lastKey!==k) idx=0; lastKey=k; nk=k.replace('[]','['+(idx++)+ ']'); }
        return nk+'='+v;
      }).join('&');
    }
    var newUrl = new URL(url.origin + url.pathname);
    pairs.forEach(function(p){ newUrl.searchParams.append(p[0],p[1]); });
    newUrl.searchParams.append('vrf', this._sign(sortedPath));
    return newUrl.toString();
  }

  _normLang(lang) {
    var map = { en:'en',fr:'fr',es:'es','es-la':'es-419',pt:'pt','pt-br':'pt-br',
      ja:'ja',de:'de',it:'it',ru:'ru',ko:'ko',zh:'zh','zh-cn':'zh-cn','zh-tw':'zh-tw',ar:'ar',tr:'tr' };
    return map[lang] || lang;
  }

  async search(opts) {
    const url = this._generate(this.baseURL + '/api/titles?keyword=' + opts.query.replace(/\s+/g,'+')
      + '&content_rating%5B%5D=safe&content_rating%5B%5D=suggestive&order%5Brelevance%5D=desc&page=1&limit=30');
    const r = await fetch(url);
    const data = await r.json();
    if (!data || !data.items) return [];
    return data.items.map(function(v) {
      return { id: v.hid, title: v.title, synonyms: [], year: v.year, image: v.poster && v.poster.large };
    });
  }

  async _chaptersForLang(mangaId, lang) {
    const url = this._generate(this.baseURL + '/api/titles/' + mangaId
      + '/chapters?language=' + lang + '&sort=number&order=asc&page=1&limit=200');
    const r = await fetch(url); const mangaData = await r.json();
    if (!mangaData || !mangaData.items) return [];
    const pages = mangaData.meta && mangaData.meta.lastPage || 1;
    var chapters = [];
    var self = this;
    function mapChaps(data, pageNum) {
      return (data.items || []).map(function(c, i) {
        return { id: String(c.id),
          url: self.baseURL + '/title/' + mangaId,
          title: !c.name.trim() ? ('Chapter '+c.number) : c.name.startsWith('(1r0n)') ? ('Chapter '+c.number) : c.name,
          index: pageNum*200-200+i, chapter: String(c.number),
          language: self._normLang(lang), scanlator: c.type, updatedAt: String(c.createdAt) };
      });
    }
    chapters = chapters.concat(mapChaps(mangaData, 1));
    for (var page = 2; page <= pages; page++) {
      const pageUrl = this._generate(this.baseURL + '/api/titles/' + mangaId
        + '/chapters?language=' + lang + '&sort=number&order=asc&page=' + page + '&limit=200');
      const pr = await fetch(pageUrl); const pd = await pr.json();
      chapters = chapters.concat(mapChaps(pd, page));
    }
    return chapters;
  }

  async findChapters(mangaId) {
    const url = this._generate(this.baseURL + '/api/titles/' + mangaId);
    const r = await fetch(url); const data = await r.json();
    var all = [];
    for (var i = 0; i < (data.data && data.data.languages || []).length; i++) {
      var chapLang = await this._chaptersForLang(mangaId, data.data.languages[i]);
      all = all.concat(chapLang);
    }
    return all;
  }

  async findChapterPages(chapterId) {
    const url = this._generate(this.baseURL + '/api/chapters/' + chapterId);
    const r = await fetch(url); const data = await r.json();
    if (!data || !data.data || !data.data.pages || !data.data.pages.length) return [];
    const base = this.baseURL;
    return data.data.pages.map(function(p, i) {
      return { url: p.url, index: i, headers: {
        'Referer': base + '/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36'
      }};
    });
  }
}
