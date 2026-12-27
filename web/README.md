# iplays.link web

The website: Next.js (App Router), TypeScript and Tailwind CSS, exported as static HTML. Everything that needs a database or a key is asked of `server/` from the browser.

## Run

```sh
npm ci
npm run dev       # http://localhost:5174  (or ../run.sh web)
npm run typecheck
npm run build     # writes out/, the folder to deploy
npm run preview   # serves out/ at http://localhost:8080
```

To test on a phone on the same Wi-Fi, open `http://<this computer's IP>:5174` (macOS: `ipconfig getifaddr en0`). In development the site and the server accept that address and call the API on it; restart both if the IP changes. Browsers treat a plain `http://` network address as insecure, so there the Paste button is hidden and posting a comment fails.

`dev` and `build` first put the player, the Telegram Mini App and the ad worker from `static-src/` into `public/` (see `static-src/README.md`). Never edit those copies.

`NEXT_PUBLIC_API_URL` points at the server (default `apiUrl` in `src/data/site.json`; `.env.development` sets `http://localhost:3000`).

## Pages

| Address | What it is |
| --- | --- |
| `/` | Video Search: Instagram reel or post → a frame of its video or one of its photos → matching videos |
| `/photo/` | Photo Search: the same results from a photo |
| `/videos/` | Videos, for signed-in members: videos, shorts, Terabox, categories, history (`?v=<id>&ep=N&t=<seconds>` to watch). Guests go to `/signin/?next=…` and come back |
| `/play/` | Player for any stream or file link (`?url=`) |
| `/profile/` | Plan, searches left, account number, payments, history, Blog, Terabox, theme, log out |
| `/terabox/` | Public page for Terabox links; plays them on `/videos/?tab=terabox` |
| `/blog/`, `/blog/<slug>/` | The blog |
| `/privacy/` | What we store, and how to ask for something to be removed (`contactEmail` in `src/data/site.json`) |
| `/signin/` | Sign in or register |
| `/<code>` | A video's short address, e.g. `/euy2k`. The 404 page looks the code up on the server and goes on to the video (`src/lib/shareLink.ts`) |

`/videos/`, `/profile/` and `/signin/` are `noindex` and left out of the sitemap. Old `/pages/…`, `article.html` and `section.html` addresses move on through `static-src/_redirects`, and in the browser through `src/lib/oldAddresses.ts` on hosts that ignore that file.

## Search

`src/lib/finder.ts` calls the server. Loading a link carries a search pass (`src/lib/searchPass.ts`), good for two hours; each search with a frame or a photo solves a Turnstile check of its own (`src/lib/captcha.ts`). A check is invisible unless Cloudflare wants the visitor to act. `src/lib/searchUsage.ts` shows what the server says is left today; the server does the counting. Results show a thumbnail, title, type and similarity. Their links never reach the page: `MatchPlayer.tsx` sends a result's two ids to the server, which resolves the video and answers with an endpoint for the site's player. Watching needs an account. A result that can't be played shows only its domain, and the whole link to a Pro.

A finished search is kept for the tab in `sessionStorage` (`src/lib/keptSearch.ts`), because signing in to Pro reloads the page to stop the ads. It belongs to the account that is signed in: logging out or changing account drops it.

## Blog

Posts live in the database and are written in the admin under **Blog**. The build reads them from `GET /api/blog/posts?full=1` and makes a page for each, so search engines get the full text and metadata. **Build and deploy again after publishing.** Until then a new post already works for visitors: the list refreshes in the browser and the 404 page loads the post. If the server can't be reached the build prints a warning and goes on without posts.

## Videos

On phones, `VideosNav.tsx` puts the menu button, logo and a search icon in one line (the frame hides its own header for it, see `data-own-bar`), and `VideosMenu.tsx` is the side menu with Shorts, Terabox, Categories and History. Wider windows show those as tabs.

The videos need an account and a watch pass (`src/lib/watchPass.ts`), which a solved check gives for 15 minutes. `WatchCheck.tsx` renews it unseen while someone is watching. Once it has run out, it stops the video, hides the page and opens a dialog that runs the check. New calls for videos go through `watchRequest` in `src/lib/videos.ts`.

## Accounts and Pro

- Registering takes a name and a captcha and gives a 16-character account number, which is the only login. Profile shows it again (`GET /api/account/number`). The session is kept in `localStorage` and re-checked with `GET /api/account` on every full load.
- `useUpgrade()` opens the Pro dialog from anywhere. Payment happens in Dodo's own form inside the dialog (`dodopayments-checkout`); if the form can't load, the buyer goes to the same checkout on Dodo's page and returns to `/videos/?pro=<ref>`. Only the server's answer turns an account Pro.

## Ads

`AdGate` sits around every page. Anyone without a valid ad-free pass (Pro) gets the ad tag, and a notice in place of the page while an ad blocker is on (`lib/adBlock.ts`). The sign-in page has neither, and search engines and the privacy page never get the notice.

- `useHoldAds(open)` keeps ads away while a sign-in or payment dialog is open; use it in any new one.
- Spread `keepsTap` (`lib/ads.ts`) on a button that opens a file picker or uses the clipboard, or an ad opening on that tap stops it from working.
- `/player/` opened on its own does the same checks in `static-src/assets/js/app.js`; change both together.

## Code

```
src/app/                 routes, sitemap.ts, robots.ts, manifest.ts, pages.json/, data/
src/components/shell/    the frame around every page: menu, ads, visit tracking, 404
src/components/search/   Video Search and Photo Search
src/components/videos/   Videos and the watch page
src/components/{player,profile,blog,terabox,auth,checkout,link-gate}/
src/components/ui/       shared pieces: styles.ts, Icons.tsx (lucide), Modal, LinkBox, Intro
src/lib/                 API calls, session, formatting, SEO helpers
src/data/                site settings, plan perks, player settings and a sample stream
src/styles/globals.css   Tailwind, light and dark colours, breakpoints (`max-*` below 480/640/760/1080px)
```
