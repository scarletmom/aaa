import { Save, Undo2 } from "lucide-react";
import { Button } from "./controls.jsx";

export function Field({ label, htmlFor, hint, error, actions, children }) {
  return (
    <div className={`form-field${error ? " has-error" : ""}`}>
      <div className="form-field-head">
        <label className="form-label" htmlFor={htmlFor}>
          {label}
        </label>
        {actions && <span className="form-field-actions">{actions}</span>}
      </div>
      {children}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="form-hint">{hint}</p>
      )}
    </div>
  );
}

export function TextArea({ className = "", ...rest }) {
  return <textarea className={`field-box text-area ${className}`} {...rest} />;
}

// The edit pages' Undo and Save, docked at the bottom of the page like the Reel to post steps.
export function SaveBar({ dirty, saving, canSave, saveLabel = "Save", onUndo, onSave }) {
  return (
    <div className="save-bar">
      {dirty && <span className="unsaved">Unsaved changes</span>}
      <div className="spacer" />
      <Button variant="ghost" icon={Undo2} onClick={onUndo} disabled={!dirty || saving}>
        Undo
      </Button>
      <Button variant="primary" icon={Save} onClick={onSave} loading={saving} disabled={!canSave}>
        {saveLabel}
      </Button>
    </div>
  );
}
