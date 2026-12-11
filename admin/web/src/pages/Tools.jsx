import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ChevronRight, Wrench } from "lucide-react";
import { api } from "../lib/api.js";
import { Button } from "../ui/controls.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { usePageHeader } from "../layout/headerBack.jsx";

const fieldSummary = (fields) => (fields.length ? fields.map((field) => field.key).join(", ") : "No input fields");

export default function Tools() {
  const [params] = useSearchParams();
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const [tools, setTools] = useState(null);
  usePageHeader({ title: "Tools" });

  useEffect(() => {
    api("/api/tools")
      .then(setTools)
      .catch((err) => {
        setTools([]);
        toast(err.message, "error");
      });
  }, []);

  const query = (params.get("q") || "").trim().toLowerCase();
  const shown = (tools || []).filter((tool) => !query || tool.name.toLowerCase().includes(query) || fieldSummary(tool.fields).toLowerCase().includes(query));

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1 className="page-title">Tools</h1>
          <p className="home-sub">Pipeline workflows you can run from here: fill in their input and see what comes out.</p>
        </div>
      </div>

      {tools === null ? (
        <div className="wf-list tool-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="tool-row wf-skeleton" />
          ))}
        </div>
      ) : tools.length === 0 ? (
        <div className="empty-state">
          <Wrench size={28} strokeWidth={1.5} />
          <h2>No tools yet</h2>
          <p>Open a Pipeline-only workflow, and under Use for tick Show in Tools. It then appears here with a form for its Input step's fields.</p>
          <Button onClick={() => navigate("/workflows?tab=pipeline")}>Go to workflows</Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="tool-none">No tools match “{params.get("q")}”.</p>
      ) : (
        <div className="wf-list tool-list">
          {shown.map((tool) => (
            <Link key={tool.id} to={`/tools/${tool.id}`} className="tool-row">
              <span className="tool-icon">
                <Wrench size={18} strokeWidth={1.5} />
              </span>
              <span className="ws-text">
                <span className="ws-name">{tool.name}</span>
                <span className="ws-meta">
                  {fieldSummary(tool.fields)} · {tool.steps} {tool.steps === 1 ? "step" : "steps"}
                </span>
              </span>
              <ChevronRight size={18} strokeWidth={1.5} className="tool-chevron" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
