import { categoriesOf } from "../ui/site.jsx";

// Headers match the ones each table's Import CSV reads, so an exported file can be imported again.
// `extra` columns start unticked.
const yesNo = (value) => (value ? "yes" : "no");
const names = (row) => categoriesOf(row).map((c) => c.name).join(" | ");

export const POST_COLUMNS = [
  { key: "title", label: "Title", value: (p) => p.title },
  { key: "description", label: "Description", value: (p) => p.description },
  { key: "real_url", label: "Real URL", value: (p) => p.realUrl },
  { key: "thumbnail", label: "Thumbnail", value: (p) => p.thumbnail },
  { key: "category", label: "Category", value: names },
  { key: "duration", label: "Length (seconds)", value: (p) => p.durationSeconds },
  { key: "views", label: "Views", value: (p) => p.views },
  { key: "created_at", label: "Created", value: (p) => p.createdAt },
  { key: "post_tag", label: "Post tag", value: (p) => p.postTag },
  { key: "real_url_type", label: "Real URL type", value: (p) => p.realUrlType },
  { key: "run_workflow", label: "Run workflow", value: (p) => yesNo(p.runWorkflow) },
  { key: "enabled", label: "Enabled", value: (p) => yesNo(p.enabled) },
  { key: "access_level", label: "Access", value: (p) => p.accessLevel },
  { key: "free_version", label: "Free version's tag", value: (p) => p.previewTag, extra: true },
  { key: "short_link", label: "Short link", value: (p) => p.shareUrl, extra: true },
  { key: "updated_at", label: "Updated", value: (p) => p.updatedAt, extra: true },
];

export const SHORT_COLUMNS = [
  { key: "title", label: "Title", value: (s) => s.title },
  { key: "video_url", label: "Video URL", value: (s) => s.videoUrl },
  { key: "thumbnail", label: "Thumbnail", value: (s) => s.thumbnail },
  { key: "duration", label: "Length (seconds)", value: (s) => s.durationSeconds },
  { key: "category", label: "Category", value: (s) => s.category?.name },
  { key: "created_at", label: "Created", value: (s) => s.createdAt },
  { key: "access_level", label: "Access", value: (s) => (s.free ? "free" : "pro") },
  { key: "enabled", label: "Enabled", value: (s) => yesNo(s.enabled) },
  { key: "short_link", label: "Short link", value: (s) => s.shareUrl, extra: true },
];

export const TERABOX_COLUMNS = [
  { key: "id", label: "Key", value: (v) => v.key },
  { key: "file_name", label: "Title", value: (v) => v.title },
  { key: "thumbnail", label: "Thumbnail", value: (v) => v.thumbnail },
  { key: "duration", label: "Length", value: (v) => v.duration },
  { key: "views", label: "Views", value: (v) => v.views },
  { key: "created_at", label: "Added", value: (v) => v.createdAt },
  { key: "url", label: "Terabox URL", value: (v) => v.teraboxUrl },
  { key: "short_link", label: "Short link", value: (v) => v.shareUrl, extra: true },
  { key: "updated_at", label: "Updated", value: (v) => v.updatedAt, extra: true },
];

export const BLOG_COLUMNS = [
  { key: "title", label: "Title", value: (p) => p.title },
  { key: "slug", label: "Address", value: (p) => p.slug },
  { key: "summary", label: "Summary", value: (p) => p.summary },
  { key: "category", label: "Category", value: (p) => p.category },
  { key: "tags", label: "Tags", value: (p) => p.tags },
  { key: "author", label: "Author", value: (p) => p.author },
  { key: "image", label: "Cover", value: (p) => p.image },
  { key: "image_alt", label: "Cover description", value: (p) => p.imageAlt },
  { key: "published", label: "Published", value: (p) => yesNo(p.published) },
  { key: "published_at", label: "Publish date", value: (p) => p.publishedAt },
  { key: "body", label: "Text", value: (p) => p.body, extra: true },
  { key: "created_at", label: "Created", value: (p) => p.createdAt, extra: true },
  { key: "updated_at", label: "Updated", value: (p) => p.updatedAt, extra: true },
];

export const CATEGORY_COLUMNS = [
  { key: "id", label: "ID", value: (c) => c.id },
  { key: "name", label: "Name", value: (c) => c.name },
  { key: "avatar", label: "Picture", value: (c) => c.avatar },
  { key: "pro", label: "Pro", value: (c) => yesNo(c.isPro) },
  { key: "posts", label: "Posts", value: (c) => c.postCount },
];
