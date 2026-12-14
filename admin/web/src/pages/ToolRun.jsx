import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Check, Copy, Play, SquareArrowOutUpRight, TriangleAlert, X } from "lucide-react";
import { api } from "../lib/api.js";
import { workflowPath } from "../lib/workflow.js";
import { Button, Segmented, TextInput } from "../ui/controls.jsx";
import { Field } from "../ui/form.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { DetailsBack } from "../layout/headerBack.jsx";
import { DataView } from "../editor/DataView.jsx";
import { OutputView } from "../ui/OutputView.jsx";

const seconds = (ms) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function Steps({ steps }) {
  return (
    <ol className="tool-steps">
      {steps.map((step, index) => (
        <li key={index} className={`tool-step is-${step.status}`}>
          {step.status === "error" ? <X size={12} strokeWidth={2.5} /> : <Check size={12} strokeWidth={2.5} />}
          {step.name}
        </li>
      ))}
    </ol>
  );
}

function Output({ run, running }) {
  const { toast } = useFeedback();
  const [mode, setMode] = useState("view");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(run.result, null, 2));
      toast("Copied the output");
    } catch {
      toast("Couldn't copy to the clipboard", "error");
    }
  };

  return (
    <section className="tool-card tool-output" aria-live="polite">
      <div className="tool-card-head">
        <h2>Output</h2>
        {run?.result && (
          <div className="tool-output-actions">
            <Segmented value={mode} onChange={setMode} options={[{ value: "view", label: "View" }, { value: "tree", label: "Tree" }, { value: "json", label: "JSON" }]} />
            <Button variant="ghost" size="sm" icon={Copy} aria-label="Copy output as JSON" onClick={copy} />
          </div>
        )}
      </div>
      {running ? (
        <p className="tool-placeholder">Running…</p>
      ) : !run ? (
        <div className="tool-placeholder">
          <p>Fill in the input and press Run. What the workflow returns shows here.</p>
          <p>
            Start a returned key with <code>button_</code>, <code>url_</code> or <code>image_</code> to show it as a button, a link or an image: <code>button_download</code>, <code>url_telegram</code>,{" "}
            <code>image_cover</code>. Other keys show as text.
          </p>
        </div>
      ) : (
        <>
          <p className={`tool-status is-${run.status}`}>
            {run.status === "success" ? "Finished" : run.error?.node ? `Failed at ${run.error.node}` : "Failed"} in {seconds(run.durationMs)}
          </p>
          {run.steps.length > 0 && <Steps steps={run.steps} />}
          {run.error ? (
            <div className="tool-error">
              <TriangleAlert size={16} strokeWidth={1.75} />
              <span>{run.error.message}</span>
            </div>
          ) : (
            <div className={mode === "view" ? "tool-data is-view" : "tool-data"}>
              {mode === "view" ? <OutputView value={run.result} /> : <DataView value={run.result} basePath="$json" mode={mode} />}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function ToolRun() {
  const { id } = useParams();
  const { toast } = useFeedback();
  const [tool, setTool] = useState(null);
  const [missing, setMissing] = useState("");
  const [values, setValues] = useState({});
  const [run, setRun] = useState(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setTool(null);
    setRun(null);
    api(`/api/tools/${encodeURIComponent(id)}`)
      .then((loaded) => {
        setTool(loaded);
        setValues(Object.fromEntries(loaded.fields.map((field) => [field.key, field.default])));
      })
      .catch((err) => setMissing(err.message));
  }, [id]);

  const submit = async (e) => {
    e.preventDefault();
    if (running) return;
    setRunning(true);
    try {
      setRun(await api(`/api/tools/${encodeURIComponent(id)}/run`, { method: "POST", body: { input: values } }));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setRunning(false);
    }
  };

  const title = tool?.name || "Tool";

  return (
    <div className="home tool-page">
      <DetailsBack to="/tools" label="Tools" title={title} />
      {missing ? (
        <p className="tool-none">{missing}</p>
      ) : (
        <>
          <div className="home-head">
            <div>
              <h1 className="page-title">{title}</h1>
              {tool && (
                <p className="home-sub">
                  Runs all {tool.steps} {tool.steps === 1 ? "step" : "steps"} of the workflow. Each run is kept in its History.
                </p>
              )}
            </div>
            {tool && (
              <Link to={workflowPath(tool.id)} className="tool-open">
                <SquareArrowOutUpRight size={14} strokeWidth={1.75} />
                Open workflow
              </Link>
            )}
          </div>

          <div className="tool-layout">
            <form className="tool-card tool-form" onSubmit={submit}>
              <div className="tool-card-head">
                <h2>Input</h2>
              </div>
              {tool === null ? (
                <p className="tool-placeholder">Loading…</p>
              ) : tool.fields.length === 0 ? (
                <p className="tool-placeholder">This workflow's Input step has no fields, so it runs as it is.</p>
              ) : (
                tool.fields.map((field) => (
                  <Field key={field.key} label={field.required ? `${field.key} *` : field.key} htmlFor={`tool-${field.key}`} hint={field.default ? `Default: ${field.default}` : undefined}>
                    <TextInput
                      id={`tool-${field.key}`}
                      mono
                      required={field.required && !field.default}
                      value={values[field.key] ?? ""}
                      onChange={(e) => setValues((current) => ({ ...current, [field.key]: e.target.value }))}
                    />
                  </Field>
                ))
              )}
              <Button type="submit" variant="primary" icon={Play} loading={running} disabled={!tool}>
                Run
              </Button>
            </form>

            <Output run={run} running={running} />
          </div>
        </>
      )}
    </div>
  );
}
