import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { Copy, RefreshCw, X } from "lucide-react";
import { api } from "../lib/api.js";
import { relativeTime } from "../lib/workflow.js";
import { Button, Switch } from "../ui/controls.jsx";
import { useFeedback } from "../ui/overlays.jsx";

const shellQuote = (text) => `'${text.replaceAll("'", `'\\''`)}'`;

// Files need a multipart form; everything else is sent as JSON.
function curlExample(url, fields) {
  const lines = [`curl -X POST ${shellQuote(url)}`, `-H "Authorization: Bearer $API_KEY"`];
  const named = fields.map((field) => ({ ...field, key: String(field.key || "").trim() })).filter((field) => field.key);
  const isFile = (field) => field.kind === "image" || field.kind === "file";
  const sample = (field) => (typeof field.value === "string" && field.value) || "…";
  if (named.some(isFile)) {
    for (const field of named) lines.push(isFile(field) ? `-F ${shellQuote(`${field.key}=@/path/to/file`)}` : `--form-string ${shellQuote(`${field.key}=${sample(field)}`)}`);
  } else {
    const body = Object.fromEntries(named.map((field) => [field.key, sample(field)]));
    lines.push(`-H "Content-Type: application/json"`, `-d ${shellQuote(JSON.stringify(body))}`);
  }
  return lines.join(" \\\n  ");
}

function CopyRow({ label, value, onCopy }) {
  return (
    <div className="api-section">
      <div className="api-section-head">
        <span className="field-label">{label}</span>
        <Button size="sm" variant="ghost" icon={Copy} onClick={() => onCopy(value, label)}>
          Copy
        </Button>
      </div>
      <pre className="api-code mono">{value}</pre>
    </div>
  );
}

function ApiAccess({ workflowId, name, fields, dirty }) {
  const { confirm, toast } = useFeedback();
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const request = async (method) => {
    setBusy(true);
    setError("");
    try {
      setAccess(await api(`/api/workflows/${workflowId}/api-key`, { method }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    request("GET");
  }, [workflowId]);

  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied`);
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };

  const toggle = async (on) => {
    if (on) return request("POST");
    const ok = await confirm({
      title: "Stop exposing this workflow?",
      description: `Its API key is deleted, so projects calling ${name} get an error. Turning it on again makes a new key.`,
      confirmLabel: "Stop exposing",
      danger: true,
    });
    if (ok) await request("DELETE");
  };

  const replace = async () => {
    const ok = await confirm({
      title: "Replace the API key?",
      description: "The current key stops working right away. Every project that uses it needs the new one.",
      confirmLabel: "Replace key",
      danger: true,
    });
    if (ok) await request("POST");
  };

  const apiKey = access?.apiKey;
  const url = access ? `${window.location.origin}${access.path}` : "";

  return (
    <>
      <div className="api-toggle">
        <Switch checked={Boolean(apiKey)} disabled={!access || busy} onChange={toggle} label="Expose as API" />
        <p className="form-hint">Other projects can run this workflow over HTTP with its own key, even while it isn't Active.</p>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {apiKey && (
        <>
          {apiKey.key ? (
            <div className="api-issued" role="status">
              <div className="api-section-head">
                <span className="field-label">API key</span>
                <Button size="sm" icon={Copy} onClick={() => copy(apiKey.key, "API key")}>
                  Copy
                </Button>
              </div>
              <span className="api-key-value mono">{apiKey.key}</span>
              <p className="form-hint">Copy it now: it won't be shown again. If you lose it, replace it with a new one.</p>
            </div>
          ) : (
            <div className="api-section">
              <div className="api-section-head">
                <span className="field-label">API key</span>
                <Button size="sm" variant="ghost" icon={RefreshCw} loading={busy} onClick={replace}>
                  Replace key
                </Button>
              </div>
              <span className="mono">{apiKey.hint}</span> <span className="form-hint">made {relativeTime(apiKey.createdAt)}</span>
            </div>
          )}
          <CopyRow label="Endpoint" value={url} onCopy={copy} />
          <CopyRow label="Example" value={curlExample(url, fields)} onCopy={copy} />
          <p className="form-hint">
            Call it from a server, not from a web page, where visitors could read the key.
            {dirty && " It runs the last saved version, so save your changes first."}
          </p>
        </>
      )}
    </>
  );
}

export function ApiDialog({ open, onClose, ...access }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        {/* A stray click outside would lose a key that is shown only once. */}
        <Dialog.Content className="dialog api-dialog" onInteractOutside={(e) => e.preventDefault()} aria-describedby={undefined}>
          <div className="category-dialog-head">
            <Dialog.Title className="dialog-title">API access</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" icon={X} aria-label="Close" />
            </Dialog.Close>
          </div>
          <ApiAccess {...access} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
