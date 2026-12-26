import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { Download, FileUp, X } from "lucide-react";
import { api } from "../lib/api.js";
import { datedName, downloadFile } from "../lib/download.js";
import { slugify } from "../lib/content.js";
import { Button, Segmented } from "./controls.jsx";
import { useDropTarget } from "./imageIntake.js";
import { useFeedback } from "./overlays.jsx";
import { PickList } from "./PickList.jsx";

const counted = (n) => `${n} workflow${n === 1 ? "" : "s"}`;

/** Downloads the saved workflows as one JSON file, named after the workflow when there is just one. */
export async function exportWorkflows(ids) {
  const data = await api("/api/workflows/export", { method: "POST", body: { ids } });
  const base = data.workflows.length === 1 ? slugify(data.workflows[0].name) || "workflow" : "workflows";
  downloadFile(datedName(base, "json"), JSON.stringify(data, null, 2), "application/json");
  return data.workflows.length;
}

function TransferDialog({ open, onOpenChange, title, children, ...content }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()} />
        <Dialog.Content aria-describedby={undefined} {...content} className={`dialog transfer-dialog ${content.className || ""}`}>
          <div className="image-upload-head">
            <Dialog.Title className="dialog-title">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" icon={X} aria-label="Close" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Mounted only while open, so it starts from the workflows the list shows at that moment. */
export function WorkflowExportDialog({ workflows, onClose }) {
  const { toast } = useFeedback();
  const [picked, setPicked] = useState(() => new Set(workflows.map((w) => w.id)));
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      toast(`Exported ${counted(await exportWorkflows([...picked]))}`);
      onClose();
    } catch (err) {
      toast(err.message, "error");
      setBusy(false);
    }
  };

  return (
    <TransferDialog open onOpenChange={onClose} title="Export workflows">
      <PickList label="Workflows" items={workflows.map((w) => ({ value: w.id, label: w.name }))} picked={picked} onChange={setPicked} />
      <p className="dialog-text">
        Values from Variables stay out of the file. Keys or passwords typed straight into a step are in it, so check before you share it.
      </p>
      <div className="dialog-actions">
        <Button variant="primary" icon={Download} loading={busy} disabled={!picked.size} onClick={run}>
          Export {counted(picked.size)}
        </Button>
      </div>
    </TransferDialog>
  );
}

const EXISTING_OPTIONS = [
  { value: "copy", label: "Add copies" },
  { value: "replace", label: "Replace them" },
];

function ImportNotes({ missingVariables, missingWorkflows = [] }) {
  return (
    <>
      {missingVariables.length > 0 && (
        <p className="dialog-text">
          Not in Variables here yet: <span className="mono">{missingVariables.join(", ")}</span>. Steps that use them need them added.
        </p>
      )}
      {missingWorkflows.length > 0 && (
        <p className="dialog-text">
          Pick a workflow again in {missingWorkflows.map(({ workflow, step }) => `“${step}” of ${workflow}`).join(", ")}. The one it ran isn't here.
        </p>
      )}
    </>
  );
}

/** Reads an exported JSON file, shows what is in it, then adds the ticked workflows. Mounted only while open. */
export function WorkflowImportDialog({ onClose, onImported }) {
  const { confirm } = useFeedback();
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [existing, setExisting] = useState("copy");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const read = async (source) => {
    setError("");
    setFile(null);
    setBusy(true);
    try {
      let data;
      try {
        data = JSON.parse((await source.text()).replace(/^\uFEFF/, ""));
      } catch {
        throw new Error(`${source.name} isn't a JSON file.`);
      }
      const preview = await api("/api/workflows/import/preview", { method: "POST", body: { data } });
      setFile({ name: source.name, data, ...preview });
      setPicked(new Set(preview.workflows.filter((w) => !w.problem).map((w) => w.index)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const { dragging, dragProps } = useDropTarget((transfer) => {
    const dropped = transfer.files?.[0];
    if (dropped && !busy && !result) read(dropped);
  });

  const matches = file ? file.workflows.filter((w) => w.existing && picked.has(w.index)) : [];

  const run = async () => {
    const replace = existing === "replace" && matches.length > 0;
    if (replace) {
      const ok = await confirm({
        title: `Replace ${counted(matches.length)}`,
        description: `The steps of ${matches.map((w) => w.existing).join(", ")} are overwritten with the ones in the file. This can't be undone.`,
        confirmLabel: "Replace",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    setError("");
    try {
      setResult(await api("/api/workflows/import", { method: "POST", body: { data: file.data, picked: [...picked], replace } }));
      onImported();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const added = result?.imported.filter((w) => !w.replaced).length;
  const replaced = result?.imported.filter((w) => w.replaced).length;

  return (
    <TransferDialog open onOpenChange={() => !busy && onClose()} title="Import workflows" className={dragging ? "is-dragging" : ""} {...dragProps}>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = "";
          if (chosen) read(chosen);
        }}
      />
      {result ? (
        <>
          <p className="dialog-text" role="status">
            {[added && `Added ${counted(added)}, paused until you turn ${added === 1 ? "it" : "them"} on.`, replaced && `Replaced ${counted(replaced)}.`]
              .filter(Boolean)
              .join(" ")}
          </p>
          <ImportNotes {...result} />
        </>
      ) : file ? (
        <>
          <PickList
            label={file.name}
            items={file.workflows.map((w) => ({
              value: w.index,
              label: w.name,
              note: w.problem || (w.existing ? "Already here" : `${w.steps} steps`),
              disabled: Boolean(w.problem),
            }))}
            picked={picked}
            onChange={setPicked}
          />
          {matches.length > 0 && (
            <div className="transfer-choice">
              <span>{counted(matches.length)} already here</span>
              <Segmented size="md" value={existing} onChange={setExisting} options={EXISTING_OPTIONS} />
            </div>
          )}
          <ImportNotes missingVariables={file.missingVariables} />
        </>
      ) : (
        <p className="dialog-text">Choose or drop a JSON file exported from Studio. You see what is in it before anything is saved.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {result ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant={file ? "secondary" : "primary"} icon={FileUp} loading={busy && !file} disabled={busy} onClick={() => fileInput.current?.click()}>
              {file ? "Choose another" : "Choose file"}
            </Button>
            {file && (
              <Button variant="primary" loading={busy} disabled={!picked.size} onClick={run}>
                Import {counted(picked.size)}
              </Button>
            )}
          </>
        )}
      </div>
    </TransferDialog>
  );
}
