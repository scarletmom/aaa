import { useState } from "react";
import { Copy, SquareArrowOutUpRight } from "lucide-react";
import { Button } from "./controls.jsx";
import { useFeedback } from "./overlays.jsx";

// A key's prefix picks how its value shows: button_download, url_telegram, image_cover. Any other key is text.
const TYPED_KEY = /^(button|url|image)(?:_(.*))?$/i;
const DEFAULT_LABEL = { button: "Open", url: "Link", image: "Image" };
const LINK_PROTOCOLS = ["http:", "https:", "mailto:", "tg:"];
const IMAGE_PROTOCOLS = ["http:", "https:", "data:", "blob:"];
const MAX_ENTRIES = 500;

const isObject = (value) => value !== null && typeof value === "object";

function humanize(name) {
  const text = String(name).replace(/[_-]+/g, " ").trim();
  return text && text[0].toUpperCase() + text.slice(1);
}

function parseKey(key) {
  const match = TYPED_KEY.exec(key);
  if (!match) return { kind: "text", label: humanize(key) };
  const kind = match[1].toLowerCase();
  return { kind, label: humanize(match[2] || "") || DEFAULT_LABEL[kind] };
}

// Only strings that start with a scheme or "/" count, so plain text never resolves as a relative link.
function urlOf(value, protocols) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^([a-z][a-z\d+.-]*:|\/)/i.test(text)) return null;
  try {
    const url = new URL(text, window.location.origin);
    return protocols.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const textOf = (value) => (typeof value === "string" ? value : JSON.stringify(value));

function Text({ value }) {
  if (value == null || value === "") return <span className="tool-view-empty">—</span>;
  return <span className="tool-view-text">{textOf(value)}</span>;
}

function OutButton({ label, value }) {
  const { toast } = useFeedback();
  const href = urlOf(value, LINK_PROTOCOLS);
  if (href) {
    return (
      <a className="btn btn-primary btn-md" href={href} target="_blank" rel="noopener noreferrer" title={href}>
        {label}
        <SquareArrowOutUpRight size={14} strokeWidth={1.75} />
      </a>
    );
  }
  const empty = value == null || value === "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(textOf(value));
      toast(`Copied ${label}`);
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };
  return (
    <Button icon={Copy} disabled={empty} title={empty ? "No value" : `Copy: ${textOf(value)}`} onClick={copy}>
      {label}
    </Button>
  );
}

function OutLink({ value }) {
  const href = urlOf(value, LINK_PROTOCOLS);
  if (!href) return <Text value={value} />;
  return (
    <a className="tool-view-link" href={href} target="_blank" rel="noopener noreferrer">
      <span>{value.trim()}</span>
      <SquareArrowOutUpRight size={12} strokeWidth={1.75} />
    </a>
  );
}

function OutImage({ label, value }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const src = urlOf(value, IMAGE_PROTOCOLS);
  if (!src) return <Text value={value} />;
  if (failedSrc === src) {
    return (
      <span className="tool-view-broken">
        Couldn't load this image. <OutLink value={value} />
      </span>
    );
  }
  const image = <img className="tool-view-image" src={src} alt={label} loading="lazy" onError={() => setFailedSrc(src)} />;
  if (!/^https?:/.test(src)) return image;
  return (
    <a className="tool-view-image-link" href={src} target="_blank" rel="noopener noreferrer" title="Open the full image">
      {image}
    </a>
  );
}

function Labelled({ label, children }) {
  return (
    <div className="tool-view-item">
      <div className="tool-view-label">{label}</div>
      {children}
    </div>
  );
}

function Entry({ name, value }) {
  const { kind, label } = parseKey(name);
  const items = Array.isArray(value) ? value : [value];
  if (kind === "image") {
    return (
      <Labelled label={label}>
        <div className="tool-view-images">
          {items.slice(0, MAX_ENTRIES).map((item, index) => (
            <OutImage key={index} label={label} value={item} />
          ))}
        </div>
      </Labelled>
    );
  }
  if (kind === "url") {
    return (
      <Labelled label={label}>
        {items.slice(0, MAX_ENTRIES).map((item, index) => (
          <OutLink key={index} value={item} />
        ))}
      </Labelled>
    );
  }
  if (isObject(value)) {
    return (
      <Labelled label={label}>
        <div className="tool-view-nested">
          <Fields value={value} />
        </div>
      </Labelled>
    );
  }
  return (
    <Labelled label={label}>
      <Text value={value} />
    </Labelled>
  );
}

// Back-to-back button keys share one row, the way a form's actions do.
function groupRows(object) {
  const rows = [];
  for (const [key, value] of Object.entries(object).slice(0, MAX_ENTRIES)) {
    const { kind, label } = parseKey(key);
    if (kind !== "button") {
      rows.push({ key, value });
      continue;
    }
    const buttons = (Array.isArray(value) ? value : [value]).map((item, index, all) => ({
      key: `${key}.${index}`,
      label: all.length > 1 ? `${label} ${index + 1}` : label,
      value: item,
    }));
    const last = rows[rows.length - 1];
    if (last?.buttons) last.buttons.push(...buttons);
    else rows.push({ key, buttons });
  }
  return rows;
}

function Fields({ value }) {
  if (!isObject(value)) return <Text value={value} />;
  if (Array.isArray(value)) {
    if (value.length === 0) return <Text value={null} />;
    return value.slice(0, MAX_ENTRIES).map((item, index) =>
      isObject(item) ? (
        <div key={index} className="tool-view-card">
          <Fields value={item} />
        </div>
      ) : (
        <Text key={index} value={item} />
      ),
    );
  }
  const rows = groupRows(value);
  if (rows.length === 0) return <Text value={null} />;
  return rows.map((row) =>
    row.buttons ? (
      <div key={row.key} className="tool-view-buttons">
        {row.buttons.map((button) => (
          <OutButton key={button.key} label={button.label} value={button.value} />
        ))}
      </div>
    ) : (
      <Entry key={row.key} name={row.key} value={row.value} />
    ),
  );
}

export function OutputView({ value }) {
  return (
    <div className="tool-view">
      <Fields value={value} />
    </div>
  );
}
