import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronDown, ChevronUp, Copy, CopyPlus, Crown, Download, Ellipsis, ExternalLink, Eye, EyeOff, FileUp, Link2, PencilLine, Plus, Search, SquareArrowOutUpRight, Tags, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { duplicatePath, formatCount, formatDate, blogsitePostUrl, loadSite, postPath } from "../lib/content.js";
import { useCopyLink } from "../lib/copyLink.js";
import { Button, Segmented, Select, Switch, TextInput, Tip } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { AccessPill, SetupNotice, Thumb, categoriesOf, freeVersionOwners, isSetupError, postIsPro, useThumbnailsPref } from "../ui/site.jsx";
import CsvImportDialog from "../ui/CsvImportDialog.jsx";
import CsvExportDialog from "../ui/CsvExportDialog.jsx";
import { POST_COLUMNS } from "../lib/exportColumns.js";
import { HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";
import { BulkBar, HeadSelect, RowSelect, useSelection } from "../ui/bulk.jsx";
import { pickParam, useUrlFilters } from "../lib/urlFilters.js";

const TABS = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "disabled", label: "Disabled" },
];
const IMPORT = {
  title: "Import posts",
  endpoint: "/api/posts/import",
  uploadsEndpoint: "/api/posts/thumbnail-uploads",
  noun: "post",
  intro: (
    <>
      Paste CSV, or choose or drop a file. Columns:{" "}
      <span className="mono">title, description, real_url, thumbnail, category, duration, views, created_at, post_tag, real_url_type, run_workflow, enabled, access_level</span>.
      Only the first three are needed and the header row is optional. Category is a name or id, a blank post_tag is built from the title, real_url_type is player
      (default) or iframe, enabled defaults to yes, and access_level is default (follows the category), free or pro. New posts go to the top in the file's order. Thumbnails are uploaded to our image host after the import and
      the posts switched to the new links. Rows whose post_tag or real_url is already saved are skipped.
    </>
  ),
};
const EXPORT = { file: "posts", noun: ["post", "posts"], columns: POST_COLUMNS };
const ACCESS_OPTIONS = [
  { value: "free", label: "Free" },
  { value: "pro", label: "Pro" },
];
const ANY_CATEGORY = "any";
const NO_CATEGORY = "none";

function describeVisit(result) {
  if (result.kind === "embed") return "/embed/ link, so it opened as is (workflows don't run on these)";
  if (result.skipped) return "Iframe post with Run workflow off, so it opened as is";
  if (!result.matched) return "No active workflow matches this URL, so it opened unchanged";
  if (result.fallback) return `“${result.workflow}” failed (${result.error}), so it opened the original URL`;
  const where = { player: "stream inside the player link", iframe: "iframe page" }[result.kind] || "Real URL";
  const qualities = result.qualities?.length ? `, with ${result.qualities.length} qualities (${result.qualities.map((q) => q.label || "unlabelled").join(", ")})` : "";
  const episodes = result.episodes?.length ? `, with ${result.episodes.length} episode${result.episodes.length === 1 ? "" : "s"}` : "";
  return `Resolved the ${where} with “${result.workflow}” in ${result.durationMs} ms${result.cached ? " (cached)" : ""}${qualities}${episodes}`;
}

function matchesSearch(post, query) {
  return [post.title, post.postTag, ...categoriesOf(post).map((c) => c.name), post.realUrl].some((value) => value?.toLowerCase().includes(query));
}

function Stat({ label, value, note }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value mono">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

export default function Content() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const copyLink = useCopyLink();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const setQuery = (value) => setFilter("q", value, { replace: true });
  const [posts, setPosts] = useState(null);
  const [site, setSite] = useState({});
  const [setupNeeded, setSetupNeeded] = useState(false);
  const tab = pickParam(params, "status", TABS.map((t) => t.value), "all");
  const setTab = (value) => setFilter("status", value, { fallback: "all" });
  const category = params.get("category") || ANY_CATEGORY;
  const setCategory = (value) => setFilter("category", value, { fallback: ANY_CATEGORY });
  const [showThumbs, setShowThumbs] = useThumbnailsPref();
  const [visiting, setVisiting] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const refresh = () =>
    api("/api/posts")
      .then(setPosts)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));

  useEffect(() => {
    refresh();
    loadSite().then(setSite).catch(() => {});
  }, []);

  const categories = useMemo(() => {
    const seen = new Map();
    for (const post of posts || []) for (const c of categoriesOf(post)) seen.set(c.id, c.name);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [posts]);

  // Free versions stand in for a Pro post, so the sites leave them out of the lists; here each sits under its Pro post.
  const owners = useMemo(() => freeVersionOwners(posts || []), [posts]);
  const groups = useMemo(() => {
    const byTag = new Map((posts || []).map((post) => [post.postTag, post]));
    const freeOf = new Map([...owners].map(([freeTag, pro]) => [pro.postTag, byTag.get(freeTag)]));
    return (posts || []).filter((post) => !owners.has(post.postTag)).map((post) => (freeOf.has(post.postTag) ? [post, freeOf.get(post.postTag)] : [post]));
  }, [posts, owners]);
  const shownGroups = useMemo(() => {
    const inTab = (post) => tab === "all" || (tab === "live") === post.enabled;
    const matches = (post) => {
      if (category === NO_CATEGORY && categoriesOf(post).length) return false;
      if (category !== ANY_CATEGORY && category !== NO_CATEGORY && !categoriesOf(post).some((c) => String(c.id) === category)) return false;
      return !query || matchesSearch(post, query);
    };
    // A search or category that finds either half of a pair shows both.
    return groups.map((group) => (group.some(matches) ? group.filter(inTab) : [])).filter((group) => group.length);
  }, [groups, tab, category, query]);
  const visible = useMemo(() => shownGroups.flat(), [shownGroups]);
  const visibleTags = useMemo(() => visible.map((post) => post.postTag), [visible]);
  const selection = useSelection(visibleTags);

  // The server swaps a post with its neighbour in the full list, so arrows only make sense unfiltered.
  const canReorder = tab === "all" && category === ANY_CATEGORY && !query;

  const replace = (tag, patch) => setPosts((list) => list.map((post) => (post.postTag === tag ? { ...post, ...patch } : post)));

  const setEnabled = async (post, enabled) => {
    replace(post.postTag, { enabled });
    try {
      await api(`/api/posts/${encodeURIComponent(post.postTag)}/enabled`, { method: "POST", body: { enabled } });
      toast(enabled ? `“${post.title}” is live again` : `“${post.title}” is disabled and now returns 404`);
    } catch (err) {
      toast(err.message, "error");
      refresh();
    }
  };

  const setAccess = async (post, accessLevel) => {
    replace(post.postTag, { accessLevel });
    try {
      await api(`/api/posts/${encodeURIComponent(post.postTag)}/access`, { method: "POST", body: { accessLevel } });
      toast(accessLevel === "pro" ? `“${post.title}” is for Pro` : `“${post.title}” is free to watch`);
    } catch (err) {
      toast(err.message, "error");
      refresh();
    }
  };

  // `index` counts groups: a Pro post moves together with its free version.
  const move = async (index, direction) => {
    const target = direction === "up" ? index - 1 : index + 1;
    const post = groups[index][0];
    const next = [...groups];
    [next[index], next[target]] = [next[target], next[index]];
    setPosts(next.flat());
    try {
      const { moved } = await api(`/api/posts/${encodeURIComponent(post.postTag)}/move`, { method: "POST", body: { direction } });
      if (!moved) refresh();
    } catch (err) {
      toast(err.message, "error");
      refresh();
    }
  };

  const visit = async (post) => {
    // Opened during the click so popup blockers allow it; pointed at the result once it resolves.
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.title = "Resolving…";
      tab.document.body.textContent = `Resolving ?v=${post.postTag} through your workflows…`;
    }
    setVisiting(post.postTag);
    try {
      const result = await api(`/api/posts/${encodeURIComponent(post.postTag)}/visit`, { method: "POST" });
      if (tab) tab.location.href = result.finalUrl;
      else window.open(result.finalUrl, "_blank", "noopener");
      toast(describeVisit(result));
    } catch (err) {
      tab?.close();
      toast(err.message, "error");
    } finally {
      setVisiting(null);
    }
  };

  const remove = async (post) => {
    const ok = await confirm({
      title: `Delete “${post.title}”`,
      description: `The video page for ${post.postTag} stops working and its ${formatCount(post.views)} views are lost. To take it down for a while instead, disable it. This can't be undone.`,
      confirmLabel: "Delete post",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/posts/${encodeURIComponent(post.postTag)}`, { method: "DELETE" });
      setPosts((list) => list.filter((p) => p.postTag !== post.postTag));
      toast(`Deleted “${post.title}”`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (setupNeeded) {
    return (
      <div className="home">
        <div className="home-head">
          <h1>Content</h1>
        </div>
        <SetupNotice />
      </div>
    );
  }

  const live = posts?.filter((post) => post.enabled).length ?? 0;
  const views = posts?.reduce((sum, post) => sum + post.views, 0) ?? 0;
  const counts = { all: posts?.length ?? 0, live, disabled: (posts?.length ?? 0) - live };

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1>Content</h1>
        </div>
        {phone ? (
          <HeaderActions>
            <Menu
              trigger={<HeaderPlus label="Add" />}
              items={[
                { label: "New post", icon: Plus, onSelect: () => navigate("/content/new") },
                { label: "Import CSV", icon: FileUp, onSelect: () => setImportOpen(true) },
                posts?.length > 0 && { label: "Export CSV", icon: Download, onSelect: () => setExportOpen(true) },
                { label: "New category", icon: Tags, onSelect: () => navigate("/categories/new") },
              ]}
            />
          </HeaderActions>
        ) : (
          <div className="home-head-actions">
            <Button icon={FileUp} onClick={() => setImportOpen(true)}>
              Import CSV
            </Button>
            <Button icon={Download} disabled={!posts?.length} onClick={() => setExportOpen(true)}>
              Export CSV
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => navigate("/content/new")}>
              New post
            </Button>
          </div>
        )}
      </div>

      {posts && (
        <div className="stat-row">
          <Stat label="Posts" value={formatCount(posts.length)} note="total" />
          <Stat label="Live" value={formatCount(live)} note={`${formatCount(posts.length - live)} disabled`} />
          <Stat label="Views" value={formatCount(views)} note="all time" />
        </div>
      )}

      <div className="content-tabs" role="tablist" aria-label="Filter posts">
        {TABS.map((item) => (
          <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className="content-tab" onClick={() => setTab(item.value)}>
            {item.label}
            {posts && <span className="content-tab-count mono">{counts[item.value]}</span>}
          </button>
        ))}
      </div>

      <div className="content-toolbar">
        <TextInput
          type="search"
          icon={Search}
          className="toolbar-search"
          placeholder="Search title, category or Real URL"
          aria-label="Search posts by title, category or Real URL"
          value={rawQuery}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          value={category}
          onChange={setCategory}
          className="toolbar-select"
          aria-label="Category"
          options={[
            { value: ANY_CATEGORY, label: "All categories" },
            { value: NO_CATEGORY, label: "Uncategorised" },
            ...categories.map(([id, name]) => ({ value: String(id), label: name })),
          ]}
        />
        <div className="spacer" />
        <Tip label="Off keeps the list light on mobile data">
          <span>
            <Switch checked={showThumbs} onChange={setShowThumbs} label="Thumbnails" />
          </span>
        </Tip>
      </div>

      {posts === null ? (
        <div className="post-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="post-row post-skeleton" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="empty-state">
          <h2>No posts yet</h2>
          <p>Each post gets its own /r link that runs visitors through the gate before the real URL</p>
          <Button variant="primary" icon={Plus} onClick={() => navigate("/content/new")}>
            New post
          </Button>
        </div>
      ) : (
        <>
          <BulkBar
            selection={selection}
            noun={["post", "posts"]}
            endpoint="/api/posts/delete"
            description="Their links stop working and they leave the site. This can't be undone."
            onExport={() => setExportOpen(true)}
            onDeleted={(tags) => setPosts((list) => list.filter((post) => !tags.has(post.postTag)))}
          />
          <div className="post-list" role="table" aria-label="Posts">
            <div className="post-row post-head" role="row">
              <span />
              <span className="head-main">
                <HeadSelect selection={selection} ids={visibleTags} label="Select all posts" />
                Post
              </span>
              <span className="col-visibility">Visibility</span>
              <span className="col-access">Access</span>
              <span className="col-visit">Final URL</span>
              <span className="col-category">Category</span>
              <span className="col-date">Date</span>
              <span className="col-views">Views</span>
              <span />
            </div>
            {shownGroups.flatMap((group, index) =>
              group.map((post, place) => {
                const pro = place === 1 ? group[0] : null;
                const url = blogsitePostUrl(site.blogsiteUrl, post.postTag);
                const open = () => navigate(postPath(post.postTag));
                const access = postIsPro(post) ? "pro" : "free";
                return (
                  <div
                    key={post.postTag}
                    className={`post-row${post.enabled ? "" : " is-off"}${group.length > 1 ? (pro ? " is-free-version" : " has-free-version") : ""}`}
                    role="row"
                  >
                    <span className="post-move">
                      {canReorder && !pro && (
                        <>
                          <button type="button" className="move-btn" aria-label="Move up" disabled={index === 0} onClick={() => move(index, "up")}>
                            <ChevronUp size={16} strokeWidth={1.75} />
                          </button>
                          <button type="button" className="move-btn" aria-label="Move down" disabled={index === shownGroups.length - 1} onClick={() => move(index, "down")}>
                            <ChevronDown size={16} strokeWidth={1.75} />
                          </button>
                        </>
                      )}
                    </span>
                    <span className="post-main">
                      <RowSelect selection={selection} id={post.postTag} label={`Select ${post.title}`} />
                      <span className="post-thumb">
                        <button type="button" className="post-thumb-btn" onClick={open} aria-label={`Edit ${post.title}`}>
                          <Thumb src={post.thumbnailSmall || post.thumbnail} duration={post.durationSeconds} show={showThumbs} />
                        </button>
                        {pro && (
                          <Tip label={`The sites show ${formatCount(pro.views + post.views)} views: ${formatCount(pro.views)} Pro + ${formatCount(post.views)} free`}>
                            <span className="post-bond">
                              <Link2 size={12} strokeWidth={2} aria-hidden="true" />
                              {formatCount(pro.views + post.views)} total
                            </span>
                          </Tip>
                        )}
                      </span>
                      <span className="post-text">
                        <button type="button" className="post-title" onClick={open}>
                          {post.title}
                          {postIsPro(post) && <AccessPill pro>Pro</AccessPill>}
                          {owners.has(post.postTag) && <AccessPill>Free version</AccessPill>}
                        </button>
                        <span className="post-desc">{post.description}</span>
                        {url && (
                          <span className="post-actions">
                            <button type="button" className="row-chip" aria-label="Copy short link" onClick={() => copyLink(post.shareUrl, "Short link copied")}>
                              <Copy size={14} strokeWidth={1.75} />
                              Short link
                            </button>
                            <a className="row-chip" href={url} target="_blank" rel="noopener noreferrer">
                              <ExternalLink size={14} strokeWidth={1.75} />
                              Visit site
                            </a>
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="col-visibility">
                      <span className={`visibility${post.enabled ? " is-live" : ""}`}>
                        <span className="dot" />
                        {post.enabled ? "Live" : "Disabled"}
                      </span>
                    </span>
                    <span className="col-access">
                      <Segmented value={access} onChange={(next) => next !== access && setAccess(post, next)} options={ACCESS_OPTIONS} />
                    </span>
                    <span className="col-visit">
                      <Tip label="Run the Real URL through your workflows and open where a visitor ends up">
                        <Button size="sm" icon={SquareArrowOutUpRight} loading={visiting === post.postTag} onClick={() => visit(post)}>
                          Visit
                        </Button>
                      </Tip>
                    </span>
                    <span className="col-category post-category">{categoriesOf(post).map((c) => c.name).join(", ") || <span className="muted">—</span>}</span>
                    <span className="col-date muted">{formatDate(post.createdAt)}</span>
                    <span className="col-views mono">{formatCount(post.views)}</span>
                    <span>
                      <Menu
                        trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label="Post actions" />}
                        items={[
                          { label: "Edit details", icon: PencilLine, onSelect: open },
                          { label: "Duplicate", icon: CopyPlus, onSelect: () => navigate(duplicatePath(post.postTag)) },
                          { label: "Visit final URL", icon: SquareArrowOutUpRight, onSelect: () => visit(post) },
                          url && { label: "Visit final site", icon: ExternalLink, onSelect: () => window.open(url, "_blank", "noopener") },
                          url && { label: "Copy full link", icon: Copy, onSelect: () => copyLink(url, "Full link copied") },
                          access === "pro"
                            ? { label: "Make free", icon: Crown, onSelect: () => setAccess(post, "free") }
                            : { label: "Make Pro", icon: Crown, onSelect: () => setAccess(post, "pro") },
                          { label: post.enabled ? "Disable" : "Enable", icon: post.enabled ? EyeOff : Eye, onSelect: () => setEnabled(post, !post.enabled) },
                          "separator",
                          { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(post) },
                        ]}
                      />
                    </span>
                  </div>
                );
              })
            )}
            {visible.length === 0 && <div className="wf-none">{query ? `Nothing matches “${params.get("q")}”` : "No posts match these filters"}</div>}
          </div>
        </>
      )}

      <CsvImportDialog config={IMPORT} open={importOpen} onOpenChange={setImportOpen} onImported={refresh} />
      <CsvExportDialog
        config={EXPORT}
        open={exportOpen}
        onOpenChange={setExportOpen}
        rows={{ selected: visible.filter((post) => selection.has(post.postTag)), shown: visible, all: posts || [] }}
      />
    </div>
  );
}
