import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ExternalLink, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { blogPostPath, loadSite, slugify } from "../lib/content.js";
import { Button, Switch, TextInput } from "../ui/controls.jsx";
import { Field, SaveBar, TextArea } from "../ui/form.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, isSetupError } from "../ui/site.jsx";
import { DetailsBack, HeaderActions } from "../layout/headerBack.jsx";
import { PostStatus } from "./Blog.jsx";

// <input type="datetime-local"> works in the browser's own time zone.
function localTime(iso) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const newForm = () => ({ title: "", slug: "", summary: "", category: "", tags: "", author: "iplays.link team", image: "", imageAlt: "", body: "", published: false, publishedAt: localTime(new Date()) });

const toForm = (post) => ({
  ...Object.fromEntries(["title", "slug", "summary", "category", "tags", "author", "image", "imageAlt", "body", "published"].map((key) => [key, post[key]])),
  publishedAt: localTime(post.publishedAt),
});

export default function BlogEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const [form, setForm] = useState(() => (isNew ? newForm() : null));
  const [saved, setSaved] = useState(form);
  const [post, setPost] = useState(null);
  const [ownSlug, setOwnSlug] = useState(!isNew);
  const [siteUrl, setSiteUrl] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [setupNeeded, setSetupNeeded] = useState(false);

  useEffect(() => {
    loadSite().then((site) => setSiteUrl(site.blogsiteUrl || "")).catch(() => {});
    if (isNew) return;
    api(`/api/blog/${id}`)
      .then((loaded) => {
        setPost(loaded);
        setForm(toForm(loaded));
        setSaved(toForm(loaded));
      })
      .catch((err) => {
        if (isSetupError(err)) return setSetupNeeded(true);
        toast(err.status === 404 ? "That post no longer exists" : err.message, "error");
        if (err.status === 404) navigate("/blog", { replace: true });
      });
  }, [id]);

  const dirty = Boolean(form) && JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch) => {
    const next = !ownSlug && "title" in patch ? { ...patch, slug: slugify(patch.title) } : patch;
    setForm((current) => ({ ...current, ...next }));
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in next))));
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...form, publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : "" };
      const result = await api(isNew ? "/api/blog" : `/api/blog/${id}`, { method: isNew ? "POST" : "PUT", body });
      setPost(result);
      setForm(toForm(result));
      setSaved(toForm(result));
      setErrors({});
      toast(isNew ? `Created “${result.title}”` : "Changes saved");
      if (isNew) navigate(blogPostPath(result.id), { replace: true });
    } catch (err) {
      if (err.errors) setErrors(err.errors);
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${post.title}”`,
      description: "Its page on the blog stops working. This can't be undone.",
      confirmLabel: "Delete post",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/blog/${id}`, { method: "DELETE" });
      toast(`Deleted “${post.title}”`);
      setSaved(form);
      navigate("/blog");
    } catch (err) {
      toast(err.message, "error");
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

  const heading = isNew ? "New post" : "Edit post";
  const live = post?.published && new Date(post.publishedAt) <= new Date();
  const text = (key, props) => <TextInput id={key} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />;

  return (
    <div className="home details">
      <div className="details-head">
        <DetailsBack to="/blog" label="Blog" title={heading} />
        <div className="details-title-row">
          <h1 className="page-title">{heading}</h1>
          <div className="spacer" />
          <HeaderActions>
            {!isNew && post && <Button variant="ghost" icon={Trash2} onClick={remove} aria-label="Delete post" />}
          </HeaderActions>
        </div>
      </div>

      <form
        className="details-body"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="details-form">
          <Field label="Title" htmlFor="title" error={errors.title}>
            {text("title", { maxLength: 200 })}
          </Field>
          <Field label="Address" htmlFor="slug" error={errors.slug} hint="Part of the page's link. Changing it on a published post breaks links to the old one.">
            <div className="field-box text-input prefixed">
              <span className="mono muted">/blog/</span>
              <input
                id="slug"
                className="mono"
                value={form.slug}
                maxLength={100}
                spellCheck={false}
                onChange={(e) => {
                  setOwnSlug(true);
                  set({ slug: e.target.value });
                }}
              />
            </div>
          </Field>
          <Field label="Summary" htmlFor="summary" error={errors.summary} hint="Shown on the blog and in search results. About 150 characters.">
            <TextArea id="summary" rows={2} maxLength={400} value={form.summary} onChange={(e) => set({ summary: e.target.value })} />
          </Field>
          <Field
            label="Text"
            htmlFor="body"
            error={errors.body}
            hint="Leave an empty line between paragraphs. Start a line with ## for a heading, > for a quote or - for a list. Links: [words](https://…)."
          >
            <TextArea id="body" rows={20} value={form.body} onChange={(e) => set({ body: e.target.value })} />
          </Field>
        </div>

        <aside className="details-side">
          <div className="details-form">
            <Field label="Status">
              <Switch checked={form.published} onChange={(published) => set({ published })} label="Published" />
            </Field>
            <Field label="Date" htmlFor="publishedAt" error={errors.publishedAt} hint="A date to come keeps the post hidden until then.">
              {text("publishedAt", { type: "datetime-local" })}
            </Field>
            <Field label="Category" htmlFor="category">
              {text("category", { maxLength: 40, placeholder: "Player" })}
            </Field>
            <Field label="Tags" htmlFor="tags" hint="Separate with commas.">
              {text("tags", { maxLength: 300 })}
            </Field>
            <Field label="Author" htmlFor="author">
              {text("author", { maxLength: 80 })}
            </Field>
            <Field label="Cover picture" htmlFor="image" error={errors.image}>
              {text("image", { mono: true, placeholder: "https://" })}
            </Field>
            <Field label="Cover description" htmlFor="imageAlt" hint="For people who can't see the picture.">
              {text("imageAlt", { maxLength: 300 })}
            </Field>
            {post && (
              <p className="form-hint">
                <PostStatus post={post} />{" "}
                {live && siteUrl && (
                  <a href={`${siteUrl}/blog/${post.slug}/`} target="_blank" rel="noopener noreferrer">
                    View post <ExternalLink size={12} strokeWidth={1.75} />
                  </a>
                )}
              </p>
            )}
          </div>
        </aside>
      </form>
      <SaveBar dirty={dirty} saving={saving} canSave={dirty || isNew} saveLabel={isNew ? "Create post" : "Save"} onUndo={() => setForm(saved)} onSave={save} />
    </div>
  );
}
