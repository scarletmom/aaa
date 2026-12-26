import { useState } from "react";
import { Copy, Crown, DatabaseZap } from "lucide-react";
import { formatDuration, initialOf } from "../lib/content.js";
import { useCopyLink } from "../lib/copyLink.js";
import { Tip } from "./controls.jsx";

const THUMBS_KEY = "studio:thumbnails";

// Thumbnails default off so the list stays a few KB on mobile data, like link-gate's low power mode.
export function useThumbnailsPref() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(THUMBS_KEY) === "on";
    } catch {
      return false;
    }
  });
  const set = (value) => {
    setOn(value);
    try {
      localStorage.setItem(THUMBS_KEY, value ? "on" : "off");
    } catch {}
  };
  return [on, set];
}

/** A small label beside a title: Pro (only Pro can play it), or a plain one such as Free preview. */
export function AccessPill({ pro = false, children }) {
  return (
    <span className={pro ? "pro-pill" : "tier-pill"}>
      {pro && <Crown size={12} strokeWidth={2} />}
      {children}
    </span>
  );
}

/** Every category a post is in, its main one first. */
export const categoriesOf = (post) => post.categories ?? (post.category ? [post.category] : []);

/** Whether only Pro can play a post: set on the post, or by any Pro category unless the post is set Free. */
export const postIsPro = (post) => post.accessLevel === "pro" || (post.accessLevel !== "free" && categoriesOf(post).some((c) => c.isPro));

/**
 * Each free version's tag with the Pro post it stands in for, paired as the sites pair them: when two Pro posts name the
 * same free version the later one keeps it, and a post that is itself a free version has none.
 */
export function freeVersionOwners(posts) {
  const tags = new Set(posts.map((post) => post.postTag));
  const owners = new Map();
  for (const post of posts) {
    if (postIsPro(post) && post.previewTag && post.previewTag !== post.postTag && tags.has(post.previewTag)) owners.set(post.previewTag, post);
  }
  for (const [freeTag, pro] of owners) if (owners.has(pro.postTag)) owners.delete(freeTag);
  return owners;
}

export function Thumb({ src, duration, show = true, size = "md" }) {
  const [failed, setFailed] = useState(false);
  // Terabox videos store their length as text ("04:23"); everything else counts seconds.
  const length = typeof duration === "string" ? duration : formatDuration(duration);
  return (
    <span className={`thumb thumb-${size}`}>
      {show && src && !failed && (
        <>
          {/* Same URL as below, so one download: a blurred fill behind an uncropped image of any shape. */}
          <img className="thumb-fill" src={src} alt="" aria-hidden="true" loading="lazy" referrerPolicy="no-referrer" />
          <img className="thumb-img" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        </>
      )}
      {length && <span className="thumb-duration mono">{length}</span>}
    </span>
  );
}

/** A link in an editor's preview card, with a copy button. */
export function PreviewLink({ label, url }) {
  const copyLink = useCopyLink();
  return (
    <>
      <span className="preview-label">{label}</span>
      <div className="preview-link">
        <a href={url} target="_blank" rel="noopener noreferrer" className="mono">
          {url.replace(/^https?:\/\//, "")}
        </a>
        <Tip label="Copy link">
          <button type="button" className="row-icon" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => copyLink(url, `${label} copied`)}>
            <Copy size={16} strokeWidth={1.5} />
          </button>
        </Tip>
      </div>
    </>
  );
}

export function CategoryAvatar({ name, src, size = 40 }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="cat-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : initialOf(name)}
    </span>
  );
}

export function SetupNotice() {
  return (
    <div className="empty-state setup-notice">
      <DatabaseZap size={32} strokeWidth={1.25} />
      <h2>Connect the website database</h2>
      <p>
        Copy <code>DATABASE_URL</code> (and <code>POSTGRES_CA_CERT</code>, if it's set) from the server's <code>.env</code> into this app's{" "}
        <code>.env</code>, then restart the server.
      </p>
    </div>
  );
}

export const isSetupError = (err) => err?.code === "no_database";
