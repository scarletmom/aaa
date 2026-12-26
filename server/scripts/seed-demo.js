// Fills a local development database with made-up videos, accounts and visits.
//   npm run db:seed              adds the demo data, replacing what an earlier run added
//   npm run db:seed -- --clear   only removes it
// Only its own rows are touched, and it refuses to run on a database that isn't on this computer.
const { config } = require("../lib/config");
const { getPool, start, close } = require("../lib/db");
const { keyFor, newPublicId } = require("../lib/accounts");

const DAY_MS = 24 * 60 * 60 * 1000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const IMAGES = "https://picsum.photos/seed/demo-";
const image = (seed, width, height) => `${IMAGES}${seed}/${width}/${height}`;

const STREAMS = [
  { url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8", seconds: 634 },
  { url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8", seconds: 734 },
  { url: "https://media.w3.org/2010/05/sintel/trailer.mp4", seconds: 52 },
  { url: "https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd", seconds: 634 },
  { url: "https://media.w3.org/2010/05/bunny/trailer.mp4", seconds: 33 },
  { url: "https://media.w3.org/2010/05/bunny/movie.mp4", seconds: 596 },
];
const CLIPS = [
  { url: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4", seconds: 5 },
  { url: "https://test-videos.co.uk/vids/jellyfish/mp4/h264/720/Jellyfish_720_10s_1MB.mp4", seconds: 10 },
  { url: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4", seconds: 6 },
  { url: "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4", seconds: 10 },
];

const CATEGORIES = [
  { name: "Travel", titles: ["Sunrise over the Annapurna range", "48 hours in Kathmandu", "Slow trains through the hills", "Island hopping on a budget", "The quietest beach we found"] },
  { name: "Food", titles: ["Perfect momo at home", "Street breakfast at 5 a.m.", "One pot, three dinners", "The bakery that never closes", "How chai is really made"] },
  { name: "Technology", titles: ["Building a tiny home server", "Is this keyboard worth it?", "A week with one screen", "What happens when you type a URL", "Fixing a ten-year-old laptop"] },
  { name: "Nature", titles: ["Jellyfish in slow motion", "A forest after the rain", "Night sky timelapse", "Following a mountain river", "Birds of the wetlands"] },
  { name: "Animation", titles: ["Big Buck Bunny", "Sintel, the trailer", "Drawing a walk cycle", "Clay, frame by frame", "A short film about a lamp"] },
  { name: "Music", titles: ["Live from a rooftop", "Lo-fi for late nights", "Learning the sarangi", "One song, five cities", "Inside a vinyl press"] },
  { name: "Sports", titles: ["Downhill at first light", "The last over", "Training with a marathoner", "Football on a rice terrace", "Climbing without a rope team"] },
  { name: "Masterclass", isPro: true, titles: ["Color grading from scratch", "Lighting a scene with one lamp", "Editing faster", "Sound design basics", "Writing a short film"] },
];
const PRO_WITH_FREE_VERSION = { category: "Animation", title: "Tears of Steel, the full film" };

const SHORTS = ["Flower opening", "Jellyfish drift", "Friday mood", "Bunny wakes up", "Ten-second garden", "Deep blue", "Weekend loading", "Forest cameo", "Petals", "Underwater calm", "Almost Friday", "One big stretch"];
const TERABOX = ["Mountain documentary", "Concert recording", "Cooking marathon", "Retro cartoon collection", "City drone footage", "Wildlife compilation", "Indie short films", "Behind the scenes", "Road trip diary", "Festival highlights"];

const ACCOUNTS = [
  { number: "1111-1111-1111-1111", fullName: "Demo Free", role: "free" },
  { number: "2222-2222-2222-2222", fullName: "Demo Pro", role: "pro" },
];

const PLACES = [
  { country_code: "NP", country: "Nepal", region: "Bagmati", city: "Kathmandu", isp: "Demo Fiber" },
  { country_code: "IN", country: "India", region: "Maharashtra", city: "Mumbai", isp: "Demo Mobile" },
  { country_code: "US", country: "United States", region: "California", city: "San Jose", isp: "Demo Cable" },
  { country_code: "GB", country: "United Kingdom", region: "England", city: "London", isp: "Demo Broadband" },
];
const DEVICES = [
  { device: "mobile", os: "Android 15", browser: "Chrome 150", screen: "412x915" },
  { device: "mobile", os: "iOS 18", browser: "Safari 18", screen: "393x852" },
  { device: "desktop", os: "Windows", browser: "Edge 150", screen: "1920x1080" },
  { device: "desktop", os: "macOS", browser: "Chrome 150", screen: "1680x1050" },
];
const VISITS = 400;
const VISITORS = 60;
const VISIT_DAYS = 14;

// Seeded, so every run makes the same data.
let state = 20261225;
function random() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 2 ** 32;
}
const upTo = (max) => Math.floor(random() * max);
const pick = (list) => list[upTo(list.length)];
// Squared, so a few items are popular and most are not.
const someViews = (max) => Math.floor(random() ** 2 * max) + 5;
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function assertLocal() {
  if (!config.database.configured) throw new Error("DATABASE_URL isn't set");
  if (!config.accountPepper) throw new Error("ACCOUNT_PEPPER isn't set");
  const host = config.database.url ? new URL(config.database.url).hostname : config.database.host;
  if (config.isProduction || !LOCAL_HOSTS.has(host)) throw new Error(`Demo data is only for a database on this computer, not ${host}`);
}

const insert = (tx, table, rows) =>
  tx.query(`INSERT INTO ${table} (${Object.keys(rows[0]).join(", ")}) VALUES ?`, [rows.map((row) => Object.values(row))]);

async function clear(tx) {
  const keys = ACCOUNTS.map(({ number }) => keyFor(number));
  await tx.query("DELETE FROM watch_history WHERE account_id IN (SELECT public_id FROM accounts WHERE account_key = ANY(?))", [keys]);
  await tx.query("DELETE FROM account_sessions WHERE account_key = ANY(?)", [keys]);
  await tx.query("DELETE FROM accounts WHERE account_key = ANY(?)", [keys]);
  await tx.query("DELETE FROM resource_categories WHERE post_tag LIKE 'demo-%'");
  await tx.query("DELETE FROM resources WHERE post_tag LIKE 'demo-%'");
  await tx.query("DELETE FROM shorts WHERE source = 'demo'");
  await tx.query("DELETE FROM terabox_videos WHERE video_key LIKE 'demo-%'");
  await tx.query("DELETE FROM visits WHERE visitor_id LIKE 'demovisitor%'");
  await tx.query("DELETE FROM adblock_visits WHERE visitor_id LIKE 'demovisitor%'");
  await tx.query(
    `DELETE FROM categories c WHERE avatar LIKE ? AND NOT EXISTS (SELECT 1 FROM resource_categories rc WHERE rc.category_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM resources r WHERE r.category_id = c.id) AND NOT EXISTS (SELECT 1 FROM shorts s WHERE s.category_id = c.id)`,
    [`${IMAGES}%`]
  );
}

async function addCategories(tx) {
  for (const { name, isPro = false } of CATEGORIES) {
    await tx.query("INSERT INTO categories (name, avatar, is_pro) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [name, image(slug(name), 200, 200), isPro]);
  }
  const { rows } = await tx.query("SELECT id, LOWER(name) AS name FROM categories");
  const ids = new Map(rows.map((row) => [row.name, row.id]));
  return (name) => ids.get(name.toLowerCase());
}

function postFor(title, categoryId, stream, extra = {}) {
  const tag = `demo-${slug(title)}`.slice(0, 64);
  const created = daysAgo(random() * 60);
  return {
    post_tag: tag,
    title,
    thumbnail: image(slug(title), 1280, 720),
    description: `${title}. Demo content for local development: the title is made up and the video is a public test clip.`,
    real_url: stream.url,
    access_level: "default",
    preview_tag: null,
    views: someViews(50000),
    duration_seconds: stream.seconds,
    category_id: categoryId,
    created_at: created,
    updated_at: created,
    ...extra,
  };
}

async function addPosts(tx, idOf) {
  const posts = CATEGORIES.flatMap(({ name, titles }, row) =>
    titles.map((title, column) => postFor(title, idOf(name), STREAMS[(row + column) % STREAMS.length]))
  );
  const { category, title } = PRO_WITH_FREE_VERSION;
  const preview = postFor(`${title} (preview)`, idOf(category), STREAMS[2]);
  posts.push(preview, postFor(title, idOf(category), STREAMS[1], { access_level: "pro", preview_tag: preview.post_tag }));
  await insert(tx, "resources", posts);
  await insert(tx, "resource_categories", posts.map((post) => ({ post_tag: post.post_tag, category_id: post.category_id, position: 0 })));
  return posts;
}

async function addShorts(tx, idOf) {
  const shorts = SHORTS.map((title, index) => {
    const clip = CLIPS[index % CLIPS.length];
    return {
      title,
      video_url: clip.url,
      thumbnail: image(`short-${index}`, 720, 1280),
      duration_seconds: clip.seconds,
      category_id: idOf(pick(CATEGORIES).name),
      source: "demo",
      remote_id: String(index),
      is_free: index % 3 !== 2,
      views: someViews(20000),
      created_at: daysAgo(random() * 30),
    };
  });
  await insert(tx, "shorts", shorts);
  return shorts;
}

async function addTerabox(tx) {
  const videos = TERABOX.map((title, index) => ({
    video_key: `demo-${index + 1}`,
    title,
    terabox_url: `https://www.terabox.com/s/1demo${String(index + 1).padStart(18, "0")}`,
    thumbnail: image(`terabox-${index}`, 1280, 720),
    duration: clock(120 + upTo(3000)),
    views: 500 + someViews(9000),
    created_at: daysAgo(random() * 30),
  }));
  await insert(tx, "terabox_videos", videos);
  await tx.query(
    `INSERT INTO terabox_video_views (video_id, day, views)
     SELECT id, (NOW() AT TIME ZONE 'UTC')::date - ago, 1 + (id * 7 + ago * 13) % 50
     FROM terabox_videos, generate_series(0, 6) AS ago WHERE video_key LIKE 'demo-%'`
  );
  return videos;
}

async function addAccounts(tx, posts) {
  const accounts = ACCOUNTS.map(({ number, fullName, role }) => ({ account_key: keyFor(number), account_number: number, full_name: fullName, role, public_id: newPublicId() }));
  await insert(tx, "accounts", accounts);
  const watched = accounts.flatMap((account) =>
    posts.filter((post) => post.access_level !== "pro" && random() < 0.2).map((post) => {
      const at = daysAgo(random() * 7);
      return { account_id: account.public_id, kind: "video", item_key: post.post_tag, watch_count: 1 + upTo(3), first_at: at, last_at: at };
    })
  );
  if (watched.length) await insert(tx, "watch_history", watched);
  return accounts;
}

async function addVisits(tx, posts) {
  const visitors = Array.from({ length: VISITORS }, (_, index) => ({
    visitor_id: `demovisitor${index}`,
    ip: `203.0.113.${index + 1}`,
    ...pick(PLACES),
    ...pick(DEVICES),
    blocks: random() < 0.15,
  }));
  const visits = Array.from({ length: VISITS }, () => {
    const { blocks, ...visitor } = pick(visitors);
    const path = random() < 0.4 ? "/" : `/videos/?v=${pick(posts).post_tag}`;
    return { ...visitor, site: "news", path, created_at: daysAgo(random() * VISIT_DAYS), language: "en-US", ad_blocked: blocks };
  });
  await insert(tx, "visits", visits);
  const blocked = visits.filter((visit) => visit.ad_blocked).map(({ screen, language, ad_blocked, ...visit }) => ({ ...visit, network_blocked: true }));
  if (blocked.length) await insert(tx, "adblock_visits", blocked);
  return visits;
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.find((arg) => arg !== "--clear");
  if (unknown) throw new Error(`Unknown option ${unknown}`);
  assertLocal();
  await start();

  if (args.includes("--clear")) {
    await getPool().transaction(clear);
    console.log("Demo data removed.");
    return;
  }

  const added = await getPool().transaction(async (tx) => {
    await clear(tx);
    const idOf = await addCategories(tx);
    const posts = await addPosts(tx, idOf);
    return {
      categories: CATEGORIES,
      videos: posts,
      shorts: await addShorts(tx, idOf),
      "terabox videos": await addTerabox(tx),
      accounts: await addAccounts(tx, posts),
      visits: await addVisits(tx, posts),
    };
  });
  for (const [name, rows] of Object.entries(added)) console.log(`  ${String(rows.length).padStart(5)}  ${name}`);
  console.log("\nAccount numbers to sign in with:");
  for (const { number, role } of ACCOUNTS) console.log(`  ${number}  ${role}`);
}

main()
  .catch((err) => {
    console.error(`Seeding failed, nothing was changed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(close);
