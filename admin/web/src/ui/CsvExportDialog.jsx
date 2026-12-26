import { useState } from "react";
import { Dialog } from "radix-ui";
import { Download, X } from "lucide-react";
import { downloadCsv } from "../lib/download.js";
import { Button, Segmented } from "./controls.jsx";
import { useFeedback } from "./overlays.jsx";
import { PickList } from "./PickList.jsx";

const storageKey = (file) => `studio:export-columns:${file}`;

function savedColumns({ file, columns }) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(file)));
    const known = columns.filter((column) => saved?.includes(column.key)).map((column) => column.key);
    if (known.length) return new Set(known);
  } catch {}
  return new Set(columns.filter((column) => !column.extra).map((column) => column.key));
}

/**
 * Downloads rows as CSV with the ticked columns, which are remembered per table. `config` gives the file name, the
 * [singular, plural] noun, the columns, and optionally `complete(rows, keys)` to fetch values the list doesn't hold.
 * `rows` are { selected, shown, all }; choices that would export the same rows are left out.
 */
export default function CsvExportDialog({ open, onOpenChange, config, rows }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        {open && <ExportContent config={config} rows={rows} onClose={() => onOpenChange(false)} />}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ExportContent({ config, rows, onClose }) {
  const { toast } = useFeedback();
  const { selected = [], shown, all } = rows;
  const scopes = [
    selected.length > 0 && { value: "selected", label: `Selected (${selected.length.toLocaleString("en-US")})`, rows: selected },
    shown.length > 0 && shown.length < all.length && { value: "shown", label: `Matching filters (${shown.length.toLocaleString("en-US")})`, rows: shown },
    { value: "all", label: `All (${all.length.toLocaleString("en-US")})`, rows: all },
  ].filter(Boolean);
  const [scope, setScope] = useState(scopes[0].value);
  const [picked, setPicked] = useState(() => savedColumns(config));
  const [busy, setBusy] = useState(false);

  const chosen = scopes.find((option) => option.value === scope) || scopes[0];
  const counted = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? config.noun[0] : config.noun[1]}`;

  const run = async () => {
    const columns = config.columns.filter((column) => picked.has(column.key));
    const keys = columns.map((column) => column.key);
    setBusy(true);
    let complete;
    try {
      complete = config.complete ? await config.complete(chosen.rows, keys) : chosen.rows;
      downloadCsv(config.file, keys, complete.map((row) => columns.map((column) => column.value(row))));
    } catch (err) {
      toast(err.message, "error");
      setBusy(false);
      return;
    }
    try {
      localStorage.setItem(storageKey(config.file), JSON.stringify(keys));
    } catch {}
    toast(`Exported ${counted(complete.length)}`);
    onClose();
  };

  return (
    <Dialog.Content className="dialog transfer-dialog" aria-describedby={undefined}>
      <div className="image-upload-head">
        <Dialog.Title className="dialog-title">Export {config.noun[1]}</Dialog.Title>
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm" icon={X} aria-label="Close" />
        </Dialog.Close>
      </div>
      {scopes.length > 1 && <Segmented size="md" value={chosen.value} onChange={setScope} options={scopes.map(({ value, label }) => ({ value, label }))} />}
      <PickList
        label="Columns"
        columns={2}
        items={config.columns.map((column) => ({ value: column.key, label: column.label }))}
        picked={picked}
        onChange={setPicked}
      />
      <div className="dialog-actions">
        <Button variant="primary" icon={Download} loading={busy} disabled={!picked.size || !chosen.rows.length} onClick={run}>
          Export {counted(chosen.rows.length)}
        </Button>
      </div>
    </Dialog.Content>
  );
}
