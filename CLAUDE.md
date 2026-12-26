# iplays.link

Finds the full video behind a clip or photo, with a videos app and a blog.

| Folder | What it is |
| --- | --- |
| `web/` | Next.js site, exported as static HTML. `/` is Video Search, `/photo/` Photo Search, `/videos/` Videos, `/play/` the Player, `/profile/` the account, `/blog/` the blog |
| `web/static-src/` | Static player and Telegram Mini App; `scripts/sync-static.ts` puts them in `web/public/`. Never edit those copies |
| `server/` | Express API: accounts, Pro payments, video and photo search with daily limits, video feed, blog posts, workflow URL resolving |
| `admin/` | Workflow editor (n8n-style) and content admin. A workflow can be exposed at `/run/<id>` with its own key |
| `cf/` | Cloudflare worker for Terabox links |
| `redirect/` | Cloudflare Pages project that sends the old videos site's links to the new site |

Each folder's README has the details. `server/lib/engine/` is a copy of the admin's engine (`npm run sync-engine` in `server/`).

## Run and check

- All: `./run.sh all`. One: `./run.sh web server`. Database: `docker compose up -d`, then `npm run db:seed` in `server/`.
- `web/`: `npm ci`, `npm run typecheck`, `npm run build`. The build needs no secrets. It reads the blog posts from the server; without one it still builds, with a warning.
- `server/` and `admin/` need a `.env`; copy `.env.example` and use made-up local values. Real secrets are never in the repo.
- There is no automated test suite: run the app and check what you changed.

## Rules

- One look for the whole site: colours and `title`/`page` in `web/src/styles/globals.css`, buttons and boxes in `web/src/components/ui/styles.ts`, icons in `web/src/components/ui/Icons.tsx` (lucide). No emojis as icons.
- On phones the main menu is a bar at the bottom. Keep the top right empty on every screen size; only Videos has its search there on phones, in one line with its menu button and the logo.
- The logo (`ui/BrandMark.tsx`, `app/icon.svg`, `app/apple-icon.png`, `static-src/assets/js/app.js`) is final.
- Check UI in WebKit (Safari) as well as Chromium, at phone and desktop sizes, light and dark.
- Ads never show in sign-in or payment dialogs: call `useHoldAds` there.
- Public search matches pictures against our own published videos. Don't connect it to the face search used in the admin's Reel to post.
- Workflow API keys stay on the server: the browser calls `server/`, and `server/` calls the workflow.
- Don't change the `quillwood ad-free ES256` string in `server/lib/adFree.js`: the ad-free key is derived from it.
- Comments: only where the intent isn't obvious, one or two lines, never about the change or the request.
