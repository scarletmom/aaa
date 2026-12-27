# linkproxy

A small n8n-style workflow runner for one job: call HTTP endpoints, pull URLs out of what comes
back, transform the data, and hand back a result. Each workflow is a chain of nodes in a visual
editor, and every node shows the exact data that went in and came out.

It replaces link-gate's fixed URL signer: instead of one form shared by every host, each host gets
its own workflow with its own inputs, steps and output.

## Run

```bash
npm install
cp .env.example .env   # set ADMIN_PASSWORD (required) and API_TOKEN before exposing it
npm run dev            # API on :5678, editor with hot reload on http://localhost:5173
```

For production, build the editor once and let the server serve it:

```bash
npm run build          # writes web/dist
npm start              # editor and API on http://localhost:5678
```

The editor lives in `web/` (React, React Flow for the canvas, Radix primitives for controls,
CodeMirror for code and expression fields). It is laid out as a Studio-style admin dashboard: a
header with search and a Create menu, and a left sidebar with one entry per section (configured in
`web/src/layout/nav.js`); Categories, Variables and Workspaces are left out of it and opened from Settings.
Every list filter (search, tabs, sort, category, page) is kept in the address, so Back and Forward step
through them and a reload or shared link shows the same list. `/workflows` lists workflows and `/workflows/<id>` opens one in the
full-screen editor. Set `SITE_NAME` in `.env` to name the website in the sidebar and sign-in page.

Workflows are stored in the PostgreSQL `workflows` table when a database is configured (see below), so
the videos `server` can read and run them; the table is created on first start, and any workflow
files already in `data/workflows/` are moved into it once. Without a database they stay as JSON in
`data/workflows/`. The last 100 executions are kept in memory.

## Website admin (Content and Categories)

Studio replaces link-gate's `/admin` for posts and categories. It uses the server's
PostgreSQL database; whichever of the two starts first creates the tables (`lib/site/schema.js`) and runs any new `lib/site/migrations.js` entries. To bring
the content over from a MySQL backup, see "Moving from MySQL" in `server/README.md`.

Copy `DATABASE_URL` (or the `POSTGRES_*` variables) and `POSTGRES_CA_CERT` from the server's
`.env` into this app's `.env`. Set `BLOGSITE_URL` to the blogsite for each video's **Short link** (`/<code>`), **Copy full link** and **Visit site** (`/videos/?v=<tag>`). Without a database the two
sections show a setup notice and Workflows keep working.

- **Content**: posts in site order with views, length, category and visibility. Arrows reorder
  (only with no filter or search), the eye icon disables or re-enables a post, and the details page
  edits it. A blank video length is read from the `.m3u8` on save. The Real URL is a plain link marked
  **Player** (a stream the news player plays, the default) or **Iframe** (a page shown in an iframe inside
  the news player), saved in the `real_url_type` column. Delivery workflows
  always run on Player URLs. An Iframe URL is shown as is unless the post's **Run workflow** box is ticked
  (the `run_workflow` column, off by default); then the iframe shows what the matching workflow returns.
  **Visit** runs the post's Real URL through the active workflows the way link-gate's `/final` did with
  signers (`/embed/` links pass through, a `/player/?url=` link has its inner URL resolved and re-wrapped)
  and opens where a visitor would land, skipping the gate. Runs show in the workflow's History.
  **Import CSV** adds many posts at once from pasted text or a file with `title, description, real_url, thumbnail,
  category, duration, views, created_at, post_tag, real_url_type, run_workflow, enabled, access_level` (header row optional, any
  column order with one; only the first three are required). Category is a name or id of an existing category, a blank
  `post_tag` is built from the title (a random `p-…` tag when the title has no Latin letters or digits), `real_url_type`
  is `player` (default) or `iframe`, `run_workflow` defaults to no, `enabled` to yes and
  `access_level` to `default` (or `free`, `pro`). `duration`, `views` and
  `created_at` read the same formats as the Terabox import; a blank duration stays blank (it isn't probed). New posts go
  to the top of the list in the file's order. Rows whose post_tag or real_url is already saved, or appears earlier in
  the file, are skipped and listed by row number. Thumbnails are then re-hosted through `reel-thumbnail` exactly as for
  Terabox videos below (`GET /api/posts/thumbnail-uploads` for progress).
- **Categories**: name, picture and the posts in each. Picking a post that is already in another
  category moves it.
- **Users**: the blogsite's accounts, from the server's `accounts` table, with their
  plan, last sign-in and devices. Opening one changes the plan: Free, or Pro for good or until
  a date. Only `role` and `pro_until` are written, like a Pro purchase, and the member gets
  it on their next page load. Search matches names and saved account numbers;
  with the server's `ACCOUNT_PEPPER` in this app's `.env` it also finds a number that isn't saved yet. Each row shows
  where the member was last seen, and **Visits** in the plan dialog opens their visits. The dialog also
  shows the member's user ID (their public id). **Show login number** shows the number they log in with, or says it
  isn't saved yet (accounts from before numbers were stored, until their next sign-in). **New login
  number** issues another, like the site's own "new number": the old one stops working, every device is
  signed out, and the account keeps its plan, Pro time, payments and visits. It
  needs `ACCOUNT_PEPPER` and refuses to run unless it matches the server's (`server_settings`).
- **Visits**: one row per visitor (a browser, or an IP when it keeps no visitor ID) with their latest visit, and the
  member's name if they were signed in. Opening a row shows the visitor's details and every page they opened,
  newest first. Picking a name (or `/visits?user=<public id>`) lists that member's browsers, signed out
  visits included, with every place and device they've used. Search also matches member names. With a search or
  filter, a row shows the visitor's latest visit that matches. The **Ad blocker**
  column says whether ads were blocked on that visit, and the **Ad blocker** filter (`/visits?ads=blocked` or
  `ads=clear`) lists only visitors with such a visit. The **Ad blocker** card shows the share of last week's visitors who blocked ads, by browser, and a member's page shows how often they did.

### Export CSV

Content, Shorts, Terabox videos, Blog and Categories have **Export CSV**: tick the columns, pick the rows (the selected
ones, those matching the filters, or all) and the file downloads. The ticked columns are remembered per table in the browser. The
headers of Content, Shorts and Terabox videos are the ones their **Import CSV** reads, so an exported file can be
imported in another workspace. Content's categories must exist there first, and a post's free version isn't linked
again. Blog and Categories only export.

### Moving workflows

**Export** on the Workflows page downloads the ticked workflows as one JSON file; a workflow's ⋯ menu exports just that one.
**Import** reads such a file and lists what is in it before saving. A workflow whose id is already there is added
as a copy, or replaced if you choose so, which keeps its `/hook/` address and whether it is on. Added workflows start
paused. Run Workflow steps follow the workflows imported with them, and the dialog names the variables and
workflows that are missing. Variables, `/run` API keys and history aren't in the file, but a key typed straight into
a step is.

### Payment webhook

`POST /pro/webhook` takes Dodo's signed webhook and turns Pro on for buyers who close the tab before returning to the
site. Set `DODO_API_KEY` (the server's) and `DODO_WEBHOOK_SECRET` in `.env`, then add `<admin address>/pro/webhook` in the
Dodo dashboard, subscribed to `payment.succeeded`. The payment is read back from Dodo's API before anything is granted,
and a checkout is granted once, whether this or the server gets to it first. In another workspace the path is
`/ws/<id>/pro/webhook`.

## Workspaces

One Studio can run several projects. Each workspace has its own PostgreSQL database, so its posts, categories,
shorts, Terabox videos, members, visits, workflows and variables are separate; the default workspace is the
database in `.env`. Pick one with the switcher next to the logo (Settings → Workspaces on phones). Each tab keeps
the workspace it was opened in, and a new tab opens the last one picked.

To add one, create an empty PostgreSQL database, then **Workspaces → New workspace** and paste its URL. Studio creates
its tables with no rows, adds the built-in Reel to post, Terabox and Photo Search workflows (unwired, as `workflows:setup` makes
them), and saves the URL in the default database's `studio_workspaces` table, encrypted with `SECRETS_KEY`, so it
reconnects on its own after a restart. Both `DATABASE_URL` and `SECRETS_KEY` are needed. The same TLS settings
(`POSTGRES_CA_CERT`, `POSTGRES_SSL`) are used for every workspace, and a database already used by another workspace is
refused.

The project's own server uses the workspace picked for it under [Apps](#apps), or the one whose database is in its
`DATABASE_URL`. The workspace's Blogsite and Account pepper are set on the workspace instead of `BLOGSITE_URL` and
`ACCOUNT_PEPPER`. Its webhooks answer at `/ws/<id>/hook/<slug>` and
`/ws/<id>/resolve`, and its saved files are kept in `data/workspaces/<id>/media` and served at `/ws/<id>/media/`.
`WF_` variables from the environment are readable by every workspace; Variables page values belong to one.
**Remove from list** forgets a workspace without touching its database or files, so adding the same URL again
brings it back.

### Apps

**Settings → Apps** says which workspace each site's server uses, so test, production and any later site can be moved from a
dropdown. **New app** makes a key, shown once: put `STUDIO_URL` (this admin's address) and `APP_KEY` in that site's
server and restart it once. The server asks `POST /app-config` with the key every 15 seconds (`server/run.js`), gets the
workspace's database, account pepper and workflow address, and restarts on the new one when the choice changes. The page shows whether it
is running, and why not when it can't start.

- Moving a site changes its videos, members, Pro and history together, and everyone signs in again. Nothing is copied.
- The key opens the workspace's database, so serve the admin over HTTPS. Only its hash is stored, in the default database's
  `studio_apps`. It also runs the two workflows a site's server calls, `reel-download` and `photo-search`, and no other.
- A workspace no server has used yet gets an account pepper by itself. One that already has members needs the one its
  server used, under **Workspaces → Edit**. For the default workspace that is `ACCOUNT_PEPPER` in `.env`; without it the
  server uses its own.
- A workspace that an app uses can't be removed from the list.

link-gate caches public pages in memory and only its own writes clear that cache, so after an edit
here its pages can lag for up to about 10 minutes.

## Nodes

| Node             | What it does                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| Input            | Declares input fields (defaults, required), expands the URL into `parts`, and sets which URLs `/resolve` routes here, plus cache and on-error behaviour and the daily [schedule](#schedule) |
| HTTP Request     | Any method, query, headers, JSON/form/raw body, multipart form data with files, or a raw file body. Output: `status`, `url`, `headers`, `cookies`, `cookieHeader`, `location`, `body` (JSON parsed automatically), and `file` for images and other binary downloads |
| Extract URL      | First video URL, first URL containing some text, a regex (`(?<url>…)` or group 1), or all URLs. Handles `\/` and `&` escaping |
| Code             | Async JavaScript. `return` becomes the output; `console.log` shows in the panel. `fetch` and `helpers` are available |
| Set Fields       | Build an object from expressions (`a.b` keys nest)                                             |
| Follow Redirects | Walks the `Location` chain server-side, carrying cookies and headers                           |
| Split            | Turns an array (`{{ $json.urls }}`) into separate items; the steps after it run once per item  |
| Filter           | Keeps items that meet all/any conditions; the rest are dropped or sent to a Discarded output   |
| Switch           | Sends each item to the output of the first matching rule (or every match), with an optional Fallback output |
| Aggregate        | Collects all incoming items back into one item: `{ items: [...], count }`                      |
| Run Workflow     | Runs another workflow with the input you give it and returns its Output. Calls are limited to 5 levels and a workflow can't call itself further up the chain |
| Save File        | Downloads a URL (an `.m3u8` is copied into one MP4 with ffmpeg) or takes a file, and saves it under `data/media/<folder>/`. Output is a file reference |
| Extract Frames   | Takes evenly spaced JPEG frames from a saved video or a video URL with ffmpeg. Output: `{ duration, count, frames: [...] }` |
| Resize Image     | Shrinks and re-encodes an image with ffmpeg (JPEG, WebP or PNG, max width/height, quality, optional "Keep under" size in KB). Output: `file`, `dataUrl`, `width`, `height`, `size` |
| Create Post      | Adds a post to Content with the same checks as the Content form. Category can be a name or an id |
| Import CSV       | Adds rows to Content, Shorts or Terabox videos from CSV text or a list of items, skipping rows already saved. See [Import CSV](#import-csv) |
| Output           | Respond with JSON fields, a redirect, or text                                                  |

### Schedule

**Run every day at** on the Input step runs the workflow at those times, e.g. `09:00, 22:00`, in its **Time zone**
(default `Asia/Kathmandu`). Only active workflows run, with each input field's default as the input, in every
workspace. Runs show in History as **Schedule**, and in the server log.

- A time is still run up to 10 minutes late, so a restart or a busy server doesn't skip it. A restart just after a
  run can therefore run the same time again; Import CSV skips what the first run saved.
- A time from before the workflow was last saved is left out, so saving at 09:05 doesn't start the 09:00 run.
- If the previous run is still going when the next time comes, that time is skipped.
- The server must be running at those times. With more than one copy of the server on the same database, each copy
  runs the schedule.

### Import CSV

Adds rows with the same checks as **Import CSV** on the Content, Shorts and Terabox videos pages, so a scheduled
workflow can call an API and post what's new:

```
Input (09:00, 22:00) → HTTP Request (the API, key from Variables) → Import CSV (Shorts)
```

**Data** is CSV text (header row optional, as on those pages) or a list of items such as `{{ $json.body.items }}`;
each item's fields become columns. **Columns** fills a column from another field, by name or path
(`title` ← `snippet.title`), or with `{{ }}` and `$row` for the row being read (`category` ← `{{ "Funny" }}`). Plain
CSV text needs a header row for that.

| Import into    | Columns                                                                  | A row is skipped when                               |
| -------------- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| Content        | the Content import's (`title`, `description`, `real_url`, … `post_tag`)  | its `post_tag` or `real_url` is already saved       |
| Shorts         | `id, title, video_url, thumbnail, duration, category, created_at, access_level, enabled` | its `id` was already imported from the same **Source**, or its `video_url` is already used |
| Terabox videos | the Terabox import's (`id, file_name, thumbnail, duration, views, created_at, url`) | its `id` (the key) or `url` is already saved |

A row repeated in the data, or one that doesn't validate, is skipped too. The output is `{ target, added, skipped,
raced, items }`: `skipped` lists each row (`row` for CSV text, `item` for a list) with its reason, and `items` holds
the rows that were added, with `viewUrl` for Content posts, so a later step can announce them. Empty data adds
nothing and isn't an error.

For Shorts, `id` is the short's id in the API it came from, kept in the `remote_id` column next to `source`; the
short still gets its own id. The pair is unique, so the same id from
two sources doesn't clash and shorts made by hand (no `remote_id`) are unaffected. Thumbnails are kept as given,
and a blank duration stays blank, as in the Terabox import.

### Polling

Turn on **Repeat until a condition is met** in an HTTP Request step to send the same request again
until **Stop when** holds, e.g. `{{ $response.body.status }}` is equal to `done`. `$response` is the
latest response and `$attempt` the try number; the step waits **Wait between tries** between
requests, fails after **Give up after** tries, and its output carries `attempts`. Each try is
logged in the step's Console. Workflows that poll can't be used for Delivery.

Every field of a repeating step is worked out again before each try, so a poll can send back what
the last try returned: `{{ $response?.body.cursor ?? $json.body.cursor }}` uses the previous
response from the second try on, and the step before it on the first (`$response` is null then).

### Files

A file moves between steps as `{ data, mimeType, fileName, size }`, with `data` in base64. HTTP Request
returns one as `file` when the response is an image, video, audio, PDF or archive (or always, with
**Response: File**). Anywhere a file is expected (a **File** form field, or the **File, raw bytes**
body) you can give `{{ $json.file }}`, an `http(s)` URL to download, a `data:` URL, or plain base64.
Files are limited to 15 MB.

Save File and Extract Frames pass **file references** instead of base64:
`{ ref: "media", path, url, fileName, mimeType, size }`, so videos of any size fit in a run. Any file
field accepts one, and `url` (`/media/…`) opens the file behind the admin login.

### Items

Steps pass a list of items, like n8n. A workflow starts with one item (the request), and most steps
run once per item. Split makes more items, Filter and Switch route or drop them, and Aggregate
collects them again. A Code step can run once per item or once for all items (`$items`). The
Output step responds with the first item, or with all items as an array. A step that receives no
items is skipped.

### Expressions

Any parameter can contain `{{ … }}` (JavaScript). In the editor these fields turn amber and show a
live preview from the last run. You can drag a key from the input panel into a field.

- `$json`: the current item from the previous step; `$items`: every item it received; `$itemIndex`
- `$input`: the Input node's output (`$input.url`, `$input.parts.file`, `$input.groups[0]`)
- `$node["Name"].json`: an earlier step's item at the same index (or its first); `.items` for all of them
- `$enc()` / `$dec()`: URI encode/decode; `$url(str)`: URL parts; `$now`

A field that is exactly one `{{ }}` keeps the value's type (object, number). Mixed text becomes a string.

## Use for

Each workflow is set to **Delivery**, **Pipeline** or both (the **Use for** button in the editor).
Delivery workflows answer matching URLs on `/resolve`, Visit and the blogsite; Pipeline workflows
can be run by a Run Workflow step. Delivery workflows can't use Run Workflow, Save File, Extract
Frames, Create Post or `$env`, because the server's engine doesn't have them.

A Delivery workflow's Output can return more than `url`:

- `qualities`: separate MP4 files per quality, as `[{ "label": "1080p", "url": "…" }]` or fields named
  `qualities.1080p`. The player's Quality menu switches between them. HLS and DASH read their qualities
  from the playlist instead.
- `episodes`: a series, as `["url1", "url2"]`, `[{ "title": "Pilot", "url": "…", "poster": "…" }]`, a
  `{{ $json.episodes }}` field, or fields named `episodes.1`, `episodes.2`. The news player lists them under
  the video and plays the one clicked; `url` is what plays first. Up to 300.
- `resolve`: a link the viewer's browser calls just before playing, such as a Cloudflare Worker with a
  short-lived token. It must answer `{ "url": "…", "qualities": [{ "label": "1080p", "url": "…" }] }` and
  allow the blogsite in `Access-Control-Allow-Origin`. The player sends the viewer's account token as
  `Authorization: Bearer <token>`, so the link must also answer the CORS preflight with
  `Access-Control-Allow-Headers: Authorization`. When it's set, `url` and `qualities` are ignored.
  Only the blogsite's player uses it; `/resolve`, Visit and the Telegram app don't.

`$env` in expressions holds only the `WF_*` variables from the environment. Save File and Extract
Frames need ffmpeg on the server.

## Variables

API keys, tokens and other settings for workflows live on the **Variables** page. Workflows read them as
`{{ $env.NAME }}` (or `$env.NAME` in a Code step), and every step panel lists them so you can drag one into a
field. A change applies on the next run, with no restart or rebuild.

- Values are encrypted with AES-256-GCM before they're saved: in the `workflow_variables` table when a
  database is configured, otherwise in `data/variables.json`. The page shows only the last 4 characters.
- The key is `SECRETS_KEY` in the server's environment, the one setting that stays in `.env`. Without it the
  page shows a ready-to-paste key. Losing or changing it makes saved values unreadable.
- Run history and error messages show `[NAME]` in place of a value, so a token inside a URL isn't recorded.
- `WF_*` variables in `.env` still work. A variable saved in the app wins over a `WF_*` of the same name,
  and **Move into app** copies one over so you can delete the line from `.env`.
- Like `$env`, variables are for Pipeline workflows; Delivery workflows can't use them.

## Reel to post

The **Reel to post** page takes an Instagram reel link through five steps: download the .mp4, pick a
frame (upload it as the thumbnail and/or search it with FaceDigger), choose a match, create the post,
then send a Telegram notification. Any step up to Post can be opened from the stepper without finishing
the ones before it, so a post can be made without a reel (use your own image on Frame, or skip straight
to Post); Share is open at any step, so a notification can be sent from details filled in by hand. A reel that was never downloaded stays in the browser tab only,
since **Recent** lists downloaded reels. Each step runs one Pipeline workflow with a fixed id:

| Workflow id       | Input                                                                          | Output step must return                                       |
| ----------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `reel-download`   | `url`                                                                          | `{ url }`, the .mp4 (a Save File result works too)            |
| `reel-facedigger` | `image` (a file: `{ data, mimeType, fileName, size }`)                         | `{ cams: { results: [{ url, title, thumbnail, similarity }] }, … }` |
| `reel-thumbnail`  | `image` (same file shape)                                                      | `{ url, thumbnailUrl }`: the uploaded full-size image and a small copy (about 480 px wide). `thumbnailUrl` is optional; see below |
| `reel-post`       | `title`, `description`, `realUrl`, `thumbnail`, `category`, `duration`, `postTag` | the created post, with `postTag` (wired to Create Post already) |
| `reel-notify`     | `mediaUrl` (a video or an image), `message`, `linkName`, `linkUrl`, and `video` when the .mp4 is a saved file | anything; a successful run counts as sent              |

Each `{ url, thumbnailUrl }` pair is saved in `thumbnail_sizes`, keyed by the full URL. The API server joins on it,
so wherever that URL is a thumbnail (posts, shorts, Terabox videos, from here, the post editor or a CSV import)
the sites' cards and lists load the small copy and the watch page keeps the full one. Thumbnails with no small
copy show the full image, as before.

Every reel that is downloaded is saved in the `reel_drafts` table with its progress,
so it shows under **Recent** on the Reel step and can be continued later from any device. Pasting a link
that was already worked on offers to continue it; downloading the same reel again keeps its frame, matches
and form unless it was already posted. Without a database the page works as before, kept in the browser tab.

On the Frame step, an image can be dropped, pasted or chosen from the device instead of a video frame, and
used for the thumbnail, for Find details, or both.

Create them (only the missing ones; existing ones are never changed) with:

```bash
npm run workflows:setup                          # the database in .env (reels:setup still works)
npm run workflows:setup -- --env .env.production # the database in another env file
```

To copy them, once wired, to another database such as production (ids are kept, so they stay locked):

```bash
npm run workflows:copy -- --to DATABASE_URL_LIVE --dry-run   # show what would change
npm run workflows:copy -- --to DATABASE_URL_LIVE             # create the ones missing there
npm run workflows:copy -- --to DATABASE_URL_LIVE --overwrite # also replace ones already there
```

`--to` and `--from` (default `DATABASE_URL`) name variables in `.env`. Variable values are not copied; add
them on the target's Variables page.

Until you wire them, each one stops at a "Wire me" step with a clear error. These workflows are
locked: they can't be deleted, and Pipeline must stay ticked. Similarity can be 0-1 or 0-100.

## Blog

**Blog** writes the website's posts (`blog_posts`): title, address, summary, cover, category, tags and the text, with a
little Markdown. A post is public once **Published** is on and its date has come. Visitors see it at once; build and deploy
`web/` again so search engines get its page.

## Video Search on the website

The server calls `reel-download` through `/run/reel-download`. Open that workflow in the editor, turn on **API → Expose
as API** and put the key in the server's `REEL_DOWNLOAD_API_KEY`.

## Photo Search on the website

Photos and video frames that visitors search with go to one locked Pipeline workflow, created by `npm run workflows:setup`
and copied by `workflows:copy`. The server calls it through `/run/photo-search`: **Expose as API** and put the key in the
server's `PHOTO_SEARCH_API_KEY`.

| Workflow id    | Input                                                                 | Output step must return                                       |
| -------------- | --------------------------------------------------------------------- | ------------------------------------------------------------- |
| `photo-search` | `image` (at most 1000 px) and `imageSmall` (at most 300 px), both files: `{ data, mimeType, fileName, size }` | `[{ id, type, url, thumbnail, title, similarity }, …]`, one item per result |

It has only its Input and Output steps; add yours between them. The Output step returns every item it receives, so end with
one item per result (**Split** turns a list into items). No items means nothing was found. Similarity can be 0-1 or 0-100.
Visitors see everything except `url`, which stays on the server. When a signed-in visitor presses Watch, the server resolves
it with the first active **Delivery** workflow whose Input step matches it, so each site the results come from needs one; a
result without one can't be played. Set `type` to `iframe` when that workflow returns a page rather than a stream. Don't
connect this workflow to `reel-facedigger`: this search is public.

## Terabox

The blogsite's Terabox tab plays a pasted Terabox share link through one locked Pipeline workflow,
created by `npm run workflows:setup` and copied by `workflows:copy` along with the Reel ones. The videos API
server reads it from the shared database by its id and runs it itself (it can't use Variables, and its runs
don't show in History):

| Workflow id     | Input                        | Output step must return                                      |
| --------------- | ---------------------------- | ------------------------------------------------------------ |
| `terabox-video` | `url` (required), `data`     | `{ title, thumbnail, qualities }`, qualities as `{ "720p": url, … }` or `[{ label, url }, …]` |

It starts with a "Wire me" step; replace it with the steps that turn the share link into video URLs. The
Output step already returns `title`, `thumbnail` and `qualities` from the item it receives.

## Shorts and Terabox videos

**Shorts** creates, edits, disables and deletes the vertical clips on the videos home page. Each short has a
title, a video URL the viewer's browser plays directly (`.mp4`, `.m3u8` or `.mpd`), an optional thumbnail and
category, and a length (left blank, it is read from an `.m3u8`). They live in the `shorts` table; only enabled
ones reach the site.

**Terabox videos** lists every row of the `terabox_videos` table (`video_key`, `title`, `terabox_url`,
`thumbnail`, `duration` as text like `04:23`, `views`), unfinished ones included. Views count each time a
saved video opens in the player on the blogsite. A video is public on the Terabox
Videos page only once it has a `terabox_url`. Open a row to edit its title, Terabox URL, thumbnail, length or key, or delete it; clearing the URL takes the video off the site. Links are saved as `https://www.terabox.com/s/1<share>` and must be unique. The Terabox worker saves each link a member plays; to add many at once, use **Import CSV** and paste or
choose a file with `id, file_name, thumbnail, duration, views, created_at, url` (header row optional, any column order with one;
tab-separated text pasted from a spreadsheet works too). `id` becomes the key, `file_name` the title without its video
extension, `duration` may be seconds, `m:ss` or `h:mm:ss`, `views` (optional, `0` when blank) is the video's starting view count; it counts toward Popular but not Trending, which only sums views from the last 7 days. `created_at` (optional, the time of the import when blank) is `YYYY-MM-DD`, `YYYY-MM-DD HH:MM[:SS]` in UTC unless it ends in an offset like `+05:45`, or a Unix timestamp in seconds or milliseconds; it sets the Recent order. Each row keeps the thumbnail URL from the file as is; it isn't re-uploaded to our image host. Rows whose id or url is already saved, or that don't
validate, are skipped and listed by row number.

## Endpoints

On `/hook` and `/resolve`, only **active** workflows answer. If `API_TOKEN` is set, send `Authorization: Bearer <token>`.

- `GET|POST /hook/<slug>?field=…`: runs that workflow. The query string and JSON body become the input.
  A `multipart/form-data` body works too: each uploaded file becomes `{ data, mimeType, fileName, size }`
  under its field name (`curl -F "image=@photo.jpg" …/hook/<slug>`), up to 15 MB. In the editor, pick a
  test file on the Input step under **Test files**; it's used for test runs and never saved.
  The response follows the Output node: JSON, a 302, or text.
- `GET|POST /resolve` with `{"url": "…"}`: picks the first active workflow whose Input node
  matches the URL (host, prefix or regex) and returns
  `{ matched, url, data, workflow, executionId, cached }`. Unmatched URLs come back as `{ matched: false, url }`.

### Workflows as an API

**API** in the editor's header exposes one workflow to your other projects. Turning on **Expose as API** makes its key,
shown once; only a SHA-256 of it is stored (`workflow_api_keys`, or `data/workflow-api-keys.json` without a database).
A lost key can't be recovered: **Replace key** makes a new one and the old one stops working at once.

```bash
curl -X POST https://studio.example.com/run/<workflow id> \
  -H "Authorization: Bearer $API_KEY" -H "Content-Type: application/json" -d '{"url":"…"}'
```

- `x-api-key: <key>` works too. The key opens only its own workflow, and `API_TOKEN` isn't accepted here.
- Input and response are the same as `/hook`, files included. The path uses the workflow's id, so renaming it or changing
  its webhook path doesn't break callers.
- It answers whether or not the workflow is Active, in any **Use for**. Active still controls `/hook`, `/resolve` and the schedule.
- Errors are `{ error, node, executionId }`: 400 when the Input step refuses the input (a missing required field), 401
  for a wrong key or unknown workflow, 500 when a later step fails.
- Runs show in History as **API**. In another workspace the path is `/ws/<id>/run/<workflow id>`.
- Duplicating or copying a workflow doesn't copy its key, and deleting it deletes the key.
- Call it from a server. There are no CORS headers, as a key used in a web page can be read by its visitors.

## Wiring into link-gate

In `server/lib/signers.js`, keep `signTarget` (it unwraps player `?url=` links and skips embeds)
and point `signUrl` at linkproxy:

```js
async function signUrl(url) {
  const res = await fetch(`${process.env.LINKPROXY_URL}/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LINKPROXY_TOKEN}` },
    body: JSON.stringify({ url }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `linkproxy answered ${res.status}`);
  return data.url;
}
```

Set **On error → original** on a workflow's Input node to get the old "fall back to the
unsigned URL" behaviour.

## Security note

The Code node uses `node:vm`, which is **not** a security sandbox. Code in a workflow runs with
the server's privileges. Only people you trust should have editor access.

The editor and `/api` sit behind a login page that checks `ADMIN_PASSWORD`; the server won't start
without it. Signing in sets an HttpOnly session cookie for 7 days, and changing the password signs
everyone out. After 10 wrong passwords from one IP, login is blocked for 15 minutes. `/hook` and
`/resolve` are unaffected and still use `API_TOKEN`; `/run` uses each workflow's own key.
