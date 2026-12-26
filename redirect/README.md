# Old site redirect

Sends the old videos site's links to the new site with a 301. Runs on Cloudflare Pages, with no build step.

| Old address | New address |
| --- | --- |
| `/r/<id>`, `/watch.html?v=<id>` | `/videos/?v=<id>` |
| `/c/<slug>` | `/videos/?category=<slug>` |
| `/c` | `/videos/?tab=channels` |
| anything else | `/` |

Other query parameters, such as `utm_source`, are kept.

## Deploy

1. Create a Pages project: root directory `redirect`, no build command, output directory `public`.
2. Add the environment variable `NEW_SITE_URL`, e.g. `https://iplays.link`, and deploy again after changing it.
3. Under **Custom domains**, add the old domain.
