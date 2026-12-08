// Temporary probe script — investigate provider pages for JS/API endpoints.
// Run: node scripts/probe.mjs
import https from 'node:https';
import http from 'node:http';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function get(url, extraHeaders = {}, followRedirects = 3) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,*/*', ...extraHeaders }
    }, res => {
      if (followRedirects > 0 && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, url).href;
        return resolve(get(next, extraHeaders, followRedirects - 1));
      }
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers, url }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('timeout: ' + url)); });
  });
}

function extractScripts(html, baseUrl) {
  const srcs = [];
  for (const m of html.matchAll(/src=["']([^"']+\.js[^"']*?)["']/g)) {
    try { srcs.push(new URL(m[1], baseUrl).href); } catch {}
  }
  return [...new Set(srcs)];
}

function grepApi(text) {
  const hits = new Set();
  for (const m of text.matchAll(/["'`](\/api\/[^"'`\s]{3,80})["'`]/g)) hits.add(m[1]);
  for (const m of text.matchAll(/fetch\(["'`]([^"'`\s]{10,120})["'`]/g)) hits.add(m[1]);
  for (const m of text.matchAll(/(https?:\/\/[^\s"'`<>]{10,120})/g)) {
    if (/api|source|stream|m3u8|hls|play|embed/i.test(m[1])) hits.add(m[1]);
  }
  return [...hits].slice(0, 40);
}

async function probe(label, url, extraHeaders = {}) {
  console.log(`\n${'='.repeat(60)}\n${label}\n${url}\n${'='.repeat(60)}`);
  try {
    const r = await get(url, extraHeaders);
    console.log('Status:', r.status, '| Final URL:', r.url);
    console.log('Content-Type:', r.headers['content-type'] || '—');
    console.log('Body length:', r.body.length);

    const scripts = extractScripts(r.body, r.url);
    console.log('\nScripts found:', scripts.length);
    scripts.slice(0, 10).forEach(s => console.log(' ', s));

    const hits = grepApi(r.body);
    if (hits.length) { console.log('\nAPI hints in HTML:'); hits.forEach(h => console.log(' ', h)); }

    // Show first 1500 chars of body
    console.log('\nBody preview:\n', r.body.slice(0, 1500));

    return { scripts, body: r.body, status: r.status, finalUrl: r.url };
  } catch (e) {
    console.log('ERROR:', e.message);
    return null;
  }
}

async function probeScript(url, label) {
  console.log(`\n--- JS: ${label} ---`);
  try {
    const r = await get(url, {});
    if (r.status !== 200) { console.log('Status:', r.status); return; }
    console.log('Size:', r.body.length);
    const hits = grepApi(r.body);
    hits.forEach(h => console.log(' ', h));
  } catch (e) {
    console.log('ERROR:', e.message);
  }
}

(async () => {
  // VidRift
  const vr = await probe('VidRift embed movie', 'https://embed.vidrift.net/embed/movie/438631');
  if (vr) {
    for (const s of vr.scripts.slice(0, 5)) await probeScript(s, s);
  }

  // VidNest
  await probe('VidNest movie', 'https://vidnest.fun/movie/324857',
    { 'Referer': 'https://vidnest.fun/' });

  // MegaPlay / Anikoto
  await probe('Anikoto API recent', 'https://anikotoapi.site/recent-anime?page=1&per_page=2');
  await probe('MegaPlay stream ani', 'https://megaplay.buzz/stream/ani/16498/1/sub',
    { 'Referer': 'https://megaplay.buzz/' });

  // anipm
  await probe('anipm embed', 'https://anipm.pk/e/16498/1');

  // Vidly
  await probe('Vidly movie embed', 'https://vidly.pro/movie/438631',
    { 'Referer': 'https://vidly.pro/' });

  // Vidy.st
  await probe('Vidy anime', 'https://vidy.st/anime/16498/1',
    { 'Referer': 'https://vidy.st/' });

  // AniEmbed
  await probe('AniEmbed ep', 'https://aniembed.se/e/16498/1',
    { 'Referer': 'https://aniembed.se/' });

  // VidFast
  await probe('VidFast movie', 'https://vidfast.vc/movie/438631',
    { 'Referer': 'https://vidfast.vc/' });

  // Zokoanime
  await probe('Zokoanime stream', 'https://zokoanime.video/stream/multi/16498/1/sub',
    { 'Referer': 'https://zokoanime.video/' });

})();
