const express = require("express");
const db = require("./db");
const { DUPLICATE_KEY } = require("./pg");
const posts = require("./posts");
const categories = require("./categories");
const { parseDuration, probeDuration } = require("./media");
const { resolveVisit } = require("./visit");
const visits = require("./visits");
const accounts = require("./accounts");
const shorts = require("./shorts");
const teraboxVideos = require("./teraboxVideos");
const teraboxImport = require("./teraboxImport");
const postImport = require("./postImport");
const shortsImport = require("./shortsImport");
const proPlans = require("./proPlans");
const blog = require("./blog");

const {
  HTTP_URL,
  blogsiteUrl,
  TERABOX_KEY,
  TERABOX_DURATION,
  InputError,
  checked,
  trim,
  canonicalTeraboxUrl,
  postInput,
  checkCategory,
  checkPreview,
  createPost,
  isOn,
} = require("./inputs");

function categoryInput(body) {
  const values = {
    name: trim(body.name, 100),
    avatar: trim(body.avatar, 1000),
    postTags: [...new Set((Array.isArray(body.postTags) ? body.postTags : []).map(String))],
    isPro: isOn(body.isPro),
  };
  const errors = {};
  if (!values.name) errors.name = "Name is required.";
  if (values.avatar && !HTTP_URL.test(values.avatar)) errors.avatar = "Must start with http:// or https://";
  return { values, errors };
}

function shortInput(body) {
  const values = {
    title: trim(body.title, 255),
    videoUrl: trim(body.videoUrl, 2048),
    thumbnail: trim(body.thumbnail, 2048),
    categoryId: categories.parseId(body.categoryId),
    durationSeconds: parseDuration(trim(body.duration, 12)),
    free: isOn(body.free),
  };
  const errors = {};
  if (!values.title) errors.title = "Title is required.";
  if (!values.videoUrl) errors.videoUrl = "Video URL is required.";
  else if (!HTTP_URL.test(values.videoUrl)) errors.videoUrl = "Must start with http:// or https://";
  if (values.thumbnail && !HTTP_URL.test(values.thumbnail)) errors.thumbnail = "Must start with http:// or https://";
  if (Number.isNaN(values.durationSeconds)) errors.duration = "Use seconds, m:ss or h:mm:ss, e.g. 0:45.";
  return { values, errors };
}

function teraboxVideoInput(body) {
  const values = {
    key: trim(body.key, 32),
    title: trim(body.title, 255),
    teraboxUrl: trim(body.teraboxUrl, 2048),
    thumbnail: trim(body.thumbnail, 2048),
    duration: trim(body.duration, 16),
  };
  const errors = {};
  if (!values.key) errors.key = "Key is required.";
  else if (!TERABOX_KEY.test(values.key)) errors.key = "Use up to 32 letters, digits, underscores or hyphens.";
  if (!values.title) errors.title = "Title is required.";
  if (values.teraboxUrl && !HTTP_URL.test(values.teraboxUrl)) errors.teraboxUrl = "Must start with http:// or https://";
  else if (values.teraboxUrl) values.teraboxUrl = canonicalTeraboxUrl(values.teraboxUrl);
  if (values.thumbnail && !HTTP_URL.test(values.thumbnail)) errors.thumbnail = "Must start with http:// or https://";
  if (values.duration && !TERABOX_DURATION.test(values.duration)) errors.duration = "Use mm:ss or h:mm:ss, e.g. 04:23.";
  return { values, errors };
}

async function saveShort(body, existingId) {
  const { values, errors } = shortInput(body);
  await checkCategory(values, errors);
  checked(values, errors);
  values.durationSeconds ??= await probeDuration(values.videoUrl);
  const id = existingId ?? (await shorts.create(values));
  if (existingId) await shorts.update(existingId, values);
  return shorts.get(id);
}

// The Import CSV step passes the added rows on; the admin pages only show the counts.
const withoutItems = ({ items, ...result }) => result;

const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

const MAX_BULK = 10000;

function bulkIds(body) {
  const ids = body?.ids;
  if (!Array.isArray(ids) || !ids.length) throw new InputError({ ids: "Pick at least one row." });
  if (ids.length > MAX_BULK) throw new InputError({ ids: `Delete up to ${MAX_BULK.toLocaleString()} at a time.` });
  return ids.map(String);
}

const router = express.Router();

router.get("/site", (req, res) =>
  res.json({
    database: db.configured,
    blogsiteUrl: blogsiteUrl(),
  })
);

router.use(["/posts", "/categories", "/visits", "/users", "/shorts", "/terabox-videos", "/pro-plans", "/blog"], (req, res, next) => {
  if (db.configured) return next();
  res.status(503).json({ error: "The website database is not configured.", code: "no_database" });
});

router.get("/posts", handle(async (req, res) => res.json(await posts.list())));

router.get("/posts/thumbnail-uploads", (req, res) => res.json(postImport.thumbnailUploads.status()));

router.post(
  "/posts/import",
  handle(async (req, res) => res.json(withoutItems(await postImport.importCsv(String(req.body?.csv ?? "")))))
);

router.get(
  "/posts/:tag",
  handle(async (req, res) => {
    const post = await posts.get(req.params.tag);
    return post ? res.json(post) : res.status(404).json({ error: "Post not found" });
  })
);

router.post(
  "/posts",
  handle(async (req, res) => res.status(201).json(await createPost(req.body || {})))
);

router.put(
  "/posts/:tag",
  handle(async (req, res) => {
    const { tag } = req.params;
    if (!(await posts.exists(tag))) return res.status(404).json({ error: "Post not found" });
    const { values, errors } = postInput(req.body || {}, { isEdit: true });
    await checkCategory(values, errors);
    await checkPreview(values, errors, tag);
    checked(values, errors);

    values.durationSeconds ??= await probeDuration(values.realUrl);
    if (!(await posts.update(tag, values))) return res.status(404).json({ error: "Post not found" });
    res.json(await posts.get(tag));
  })
);

router.post(
  "/posts/:tag/enabled",
  handle(async (req, res) => {
    const ok = await posts.setEnabled(req.params.tag, Boolean(req.body?.enabled));
    return ok ? res.json({ enabled: Boolean(req.body?.enabled) }) : res.status(404).json({ error: "Post not found" });
  })
);

router.post(
  "/posts/:tag/access",
  handle(async (req, res) => {
    const accessLevel = posts.accessLevelOf(req.body?.accessLevel);
    const ok = await posts.setAccessLevel(req.params.tag, accessLevel);
    return ok ? res.json({ accessLevel }) : res.status(404).json({ error: "Post not found" });
  })
);

router.post(
  "/posts/:tag/move",
  handle(async (req, res) => res.json({ moved: await posts.move(req.params.tag, req.body?.direction === "up" ? "up" : "down") }))
);

// Runs the post's Real URL through the workflows the way a visitor's /final would, without the gate.
router.post(
  "/posts/:tag/visit",
  handle(async (req, res) => {
    const post = await posts.get(req.params.tag);
    if (!post) return res.status(404).json({ error: "Post not found" });
    if (!HTTP_URL.test(post.realUrl || "")) return res.status(422).json({ error: "This post's Real URL is not an http(s) link." });

    const { url, data, ...visit } = await resolveVisit(post);
    if (visit.failed) return res.status(502).json({ ...visit, error: `Workflow “${visit.workflow}” failed${visit.node ? ` at ${visit.node}` : ""}: ${visit.error}` });
    res.json({ realUrl: post.realUrl, ...visit });
  })
);

router.delete("/posts/:tag", handle(async (req, res) => res.json({ deleted: await posts.remove(req.params.tag) })));

router.post("/posts/delete", handle(async (req, res) => res.json({ deleted: await posts.removeMany(bulkIds(req.body)) })));

router.get("/visits", handle(async (req, res) => res.json(await visits.list(req.query))));

router.get("/visits/:visitor", handle(async (req, res) => res.json(await visits.history(req.params.visitor, req.query))));

router.get("/categories", handle(async (req, res) => res.json(await categories.list())));

router.get(
  "/categories/:id",
  handle(async (req, res) => {
    const category = await categories.get(req.params.id);
    if (!category) return res.status(404).json({ error: "Category not found" });
    res.json({ ...category, postTags: await categories.memberTags(category.id) });
  })
);

async function saveCategory(req, res, existing) {
  const { values, errors } = categoryInput(req.body || {});
  if (!errors.name && (await categories.nameTaken(values.name, existing?.id))) errors.name = "A category with that name already exists.";
  checked(values, errors);

  const id = existing ? existing.id : await categories.create(values);
  if (existing) await categories.update(id, values);
  await categories.setPosts(id, values.postTags);
  res.status(existing ? 200 : 201).json(await categories.get(id));
}

router.post("/categories", handle((req, res) => saveCategory(req, res, null)));

router.put(
  "/categories/:id",
  handle(async (req, res) => {
    const existing = await categories.get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Category not found" });
    await saveCategory(req, res, existing);
  })
);

router.delete(
  "/categories/:id",
  handle(async (req, res) => {
    const id = categories.parseId(req.params.id);
    res.json({ deleted: id ? await categories.remove(id) : false });
  })
);

router.get("/shorts", handle(async (req, res) => res.json(await shorts.list())));

router.get("/shorts/thumbnail-uploads", (req, res) => res.json(shortsImport.thumbnailUploads.status()));

router.post(
  "/shorts/import",
  handle(async (req, res) => res.json(withoutItems(await shortsImport.importCsv(String(req.body?.csv ?? "")))))
);

router.get(
  "/shorts/:id",
  handle(async (req, res) => {
    const short = await shorts.get(req.params.id);
    return short ? res.json(short) : res.status(404).json({ error: "Short not found" });
  })
);

router.post("/shorts", handle(async (req, res) => res.status(201).json(await saveShort(req.body || {}, null))));

router.put(
  "/shorts/:id",
  handle(async (req, res) => {
    const existing = await shorts.get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Short not found" });
    res.json(await saveShort(req.body || {}, existing.id));
  })
);

router.post(
  "/shorts/:id/enabled",
  handle(async (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    return (await shorts.setEnabled(req.params.id, enabled)) ? res.json({ enabled }) : res.status(404).json({ error: "Short not found" });
  })
);

router.post(
  "/shorts/:id/free",
  handle(async (req, res) => {
    const free = Boolean(req.body?.free);
    return (await shorts.setFree(req.params.id, free)) ? res.json({ free }) : res.status(404).json({ error: "Short not found" });
  })
);

router.delete("/shorts/:id", handle(async (req, res) => res.json({ deleted: await shorts.remove(req.params.id) })));

router.post("/shorts/delete", handle(async (req, res) => res.json({ deleted: await shorts.removeMany(bulkIds(req.body)) })));

router.get("/terabox-videos", handle(async (req, res) => res.json(await teraboxVideos.list())));

router.get("/terabox-videos/thumbnail-uploads", (req, res) => res.json(teraboxImport.thumbnailUploads.status()));

router.post(
  "/terabox-videos/import",
  handle(async (req, res) => res.json(withoutItems(await teraboxImport.importCsv(String(req.body?.csv ?? "")))))
);

router.get(
  "/terabox-videos/:id",
  handle(async (req, res) => {
    const video = await teraboxVideos.get(req.params.id);
    return video ? res.json(video) : res.status(404).json({ error: "Terabox video not found" });
  })
);

router.put(
  "/terabox-videos/:id",
  handle(async (req, res) => {
    const existing = await teraboxVideos.get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Terabox video not found" });
    const { values, errors } = teraboxVideoInput(req.body || {});
    if (!errors.key && (await teraboxVideos.keyTaken(values.key, existing.id))) errors.key = "Another video already uses this key.";
    if (!errors.teraboxUrl && (await teraboxVideos.urlTaken(values.teraboxUrl, existing.id))) errors.teraboxUrl = "Another video already has this Terabox URL.";
    checked(values, errors);
    try {
      await teraboxVideos.update(existing.id, values);
    } catch (err) {
      // Saved by someone else between the checks and this update.
      if (err.code !== DUPLICATE_KEY) throw err;
      const field = err.constraint === "uq_terabox_videos_url" ? "teraboxUrl" : "key";
      throw new InputError({ [field]: field === "key" ? "Another video already uses this key." : "Another video already has this Terabox URL." });
    }
    res.json(await teraboxVideos.get(existing.id));
  })
);

router.delete("/terabox-videos/:id", handle(async (req, res) => res.json({ deleted: await teraboxVideos.remove(req.params.id) })));

router.post("/terabox-videos/delete", handle(async (req, res) => res.json({ deleted: await teraboxVideos.removeMany(bulkIds(req.body)) })));

router.get("/users", handle(async (req, res) => res.json(await accounts.list(req.query))));

router.get(
  "/users/:key",
  handle(async (req, res) => {
    const account = await accounts.get(req.params.key);
    return account ? res.json(account) : res.status(404).json({ error: "Member not found" });
  })
);

const blogPost = (res, post, status = 200) => (post ? res.status(status).json(post) : res.status(404).json({ error: "Post not found" }));

router.get("/blog", handle(async (req, res) => res.json(await blog.list({ withBody: req.query.body === "1" }))));
router.get("/blog/:id", handle(async (req, res) => blogPost(res, await blog.get(req.params.id))));
router.post("/blog", handle(async (req, res) => blogPost(res, await blog.create(req.body || {}), 201)));
router.put("/blog/:id", handle(async (req, res) => blogPost(res, await blog.update(req.params.id, req.body || {}))));
router.delete("/blog/:id", handle(async (req, res) => res.json({ deleted: await blog.remove(req.params.id) })));

router.get("/pro-plans", handle(async (req, res) => res.json(await proPlans.list())));

router.put("/pro-plans", handle(async (req, res) => res.json(await proPlans.replaceAll(req.body))));

router.put("/users/:key/plan", handle(async (req, res) => res.json(await accounts.setPlan(req.params.key, req.body))));
router.get(
  "/users/:key/number",
  handle(async (req, res) => {
    const accountNumber = await accounts.loginNumber(req.params.key);
    res.set("Cache-Control", "no-store");
    res.json({ accountNumber });
  })
);
router.post(
  "/users/:key/new-number",
  handle(async (req, res) => {
    const issued = await accounts.newLoginNumber(req.params.key);
    res.set("Cache-Control", "no-store");
    res.json(issued);
  })
);

router.use((err, req, res, next) => {
  if (err instanceof accounts.AccountError) return res.status(err.status).json({ error: err.message });
  if (err instanceof InputError) return res.status(400).json({ error: err.message, errors: err.errors });
  next(err);
});

module.exports = router;
