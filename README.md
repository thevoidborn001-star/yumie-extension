# Yumie Extensions

Multi-provider anime and cinema extension repository for the [Yumie](https://github.com/thevoidborn001-star/yumie-extension) app. Each provider is a self-contained JavaScript file that runs inside Yumie's QuickJS extension sandbox and resolves real, playable HLS streams — no iframes, no WebViews.

---

## Installation

Point Yumie's marketplace at the raw `index.json` from this repository:

```
https://raw.githubusercontent.com/thevoidborn001-star/yumie-extension/main/index.json
```

Yumie will list all available providers. Tap **Install** on any you want.

---

## Providers

| ID | Name | Content | Direct streams | Catalogue | Audio | Subtitles | Status |
|---|---|---|---|---|---|---|---|
| `aniflow` | AniFlow | Anime | ✅ Open JSON API | AniList | ja, en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| `aniflow-cinema` | AniFlow Cinema | Movies + TV | ✅ Open JSON API | TMDB | en, hi, ta, te, kn, it + more | WebVTT up to 8 langs | **Working** |
| `megaplay` | MegaPlay | Anime | ✅ Page scrape + decrypt | AniList | ja (sub), en (dub) | VTT from track list | **Working** |
| `zokoanime` | ZokoAnime | Anime | ✅ XOR-decoded page payload | AniList via MAL id | ja (sub), en (dub) | VTT from payload | **Working** |
| `megavid` | Megavid | Anime | ✅ Direct JSON API | AniList | ja (sub), en (dub) | VTT from track list | **Working** |
| `anipm` | AniPM | Anime | ✅ Settlar session flow | AniList | ja (sub), en (dub) | VTT from Settlar | **Working** |

### Provider details

**AniFlow** (`aniflow`) — Anime via [api.aniflow.cc](https://api.aniflow.cc). Open, documented JSON API. One call returns every server (Katana sub/dub/multi-audio, Yuri, Zuri, etc.) with HLS master playlists, `#EXT-X-MEDIA` audio groups, and WebVTT subtitle tracks. No key required.

**AniFlow Cinema** (`aniflow-cinema`) — Movies and TV via the same AniFlow API, keyed by TMDB id. Catalogue from TMDB (key injected by the Yumie host). Multi-language audio on every title that AniFlow hosts.

**MegaPlay** (`megaplay`) — Anime via [megaplay.buzz](https://megaplay.buzz). Fetches the stream page (HTML), extracts a numeric file ID from the page title, calls `getSources?id=…&platform=OTHER`, then decrypts the `enc` ciphertext via the `enc-dec.app` public decrypt API to obtain the `.m3u8` URL.

**ZokoAnime** (`zokoanime`) — Anime via [zokoanime.video](https://zokoanime.video). Fetches the stream page, extracts `window.__P`, decodes it with base64 → XOR (key: `otaku-embed-v1`) → UTF-8 → JSON, and reads `{src, subtitles}` directly.

**Megavid** (`megavid`) — Anime via [megavid.buzz](https://megavid.buzz). Clean JSON endpoint: `GET /ani/{anilistId}/{ep}/{sub|dub}/source?axsv=loli` returns `{status:"ok", source, type, tracks[]}` directly — no scraping, no decryption.

**AniPM** (`anipm`) — Anime via [ani.pm](https://ani.pm) (or [ani.nz](https://ani.nz) — configurable). Multi-step Settlar session flow: search → episode list → playback bootstrap → Settlar session → embed session → `.m3u8`. Supports sub, dub, hard-sub, and Crunchyroll server variants.

---

## Supported content types

| Type | Providers |
|---|---|
| Anime (TV series) | aniflow, megaplay, zokoanime, megavid, anipm |
| Anime movies | aniflow, megaplay, zokoanime, megavid, anipm |
| Live-action movies | aniflow-cinema |
| Live-action TV | aniflow-cinema |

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

| Feature | AniFlow | AniFlow Cinema | MegaPlay | ZokoAnime | Megavid | AniPM |
|---|---|---|---|---|---|---|
| Multi-audio HLS manifest | ✅ (Katana Multi: 6 tracks) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Separate sub/dub streams | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Japanese audio | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Hindi / Tamil / Telugu | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| English dub | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebVTT subtitles | ✅ (up to 8 langs) | ✅ | ✅ | ✅ | ✅ | ✅ |
| In-manifest subtitles | ✅ (TV) | ✅ (TV) | ❌ | ❌ | ❌ | ✅ (Beta) |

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
providers/                  Built files (generated — do not edit directly)
icons/                      Provider logos
test/
  harness.mjs               VM sandbox loader, HLS verifier
  providers.test.mjs        All provider tests (offline mocked + live)
scripts/
  build.mjs                 Build script
  probe.mjs                 Development probe script (run locally, not in CI)
docs/
  PROVIDER_INVESTIGATION.md Per-provider investigation notes and evidence
index.json                  Marketplace manifest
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
