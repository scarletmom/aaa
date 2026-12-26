const posts = require("./posts");
const categories = require("./categories");
const { parseDuration, probeDuration } = require("./media");
const context = require("../context");

const HTTP_URL = /^https?:\/\//i;

const TERABOX_KEY = /^[A-Za-z0-9_-]{1,32}$/;
const TERABOX_DURATION = /^\d{1,2}(:[0-5]\d){1,2}$/;

// The worker saves links as https://www.terabox.com/s/1<share>; edits and imports use the same spelling so a share stays unique.
function canonicalTeraboxUrl(value) {
  try {
    const url = new URL(value);
    const shareId = url.searchParams.get("surl") || /^\/s\/1([\w-]+)/.exec(url.pathname)?.[1];
    return shareId ? `https://www.terabox.com/s/1${shareId}` : url.href;
  } catch {
    return value;
  }
}

const blogsiteUrl = () => context.current().blogsiteUrl;
/** The post's page on the blogsite, or "" when no blogsite is set. */
const postUrl = (tag) => (blogsiteUrl() ? `${blogsiteUrl()}/videos/?v=${encodeURIComponent(tag)}` : "");

const trim = (value, max) => String(value ?? "").trim().slice(0, max);
const isOn = (value) => value === true || value === 1 || /^(true|1|yes|on)$/i.test(trim(value, 8));

class InputError extends Error {
  constructor(errors) {
    super(Object.values(errors)[0]);
    this.errors = errors;
  }
}

function checked(values, errors) {
  if (Object.keys(errors).length) throw new InputError(errors);
  return values;
}

function postInput(body, { isEdit }) {
  const values = {
    postTag: trim(body.postTag, 64),
    title: trim(body.title, 200),
    thumbnail: trim(body.thumbnail, 1000),
    description: trim(body.description, 2000),
    realUrl: trim(body.realUrl, 2000),
    realUrlType: posts.realUrlTypeOf(trim(body.realUrlType, 8).toLowerCase()),
    runWorkflow: isOn(body.runWorkflow),
    accessLevel: posts.accessLevelOf(trim(body.accessLevel, 8).toLowerCase()),
    previewTag: trim(body.previewTag, 64),
    categoryIds: posts.categoryIdsOf(body),
    durationSeconds: parseDuration(trim(body.duration, 12)),
  };
  const errors = {};
  if (!isEdit && values.postTag && !posts.isValidTag(values.postTag)) {
    errors.postTag = "Use 1-64 characters: letters, digits, dot, underscore or hyphen.";
  }
  if (!values.title) errors.title = "Title is required.";
  if (!values.description) errors.description = "Description is required.";
  if (values.thumbnail && !HTTP_URL.test(values.thumbnail)) errors.thumbnail = "Must start with http:// or https://";
  if (!values.realUrl) errors.realUrl = "Real URL is required.";
  else if (!HTTP_URL.test(values.realUrl)) errors.realUrl = "Must start with http:// or https://";
  if (Number.isNaN(values.durationSeconds)) errors.duration = "Use seconds, m:ss or h:mm:ss, e.g. 12:34.";
  // A free post needs no free version.
  if (values.accessLevel === "free") values.previewTag = "";
  return { values, errors };
}

async function checkPreview(values, errors, postTag) {
  const problem = await posts.previewProblem(postTag, values.previewTag);
  if (problem) errors.previewTag = problem;
}

// A category deleted while the form was open would otherwise fail the foreign key (posts take a list, shorts one).
async function checkCategory(values, errors) {
  const ids = values.categoryIds ?? (values.categoryId ? [values.categoryId] : []);
  const missing = [];
  for (const id of ids) if (!(await categories.get(id))) missing.push(id);
  if (!missing.length) return;
  if (values.categoryIds) errors.categoryIds = "A category you picked no longer exists. Remove it and pick another one.";
  else errors.categoryId = "That category no longer exists. Pick another one.";
}

// Shared by the Content form and the Create Post workflow step, so both apply the same rules.
// With `renameTakenTag`, a taken tag gets -1, -2 ... appended instead of being an error.
async function createPost(body, { renameTakenTag = false } = {}) {
  const { values, errors } = postInput(body, { isEdit: false });
  if (!values.postTag && values.title) values.postTag = await posts.uniqueTag(values.title, renameTakenTag ? 1 : 2);
  if (!errors.postTag && !values.postTag) errors.postTag = "Add a post tag, or a title to build one from.";
  if (!errors.postTag && values.postTag && (await posts.exists(values.postTag))) {
    if (renameTakenTag) values.postTag = await posts.freeTag(values.postTag, 1);
    else errors.postTag = "That tag is already in use.";
  }
  await checkCategory(values, errors);
  await checkPreview(values, errors, values.postTag);
  checked(values, errors);

  // A blank length means "work it out from the stream".
  values.durationSeconds ??= await probeDuration(values.realUrl);
  await posts.create(values);
  return posts.get(values.postTag);
}

module.exports = {
  HTTP_URL,
  blogsiteUrl,
  postUrl,
  TERABOX_KEY,
  TERABOX_DURATION,
  InputError,
  checked,
  trim,
  isOn,
  canonicalTeraboxUrl,
  postInput,
  checkCategory,
  checkPreview,
  createPost,
};
