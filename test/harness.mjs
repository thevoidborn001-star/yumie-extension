// Test harness: loads a provider into a sandbox with a host-shaped fetch.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TMDB_KEY = process.env.TMDB_KEY || '';

export function makeFetch({ mock } = {}) {
  const log = [];
  async function hostFetch(url, opts = {}) {
    log.push(url);
    if (mock) { const m = await mock(url, opts); if (m) return m; }
    if (url.startsWith('https://api.themoviedb.org/3')) {
      if (!TMDB_KEY) return { status: 401, body: '' };
      url += (url.includes('?') ? '&' : '?') + 'api_key=' + TMDB_KEY;
    }
    const res = await fetch(url, { method: opts.method || 'GET', headers: opts.headers,
      body: opts.body, signal: AbortSignal.timeout(opts.timeoutMs || 30000) });
    return { status: res.status, body: await res.text() };
  }
  hostFetch.log = log;
  return hostFetch;
}

export function load(id, opts) {
  const f = makeFetch(opts);
  const ctx = { fetch: f, console, Promise, JSON, Date, Object, encodeURIComponent, setTimeout };
  vm.createContext(ctx);
  const file = path.join(root, 'providers', id + '.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: id + '.js' });
  ctx.__fetch = f;
  return ctx;
}

// ── HLS verification ────────────────────────────────────────────────────────
export function parseMaster(text) {
  const out = { variants: [], audio: [], subtitles: [], isMaster: text.includes('#EXT-X-STREAM-INF') };
  const attr = (line, k) => { const m = line.match(new RegExp(k + '=("([^"]*)"|[^,]*)')); return m ? (m[2] ?? m[1]) : null; };
  const lines = text.split(/\r?\n/);
  lines.forEach((l, i) => {
    if (l.startsWith('#EXT-X-STREAM-INF')) {
      out.variants.push({ bandwidth: +attr(l, 'BANDWIDTH'), resolution: attr(l, 'RESOLUTION'),
        uri: lines[i + 1] });
    } else if (l.startsWith('#EXT-X-MEDIA')) {
      const t = attr(l, 'TYPE');
      const e = { name: attr(l, 'NAME'), lang: attr(l, 'LANGUAGE'), uri: attr(l, 'URI'),
        default: attr(l, 'DEFAULT') === 'YES' };
      if (t === 'AUDIO') out.audio.push(e); else if (t === 'SUBTITLES') out.subtitles.push(e);
    }
  });
  return out;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36';
async function get(url, headers = {}, n = 0) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(25000) });
      if (r.status < 500 && r.status !== 429) return r;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 400 * 2 ** i));
  }
  return fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(25000) });
}

// Fetch the source's manifest, walk to a media playlist and its first segment.
export async function verifyHls(src) {
  const res = await get(src.url, src.headers || {});
  const text = await res.text();
  if (res.status !== 200 || !text.includes('#EXTM3U')) return { ok: false, why: `manifest ${res.status}` };
  const m = parseMaster(text);
  let media = text, mediaUrl = src.url;
  if (m.isMaster) {
    const best = m.variants[0];
    if (!best) return { ok: false, why: 'master without variants' };
    mediaUrl = new URL(best.uri, src.url).href;
    const r2 = await get(mediaUrl, src.headers || {});
    media = await r2.text();
    if (r2.status !== 200 || !media.includes('#EXTINF')) return { ok: false, why: `variant ${r2.status}` };
  }
  const seg = media.split(/\r?\n/).find(l => l && !l.startsWith('#'));
  if (!seg) return { ok: false, why: 'no segments' };
  const segUrl = new URL(seg, mediaUrl).href;
  const r3 = await get(segUrl, { ...(src.headers || {}), Range: 'bytes=0-1023' });
  return { ok: r3.status === 200 || r3.status === 206, why: `segment ${r3.status}`, master: m };
}
