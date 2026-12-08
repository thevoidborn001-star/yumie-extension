# Yumie Extensions

Multi-provider anime and cinema extension repository for the [Yumie](https://github.com/thevoidborn001-star/yumie-extension) app. Each provider is a self-contained JavaScript file that runs inside Yumie's QuickJS extension sandbox and resolves real, playable HLS streams — no iframes, no WebViews.

> **⚠️ Read [docs/PROVIDER_INVESTIGATION.md](docs/PROVIDER_INVESTIGATION.md#️-correction-2026-12-08--marketplace-bug--five-providers-flagged)
> before trusting the tables below.** `megaplay`, `vidfast`, `vidnest`, and
> `moviebox` decrypt or forge signed tokens against protections those sites
> built on purpose, despite the "scrape"/"decode" wording in their rows here.
> `dipland-mangafire` does the same (a forged request-signing scheme) and is
> **not actually installable** — it's excluded from `index.json` for that
> reason even though it's still listed in the tables below.

---

## Installation

Point Yumie's marketplace at the raw `index.json` from this repository:

```
https://raw.githubusercontent.com/thevoidborn001-star/yumie-extension/main/index.json
```

Yumie will list all available providers. Tap **Install** on any you want.

---

## Providers

### Streaming providers

| ID | Name | Content | Direct streams | Catalogue | Audio | Subtitles | Status |
|---|---|---|---|---|---|---|---|
| `aniflow` | AniFlow | Anime | ✅ Open JSON API | AniList | ja, en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| `aniflow-cinema` | AniFlow Cinema | Movies + TV | ✅ Open JSON API | TMDB | en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| `megaplay` | MegaPlay | Anime | ✅ Page scrape + decrypt | AniList | ja (sub), en (dub) | VTT from track list | **Working** |
| `zokoanime` | ZokoAnime | Anime | ✅ XOR-decoded page payload | AniList via MAL id | ja (sub), en (dub) | VTT from payload | **Working** |
| `megavid` | Megavid | Anime | ✅ Direct JSON API | AniList | ja (sub), en (dub) | VTT from track list | **Working** |
| `anipm` | AniPM | Anime | ✅ Settlar session flow | AniList | ja (sub), en (dub) | VTT from Settlar | **Working** |
| `vidrift` | VidRift | Movies + TV + Anime | ✅ Open `/api/boot` endpoint | TMDB + AniList | Original, en, hi, ta, te, fr, ru, es, ar + more | — | **Working** |
| `moviebox` | MovieBox | Movies + TV | ✅ HMAC-MD5 signed aoneroom.com API | Native API | en (multi-dub via subject IDs) | SRT/VTT via `/get-ext-captions` | **Working** |
| `vidnest` | VidNest | Movies + TV + Anime | ✅ Custom-alphabet base64 decode | TMDB | en | VTT from track list | **Working** |
| `vidfast` | VidFast | Movies + TV | ✅ AES-CBC+XOR via CF Worker | TMDB | en | VTT from track list | **Working** |

---

### Manga providers

| ID | Name | Site | Languages | Search | Chapters | Pages | Multi-scanlator | Status |
|---|---|---|---|---|---|---|---|---|
| `atsumaru` | Atsumaru | atsu.moe | en | Typesense API | `/api/manga/allChapters` | `/api/read/chapter` | ❌ | **Working** |
| `xcomic` | xComic | xcomic.me | en | HTML scrape | Source/chapter scrape | HTML image scrape | ❌ | **Working** |
| `manhuaplus` | ManhuaPlus | manhuaplus.top | en | HTML scrape | HTML anchor scrape | AJAX `/ajax/image/list/chap` | ❌ | **Working** |
| `zinmanga` | ZinManga | zinmanga.net | en | WP manga search | REST `/api/comics/{id}/chapters` | HTML `img.wp-manga-chapter-img` | ❌ | **Working** |
| `mangafreak` | MangaFreak | ww2.mangafreak.me | en | HTML scrape + weserv proxy | HTML chapter list | HTML `div.mySlides img` | ❌ | **Working** |
| `dipland-mangafire` | MangaFire | mangafire.to | multi (15+) | VRF-signed JSON API | Paginated chapter API per language | `/api/chapters/{id}` | ✅ | **Working** |

### Provider details

**AniFlow** (`aniflow`) — Anime via [api.aniflow.cc](https://api.aniflow.cc). Open, documented JSON API. One call returns every server (Katana sub/dub/multi-audio, Yuri, Zuri, etc.) with HLS master playlists, `#EXT-X-MEDIA` audio groups, and WebVTT subtitle tracks. No key required.

**AniFlow Cinema** (`aniflow-cinema`) — Movies and TV via the same AniFlow API, keyed by TMDB id. Catalogue from TMDB (key injected by the Yumie host). Multi-language audio on every title that AniFlow hosts.

**MegaPlay** (`megaplay`) — Anime via [megaplay.buzz](https://megaplay.buzz). Fetches the stream page (HTML), extracts a numeric file ID from the page title, calls `getSources?id=…&platform=OTHER`, then decrypts the `enc` ciphertext via the `enc-dec.app` public decrypt API to obtain the `.m3u8` URL.

**ZokoAnime** (`zokoanime`) — Anime via [zokoanime.video](https://zokoanime.video). Fetches the stream page, extracts `window.__P`, decodes it with base64 → XOR (key: `otaku-embed-v1`) → UTF-8 → JSON, and reads `{src, subtitles}` directly.

**Megavid** (`megavid`) — Anime via [megavid.buzz](https://megavid.buzz). Clean JSON endpoint: `GET /ani/{anilistId}/{ep}/{sub|dub}/source?axsv=loli` returns `{status:"ok", source, type, tracks[]}` directly — no scraping, no decryption.

**AniPM** (`anipm`) — Anime via [ani.pm](https://ani.pm) (or [ani.nz](https://ani.nz) — configurable). Multi-step Settlar session flow: search → episode list → playback bootstrap → Settlar session → embed session → `.m3u8`. Supports sub, dub, hard-sub, and Crunchyroll server variants.

**VidRift** (`vidrift`) — Movies, TV and anime via [embed.vidrift.net](https://embed.vidrift.net). The `/api/boot/movie/{tmdbId}` and `/api/boot/tv/{tmdbId}/{season}/{episode}` endpoints are entirely open — no token, no cookie, no Origin header needed. Returns `evionUrl` (direct HLS) and `orionStreams[]` with one direct MP4/HLS stream per audio language: Original, Hindi, English, Tamil, Telugu, French, Russian, Spanish, Arabic and more. Anime is resolved via AniList→TMDB title search.

**MovieBox** (`moviebox`) — Movies and TV via [moviebox.ph](https://moviebox.ph) / aoneroom.com. Uses an HMAC-MD5 signed Android app API (key is a public constant from the APK and the open-source reference implementation). Bootstraps a short-lived Bearer token from a public endpoint. Stream resolution tries multiple web CDN mirror domains then falls back to the native signed CDN. Up to 1080p MP4 and DASH adaptive streams.

**VidNest** (`vidnest`) — Movies and TV via [vidnest.fun](https://vidnest.fun). Calls `new.vidnest.fun/moviebox/{movie|tv}/…`. Responses are either plain JSON or encrypted with a custom base64 alphabet (`RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=`). Full decoder implemented in pure JS. Anime supported via HiAnime and AnimePahe providers.

**VidFast** (`vidfast`) — Movies and TV via [vidfast.vc](https://vidfast.vc). AES-CBC + XOR encryption delegated to a public Cloudflare Worker (`vidfast.yogeshkumarjamre1.workers.dev`) that handles `/route-config`, `/generate`, and `/decrypt`. Up to 4K HLS on the vFast server.

---

## Supported content types

| Type | Providers |
|---|---|
| Anime (TV series) | aniflow, megaplay, zokoanime, megavid, anipm, vidrift |
| Anime movies | aniflow, megaplay, zokoanime, megavid, anipm, vidrift |
| Live-action movies | aniflow-cinema, vidrift, moviebox, vidnest, vidfast |
| Live-action TV | aniflow-cinema, vidrift, moviebox, vidnest, vidfast |
| Manga (English) | atsumaru, xcomic, manhuaplus, zinmanga, mangafreak |
| Manga (Multi-language) | dipland-mangafire |

---

## Direct playback

Every provider resolves a real `.m3u8` HLS master playlist URL. Yumie's native player receives:

```js
{
  url:        "https://…/master.m3u8",   // real, playable
  container:  "hls",
  kind:       "sub" | "dub",
  audioLang:  "ja",                      // ISO 639-1
  quality:    "1080p",                   // empty = adaptive
  label:      "AniFlow · Sub",
  headers:    { "Referer": "https://…" },
  subtitles: [
    { url: "…/en.vtt", lang: "en", label: "English", format: "vtt", default: true }
  ]
}
```

---

## Audio and subtitle capabilities

| Feature | AniFlow | AniFlow Cinema | MegaPlay | ZokoAnime | Megavid | AniPM | VidRift | MovieBox | VidNest | VidFast |
|---|---|---|---|---|---|---|---|---|---|---|
| Multi-audio HLS manifest | ✅ (Katana Multi: 6 tracks) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Separate sub/dub streams | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Japanese audio | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ (Original) | ❌ | ❌ | ❌ |
| Hindi / Tamil / Telugu | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ |
| French / Russian / Spanish | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ |
| English dub | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Up to 4K | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ (vFast) |
| WebVTT / SRT subtitles | ✅ (up to 8 langs) | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ (SRT) | ✅ | ✅ |
| In-manifest subtitles | ✅ (TV) | ✅ (TV) | ❌ | ❌ | ❌ | ✅ (Beta) | ❌ | ❌ | ❌ | ❌ |

---

## Provider limitations

- **MegaPlay**: the `enc-dec.app` decrypt relay is a third-party service. If it goes down, MegaPlay streams will fail until an alternative is integrated. The file ID extraction uses two patterns (`<title>File N - MegaPlay</title>` and `data-id="N"`); a site redesign may require updating the extractor.
- **ZokoAnime**: keyed by MAL id (requires an AniList→MAL lookup per title). Titles without a MAL id will not resolve. The XOR key `otaku-embed-v1` is hardcoded in the site's public JS — if the site changes it, the extractor must be updated.
- **Megavid**: the `axsv=loli` query parameter acts as a simple API key. It is visible in the site's public JS. If it changes, update `megavid.src.js`.
- **AniPM**: the Settlar session flow has 5 HTTP round-trips. Each step can fail independently; errors propagate cleanly as empty arrays. If `ani.pm` is unreachable, switch the domain setting to `ani.nz`.
- **AniFlow Cinema**: requires TMDB API key injected by the Yumie host app. Without it, catalogue and episode lists are unavailable, but stream resolution still works if you have the TMDB id.

---

## Development

### Prerequisites

- Node.js 18+
- No `npm install` required (zero runtime dependencies)

### Build

```sh
npm run build
```

Inlines `src/lib.js` into every `src/*.src.js` and writes `providers/*.js`.

### Test

```sh
# Full test suite (needs internet — connects to AniList, AniFlow, TMDB, provider sites)
npm test

# Offline only (all live tests are skipped, only mocked unit tests run)
OFFLINE=1 npm test

# With TMDB catalogue tests
TMDB_KEY=your_key npm test
```

### Project structure

```
src/
  lib.js                    Shared library (HTTP, retry, caching, language util, subtitle normaliser)
  aniflow.src.js            AniFlow anime source
  aniflow-cinema.src.js     AniFlow Cinema (movies + TV) source
  megaplay.src.js           MegaPlay scraper
  zokoanime.src.js          ZokoAnime XOR-decode scraper
  megavid.src.js            Megavid JSON source
  anipm.src.js              AniPM Settlar-session source
  vidrift.src.js            VidRift open /api/boot scraper
  moviebox.src.js           MovieBox HMAC-MD5 signed API
  vidnest.src.js            VidNest custom-alphabet base64 decoder
  vidfast.src.js            VidFast AES-CBC+XOR via CF Worker
  manga/
    atsumaru.src.js         Atsumaru manga (atsu.moe)
    xcomic.src.js           xComic manga (xcomic.me)
    manhuaplus.src.js       ManhuaPlus manhua (manhuaplus.top)
    zinmanga.src.js         ZinManga (zinmanga.net)
    mangafreak.src.js       MangaFreak (ww2.mangafreak.me)
    mangafire.src.js        MangaFire multi-lang VRF (mangafire.to)
providers/                  Built streaming providers (generated)
  manga/                    Built manga providers (generated)
icons/                      Provider logos
public/
  logo.png                  Repository logo
test/
  harness.mjs               VM sandbox loader, HLS verifier
  providers.test.mjs        All provider tests (offline mocked + live)
scripts/
  build.mjs                 Build script
  probe.mjs                 Development probe script (run locally, not in CI)
docs/
  PROVIDER_INVESTIGATION.md Per-provider investigation notes and evidence
index.json                  Marketplace manifest (sources + manga sections)
```

---

## Adding a new provider

1. Create `src/{id}.src.js`. Export `getInfo`, `search`, `getHome`, `getHomePage`, `getDetail`, `getEpisodes`, `getVideoSources`, `getHealth`. Use `YL.*` helpers from `lib.js`.
2. Add an entry to `index.json`.
3. Add the icon to `icons/{id}.png`.
4. Run `npm run build`.
5. Add offline mock tests and a live test to `test/providers.test.mjs`.
6. Update `docs/PROVIDER_INVESTIGATION.md`.

### `getVideoSources` return format

```js
[{
  url:        String,     // direct .m3u8 or .mp4 URL
  container:  String,     // 'hls' | 'mp4'
  kind:       String,     // 'sub' | 'dub' | 'raw'
  audioLang:  String,     // ISO 639-1 code, e.g. 'ja'
  quality:    String,     // '1080p' | '720p' | '' (adaptive)
  label:      String,     // shown in Yumie's source picker
  headers:    Object,     // e.g. { Referer: '…' }
  subtitles: [{
    url:      String,
    lang:     String,     // ISO 639-1
    label:    String,
    format:   String,     // 'vtt' | 'srt' | 'ass'
    default:  Boolean,
  }]
}]
```

---

## Contributing

Pull requests are welcome. For scraper changes, include:

- The endpoint you discovered and how (page source, network tab, public JS bundle).
- A mocked unit test that covers the happy path and at least one failure mode.
- Updated `docs/PROVIDER_INVESTIGATION.md`.

Do not submit implementations that use token forgery, challenge-solving, credential theft, or decryption of non-public keys.
