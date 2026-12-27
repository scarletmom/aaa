# server

The API behind the blogsite. It reads the same PostgreSQL database as the admin (`resources`, `categories` and
`workflows`), handles accounts and Pro payments, and is the only place a post's Real URL is read.

## Flow

| # | Where | What happens |
| - | ----- | ------------ |
| 1 | blogsite | The visitor registers or signs in (Turnstile + account number) and gets an account token. |
| 2 | `/videos/` | `POST /api/watch/pass` trades a Turnstile token for a 15-minute watch pass. With it, `GET /api/videos`, `/api/shorts` and `/api/terabox/videos` list what's published. |
| 3 | `/videos/?v=<tag>` | `GET /api/videos/:tag` answers with the video and `play`, a `/api/play?token=` link signed for 3 hours. |
| 4 | `/player/` | Fetches `GET /api/play?token=`: title, description, channel, poster, the stream (`source`) or iframe page (`embed`), and `related` items that link back to `/videos/?v=<tag>`. |

**Watch pass.** Being signed in isn't enough for the videos: every request for them also needs `X-Watch-Pass`, or it's a
403 `captcha_needed`. A pass is a JWT good for one sign-in and `watchPassTtlSeconds` (`lib/config.js`). The Terabox worker
(`cf/src/lib/auth.js`) checks the same pass, sent as `?pass=`. A stream that already plays isn't cut off by the server.

## Which database it uses

`npm start` runs `run.js`. Without `APP_KEY` the server uses this folder's `.env` (or the host's environment) as it is. With `STUDIO_URL`
and `APP_KEY`, the workspace picked for it in the admin under **Settings → Apps** decides `DATABASE_URL`, `ACCOUNT_PEPPER`,
`STUDIO_URL`'s workspace and the two workflow keys, whatever `.env` says. It moves over within about 15 seconds of a change. While
the admin can't be reached a running server stays where it is, and a starting one waits: it never falls back to another
database. On a host, the start command must be `npm start`, not `node server.js`. Scripts such as `npm run db:seed` always use `.env`.

Old shared links (`<server>/r/<tag>`) redirect to `/videos/?v=<tag>` on the blogsite.

Only step 4 reads `real_url`. It runs the URL through the admin's active workflows, read straight
from the database, the same way the admin's `/resolve` does (first active workflow, by name, whose
Input node matches). An Iframe post (`real_url_type = 'iframe'`) is shown as is unless its
`run_workflow` is on; then its page URL goes through the workflows too. Old ad-site links still work:
`…/player/?url=<stream>` has the inner stream resolved, and `…/embed/?url=<page>` becomes an iframe
on the blogsite's player.

## Accounts

| Role | How an account gets it | Videos |
| ---- | ---------------------- | ------ |
| `free` | every new account (`POST /api/register`), and a Pro pass that has ended | yes, with ads; Pro videos and shorts stay locked |
| `pro` | a purchase, or an admin changing the plan under Users | all of them, no ads |

The account number is 16 random hex characters (xxxx-xxxx-xxxx-xxxx, 64 bits) made by the server; accounts made
before that keep their UUID. It is the only login. `accounts.account_number` holds it as it is, so members can see it on
their Profile and the admin can look it up. **A copy of the database or a backup can therefore be used to log in as anyone:
keep both private.** Logins go through `accounts.account_key` (also `pro_checkouts.account_key`), its HMAC-SHA256 under
`ACCOUNT_PEPPER`.

Accounts from before numbers were stored have `account_number` NULL, as a key can't be turned back into its number. It is
filled in when the member next signs in with it, or for everyone at once from a MySQL backup that still holds plain
numbers, in `accounts` or in a copy such as `accounts_backup_20261123`. That only fills in numbers that still log in and
changes nothing else:

```bash
npm run db:fill-numbers -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg
```

**`ACCOUNT_PEPPER` must never change or be lost**: every login depends on it. Every server on one database needs the
same value. `server_settings.account_pepper_check` records which pepper the database was keyed with, and a server
whose pepper doesn't match refuses to start instead of touching the data. To find an account's row (e.g. to make it
Pro by hand): `npm run account-key -- xxxx-xxxx-xxxx-xxxx`.

Backups from before keying hold plain numbers in `account_number`. [Importing one](#moving-from-mysql) keys them and
gives each account a new random `public_id`. The blogsite moves the comments and likes it kept under the old id to the
new one.

Each sign-in (register, login) opens a row in `account_sessions`, and the account JWT (audience `videos-account`,
`{ sid }`, 30 days) carries only that row's random id. The blogsite renews the token with `GET /api/account` on each
page load, which also marks the session used and picks up role changes. A token whose session has ended stops working
everywhere at once.

An account can be signed in on `MAX_DEVICES` devices at once (default 2). Signing in on another ends the session used
least recently; its device is told why (`401 device_limit`) and the blogsite shows that on its sign-in dialog. Signing
in itself always works, so someone holding a shared number can't lock the owner out; the owner's answer is a new
number. Log out ends the session on the server too, freeing its place. Ended sessions are kept, with the reason,
until their last token would have expired, then cleared on start.

Tokens from before sessions (`{ sub: accountNumber }`) only work at `GET /api/account`, which trades one for a session
(counted like any sign-in).

`GET /api/account/number` answers with the account's number, for the Profile page. Profile also has two security actions,
which need the current account number as well as a token:

- `POST /api/account/sign-out-others` ends every other session; this device stays signed in.
- `POST /api/account/new-number` also swaps the account number for a new one (its open `pro_checkouts` and sessions
  follow it). The current number may be left out when it isn't stored, so a signed-in member who lost it isn't stuck. `public_id`, the random id the sites tag the account's comments, likes
  and ad-free pass with, stays the same.

### Ad-free passes

The sites never trust the stored `role` to switch ads off: it's in localStorage and anyone can edit it. Instead
every session answer for a Pro account carries `adFree`, an ES256 JWT (audience `ad-free`,
`{ sub: public_id, sid: session id }`) that ends at `pro_until` or after 24 hours, whichever is sooner; other roles get
`null`. The blogsite and its `/player/` check it with the public key alone, so a pass can't be forged or edited, and it
only counts next to an account token of the same session, so one copied out of a Pro account doesn't work in another.
Anything that doesn't check out means ads.

The site renews the pass on each page load and half an hour before it ends. One that has run out is renewed before it
counts as none, so a Pro sees no ads or ad blocker message over an old pass. `GET /api/account` allows 60 requests per
10 minutes for each session, and for each IP address without a valid token.

This stops edited, forged and shared passes. It can't stop someone changing the site's code in their own browser: what
must stay closed, such as Pro videos, is checked here on the server.

The key pair is derived from `JWT_SECRET`, so changing that secret changes the key. Put the public key in the
blogsite's `web/src/data/site.json` as `adFreeKey` (its production build refuses to run without it):

```sh
npm run ad-free-key   # with the production JWT_SECRET; the server also logs it on start
```

The blogsite is `NEWS_SITE_URL` here, so CORS allows it; in local development that's
`http://localhost:5174`.

## Video Search and Photo Search

| Step | What happens |
| ---- | ------------ |
| Pass | `POST /api/search/pass` checks a Turnstile token and answers with a pass tied to the visitor's address, good for 2 hours. Loading a link needs it in `X-Search-Pass`. Searching with a frame or a photo needs a new Turnstile token of its own in `X-Captcha-Token`, which works once. |
| Clip | `POST /api/search/clips` runs the admin's `reel-download` workflow over `<STUDIO_URL>/run/reel-download` with `REEL_DOWNLOAD_API_KEY`, and keeps the addresses of the reel's video, or of every video and photo in a post (at most 20), for 30 minutes. It takes the same answers as the admin's Reel to post page: `{ media }` with a `videoUrl`, or with `items` of `{ type, url, thumbnailUrl }`. The browser opens them through `/api/search/clips/:id/media/:index` (`/thumbnail` for the small still), because it can only copy pictures from a host that allows it. |
| Frame, photo | `lib/photoSearch.js` makes two JPEG copies, at most 1000 and 300 px on the longest side, and runs the admin's `photo-search` workflow over `<STUDIO_URL>/run/photo-search` with `PHOTO_SEARCH_API_KEY`. |
| Save | What the workflow returns is saved in `photo_searches`: the results, who searched (an account's `public_id` or a guest's hashed address) and when. The picture isn't kept. |
| Results | `id`, `searchId`, `type`, `thumbnail`, `title` and `similarity`, best first. Never `url`. |
| Watch | `POST /api/search/results/:searchId/:id/play`, for someone signed in, reads the saved `url` and runs it through the active Delivery workflows as `/api/play` does (`lib/resultPlayer.js`). The page gets a signed `/api/search/play?token=` for the player, good for 3 hours, which answers with what the workflow returned. |

A result only plays when a Delivery workflow turns its link into another one. When none matches, or it fails, the visitor
is told the video can't be played, whatever the workflow's **On error** says: the answer carries only the link's `domain`, and the whole `link` for a Pro. A result
whose `type` is `iframe` is shown as a page, any other as a stream. An `id` that is a link or used twice is replaced, and
a `title` or `thumbnail` that is the link itself is left out.

The workflow must answer with an array, empty when nothing was found. Items without an http(s) `url` are dropped, and an
answer where no item has one counts as a failed search. It must not be connected to the admin's FaceDigger step, which
looks for faces.

**Daily limit** (`lib/searchLimits.js`): 5 a day for a guest (counted by IP address, an IPv6 /64 as one) and for a Free
account; none for Pro. Loading a link or searching a photo counts, choosing other frames doesn't, the same link or photo
again that day doesn't, and one that failed doesn't. The day starts at 00:00 UTC. The role is read from the database on
each request, so a pass that ended is back on the limit at once.

## Blog

`GET /api/blog/posts` lists published posts and `GET /api/blog/posts/:slug` returns one; both are public. They are written
in the admin. On its first start with a database the server adds the site's earlier guides from `content/blog-posts.json`,
once, so deleted posts stay deleted.

## Telegram fallback for blocked hosts

Some hosts only let their own website play their HLS/DASH streams (no CORS for other sites), so the
news player can't load them even though the link opens fine on its own in a browser. With
`TELEGRAM_APP_URL` set:

1. `/api/play` sends `external: { url: "<TELEGRAM_APP_URL>?startapp=<token>" }` with every video.
   If the stream's host doesn't allow the blogsite (checked once per host every 10 minutes), it
   leaves `source` out, and the player shows **One more step: Open in Telegram** instead of
   trying. If a stream fails to load for any other reason, the player shows the same step.
2. The Mini App (`news/tg/`) reads the token, shows the video, plays a rewarded ad, then calls
   `POST /api/app/claim` and opens the resolved video link in the visitor's browser.

The `startapp` token is signed and lasts an hour; it never contains the video URL. Set
`TELEGRAM_BOT_TOKEN` to also require genuine Telegram `initData` on the Mini App's requests.

## Run

```bash
npm install
cp .env.example .env   # fill in the database, JWT_SECRET and the two URLs
npm run dev            # http://localhost:3000
```

- `PUBLIC_URL`: this server, as browsers reach it.
- `NEWS_SITE_URL`: the blogsite. Allowed by CORS; video links lead there. Its `NEXT_PUBLIC_API_URL` must be `PUBLIC_URL`.

## Database

PostgreSQL 13 or newer (tested on 15 and 18). `lib/schema.js` lists every table the server and the admin use, and both create the ones missing
when they start, so a new, empty database needs no setup. `lib/schema.js`, `lib/migrations.js` and `lib/pg.js` are the same files as
the ones in `admin/lib/site/`: change both copies together.

### Changing the database

Add an entry to the end of `lib/migrations.js` (new columns, changed values, default rows), and copy the file to
`admin/lib/site/`. Each entry runs once per database and is noted in `schema_migrations`:

- the server and the admin run the new ones when they start;
- `db:import` runs them right after loading a backup, and `db:seed` before adding the demo data;
- a PostgreSQL backup restored with `psql` catches up the next time the server or the admin starts.

So a backup of any age ends up on the current version by itself. Leave `lib/schema.js` as it is, since old backups load
into it, and never edit an entry that has already run somewhere.

For development, `docker compose up -d` in the project's root folder starts one on port 5434:
`DATABASE_URL='postgresql://demo:demo@localhost:5434/demo?sslmode=disable'`

`npm run db:seed` fills it with made-up videos, shorts, accounts and visits, and prints account numbers to sign in with. Run it
again to reset them, or with `-- --clear` to remove them. It only runs on a database on this computer.

Queries use `?` for values, which `lib/pg.js` numbers for PostgreSQL. Pass an array to `= ANY(?)`, or a list of rows to
`VALUES ?`. `updated_at` doesn't change by itself: set it in every query that is an edit.

### Moving from MySQL

`db:import` loads a MySQL backup made by db-backup-cloudflare (`.sql.gz.gpg`, or decrypted `.sql.gz` / `.sql`) into the
database in `DATABASE_URL`. It needs `gpg` (macOS: `brew install gnupg`), and asks for the backup's passphrase unless
`BACKUP_PASSPHRASE` is set.

```bash
npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg            # a new database
npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg --replace  # deletes what the database holds first
npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg --skip-terabox  # without Terabox videos
DATABASE_URL='postgresql://…' npm run db:import -- backup.sql.gz.gpg         # another database than .env's
```

- It is one transaction: if anything fails, the database stays as it was. Row counts are checked before it is saved.
- Keep the same `ACCOUNT_PEPPER` (or nobody can log in) and the admin's `SECRETS_KEY` (or saved variables can't be read).
- Tables that no app here uses, such as link-gate's `url_signers`, are listed and skipped. They stay in the backup.
- Each workspace has its own database and backup: import it with that `DATABASE_URL`, then enter the PostgreSQL URL on the
  admin's Workspaces page.
- Backups made after the move are PostgreSQL ones, restored with `gpg -d FILE | gunzip | psql DATABASE_URL`.

## Workflow engine

`lib/engine/` is a copy of the admin's engine (`engine.js`, `nodes.js`, `helpers.js`,
`conditions.js`, `files.js`) so both run workflows identically. After changing them in the admin:

```bash
npm run sync-engine
```

Workflow lists are cached for 30 seconds, so edits in the admin reach this server within that.
A workflow's own **Cache** setting is honoured and resets whenever the workflow is saved. Runs made
here don't appear in the admin's History.

## Home feed, Up next and watch history

**Watch history.** Each time an account opens a video (`GET /api/videos/:tag`) or a saved Terabox
video (`POST /api/terabox/videos/:key/view`), `watch_history` keeps it under the account's `public_id`, with how many
times and when last. The blogsite's account menu → History lists it (`GET /api/account/history`), and a member can
remove one video or clear it all. It is made on start.

**Home feed.** `GET /api/videos?page=` with no `q`, `channel` or `category`, ranked per viewer by `lib/feed.js`:

- **Score**: total views, views per day since the post was added (trending) and how new it is, weighted about equally.
- **Personal**: what the account watched (its `watch_history`, plus the last 30 days of its watch pages in `visits`)
  boosts the categories it watches most lately. Watched videos are left out, unless fewer than 40 unwatched ones are left.
- **Variety**: a category never shows twice in a row or more than 2 times in any 10 cards, so a bulk import of one
  category is spread through the feed instead of filling the top. The rule gives way only when other categories run out.
- A small shuffle, seeded by viewer and day, keeps the feed from looking the same every visit. Each viewer's order is
  kept for 10 minutes so paging doesn't repeat or skip videos; watching a video drops the account's kept order at once.

**Up next** (`related` from `GET /api/videos/:tag`, and the news player's list): 12 videos scored on similarity (same
category, shared title words), the feed's score, the viewer's favourite categories and some chance. Between 35% and 70%
come from the video's own category, picked afresh on each open; at most 3 from any other category, never more than 2
from the same category in a row, and watched videos only last.

Search results and category pages keep their own order. `sort_order` (the admin's Move up/down) no longer affects the home feed.

## Short links

Every post, short and Terabox video has a short address at the root of the site, `<site>/euy2k`. The code lives in
`share_links` (`code`, `kind`, `item_key`) and is added by a database trigger, so it's there however the video was added:
the admin, a CSV import, a workflow or the Terabox worker. Videos from before the table got theirs in the migration.

- A code is 5 characters, `a-z` and `0-9`, with at least one digit so it never matches a page name like `/photo/`. When
  5 characters fill up (ten clashes in a row), new codes get 6, and so on; the old ones keep working.
- `GET /api/share/:code` says which video it is. The site's 404 page asks it and goes on to the video's full address.
- A deleted video's code is kept, so it never opens another video.

## Visit tracking

The blogsite sends `POST /api/visit` on every page load. The server stores a row in `visits` (created on
start) with the visitor's IP, the GeoLite country/region/city/coordinates and ISP/ASN for it, the
browser's network info, device, OS, browser, language and screen. the admin shows them under **Visits**.

- The IP comes from `CF-Connecting-IP` (Render is fronted by Cloudflare), falling back to `req.ip`.
- With `MAXMIND_ACCOUNT_ID` and `MAXMIND_LICENSE_KEY` set, the GeoLite City and ASN databases are
  downloaded into `data/geoip/` on start and refreshed when older than 7 days. Without them only the
  IP is stored.
- Rows older than `VISIT_RETENTION_DAYS` (default 90) are deleted daily.
- A signed-in visitor on the blogsite also sends their account token as `account`. When it belongs to a
  live session, the visit's `account_id` is set to the account's `public_id` (which survives a new account
  number); any other token is ignored, so visits can't be pinned on someone else.
- Tokens and stream links (`token=`, `endpoint=`, `url=`, `startapp=`) are cut from the stored path.
- On the first page of each load, the site checks whether ads are blocked (ad requests refused or ad-looking
  elements hidden) and sends the result to `POST /api/visit/adblock`. Every page view carries a random
  `loadId`, and the result is written to `visits.ad_blocked` on all of that load's rows (null means the check
  never finished, or the visit predates it). When ads were blocked the server also stores a row in
  `adblock_visits` (created on start, same retention) with the place, device, browser, whether it was Brave,
  and which check caught it. the admin shows the share of visitors blocking ads under **Visits**. The site
  shows a notice instead of its pages until the blocker is off or the visitor goes Pro.

## Endpoints

| Method | Path | Auth | Answer |
| ------ | ---- | ---- | ------ |
| GET  | `/api/config` | none | `{ sitekey, adFreeKey }` |
| POST | `/api/register` | `{ fullname, captcha }` | `201 { token, expiresIn, id, name, role, proUntil, adFree, accountNumber }`; a new account is `free` |
| POST | `/api/login` | `{ accountNumber, captcha }` | `{ token, expiresIn, id, name, role, proUntil, adFree }` (`id` is the account's `public_id`) |
| GET  | `/api/account` | `Bearer <account JWT>` | the same, with the role re-read from the database and a new token. 401 `device_limit` when another device took this one's place, `session_expired` otherwise |
| POST | `/api/logout` | `Bearer <account JWT>` | `204`; the token's session ends |
| GET  | `/api/account/number` | `Bearer <account JWT>` | `{ accountNumber }`; null when it isn't stored yet |
| POST | `/api/account/sign-out-others` | `Bearer <account JWT>`, `{ accountNumber }` | the session answer; every other session ends. 403 `wrong_account_number` if the number isn't this account's |
| POST | `/api/account/new-number` | `Bearer <account JWT>`, `{ accountNumber }` | the same plus the new `accountNumber`; the old number stops logging in |
| GET  | `/api/share/:code` | none | `{ kind: "video" \| "short" \| "terabox", key }`: the video a short address opens; 404 when it's hidden or gone |
| POST | `/api/watch/pass` | `Bearer <account JWT>`, `{ captcha }` | `{ pass, expiresIn }`. At most 30 per sign-in per 10 minutes |
| GET  | `/api/videos` | `Bearer <account JWT>`, watch pass | `{ videos: [...] }` (enabled posts, no Real URL) |
| GET  | `/api/videos?page=N` | the same; optional `q` (search words), `channel` (category name), `category` (category slug; its videos come most viewed first), `pageSize` (default 40, max 100) | `{ videos, page, pages, pageSize, total, channels: [{ name, slug, avatar, count }] }`: one page of the matching posts; `channels` lists every category with its post count, its avatar falling back to its newest thumbnail |
| GET  | `/api/shorts` | the same | `{ shorts: [{ id, title, videoUrl, type, thumbnail, thumbnailSmall, durationSeconds, free, locked, createdAt, category }] }`: enabled shorts, newest first (`type` is `hls`, `dash` or `native`). Without Pro, non-free shorts come with `locked: true`, an empty `videoUrl` and no `type` |
| GET  | `/api/terabox/videos?page=N&sort=S` | the same | `{ videos: [{ key, title, teraboxUrl, thumbnail, duration, views, createdAt }], page, pages, pageSize, total, sort }`: 40 per page (optional `q`, `pageSize`), only videos with a Terabox URL. `sort` is `trending` (most views in the last 7 days, then most views overall), `popular` (most views overall) or `recent` (newest first, the default) |
| GET  | `/api/shorts/:id` | the same | `{ short }`: one short, also one older than the 200 the list holds |
| GET  | `/api/terabox/videos/:key` | the same | `{ video }`: one saved Terabox video |
| POST | `/api/terabox/videos/:key/view` | `Bearer <account JWT>` | `204`: adds a view once a saved video opens in the player (to its total and to today's count in `terabox_video_views`, which Trending sums) and puts it in the account's watch history; `404` for an unknown or unfinished video |
| GET  | `/api/videos/:tag` | the same | `{ video, access, related, play }`, and counts a view; `play` is a signed `/api/play` endpoint for the player (missing when the video is locked), and the video goes into its watch history |
| GET  | `/api/account/history?page=N` | `Bearer <account JWT>` | `{ items: [{ kind, key, count, watchedAt, video \| terabox }], page, pages, total }`: 30 per page, newest first; `kind` is `video` (with `video` as in `/api/videos`) or `terabox` (with `terabox` as in `/api/terabox/videos`); removed videos are left out |
| POST | `/api/account/history/remove` | the same, `{ kind, key }` | `204` |
| POST | `/api/account/history/clear` | the same | `204`; the whole history is deleted |
| GET  | `/api/pro/plans` | none | `{ plans: [{ id, name, price, period, cta, badge?, featured? }] }`: the Pro plans in display order, from `lib/pro.js` (cached 5 minutes) |
| POST | `/api/pro/checkout` | `Bearer <account token>`, `{ plan: "month" \| "quarter" \| "lifetime" }` | `{ url, ref, mode }`: Dodo's checkout for that plan (503 `payments_off` without `DODO_API_KEY`) |
| POST | `/api/pro/confirm` | the same, `{ ref }` | `{ status }`: `paid`, `pending`, `unpaid` or `failed`, asked of Dodo |
| GET  | `/api/account/payments` | the same | `{ payments: [{ id, plan, amount, days, paidAt }] }` |
| POST | `/api/search/pass` | `{ captcha }` | `{ pass, expiresIn }` |
| GET  | `/api/search/usage` | optional account JWT | `{ unlimited, limit, used, remaining, resetsAt }` |
| POST | `/api/search/clips` | pass, optional account JWT, `{ url }` | `{ id, link, media: [{ type, url, thumbnail }], usage }`. 429 `daily_limit`, 403 `captcha_needed` |
| POST | `/api/search/clips/:id/matches` | Turnstile token in `X-Captcha-Token`, optional account JWT, an image as the body | `{ matches: [{ id, searchId, type, title, thumbnail, similarity }] }` |
| POST | `/api/search/photos` | Turnstile token in `X-Captcha-Token`, optional account JWT, an image as the body | the same with `usage` |
| POST | `/api/search/results/:searchId/:id/play` | `Bearer <account JWT>` | `{ play }`: the player's endpoint for a result. 404 `result_gone`, 502 `not_playable`, 503 `try_again` |
| GET  | `/api/search/play?token=` | result token | player JSON |
| GET  | `/api/blog/posts`, `/api/blog/posts/:slug` | none | `{ posts }` (with `?full=1` their text too), `{ post }` |
| POST | `/api/pro/webhook` | Dodo's signed webhook (`webhook-id`, `webhook-timestamp`, `webhook-signature`) | 204; on `payment.succeeded` grants the plan once |
| GET  | `/api/play?token=` | play token | player JSON |
| GET  | `/api/app/video?token=` | app token (+ `initData`) | `{ title, poster, channel, durationSeconds }` |
| POST | `/api/app/claim` | `{ token, initData }` | `{ url }`: the video link to open |
| POST | `/api/visit` | allowed `Origin` | `204`; records a page view (body is JSON sent as `text/plain`) |
| POST | `/api/visit/adblock` | allowed `Origin` | `204`; records a page load with ads blocked (same body format) |

Captcha endpoints allow 30 attempts per IP per 10 minutes.

## Pro payments (Dodo Payments)

One Pay What You Want product (`DODO_PRODUCT_ID`, one-time, minimum $0.50) sells all three plans; the server sets
the amount per plan (`lib/pro.js`: month 159¢ / 30 days, quarter 299¢ / 90 days, lifetime 999¢), so the buyer never types a
price. The blogsite shows the same plans from `GET /api/pro/plans`, so a price changes in `lib/pro.js` only.

1. `POST /api/pro/checkout` saves a `pro_checkouts` row under a random `ref` and creates the Dodo checkout with
   `metadata: { ref, plan }`. Dodo never sees the account number. The blogsite shows Dodo's form inside its own dialog; a
   payment that has to leave the page comes back to `<NEWS_SITE_URL>/videos/?pro=<ref>`.
2. The blogsite then calls `POST /api/pro/confirm { ref }` until it's settled. The server reads the checkout and its payment from
   Dodo's API (`GET /checkouts/:id`, `GET /payments/:id`), never trusting the return URL, and grants the plan once the
   payment has `status: "succeeded"` and our `ref`. This needs no public URL, so it works on localhost.
3. The webhook (`<PUBLIC_URL>/api/pro/webhook`, signed with `DODO_WEBHOOK_SECRET`) runs the same check for buyers who close
   the tab before returning. It's a backup: without it, those buyers turn Pro the next time their return page checks.
4. Week and month set `accounts.pro_until`, extending any time left; lifetime clears it. When `pro_until` passes, the
   account drops back to `free` the next time it's read. Pro with no `pro_until` (lifetime, or set by an admin) never ends.

Adaptive pricing may charge the buyer in their own currency; the USD settlement amount is what's logged.
The API key needs Checkout Sessions: Write and Payments: Read.

For production, add the webhook URL in the Dodo dashboard and subscribe it to `payment.succeeded`. The admin can take it
instead, at `<admin address>/pro/webhook` (see its README); point Dodo at one of the two. A `dodo_test_` key uses
test.dodopayments.com; a `dodo_live_` key uses live.dodopayments.com.

