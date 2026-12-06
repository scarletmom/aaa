import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Popover } from "radix-ui";
import { Copy, CopyPlus, Crown, Ellipsis, ExternalLink, Eye, EyeOff, History, ImageUp, RefreshCw, Trash2, X } from "lucide-react";
import { api } from "../lib/api.js";
import { duplicatePath, formatCount, formatDate, formatDuration, loadSite, postPath, publicPostUrl, uniqueTag } from "../lib/content.js";
import { Button, Segmented, TextInput, Tip } from "../ui/controls.jsx";
import { Field, TextArea, SaveBar } from "../ui/form.jsx";
import { CategorySelect } from "../ui/categories.jsx";
import { RealUrlField } from "../ui/RealUrlField.jsx";
import ImageUploadDialog from "../ui/ImageUploadDialog.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, Thumb, isSetupError } from "../ui/site.jsx";
import { DetailsBack, HeaderActions } from "../layout/headerBack.jsx";

const EMPTY = {
  postTag: "",
  title: "",
  description: "",
  thumbnail: "",
  realUrl: "",
  realUrlType: "player",
  runWorkflow: false,
  accessLevel: "default",
  previewTag: "",
  categoryIds: [],
  duration: "",
};

const ACCESS_OPTIONS = [
  { value: "default", label: "Category default" },
  { value: "free", label: "Free" },
  { value: "pro", label: "Member Pro" },
];

function toForm(post) {
  return {
    postTag: post.postTag,
    title: post.title,
    description: post.description,
    thumbnail: post.thumbnail || "",
    realUrl: post.realUrl || "",
    realUrlType: post.realUrlType || "player",
    runWorkflow: Boolean(post.runWorkflow),
    accessLevel: post.accessLevel || "default",
    previewTag: post.previewTag || "",
    categoryIds: (post.categoryIds ?? (post.categoryId ? [post.categoryId] : [])).map(String),
    duration: formatDuration(post.durationSeconds),
  };
}

function PostSearch({ posts, onPick, trigger, placeholder }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const matches = posts.filter((post) => !needle || `${post.title} ${post.description} ${post.postTag}`.toLowerCase().includes(needle)).slice(0, 50);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu reuse-pop" align="end" sideOffset={6}>
          <TextInput autoFocus placeholder={placeholder} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="reuse-list">
            {matches.map((post) => (
              <button
                key={post.postTag}
                type="button"
                className="reuse-item"
                onClick={() => {
                  onPick(post);
                  setOpen(false);
                }}
              >
                <span className="reuse-title">{post.title}</span>
                <span className="reuse-desc">{post.description}</span>
              </button>
            ))}
            {matches.length === 0 && <p className="form-hint reuse-empty">No post matches that search</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ReusePicker({ posts, onPick }) {
  const trigger = (
    <Button variant="ghost" size="sm" icon={History}>
      Reuse
    </Button>
  );
  return <PostSearch posts={posts} onPick={onPick} trigger={trigger} placeholder="Search previous posts" />;
}

/** The shorter cut that viewers without Pro play instead of this post. */
function FreeVersionField({ value, posts, onChange, error }) {
  const picked = posts.find((post) => post.postTag === value);
  const pick = (
    <Button size="sm" icon={picked ? RefreshCw : CopyPlus}>
      {picked ? "Change" : "Pick a post"}
    </Button>
  );
  return (
    <Field
      label="Free version"
      error={error}
      hint="Optional. A shorter cut of this video. Viewers without Pro play it instead, then get offered the full video. It's hidden from the lists, so this post's card stands for both."
    >
      <div className="free-version">
        {value ? (
          <div className="free-version-pick">
            <Thumb src={picked?.thumbnailSmall || picked?.thumbnail} duration={picked?.durationSeconds} />
            <span className="free-version-text">
              <span className="free-version-title">{picked?.title || value}</span>
              <span className="mono muted">?v={value}</span>
            </span>
            <Tip label="No free version">
              <Button variant="ghost" size="sm" icon={X} aria-label="Remove free version" onClick={() => onChange("")} />
            </Tip>
          </div>
        ) : (
          <span className="muted">None: viewers without Pro see an upgrade screen.</span>
        )}
        <PostSearch posts={posts} onPick={(post) => onChange(post.postTag)} trigger={pick} placeholder="Search for the shorter cut" />
      </div>
    </Field>
  );
}

export default function PostEditor() {
  const { tag } = useParams();
  const isNew = !tag;
  const [params] = useSearchParams();
  const from = isNew ? params.get("from") : null;
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const [form, setForm] = useState(isNew && !from ? EMPTY : null);
  const [saved, setSaved] = useState(isNew && !from ? EMPTY : null);
  const [post, setPost] = useState(null);
  const [source, setSource] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [site, setSite] = useState({});
  const [allPosts, setAllPosts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const autoTag = useRef(isNew);

  useEffect(() => {
    const fail = (err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error"));
    loadSite().then(setSite).catch(() => {});
    const postsLoad = api("/api/posts").then((list) => {
      setAllPosts(list);
      return list;
    });
    api("/api/categories").then(setCategories).catch(fail);

    if (from) {
      Promise.all([postsLoad, api(`/api/posts/${encodeURIComponent(from)}`)])
        .then(([list, original]) => {
          const copy = { ...toForm(original), postTag: uniqueTag(original.title, new Set(list.map((p) => p.postTag))) };
          autoTag.current = true;
          setSource(original);
          setForm(copy);
          setSaved(copy);
          setErrors({});
        })
        .catch((err) => {
          setForm(EMPTY);
          setSaved(EMPTY);
          if (err.status === 404) toast("The post to duplicate no longer exists", "error");
          else fail(err);
        });
      return;
    }

    postsLoad.catch(fail);
    if (isNew) return;
    api(`/api/posts/${encodeURIComponent(tag)}`)
      .then((loaded) => {
        setPost(loaded);
        setForm(toForm(loaded));
        setSaved(toForm(loaded));
      })
      .catch((err) => {
        if (err.status === 404) {
          toast("That post no longer exists", "error");
          navigate("/content", { replace: true });
        } else fail(err);
      });
  }, [tag, from]);

  const dirty = form && saved && JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const taken = useMemo(() => new Set(allPosts.map((p) => p.postTag)), [allPosts]);

  const set = (patch) => {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (autoTag.current && "title" in patch) next.postTag = uniqueTag(next.title, taken);
      return next;
    });
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = isNew
        ? await api("/api/posts", { method: "POST", body: form })
        : await api(`/api/posts/${encodeURIComponent(tag)}`, { method: "PUT", body: form });
      setPost(result);
      setForm(toForm(result));
      setSaved(toForm(result));
      setErrors({});
      toast(isNew ? `Created “${result.title}”` : "Changes saved");
      if (isNew) navigate(postPath(result.postTag), { replace: true });
    } catch (err) {
      if (err.errors) setErrors(err.errors);
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const setEnabled = async (enabled) => {
    try {
      await api(`/api/posts/${encodeURIComponent(tag)}/enabled`, { method: "POST", body: { enabled } });
      setPost((current) => ({ ...current, enabled }));
      toast(enabled ? "Post is live again" : "Post is disabled and now returns 404");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${post.title}”`,
      description: `The video page for ${post.postTag} stops working and its views are lost. This can't be undone.`,
      confirmLabel: "Delete post",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/posts/${encodeURIComponent(tag)}`, { method: "DELETE" });
      toast(`Deleted “${post.title}”`);
      setSaved(form);
      navigate("/content");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const copyLink = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      toast("Couldn't copy the link", "error");
    }
  };

  if (setupNeeded) {
    return (
      <div className="home">
        <SetupNotice />
      </div>
    );
  }

  if (!form) return <div className="home editor-skeleton" />;

  const tagForLink = isNew ? form.postTag : tag;
  const picked = form.categoryIds.map((id) => categories.find((c) => String(c.id) === id)).filter(Boolean);
  const proCategory = picked.find((c) => c.isPro);
  const isPro = form.accessLevel === "pro" || (form.accessLevel === "default" && Boolean(proCategory));
  const accessHint = {
    default: proCategory
      ? `Follows ${proCategory.name}: Member Pro only.`
      : picked.length
        ? `Follows ${picked.length > 1 ? "its categories" : picked[0].name}: free.`
        : "No category, so free.",
    free: proCategory ? `Free, though ${proCategory.name} is a Pro category.` : "Anyone with videos access can play it.",
    pro: "Shown to everyone, but only Member Pro can play it.",
  }[form.accessLevel];
  const freeCandidates = allPosts.filter((p) => p.postTag !== tag && p.postTag !== form.postTag && !p.previewTag);
  const url = publicPostUrl(site.siteUrl, tagForLink);
  const reusable = allPosts.filter((p) => p.postTag !== tag);

  return (
    <div className="home details">
      <div className="details-head">
        <DetailsBack to="/content" label="Content" title={isNew ? (source ? "Duplicate post" : "New post") : "Post details"} />
        <div className="details-title-row">
          <h1 className="page-title">{isNew ? (source ? "Duplicate post" : "New post") : "Post details"}</h1>
          <div className="spacer" />
          <HeaderActions>
            {!isNew && (
              <Menu
                trigger={<Button variant="ghost" icon={Ellipsis} aria-label="More actions" />}
                items={[
                  url && { label: "View on site", icon: ExternalLink, onSelect: () => window.open(url, "_blank", "noopener") },
                  { label: post?.enabled ? "Disable" : "Enable", icon: post?.enabled ? EyeOff : Eye, onSelect: () => setEnabled(!post?.enabled) },
                  { label: "Duplicate", icon: CopyPlus, onSelect: () => navigate(duplicatePath(tag)) },
                  "separator",
                  { label: "Delete post", icon: Trash2, danger: true, onSelect: remove },
                ]}
              />
            )}
          </HeaderActions>
        </div>
        {source && (
          <p className="home-sub">
            Copied from “{source.title}”. Change what differs, then create it as a new post.
          </p>
        )}
      </div>

      <form
        className="details-body"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="details-form">
          <Field label="Title" htmlFor="title" error={errors.title} actions={reusable.length > 0 && <ReusePicker posts={reusable} onPick={(p) => set({ title: p.title, description: p.description })} />}>
            <TextInput id="title" value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="Shown on the card and the gate page" />
          </Field>

          <Field label="Description" htmlFor="description" error={errors.description}>
            <TextArea id="description" rows={5} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>

          <Field label="Thumbnail" htmlFor="thumbnail" error={errors.thumbnail} hint="Optional. Upload, drop or paste an image, or enter an image URL.">
            <div className="input-with-button">
              <TextInput id="thumbnail" mono value={form.thumbnail} onChange={(e) => set({ thumbnail: e.target.value })} placeholder="https://" />
              <Button icon={ImageUp} onClick={() => setUploadOpen(true)}>
                Upload
              </Button>
            </div>
          </Field>

          <Field
            label="Categories"
            error={errors.categoryIds}
            hint={
              categories.length
                ? "Optional. The models, authors or types this belongs to. It shows in each of them; the first is the one shown on the video."
                : "No categories yet. Pick New category… to add one."
            }
          >
            <CategorySelect multiple value={form.categoryIds} onChange={(categoryIds) => set({ categoryIds })} categories={categories} onCategoriesChange={setCategories} />
          </Field>

          <Field label="Who can watch" hint={accessHint}>
            <div className="access-row">
              <Segmented value={form.accessLevel} onChange={(accessLevel) => set({ accessLevel })} options={ACCESS_OPTIONS} />
              {isPro && (
                <span className="pro-pill">
                  <Crown size={12} strokeWidth={2} />
                  Pro
                </span>
              )}
            </div>
          </Field>

          {isPro && <FreeVersionField value={form.previewTag} posts={freeCandidates} onChange={(previewTag) => set({ previewTag })} error={errors.previewTag} />}

          <RealUrlField url={form.realUrl} type={form.realUrlType} runWorkflow={form.runWorkflow} onChange={set} error={errors.realUrl} note="It never appears in any page." />

          <div className="form-grid">
            <Field label="Video length" htmlFor="duration" error={errors.duration} hint="e.g. 12:34. Leave blank to read it from the .m3u8 on save.">
              <TextInput id="duration" mono value={form.duration} onChange={(e) => set({ duration: e.target.value })} placeholder="Auto" />
            </Field>

            <Field
              label="Post tag"
              htmlFor="postTag"
              error={errors.postTag}
              hint={isNew ? "Filled from the title. Edit it to override." : "The link can't change once a post exists."}
              actions={
                isNew && (
                  <Tip label="Build it from the title again">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={RefreshCw}
                      aria-label="Generate from title"
                      onClick={() => {
                        autoTag.current = true;
                        set({ postTag: uniqueTag(form.title, taken) });
                      }}
                    />
                  </Tip>
                )
              }
            >
              <div className={`field-box text-input prefixed${isNew ? "" : " is-readonly"}`}>
                <span className="mono muted">?v=</span>
                <input
                  id="postTag"
                  className="mono"
                  value={form.postTag}
                  readOnly={!isNew}
                  maxLength={64}
                  spellCheck={false}
                  onChange={(e) => {
                    autoTag.current = false;
                    set({ postTag: e.target.value });
                  }}
                />
              </div>
            </Field>
          </div>
          <button type="submit" hidden />
        </div>

        <aside className="details-side">
          <div className="preview-card">
            <Thumb src={form.thumbnail} duration={post?.durationSeconds} size="lg" />
            <div className="preview-meta">
              <span className="preview-label">Link</span>
              <div className="preview-link">
                {url ? (
                  <a href={isNew ? undefined : url} target="_blank" rel="noopener noreferrer" className="mono">
                    {url.replace(/^https?:\/\//, "")}
                  </a>
                ) : (
                  <span className="mono">?v={tagForLink || "…"}</span>
                )}
                {url && !isNew && (
                  <Tip label="Copy link">
                    <button type="button" className="row-icon" aria-label="Copy link" onClick={() => copyLink(url)}>
                      <Copy size={16} strokeWidth={1.5} />
                    </button>
                  </Tip>
                )}
              </div>
              {!isNew && post && (
                <dl className="preview-facts">
                  <div>
                    <dt>Visibility</dt>
                    <dd>
                      <span className={`visibility${post.enabled ? " is-live" : ""}`}>
                        <span className="dot" />
                        {post.enabled ? "Live" : "Disabled"}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Views</dt>
                    <dd className="mono">{formatCount(post.views)}</dd>
                  </div>
                  <div>
                    <dt>Created</dt>
                    <dd>{formatDate(post.createdAt)}</dd>
                  </div>
                </dl>
              )}
            </div>
          </div>
        </aside>
      </form>
      <ImageUploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        title="Upload thumbnail"
        onUploaded={(thumbnail) => {
          set({ thumbnail });
          toast("Thumbnail uploaded");
        }}
      />
      <SaveBar dirty={dirty} saving={saving} canSave={dirty || isNew} saveLabel={isNew ? "Create post" : "Save"} onUndo={() => setForm(saved)} onSave={save} />
    </div>
  );
}
