import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { CircleHelp, FileUp, X } from "lucide-react";
import { api } from "../lib/api.js";
import { Button } from "./controls.jsx";
import { TextArea } from "./form.jsx";
import { useDropTarget } from "./imageIntake.js";

const SHOWN_SKIPS = 100;
const UPLOAD_POLL_MS = 2000;

/**
 * Imports rows from pasted or dropped CSV through `config.endpoint`, then follows the background thumbnail
 * uploads at `config.uploadsEndpoint`. `config` also gives the dialog's title, intro and row noun.
 */
export default function CsvImportDialog({ open, onOpenChange, onImported, config }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()} />
        {open && <ImportContent config={config} onClose={() => onOpenChange(false)} onImported={onImported} />}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportContent({ config, onClose, onImported }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const fileInput = useRef(null);

  const readFile = async (file) => {
    setError("");
    try {
      setCsv(await file.text());
      setFileName(file.name);
    } catch {
      setError(`Couldn't read ${file.name}.`);
    }
  };

  const { dragging, dragProps } = useDropTarget((transfer) => {
    const file = transfer.files?.[0];
    if (file && !busy && !result) readFile(file);
  });

  const runImport = async () => {
    setBusy(true);
    setError("");
    try {
      const outcome = await api(config.endpoint, { method: "POST", body: { csv } });
      setResult(outcome);
      if (outcome.added) onImported(outcome);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const startOver = () => {
    setCsv("");
    setFileName("");
    setResult(null);
  };

  const keepOpenWhileImporting = (e) => busy && e.preventDefault();

  return (
    <Dialog.Content
      className={`dialog csv-import${dragging ? " is-dragging" : ""}`}
      onEscapeKeyDown={keepOpenWhileImporting}
      onInteractOutside={keepOpenWhileImporting}
      aria-describedby={undefined}
      {...dragProps}
    >
      <div className="image-upload-head">
        <div className="csv-import-title">
          <Dialog.Title className="dialog-title">{config.title}</Dialog.Title>
          {!result && (
            <button
              type="button"
              className="csv-import-help"
              aria-label="How the import works"
              aria-expanded={helpOpen}
              aria-controls="csv-import-intro"
              onClick={() => setHelpOpen((open) => !open)}
            >
              <CircleHelp size={18} strokeWidth={1.75} />
            </button>
          )}
        </div>
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm" icon={X} aria-label="Close" disabled={busy} />
        </Dialog.Close>
      </div>

      {result ? (
        <ImportResult result={result} config={config} />
      ) : (
        <>
          {helpOpen && (
            <p id="csv-import-intro" className="dialog-text csv-import-intro">
              {config.intro}
            </p>
          )}
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) readFile(file);
            }}
          />
          <TextArea
            className="mono csv-import-csv"
            value={csv}
            rows={10}
            spellCheck={false}
            placeholder="Add CSV here"
            aria-label="CSV"
            onChange={(e) => {
              setCsv(e.target.value);
              setFileName("");
            }}
          />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}

      <div className="dialog-actions csv-import-actions">
        {result ? (
          <>
            <Button onClick={startOver}>Import more</Button>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button icon={FileUp} onClick={() => fileInput.current?.click()} disabled={busy}>
              {fileName ? <span className="csv-import-file">{fileName}</span> : "Choose file"}
            </Button>
            <div className="spacer" />
            <Button variant="primary" loading={busy} disabled={!csv.trim()} onClick={runImport}>
              Import
            </Button>
          </>
        )}
      </div>
    </Dialog.Content>
  );
}

const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function useThumbnailUploads(endpoint, active) {
  const [uploads, setUploads] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    let stopped = false;
    let timer;
    const poll = async () => {
      try {
        const next = await api(endpoint);
        if (stopped) return;
        setUploads(next);
        if (!next.pending) return;
      } catch {
        if (stopped) return;
      }
      timer = setTimeout(poll, UPLOAD_POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [endpoint, active]);
  return uploads;
}

function ThumbnailUploads({ uploads }) {
  if (!uploads) return <p className="dialog-text muted">Uploading thumbnails…</p>;
  const { queued, uploaded, failed, pending, lastError, stopped } = uploads;
  return (
    <>
      <p className="dialog-text" role="status">
        {pending
          ? `Uploading thumbnails: ${uploaded.toLocaleString("en-US")} of ${queued.toLocaleString("en-US")} done. You can close this; it carries on.`
          : `Uploaded ${plural(uploaded, "thumbnail")}.`}
        {failed ? ` ${plural(failed, "thumbnail")} kept the original link.` : ""}
      </p>
      {lastError && (
        <p className={stopped ? "form-error" : "dialog-text muted"}>
          {stopped ? "Stopped after too many failed uploads: " : "Last error: "}
          {lastError}
        </p>
      )}
    </>
  );
}

function ImportResult({ result, config }) {
  const { added, skipped, raced, thumbnails } = result;
  const uploads = useThumbnailUploads(config.uploadsEndpoint, thumbnails > 0);
  return (
    <div className="csv-import-result">
      <p className="dialog-text">
        Added {plural(added, config.noun)}
        {skipped.length ? `, skipped ${plural(skipped.length, "row")}` : ""}.
        {raced ? ` ${plural(raced, "row")} matched a ${config.noun} saved during the import and ${raced === 1 ? "was" : "were"} left out.` : ""}
      </p>
      {thumbnails > 0 && <ThumbnailUploads uploads={uploads} />}
      {skipped.length > 0 && (
        <ul className="csv-import-skips">
          {skipped.slice(0, SHOWN_SKIPS).map(({ row, reason }) => (
            <li key={row}>
              <span className="mono muted">Row {row}</span> {reason}
            </li>
          ))}
          {skipped.length > SHOWN_SKIPS && <li className="muted">…and {plural(skipped.length - SHOWN_SKIPS, "more row")}</li>}
        </ul>
      )}
    </div>
  );
}
