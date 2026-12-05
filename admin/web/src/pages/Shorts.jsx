import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Ellipsis, Eye, EyeOff, PencilLine, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { formatDate, shortPath } from "../lib/content.js";
import { Button, Switch, TextInput, Tip } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { AccessPill, SetupNotice, Thumb, isSetupError, useThumbnailsPref } from "../ui/site.jsx";
import { HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";

export default function Shorts() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const [params, setParams] = useSearchParams();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const setQuery = (value) => setParams(value ? { q: value } : {}, { replace: true });
  const [shorts, setShorts] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [showThumbs, setShowThumbs] = useThumbnailsPref();

  useEffect(() => {
    api("/api/shorts")
      .then(setShorts)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));
  }, []);

  const visible = useMemo(
    () => (shorts || []).filter((s) => !query || `${s.title} ${s.category?.name || ""}`.toLowerCase().includes(query)),
    [shorts, query]
  );

  const setEnabled = async (short, enabled) => {
    try {
      await api(`/api/shorts/${short.id}/enabled`, { method: "POST", body: { enabled } });
      setShorts((list) => list.map((s) => (s.id === short.id ? { ...s, enabled } : s)));
      toast(enabled ? "Short is live" : "Short is hidden from the site");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const remove = async (short) => {
    const ok = await confirm({
      title: `Delete “${short.title}”`,
      description: "It leaves the Shorts shelf and feed. This can't be undone.",
      confirmLabel: "Delete short",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/shorts/${short.id}`, { method: "DELETE" });
      setShorts((list) => list.filter((s) => s.id !== short.id));
      toast(`Deleted “${short.title}”`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1>Shorts</h1>
        </div>
        {!setupNeeded &&
          (phone ? (
            <HeaderActions>
              <HeaderPlus label="New short" onClick={() => navigate("/shorts/new")} />
            </HeaderActions>
          ) : (
            <Button variant="primary" icon={Plus} onClick={() => navigate("/shorts/new")}>
              New short
            </Button>
          ))}
      </div>

      {!setupNeeded && (
        <div className="content-toolbar">
          <TextInput
            type="search"
            icon={Search}
            className="toolbar-search"
            placeholder="Search title or category"
            aria-label="Search shorts by title or category"
            value={rawQuery}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {setupNeeded ? (
        <SetupNotice />
      ) : shorts === null ? (
        <div className="cat-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cat-row post-skeleton" />
          ))}
        </div>
      ) : shorts.length === 0 ? (
        <div className="empty-state">
          <h2>No shorts yet</h2>
          <p>A short is a vertical clip played from its video URL (.mp4, .m3u8 or .mpd)</p>
          <Button variant="primary" icon={Plus} onClick={() => navigate("/shorts/new")}>
            New short
          </Button>
        </div>
      ) : (
        <>
          <div className="content-toolbar">
            <div className="spacer" />
            <Tip label="Off keeps the list light on mobile data">
              <span>
                <Switch checked={showThumbs} onChange={setShowThumbs} label="Thumbnails" />
              </span>
            </Tip>
          </div>
          <div className="cat-list">
            <div className="media-row cat-head">
              <span>Short</span>
              <span className="col-category">Category</span>
              <span>Visibility</span>
              <span className="col-date">Created</span>
              <span />
            </div>
            {visible.map((short) => {
              const open = () => navigate(shortPath(short.id));
              return (
                <div
                  key={short.id}
                  className={`media-row${short.enabled ? "" : " is-off"}`}
                  role="link"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                >
                  <span className="media-main">
                    <Thumb src={short.thumbnailSmall || short.thumbnail} duration={short.durationSeconds} show={showThumbs} size="short" />
                    <span className="media-text">
                      <span className="media-title">
                        {short.title}
                        {short.free && <AccessPill>Free preview</AccessPill>}
                      </span>
                      <span className="media-sub mono">{short.videoUrl}</span>
                    </span>
                  </span>
                  <span className="col-category">{short.category?.name || <span className="muted">—</span>}</span>
                  <span>
                    <span className={`visibility${short.enabled ? " is-live" : ""}`}>
                      <span className="dot" />
                      {short.enabled ? "Live" : "Disabled"}
                    </span>
                  </span>
                  <span className="col-date muted">{formatDate(short.createdAt)}</span>
                  <span onClick={(e) => e.stopPropagation()}>
                    <Menu
                      trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label="Short actions" />}
                      items={[
                        { label: "Edit", icon: PencilLine, onSelect: open },
                        { label: short.enabled ? "Disable" : "Enable", icon: short.enabled ? EyeOff : Eye, onSelect: () => setEnabled(short, !short.enabled) },
                        "separator",
                        { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(short) },
                      ]}
                    />
                  </span>
                </div>
              );
            })}
            {visible.length === 0 && <div className="wf-none">Nothing matches “{params.get("q")}”</div>}
          </div>
        </>
      )}
    </div>
  );
}
