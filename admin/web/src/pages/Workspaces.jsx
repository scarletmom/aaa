import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Dialog } from "radix-ui";
import { ArrowRightLeft, Database, Ellipsis, Eye, EyeOff, Layers, PencilLine, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { DEFAULT_WORKSPACE, switchWorkspace, workspaceId } from "../lib/workspace.js";
import { Button, Checkbox, TextInput } from "../ui/controls.jsx";
import { Field } from "../ui/form.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { HeaderActions, HeaderPlus, usePageHeader } from "../layout/headerBack.jsx";
import { SiteAvatar } from "../layout/StudioShell.jsx";
import { usePhone } from "../lib/useMediaQuery.js";

export const loadWorkspaces = () => api("/api/workspaces");

const databaseLabel = (database) => (database ? `${database.name} on ${database.host}` : "No database");

// Keeps password managers from treating the URL and pepper fields as a login form.
const SECRET_FIELD = { autoComplete: "off", autoCapitalize: "off", autoCorrect: "off", "data-1p-ignore": true, "data-lpignore": "true", "data-form-type": "other" };

function SecretInput({ id, value, onChange, placeholder, autoFocus }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="ws-secret">
      <TextInput id={id} mono autoFocus={autoFocus} className={shown ? undefined : "is-masked"} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} {...SECRET_FIELD} />
      <Button variant="ghost" size="sm" icon={shown ? EyeOff : Eye} aria-label={shown ? "Hide" : "Show"} onClick={() => setShown(!shown)} />
    </div>
  );
}

function WorkspaceDialog({ editing, onClose, onSaved }) {
  const isNew = !editing.id;
  const { toast } = useFeedback();
  const [form, setForm] = useState({
    name: editing.name || "",
    databaseUrl: "",
    siteUrl: editing.siteUrl || "",
    blogsiteUrl: editing.blogsiteUrl || "",
    accountPepper: "",
    clearAccountPepper: false,
  });
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const saved = isNew
        ? await api("/api/workspaces", { method: "POST", body: form })
        : await api(`/api/workspaces/${encodeURIComponent(editing.id)}`, { method: "PUT", body: form });
      onSaved(saved, isNew);
    } catch (err) {
      toast(err.message, "error");
      setSaving(false);
    }
  };

  const keepOpenWhileSaving = (e) => saving && e.preventDefault();
  const canSave = form.name.trim() && (!isNew || form.databaseUrl.trim());

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog ws-dialog" onEscapeKeyDown={keepOpenWhileSaving} onInteractOutside={keepOpenWhileSaving} aria-describedby={undefined}>
          <Dialog.Title className="dialog-title">{isNew ? "New workspace" : `Edit ${editing.name}`}</Dialog.Title>
          <form
            className="var-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!saving && canSave) save();
            }}
          >
            <Field label="Name" htmlFor="ws-name" hint="Shown in the sidebar, the menu and the sign-in page.">
              <TextInput id="ws-name" autoFocus={isNew} maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field
              label="Database URL"
              htmlFor="ws-db"
              hint={
                isNew
                  ? "An empty MySQL database for this project. Studio copies the default workspace's tables into it, with no rows, and adds the built-in workflows. Point this project's videos server at the same database."
                  : `Now ${databaseLabel(editing.database)}. Leave blank to keep it.`
              }
            >
              <SecretInput id="ws-db" value={form.databaseUrl} onChange={(databaseUrl) => set({ databaseUrl })} placeholder="mysql://user:password@host:3306/project_b" />
            </Field>
            <Field label="Videos site" htmlFor="ws-site" hint="For the Copy link buttons on posts. Optional.">
              <TextInput id="ws-site" mono placeholder="https://videos.example.com" value={form.siteUrl} onChange={(e) => set({ siteUrl: e.target.value })} />
            </Field>
            <Field label="Blogsite" htmlFor="ws-blog" hint="For the Visit site buttons on posts. Optional.">
              <TextInput id="ws-blog" mono placeholder="https://blog.example.com" value={form.blogsiteUrl} onChange={(e) => set({ blogsiteUrl: e.target.value })} />
            </Field>
            <Field
              label="Account pepper"
              htmlFor="ws-pepper"
              hint={
                !isNew && editing.hasAccountPepper
                  ? "One is saved. Leave blank to keep it."
                  : "The project's videos server ACCOUNT_PEPPER, so Users can find a member by account number. Optional."
              }
            >
              <SecretInput id="ws-pepper" value={form.accountPepper} onChange={(accountPepper) => set({ accountPepper, clearAccountPepper: false })} />
            </Field>
            {!isNew && editing.hasAccountPepper && (
              <Checkbox checked={form.clearAccountPepper} onChange={(clearAccountPepper) => set({ clearAccountPepper, accountPepper: "" })} label="Remove the saved account pepper" />
            )}
            <div className="dialog-actions">
              <Button variant="ghost" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving} disabled={!canSave}>
                {isNew ? (saving ? "Setting up…" : "Create workspace") : "Save"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function Workspaces() {
  const [params, setParams] = useSearchParams();
  const { confirm, toast } = useFeedback();
  const phone = usePhone();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const current = workspaceId();
  usePageHeader({ title: "Workspaces" });

  const reload = () =>
    loadWorkspaces()
      .then(setData)
      .catch((err) => toast(err.message, "error"));

  useEffect(() => {
    reload();
  }, []);

  const canCreate = Boolean(data && !data.setupProblem);

  // The Create menu and the switcher open the new-workspace form with ?new=1.
  useEffect(() => {
    if (params.get("new") && canCreate) {
      setEditing({});
      setParams({}, { replace: true });
    }
  }, [params, canCreate]);

  const saved = async (workspace, isNew) => {
    setEditing(null);
    reload();
    if (!isNew) return toast(`Saved ${workspace.name}`);
    const open = await confirm({
      title: `${workspace.name} is ready`,
      description: "It starts empty: no posts, categories, shorts, Terabox videos or members, and the built-in workflows still need wiring up. Its variables are separate too.",
      confirmLabel: "Open it",
    });
    if (open) switchWorkspace(workspace.id);
  };

  const remove = async (workspace) => {
    const ok = await confirm({
      title: `Remove ${workspace.name}?`,
      description: "It leaves this list only. Its database and saved files are kept, so adding it again with the same database URL brings everything back.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/workspaces/${encodeURIComponent(workspace.id)}`, { method: "DELETE" });
      if (workspace.id === current) return switchWorkspace(DEFAULT_WORKSPACE);
      toast(`Removed ${workspace.name}`);
      reload();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1 className="page-title">Workspaces</h1>
          <p className="home-sub">Each workspace is a separate project with its own database: content, shorts, Terabox videos, categories, members, workflows and variables.</p>
        </div>
        {phone ? (
          <HeaderActions>
            <HeaderPlus label="New workspace" onClick={() => setEditing({})} disabled={!canCreate} />
          </HeaderActions>
        ) : (
          <Button variant="primary" icon={Plus} onClick={() => setEditing({})} disabled={!canCreate}>
            New workspace
          </Button>
        )}
      </div>

      {data?.setupProblem && (
        <div className="var-setup">
          <ShieldAlert size={20} strokeWidth={1.5} />
          <div>
            <strong>Workspaces aren't available yet</strong>
            <p>{data.setupProblem} Then restart the server.</p>
          </div>
        </div>
      )}

      {data === null ? (
        <div className="wf-list var-list">
          {[0, 1].map((i) => (
            <div key={i} className="wf-row wf-skeleton" />
          ))}
        </div>
      ) : (
        <div className="var-list ws-list">
          {data.workspaces.map((workspace) => {
            const isCurrent = workspace.id === current;
            return (
              <div key={workspace.id} className="ws-row">
                <SiteAvatar name={workspace.name} size="md" />
                <span className="ws-text">
                  <span className="ws-name">
                    {workspace.name}
                    {isCurrent && <span className="var-badge">Current</span>}
                    {workspace.isDefault && <span className="ws-tag">Default · from .env</span>}
                  </span>
                  <span className="ws-meta">
                    <Database size={13} strokeWidth={1.5} />
                    {databaseLabel(workspace.database)}
                    {workspace.siteUrl && <span className="ws-site">{workspace.siteUrl.replace(/^https?:\/\//, "")}</span>}
                  </span>
                  {workspace.error && <span className="var-unreadable">{workspace.error}</span>}
                </span>
                {isCurrent ? (
                  <span />
                ) : (
                  <Button size="sm" icon={ArrowRightLeft} onClick={() => switchWorkspace(workspace.id)} disabled={Boolean(workspace.error)}>
                    Open
                  </Button>
                )}
                {!workspace.isDefault ? (
                  <Menu
                    trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label={`Actions for ${workspace.name}`} />}
                    items={[
                      { label: "Edit", icon: PencilLine, onSelect: () => setEditing(workspace) },
                      "separator",
                      { label: "Remove from list", icon: Trash2, danger: true, onSelect: () => remove(workspace) },
                    ]}
                  />
                ) : (
                  <span />
                )}
              </div>
            );
          })}
          {data.workspaces.length === 1 && canCreate && (
            <div className="ws-empty">
              <Layers size={18} strokeWidth={1.5} />
              Make a workspace to run another project from this dashboard. Create an empty MySQL database for it first, then paste its URL.
            </div>
          )}
        </div>
      )}

      {editing && <WorkspaceDialog editing={editing} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
  );
}
