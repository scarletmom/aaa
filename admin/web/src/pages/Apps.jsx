import { useCallback, useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { Copy, Ellipsis, KeyRound, PencilLine, Plus, Server, ShieldAlert, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { relativeTime } from "../lib/workflow.js";
import { usePhone } from "../lib/useMediaQuery.js";
import { Button, Select, TextInput } from "../ui/controls.jsx";
import { Field } from "../ui/form.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { DetailsBack, HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { SiteAvatar } from "../layout/StudioShell.jsx";

const REFRESH_MS = 4000;
// A server reports every 15 seconds.
const SILENT_AFTER_MS = 60 * 1000;

const optionsOf = (workspaces) => workspaces.map(({ id, name }) => ({ value: id, label: name }));

/** `{ tone, text }`: how the app's server is doing on its workspace. */
function statusOf({ report, workspaceId }) {
  if (!report) return { tone: "idle", text: "Not connected yet" };
  if (Date.now() - new Date(report.seenAt).getTime() > SILENT_AFTER_MS) return { tone: "idle", text: `Last heard from ${relativeTime(report.seenAt)}` };
  if (report.running === workspaceId) return { tone: "ok", text: "Running" };
  if (report.problem) return { tone: "bad", text: `Couldn't start: ${report.problem}` };
  return { tone: "busy", text: "Starting on this workspace…" };
}

function AppDialog({ editing, workspaces, onClose, onSaved }) {
  const isNew = !editing.id;
  const { toast } = useFeedback();
  const [name, setName] = useState(editing.name || "");
  const [workspaceId, setWorkspaceId] = useState(editing.workspaceId || workspaces[0].id);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      onSaved(
        isNew
          ? await api("/api/apps", { method: "POST", body: { name, workspaceId } })
          : await api(`/api/apps/${encodeURIComponent(editing.id)}`, { method: "PUT", body: { name } })
      );
    } catch (err) {
      toast(err.message, "error");
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog ws-dialog" aria-describedby={undefined}>
          <Dialog.Title className="dialog-title">{isNew ? "New app" : `Rename ${editing.name}`}</Dialog.Title>
          <form
            className="var-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!saving && name.trim()) save();
            }}
          >
            <Field label="Name" htmlFor="app-name" hint="For example Test or Production.">
              <TextInput id="app-name" autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            {isNew && (
              <Field label="Workspace" htmlFor="app-workspace" hint="You can pick another one any time.">
                <Select id="app-workspace" value={workspaceId} onChange={setWorkspaceId} options={optionsOf(workspaces)} />
              </Field>
            )}
            <div className="dialog-actions">
              <Button variant="ghost" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving} disabled={!name.trim()}>
                {isNew ? "Create app" : "Save"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The two settings that connect a server. The key is only ever shown here. */
function KeyDialog({ app, onClose }) {
  const { toast } = useFeedback();
  const lines = `STUDIO_URL=${window.location.origin}\nAPP_KEY=${app.key}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines);
      toast("Settings copied");
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        {/* A stray click outside would lose a key that is shown only once. */}
        <Dialog.Content className="dialog api-dialog" onInteractOutside={(event) => event.preventDefault()} aria-describedby={undefined}>
          <Dialog.Title className="dialog-title">Connect {app.name}</Dialog.Title>
          <div className="api-issued">
            <div className="api-section-head">
              <span className="field-label">Settings for its server</span>
              <Button size="sm" icon={Copy} onClick={copy}>
                Copy
              </Button>
            </div>
            <pre className="api-code mono">{lines}</pre>
            <p className="form-hint">Copy them now: the key won't be shown again.</p>
          </div>
          <p className="form-hint">
            Put both in that server's .env, or in its environment settings on the host, and restart it once. From then on it follows the workspace picked here. The
            key opens the workspace's database, so keep it private.
          </p>
          <div className="dialog-actions">
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AppRow({ app, workspaces, saving, onPick, menu }) {
  const status = statusOf(app);
  return (
    <div className="ws-row app-row">
      <SiteAvatar name={app.name} size="md" />
      <span className="ws-text">
        <span className="ws-name">{app.name}</span>
        <span className="ws-meta app-status" data-tone={status.tone} role="status">
          {status.text}
        </span>
      </span>
      <Select className="app-workspace" aria-label={`Workspace of ${app.name}`} value={app.workspaceId} onChange={onPick} options={optionsOf(workspaces)} disabled={saving} />
      <Menu trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label={`Actions for ${app.name}`} />} items={menu} />
    </div>
  );
}

/** Settings → Apps: which workspace each site's server runs on. */
export default function Apps() {
  const { confirm, toast } = useFeedback();
  const phone = usePhone();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [issued, setIssued] = useState(null);
  const [saving, setSaving] = useState("");

  const load = useCallback(() => api("/api/apps").then(setData), []);

  useEffect(() => {
    load().catch((err) => toast(err.message, "error"));
    const timer = setInterval(() => !document.hidden && load().catch(() => {}), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, toast]);

  const canCreate = Boolean(data && !data.setupProblem);

  const run = async (app, work) => {
    setSaving(app.id);
    try {
      await work();
      await load();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving("");
    }
  };

  const pick = async (app, workspaceId) => {
    const target = data.workspaces.find((workspace) => workspace.id === workspaceId);
    if (!target || workspaceId === app.workspaceId) return;
    const ok = await confirm({
      title: `Move ${app.name} to ${target.name}?`,
      description: `The site then shows ${target.name}'s videos, members, Pro and history, and everyone has to sign in again. It is offline for a few seconds. Nothing is copied or deleted, so you can move it back.`,
      confirmLabel: `Use ${target.name}`,
      danger: true,
    });
    if (ok) await run(app, () => api(`/api/apps/${encodeURIComponent(app.id)}`, { method: "PUT", body: { workspaceId } }));
  };

  const replaceKey = async (app) => {
    const ok = await confirm({
      title: `Make a new key for ${app.name}?`,
      description: "The current key stops working right away. The server keeps running where it is, but searches stop until it has the new key.",
      confirmLabel: "Make a new key",
      danger: true,
    });
    if (ok) await run(app, async () => setIssued(await api(`/api/apps/${encodeURIComponent(app.id)}/key`, { method: "POST" })));
  };

  const remove = async (app) => {
    const ok = await confirm({
      title: `Remove ${app.name}?`,
      description: "Its key stops working, so its server can't start again until it has another key or its own DATABASE_URL. No workspace is touched.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) await run(app, () => api(`/api/apps/${encodeURIComponent(app.id)}`, { method: "DELETE" }));
  };

  const saved = (app) => {
    setEditing(null);
    if (app.key) setIssued(app);
    load().catch(() => {});
  };

  return (
    <div className="home">
      <DetailsBack to="/settings" label="Settings" title="Apps" />
      <div className="home-head">
        <div>
          <h1 className="page-title">Apps</h1>
          <p className="home-sub">Each app is one site's server, such as test or production. Pick the workspace it uses.</p>
        </div>
        {phone ? (
          <HeaderActions>
            <HeaderPlus label="New app" onClick={() => setEditing({})} disabled={!canCreate} />
          </HeaderActions>
        ) : (
          <Button variant="primary" icon={Plus} onClick={() => setEditing({})} disabled={!canCreate}>
            New app
          </Button>
        )}
      </div>

      {data?.setupProblem && (
        <div className="var-setup">
          <ShieldAlert size={20} strokeWidth={1.5} />
          <div>
            <strong>Apps aren't available yet</strong>
            <p>{data.setupProblem} Then restart the admin.</p>
          </div>
        </div>
      )}

      {data === null ? (
        <div className="wf-list var-list">
          <div className="wf-row wf-skeleton" />
        </div>
      ) : (
        canCreate && (
          <div className="var-list ws-list">
            {data.apps.map((app) => (
              <AppRow
                key={app.id}
                app={app}
                workspaces={data.workspaces}
                saving={saving === app.id}
                onPick={(workspaceId) => pick(app, workspaceId)}
                menu={[
                  { label: "Rename", icon: PencilLine, onSelect: () => setEditing(app) },
                  { label: "New key", icon: KeyRound, onSelect: () => replaceKey(app) },
                  "separator",
                  { label: "Remove", icon: Trash2, danger: true, onSelect: () => remove(app) },
                ]}
              />
            ))}
            {data.apps.length === 0 && (
              <div className="ws-empty">
                <Server size={18} strokeWidth={1.5} />
                No apps yet. Add one for each site, then put its key in that site's server.
              </div>
            )}
          </div>
        )
      )}

      {editing && <AppDialog editing={editing} workspaces={data.workspaces} onClose={() => setEditing(null)} onSaved={saved} />}
      {issued && <KeyDialog app={issued} onClose={() => setIssued(null)} />}
    </div>
  );
}
