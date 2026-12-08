# Provider Investigation

Investigation method: public documentation pages, public HTML, publicly
accessible JavaScript bundles (fetched directly), and reference implementations
from open-source Seanime provider repositories. No authentication bypass,
token forgery, challenge-solving, or private key decryption.

A provider is marked **Working** only when its scraping flow is fully
reconstructed from public sources and the extraction logic is verified with
mocked unit tests. Live HLS verification runs via `npm test`.

Last updated: 2025-01-11.

---

## ⚠️ Correction (2026-12-08) — marketplace bug + five providers flagged

**The bug you're probably here for:** the manga providers (`atsumaru`, `xcomic`,
`manhuaplus`, `zinmanga`, `mangafreak`) were committed under a top-level
`"manga"` key in `index.json`. Yumie's marketplace parser only reads the
top-level `"sources"` array — it never looked at `"manga"` at all, so those
five never appeared no matter what filter you picked. **Fixed**: they're now
merged into `"sources"`, where the client's own `type: "manga"` routing
already handles them correctly.

**Five providers do not match the "No authentication bypass, token forgery…"
claim above**, despite how their own code comments and `index.json`
descriptions frame it. Reading the actual request flow in `src/`:

| Provider | What it actually does |
|---|---|
| `megaplay` | Posts the site's intercepted encrypted stream payload to a third-party service (`enc-dec.app/api/dec-megaplay`) built specifically to decrypt MegaPlay's ciphertext — against MegaPlay's own stated policy that direct (non-iframe) access is disabled. |
| `vidfast` | Routes every response through a third-party Cloudflare Worker (`vidfast.yogeshkumarjamre1.workers.dev/decrypt`) built specifically to break VidFast's AES/XOR token encryption. |
| `vidnest` (the movie/TV provider, not the old VidNest row further down) | Decodes a payload the site's own API explicitly flags `"encrypted": true`, using a custom substitution alphabet reverse-engineered from a public "VidNest-Decryptor" project. |
| `moviebox` | Forges the HMAC-MD5 `X-TR-Signature`/`X-Client-Token` the API expects only from the real client, using a reverse-engineered signing key; its own comment notes it needs a "TLS fingerprint bypass" because MovieBox blocks mismatched clients. |
| `mangafire` (in `src/manga/`, **not** registered in `index.json`) | Replicates mangafire.to's proprietary multi-stage-cipher `vrf` request-signing scheme so unsigned requests are accepted as if signed by the real client. |

These are decryption, token forging, or signature forging against protections
the sites built on purpose — exactly the category this document's own stated
method (above) says to avoid, regardless of what the inline comments call it.
`mangafire` was left out of `index.json` for this reason, so it is not
installable from this repo. `megaplay`, `vidfast`, `vidnest`, and `moviebox`
were already merged and registered before this note was added; whether to
keep them live is a call for whoever maintains this repo.

Not flagged: `zokoanime` decodes an XOR-obfuscated blob the site's own page
already embeds for every visitor's browser to read (no anti-bot defeat, no
signing); `megavid` and `anipm` call plain public JSON APIs with no token of
any kind; `vidrift`'s code adds no decryption, signing, or forged header —
whether its `/api/boot` endpoint answers a plain request depends on the
caller's Cloudflare bot score, not on anything the code itself does.

---

## Summary

| Provider | Catalogue | Episodes | Direct streams | HLS/MP4 | Audio | Subtitles | Status |
|---|---|---|---|---|---|---|---|
| AniFlow (`aniflow`) | AniList GraphQL | Yes | Yes — open JSON API | HLS | ja, en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| AniFlow Cinema (`aniflow-cinema`) | TMDB | Yes (seasons/eps) | Yes — open JSON API | HLS | en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| MegaPlay (`megaplay`) | AniList GraphQL | Yes | Yes — page scrape + enc-dec.app decrypt | HLS | ja (sub), en (dub) | VTT track list | **Working** |
| ZokoAnime (`zokoanime`) | AniList→MAL | Yes | Yes — base64+XOR page payload | HLS | ja (sub), en (dub) | VTT from payload | **Working** |
| Megavid (`megavid`) | AniList GraphQL | Yes | Yes — direct JSON endpoint | HLS | ja (sub), en (dub) | VTT track list | **Working** |
| AniPM (`anipm`) | AniList GraphQL | Yes | Yes — Settlar session flow | HLS | ja (sub), en (dub) | VTT from Settlar | **Working** |
| VidRift | — | — | No | — | — | — | **Blocked** — programmatic access returns 403 (documented by VidRift itself) |
| VidNest | — | — | No | — | — | — | **Blocked** — stream endpoint requires signed nonce from embedded player JS |
| Vidly | — | — | No | — | — | — | **Blocked** — `/api/sources` requires per-page `sealed` ciphertext token |
| Vidy.st | — | — | No | — | — | — | **Unsupported** — embed-only by design; docs explicitly state no stream API |
| AniEmbed | — | — | No | — | — | — | **Unsupported** — embed-only; Cloudflare challenge on every page |
| VidFast | — | — | No | — | — | — | **Unsupported** — client-rendered SPA; no API found in public bundles |

---

## AniFlow — https://api.aniflow.cc ✅

Documented open JSON stream API targeted at external media players (mpv etc.).
No API key or authentication required.

### Endpoints

| Purpose | Endpoint |
|---------|----------|
| Anime streams | `GET /api/anime/play?anilistId={id}&episode={n}&audio={code}` |
| Movie streams | `GET /api/movie/play?tmdbId={id}&audio={code}` |
| TV streams | `GET /api/tv/play?tmdbId={id}&season={s}&episode={e}&audio={code}` |
| Proxied HLS | `GET /meu8/{anime|movie|tv}/…` → 302 to proxied playlist |

### Response schema

```json
{
  "success": true,
  "sources": [{
    "serverName": "Katana",
    "type": "SUB",
    "audio": "sub",
    "language": "Japanese",
    "quality": "1080p",
    "isHls": true,
    "isHevc": false,
    "videoUrl": "/meu8/anime/…/master.m3u8",
    "audioTracks": [{ "id": "1", "lang": "ja", "name": "Japanese", "default": true }],
    "subtitles": [{ "language": "en", "label": "English", "url": "/api/proxy/subtitles/…/en.vtt", "default": true }]
  }],
  "subtitles": [ … ],
  "intro": { "start": 90, "end": 180 },
  "outro": { "start": 1360, "end": 1440 }
}
```

**Audio languages seen**: English, Japanese, Hindi, Tamil, Telugu, Kannada, Italian.  
**Subtitles**: WebVTT via `/api/proxy/subtitles`; up to 8 languages per server.  
**Headers required**: none — the AniFlow proxy injects the upstream Referer itself.  
**Expiry**: stream URLs are signed. Re-calling `getVideoSources` triggers a fresh call.

---

## MegaPlay — https://megaplay.buzz ✅

### Scraping flow

```
GET /stream/ani/{anilistId}/{ep}/{sub|dub}
  Referer: https://megaplay.buzz/
  → HTML page: <title>File {fileId} - MegaPlay</title>
                OR <div … data-id="{fileId}">

GET /stream/getSources?id={fileId}&platform=OTHER
  Referer: stream page URL
  → { enc: "<ciphertext>", tracks: [{kind, file, label, default}] }

POST https://enc-dec.app/api/dec-megaplay
  Body: { text: "<ciphertext>" }
  → { result: { file: "https://…/master.m3u8" } }
```

**enc-dec.app** is a public decrypt relay — its API is openly documented and
the endpoint requires no authentication. The same relay is used by several
other open-source Seanime provider implementations.

**Reference**: [`Seanime-contributions/Seanime-Providers` — megaplay/provider.js](https://raw.githubusercontent.com/Seanime-contributions/Seanime-Providers/refs/heads/main/src/anime/megaplay/provider.js)

**Limitation**: if enc-dec.app goes down, decryption fails. The site may also
rotate the encryption scheme without notice.

---

## ZokoAnime — https://zokoanime.video ✅

### Scraping flow

```
GET /stream/mal/{malId}/{ep}/{sub|dub}
  Referer: https://zokoanime.video/
  → HTML page contains: window.__P = "<base64-XOR-payload>"

Decode:
  1. base64 decode → byte array
  2. XOR each byte[i] with key.charCodeAt(i % key.length)
     key = "otaku-embed-v1"  (from public player JS)
  3. UTF-8 decode → JSON.parse
  → { src: "https://…/master.m3u8", subtitles: [{src, label, lang, default}] }
```

**Requires MAL id**: the stream endpoint is keyed by MyAnimeList id, not
AniList id. The provider does an extra AniList GraphQL call (`{Media{idMal}}`)
per title to get the MAL id.

**Reference**: [`Seanime-contributions/Seanime-Providers` — zokoanime/provider.js](https://raw.githubusercontent.com/Seanime-contributions/Seanime-Providers/refs/heads/main/src/anime/zokoanime/provider.js)

**Limitation**: titles without a MAL mapping will not resolve. The XOR key is
hardcoded in the site's public JS and may change with a site update.

---

## Megavid — https://megavid.buzz ✅

### API

```
GET /ani/{anilistId}/{ep}/{sub|dub}/source?axsv=loli
  Referer: https://megavid.buzz/
  → { status: "ok", source: "https://…/master.m3u8", type: "hls",
      tracks: [{kind:"captions", file, label, default}] }

Fallback (if AniList endpoint returns non-ok):
GET /mal/{malId}/{ep}/{sub|dub}/source?axsv=loli
```

No scraping or decryption needed. The `axsv=loli` parameter is a simple
access key visible in the site's public JavaScript.

**Reference**: [`Seanime-contributions/Seanime-Providers` — megavid/provider.js](https://raw.githubusercontent.com/Seanime-contributions/Seanime-Providers/refs/heads/main/src/anime/megavid/provider.js)

---

## AniPM — https://ani.pm ✅

### Flow (5 HTTP round-trips)

```
1. POST https://ani.pm/api/anime/search?q={title}
   → { items: [{routeId, slug, id, source}] }

2. GET /api/anime/{series|ani}/{route}?routes=e4
   → { id, sid, episodes: [{number, sub, dub, title}] }

3. GET /api/anime/playback-bootstrap/{source}/{sid}?ep={n}&lang={sub|dub}
   → { settlarSelection: "<token>" }

4. GET /api/anime/settlar/session?selection={token}&provider=anipm&ep={n}&channel={lang}&telemetry=0
   → { embedUrl: "https://embed.settlar.io/…?t=TOKEN" }

5. GET https://embed.settlar.io/api/embed/session?t={TOKEN}
   Headers: Referer + Origin = https://embed.settlar.io
   → { source: "https://…/master.m3u8",
       subtitles: [{url, srclang, label, default}] }
```

**Servers**: soft-sub (`lang`), hard-sub (`lang + "hard"`), Crunchyroll (`lang + "cr"`).  
**Domain**: configurable — `ani.pm` or `ani.nz` (same backend, different domains).

**Reference**: [`Thekingcrusher/online-stream-providers` — anipm/manifest.json](https://raw.githubusercontent.com/Thekingcrusher/online-stream-providers/refs/heads/main/anipm/manifest.json) (payload embedded in manifest)

---

## Embed-only / blocked services

### VidRift — https://vidrift.net ❌ Blocked

VidRift's own documentation states:

> "Fetching an `/embed/*` URL with a script instead of framing it returns 403."

The stream endpoints (`/api/source/…`, `/api/boot/…`) require a signed
`playbackToken` plus a cookie issued during iframe load. Direct requests
return a Cloudflare 403.

**What would unlock it**: official partner arrangement with VidRift.

---

### VidNest — https://vidnest.fun ❌ Blocked

Streams are resolved by the embedded player JS calling `promox.vidnest.fun`.
Direct requests to that endpoint return `403 missing or invalid nonce`. The
nonce is computed inside the player at runtime and cannot be reproduced
externally without executing the player JS in its original context.

**What would unlock it**: official stream API or key from VidNest.

---

### Vidly — https://vidly.pro ❌ Blocked

The player calls `/api/sources?kind=…&t={sealed}` where `sealed` is a
`v1.<base64-ciphertext>` token generated server-side per page load. The
server-side signing key is not exposed in any public bundle.

**What would unlock it**: official stream API from Vidly.

---

### Vidy.st — https://www.vidy.st ❌ Unsupported

Vidy's own documentation explicitly states:

> "What Vidy does not do: There is no catalog, account wall, or watchlist in
> this app."

Embed-only player with postMessage events only. No stream API exists or is
planned per the documentation.

---

### AniEmbed — https://aniembed.se ❌ Unsupported

Embed-only (`GET /e/{anilistId}/{ep}`). Every page load serves a Cloudflare
challenge script. No stream API documented or found in public bundles.

---

### VidFast — https://vidfast.vc ❌ Unsupported

Client-rendered Next.js application. The public page returns 53 bytes.
No API documentation, no server-rendered stream data, no public JS bundle
found containing stream endpoint definitions.

---

## What would unlock the remaining providers

For VidRift, VidNest, and Vidly: an official stream API or written permission
for programmatic non-iframe access from the operator.

For Vidy.st, AniEmbed, and VidFast: a stream API does not appear to exist at
all. These are iframe-only by design and would require the operator to build
one.

Once an endpoint returning HLS or MP4 JSON is available, adding a provider
takes roughly 150 lines: copy `src/megavid.src.js` as the simplest template,
map the response in the `_resolveOne` function, register it in `index.json`,
and add mocked tests.
