import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Download, Ellipsis, PencilLine, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { blogPostPath, formatDate } from "../lib/content.js";
import { Button, TextInput } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, isSetupError } from "../ui/site.jsx";
import CsvExportDialog from "../ui/CsvExportDialog.jsx";
import { BLOG_COLUMNS } from "../lib/exportColumns.js";
import { HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";
import { useUrlFilters } from "../lib/urlFilters.js";

// The list comes without the posts' text, so it is fetched only when that column is ticked.
async function withBodies(rows, keys) {
  if (!keys.includes("body")) return rows;
  const bodies = new Map((await api("/api/blog?body=1")).map((post) => [post.id, post.body]));
  return rows.map((post) => ({ ...post, body: bodies.get(post.id) }));
}
const EXPORT = { file: "blog-posts", noun: ["post", "posts"], columns: BLOG_COLUMNS, complete: withBodies };

export function PostStatus({ post }) {
  const scheduled = post.published && new Date(post.publishedAt) > new Date();
  return (
    <span className={`visibility${post.published && !scheduled ? " is-live" : ""}`}>
      <span className="dot" />
      {scheduled ? "Scheduled" : post.published ? "Published" : "Draft"}
    </span>
  );
}

export default function Blog() {
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const phone = usePhone();
  const [posts, setPosts] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    api("/api/blog")
      .then(setPosts)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));
  }, []);

  const visible = useMemo(() => (posts || []).filter((post) => !query || `${post.title} ${post.category}`.toLowerCase().includes(query)), [posts, query]);

  const remove = async (post) => {
    const ok = await confirm({
      title: `Delete “${post.title}”`,
      description: "Its page on the blog stops working. This can't be undone.",
      confirmLabel: "Delete post",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/blog/${post.id}`, { method: "DELETE" });
      setPosts((list) => list.filter((other) => other.id !== post.id));
      toast(`Deleted “${post.title}”`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const add = () => navigate("/blog/new");

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1 className="page-title">Blog</h1>
        </div>
        {!setupNeeded &&
          (phone ? (
            <HeaderActions>
              <Menu
                trigger={<HeaderPlus label="Add" />}
                items={[
                  { label: "New post", icon: Plus, onSelect: add },
                  posts?.length > 0 && { label: "Export CSV", icon: Download, onSelect: () => setExportOpen(true) },
                ]}
              />
            </HeaderActions>
          ) : (
            <div className="home-head-actions">
              <Button icon={Download} disabled={!posts?.length} onClick={() => setExportOpen(true)}>
                Export CSV
              </Button>
              <Button variant="primary" icon={Plus} onClick={add}>
                New post
              </Button>
            </div>
          ))}
      </div>

      {!setupNeeded && (
        <div className="content-toolbar">
          <TextInput
            type="search"
            icon={Search}
            className="toolbar-search"
            placeholder="Search title or category"
            aria-label="Search posts by title or category"
            value={rawQuery}
            onChange={(e) => setFilter("q", e.target.value, { replace: true })}
          />
        </div>
      )}

      {setupNeeded ? (
        <SetupNotice />
      ) : posts === null ? (
        <div className="cat-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cat-row post-skeleton" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="empty-state">
          <h2>No posts yet</h2>
          <p>Guides and news for the website's blog</p>
          <Button variant="primary" icon={Plus} onClick={add}>
            New post
          </Button>
        </div>
      ) : (
        <div className="cat-list">
          <div className="blog-row cat-head">
            <span>Post</span>
            <span className="col-category">Category</span>
            <span>Status</span>
            <span className="col-date">Date</span>
            <span />
          </div>
          {visible.map((post) => {
            const open = () => navigate(blogPostPath(post.id));
            return (
              <div key={post.id} className="cat-row blog-row" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => e.key === "Enter" && open()}>
                <span className="cat-name">
                  <span>{post.title}</span>
                </span>
                <span className="col-category">{post.category || <span className="muted">—</span>}</span>
                <PostStatus post={post} />
                <span className="col-date muted">{formatDate(post.publishedAt)}</span>
                <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <Menu
                    trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label="Post actions" />}
                    items={[
                      { label: "Edit", icon: PencilLine, onSelect: open },
                      "separator",
                      { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(post) },
                    ]}
                  />
                </span>
              </div>
            );
          })}
          {visible.length === 0 && <div className="wf-none">Nothing matches “{rawQuery}”</div>}
        </div>
      )}

      <CsvExportDialog config={EXPORT} open={exportOpen} onOpenChange={setExportOpen} rows={{ shown: visible, all: posts || [] }} />
    </div>
  );
}
