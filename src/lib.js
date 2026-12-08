// ── Yumie extension shared library ──────────────────────────────────────────
// Inlined into every provider by scripts/build.mjs (providers are standalone
// QuickJS files). Everything here is generic: HTTP with timeout/retry/caching,
// language detection and source/subtitle normalisation.

globalThis.YL = (function () {
  var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    + '(KHTML, like Gecko) Chrome/130.0 Safari/537.36';
  var _inflight = {};
  var _cache = {};

  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function abs(site, u) { u = String(u || ''); return u.charAt(0) === '/' ? site + u : u; }

  // GET JSON. Concurrent identical calls share one request, successful answers
  // are cached for `ttl` ms, transient failures (network, 429, 5xx) retry with
  // exponential backoff. Resolves null instead of throwing.
  function getJson(url, o) {
    o = o || {};
    var now = Date.now();
    var key = (o.method || 'GET') + ' ' + url + (o.body ? ' ' + o.body : '');
    var hit = _cache[key];
    if (hit && hit.exp > now) return Promise.resolve(hit.val);
    if (_inflight[key]) return _inflight[key];
    var retries = o.retries == null ? 2 : o.retries;
    function attempt(n) {
      return fetch(url, { method: o.method || 'GET', body: o.body,
        headers: Object.assign({ 'User-Agent': UA, 'Accept': 'application/json' }, o.headers || {}),
        timeoutMs: o.timeoutMs || 15000 }).then(function (r) {
        if ((r.status === 429 || r.status >= 500) && n < retries) {
          return sleep(300 * Math.pow(2, n)).then(function () { return attempt(n + 1); });
        }
        if (r.status < 200 || r.status >= 300) return null;
        try { return JSON.parse(r.body || 'null'); } catch (e) { return null; }
      }).catch(function () {
        if (n < retries) return sleep(300 * Math.pow(2, n)).then(function () { return attempt(n + 1); });
        return null;
      });
    }
    var p = attempt(0).then(function (v) {
      delete _inflight[key];
      if (v != null && o.ttl) _cache[key] = { val: v, exp: Date.now() + o.ttl };
      return v;
    });
    _inflight[key] = p;
    return p;
  }

  // ── languages ─────────────────────────────────────────────────────────────
  var NAMES = { en: 'English', ja: 'Japanese', hi: 'Hindi', ta: 'Tamil', te: 'Telugu',
    kn: 'Kannada', ml: 'Malayalam', bn: 'Bengali', mr: 'Marathi', pa: 'Punjabi',
    ko: 'Korean', zh: 'Chinese', it: 'Italian', es: 'Spanish', fr: 'French',
    de: 'German', ar: 'Arabic', pt: 'Portuguese', ru: 'Russian', pl: 'Polish',
    id: 'Indonesian', tr: 'Turkish', th: 'Thai', vi: 'Vietnamese' };
  var ISO3 = { eng: 'en', jpn: 'ja', hin: 'hi', tam: 'ta', tel: 'te', kan: 'kn',
    mal: 'ml', ben: 'bn', mar: 'mr', pan: 'pa', kor: 'ko', zho: 'zh', chi: 'zh',
    ita: 'it', spa: 'es', fra: 'fr', fre: 'fr', deu: 'de', ger: 'de', ara: 'ar',
    por: 'pt', rus: 'ru', pol: 'pl', ind: 'id', tur: 'tr', tha: 'th', vie: 'vi' };
  var BY_NAME = {};
  Object.keys(NAMES).forEach(function (c) { BY_NAME[NAMES[c].toLowerCase()] = c; });

  // 'Hindi' | 'hin' | 'hi' | 'en-US' -> 'hi'; '' when it names no language.
  function langCode(v) {
    var k = trim(v).toLowerCase();
    if (!k) return '';
    if (BY_NAME[k]) return BY_NAME[k];
    if (ISO3[k]) return ISO3[k];
    k = k.split(/[-_]/)[0];
    if (NAMES[k]) return k;
    return ISO3[k] || '';
  }
  function langName(code, fallback) { return NAMES[code] || fallback || code || 'Unknown'; }

  // Normalise a subtitle list. `pick(item) -> {url, lang, label, isDefault}`.
  function subs(site, list, pick) {
    var out = [], seen = {};
    (list || []).forEach(function (s) {
      var p = pick(s);
      if (!p || !p.url) return;
      var url = abs(site, p.url);
      if (seen[url]) return;
      seen[url] = 1;
      var code = langCode(p.lang) || langCode(p.label);
      var fmt = /\.srt(\?|$)/i.test(url) ? 'srt' : (/\.ass(\?|$)/i.test(url) ? 'ass' : 'vtt');
      out.push({ url: url, lang: code || trim(p.lang).toLowerCase(),
        label: p.label || langName(code, p.lang), format: fmt, 'default': !!p.isDefault });
    });
    return out;
  }

  function quality(q) {
    q = trim(q);
    if (!q || /^auto$/i.test(q)) return '';
    var m = q.match(/(\d{3,4})\s*p?/);
    return m ? m[1] + 'p' : q;
  }

  return { UA: UA, trim: trim, sleep: sleep, abs: abs, getJson: getJson,
    langCode: langCode, langName: langName, subs: subs, quality: quality };
})();
