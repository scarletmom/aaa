import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { Button, Checkbox } from "./controls.jsx";
import { useFeedback } from "./overlays.jsx";

/** `ids` are the rows the filters show; only those count as chosen, so a search never deletes hidden rows. */
export function useSelection(ids) {
  const [selected, setSelected] = useState(() => new Set());
  const has = (id) => selected.has(id);
  const setMany = (list, on) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of list) on ? next.add(id) : next.delete(id);
      return next;
    });
  return {
    has,
    chosen: ids.filter(has),
    toggle: (id, on) => setMany([id], on),
    setMany,
    clear: () => setSelected(new Set()),
  };
}

// Rows open on click, so the checkbox keeps its clicks to itself.
export function RowSelect({ selection, id, label }) {
  return (
    <span className="row-select" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Checkbox checked={selection.has(id)} onChange={(on) => selection.toggle(id, on)} aria-label={label} />
    </span>
  );
}

export function HeadSelect({ selection, ids, label = "Select all" }) {
  const all = ids.length > 0 && ids.every(selection.has);
  const some = !all && ids.some(selection.has);
  return (
    <span className="row-select" onClick={(e) => e.stopPropagation()}>
      <Checkbox checked={all ? true : some ? "indeterminate" : false} onChange={() => selection.setMany(ids, !all)} aria-label={label} />
    </span>
  );
}

/**
 * `noun` is [singular, plural]. `matching` offers to widen a page's selection to every row the filters match.
 * `onDeleted` gets a Set of the ids that were sent, to drop from the list. `onExport` opens the table's export dialog.
 */
export function BulkBar({ selection, noun, endpoint, description, onDeleted, onExport, matching }) {
  const { confirm, toast } = useFeedback();
  const [deleting, setDeleting] = useState(false);
  const count = selection.chosen.length;
  if (!count) return null;
  const counted = (n) => `${n.toLocaleString()} ${n === 1 ? noun[0] : noun[1]}`;

  const remove = async () => {
    const ids = selection.chosen;
    const ok = await confirm({ title: `Delete ${counted(ids.length)}`, description, confirmLabel: `Delete ${counted(ids.length)}`, danger: true });
    if (!ok) return;
    setDeleting(true);
    try {
      const { deleted } = await api(endpoint, { method: "POST", body: { ids } });
      onDeleted(new Set(ids));
      selection.clear();
      toast(`Deleted ${counted(deleted)}`);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="bulk-bar" role="region" aria-label="Selected rows">
      <span className="bulk-count">{count.toLocaleString()} selected</span>
      {matching && matching.count > count && (
        <Button variant="ghost" size="sm" onClick={matching.select}>
          Select all {matching.count.toLocaleString()}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={selection.clear}>
        Clear
      </Button>
      <div className="spacer" />
      <Button size="sm" icon={Download} onClick={onExport}>
        Export
      </Button>
      <Button variant="danger" size="sm" icon={Trash2} loading={deleting} onClick={remove}>
        Delete {counted(count)}
      </Button>
    </div>
  );
}
