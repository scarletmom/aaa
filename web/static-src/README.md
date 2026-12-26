# Static parts of iplays.link

The video player (`player/`), the Telegram Mini App (`tg/`), their scripts and styles (`assets/`), and Monetag's push worker (`sw.js`). `scripts/sync-static.ts` links them into `public/` for `npm run dev`, and copies them there with `assets/js/` obfuscated for `npm run build`. Edit them here, never in `public/`.

## Structure

```
assets/css/style.css   the player's look
assets/js/app.js       starts the player page: its logo, visit tracking
assets/js/player.js    the player
player/index.html      player/?embed=1&url=… | endpoint=…
tg/index.html          Telegram Mini App (assets/js/tg-app.js)
_redirects             the old blog's addresses, for hosts that read it (keep in step with src/lib/oldAddresses.ts)
```

They fetch `/data/…` (`src/data/`, written by `src/app/data/[...file]/route.ts`) at runtime.

## Player

`/player/?embed=1&url=<stream>` is only the player; the videos pages and `/play/` show it in an iframe. A plain `/player/?url=…` link goes to `/play/`.

`/player/?endpoint=<json url>` (alias `?type=fetch&url=`) fetches a JSON description and builds a full watch page from it: title, description, channel, date, poster, tags, chapters, external WebVTT/SRT subtitles, a countdown for `startsAt` in the future, an Up next list and autoplay of the first related item at the end. Only `source` (or a `sources` fallback list) is required; relative links resolve against the endpoint. `src/data/streams/big-buck-bunny.json` is an example. `allowedEndpoints` in `src/data/player.json` limits which servers it may load from.

| Format | Engine |
| --- | --- |
| HLS `.m3u8` | hls.js (native on Safari) |
| DASH `.mpd` | dash.js |
| FLV, MPEG-TS | mpegts.js |
| MP4, WebM, Ogg, MOV, MKV, audio | the browser |

Custom controls: seek bar with buffer and hover time, live edge button with DVR scrubbing, volume (remembered), settings menu (quality with Auto, speed, audio track, subtitles, copy link at current time, stats for nerds), picture-in-picture, fullscreen, resume where you left off, `t=<seconds>` start time, double-tap to skip on touch, and keyboard shortcuts (press `?` on the player).

An endpoint can also return `embed` (a page URL) instead of a source; the player then shows that page in an iframe with the same title, description and Up next list. A `related` item may carry `href`: a page to open as-is instead of playing it here. An `episodes` list (`["url", …]` or `[{ "title", "url", "poster" }]`) shows numbered episodes under the video; each opens the same endpoint with `&ep=N`, which plays that episode instead of `source` (or `embed`), and at the end Up next goes to the next episode. The Episodes button in the controls opens a row of episode cards inside the player, so it works in fullscreen; picking one there (or the next-episode countdown) switches in place, fetching the endpoint again for fresh links, and keeps fullscreen and the episode across a reload. The videos server uses this to send Up next back to each video's own page. `player/?embed=1&share=<page>&endpoint=…` (embed and share first) shows the player alone, for the Next.js `/videos/` page to frame: the page loads no ad tag of its own, "Copy link at current time" copies `<page>&t=…`, and the frame and the page keep the episode in step with messages: the player posts `{ type: 'ledger-player:ready' | 'ledger-player:episode', episode }` when it loads or switches, and switches when the page posts `{ type: 'ledger-player:play-episode', episode }`.

Engines are loaded from jsDelivr only when needed. Links without a known extension are tried natively, then as HLS, then DASH; `?type=hls|dash|flv|ts|native&url=…` forces one. The stream's server must allow cross-origin playback (CORS); RTMP/RTSP can't play in browsers.

## Link-only parameters

`assets/js/query-parser.js` runs first on every page. When a link carries `token`, `endpoint`, `url`, `type` or `t`, it saves the full query in the tab's `sessionStorage` and trims the address bar (`blog/x/?token=…` shows as `blog/x/`, `player/?endpoint=…` as `player/`). Reloading or going back in that tab still works; the short URL opened in a new tab or later doesn't carry them. Page scripts read `window.LedgerQuery` instead of `location.search`.

## Link gate (`?token=`)

The blog, `/play/` and `/terabox/` opened with `?token=<JWT>` show a banner at the top and a "Click here" box at the bottom of the page:

1. **Continue to link** in the banner scrolls smoothly down to the box.
2. **Click here** starts a countdown (`linkGate.countdownSeconds`, default 10).
3. **Click here to get link** sends a request to the token's `fetchurl` with the JWT in a header (`Authorization: Bearer <token>` by default), then redirects to the URL the server returns.

The browser only *reads* the token payload (`fetchurl`, `step`, `pages`, `exp`); it cannot check the signature, so **your server must verify the JWT** before returning a link. The server's response can be `{"url": "…"}` (or `redirect` / `location` / `link`, optionally inside `data`), a JSON string, or a plain-text URL. Only http(s) targets are followed. Because the request carries an `Authorization` header, the server must answer CORS preflight requests from this site (`Access-Control-Allow-Origin`, `Access-Control-Allow-Headers: Authorization`).

With the videos ecosystem, the token comes from `server` (its `fetchurl` is the server's `/api/gate`), which answers with a player link whose endpoint is the server's `/api/play`. To accept only that server, set `linkGate.allowedOrigins` here and `allowedEndpoints` in `src/data/player.json` to the server's origin.

Settings live under `linkGate` in `src/data/site.json`: `method`, `header`, `scheme`, `countdownSeconds`, the wording in `text`, and `allowedOrigins`. Leave `allowedOrigins` empty to accept any `fetchurl`, or list origins (e.g. `["https://api.example.com"]`) so only your own server can be used.

## Ads

Monetag's Multitag sits in `player/index.html`:

```html
<script src="https://quge5.com/88/tag.min.js" data-zone="308861" async data-cfasync="false"></script>
```

It's written into the HTML rather than added by a script because Monetag's installation check reads
the raw page. The Next.js pages load theirs from `src/components/shell/AdTag.tsx`.

`sw.js` is Monetag's push worker. It sits at the site root so that it controls the whole site. Nothing registers it on its own; the page tag does. `_headers` sets `Cache-Control: no-cache` on it for hosts that read that file (Cloudflare Pages, Netlify), so updates are picked up.

The link gate's wait time is `linkGate.countdownSeconds` (see above).

## Telegram Mini App (`tg/`)

`/tg/` is a Telegram Mini App for videos whose host won't let them play inside the player. The
player links to it (an endpoint's `external` URL) instead of showing an error. It reads the token
from Telegram's `start_param` (or `?startapp=` in a normal browser), shows the video, plays a
rewarded ad, then asks the video server for the link and opens it in the browser with
`Telegram.WebApp.openLink`. If there's no ad to show twice in a row, the visitor is let through; if
an ad blocker refuses the ad script, they're asked to turn it off instead.

- The ad SDK tag is the first thing in `tg/index.html`'s `<head>`. Its `data-sdk` name is the function the page calls.
- `src/data/site.json` → `telegramApp.apiUrl` is the video server's address.
- In BotFather, create the Mini App with `/newapp` and point it at `https://<this site>/tg/`.
  Its direct link (`https://t.me/<bot>/<app>`) is the server's `TELEGRAM_APP_URL`.

## Page index (`pages.json`)

`/pages.json` lists the pages that show the link gate, each as `{ "slug": …, "title": … }`, where `slug` is the path without the domain. The link-gate server picks pages from it. `src/app/pages.json/route.ts` writes it on every build.
