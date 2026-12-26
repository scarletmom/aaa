import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Copy, Crown, Download, Ellipsis, Eye, EyeOff, FileUp, PencilLine, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { formatDate, shortPath } from "../lib/content.js";
import { useCopyLink } from "../lib/copyLink.js";
import { Button, Segmented, Switch, TextInput, Tip } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, Thumb, isSetupError, useThumbnailsPref } from "../ui/site.jsx";
import CsvImportDialog from "../ui/CsvImportDialog.jsx";
import CsvExportDialog from "../ui/CsvExportDialog.jsx";
import { SHORT_COLUMNS } from "../lib/exportColumns.js";
import { HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";
import { BulkBar, HeadSelect, RowSelect, useSelection } from "../ui/bulk.jsx";
import { useUrlFilters } from "../lib/urlFilters.js";

const IMPORT = {
  title: "Import shorts",
  endpoint: "/api/shorts/import",
  uploadsEndpoint: "/api/shorts/thumbnail-uploads",
  noun: "short",
  intro: (
    <>
      Paste CSV, or choose or drop a file. Columns:{" "}
      <span className="mono">id, title, video_url, thumbnail, duration, category, created_at, access_level, enabled</span>. Only title and video_url are needed,
      and the header row is optional. A category that doesn't exist yet is created, access_level is pro (default) or free, and enabled defaults to yes. Thumbnails
      keep their links. Rows whose video_url is already saved are skipped.
    </>
  ),
};
const EXPORT = { file: "shorts", noun: ["short", "shorts"], columns: SHORT_COLUMNS };
const ACCESS_OPTIONS = [
  { value: "free", label: "Free" },
  { value: "pro", label: "Pro" },
];

export default function Shorts() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const copyLink = useCopyLink();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const setQuery = (value) => setFilter("q", value, { replace: true });
  const [shorts, setShorts] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [showThumbs, setShowThumbs] = useThumbnailsPref();

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const load = () =>
    api("/api/shorts")
      .then(setShorts)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));

  useEffect(() => {
    load();
  }, []);

  const visible = useMemo(
    () => (shorts || []).filter((s) => !query || `${s.title} ${s.category?.name || ""}`.toLowerCase().includes(query)),
    [shorts, query]
  );
  const visibleIds = useMemo(() => visible.map((s) => s.id), [visible]);
  const selection = useSelection(visibleIds);

  const setEnabled = async (short, enabled) => {
    try {
      await api(`/api/shorts/${short.id}/enabled`, { method: "POST", body: { enabled } });
      setShorts((list) => list.map((s) => (s.id === short.id ? { ...s, enabled } : s)));
      toast(enabled ? "Short is live" : "Short is hidden from the site");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const setFree = async (short, free) => {
    setShorts((list) => list.map((s) => (s.id === short.id ? { ...s, free } : s)));
    try {
      await api(`/api/shorts/${short.id}/free`, { method: "POST", body: { free } });
      toast(free ? `“${short.title}” is free to watch` : `“${short.title}” is for Pro`);
    } catch (err) {
      setShorts((list) => list.map((s) => (s.id === short.id ? { ...s, free: !free } : s)));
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
              <Menu
                trigger={<HeaderPlus label="Add" />}
                items={[
                  { label: "New short", icon: Plus, onSelect: () => navigate("/shorts/new") },
                  { label: "Import CSV", icon: FileUp, onSelect: () => setImportOpen(true) },
                  shorts?.length > 0 && { label: "Export CSV", icon: Download, onSelect: () => setExportOpen(true) },
                ]}
              />
            </HeaderActions>
          ) : (
            <div className="home-head-actions">
              <Button icon={FileUp} onClick={() => setImportOpen(true)}>
                Import CSV
              </Button>
              <Button icon={Download} disabled={!shorts?.length} onClick={() => setExportOpen(true)}>
                Export CSV
              </Button>
              <Button variant="primary" icon={Plus} onClick={() => navigate("/shorts/new")}>
                New short
              </Button>
            </div>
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
          <BulkBar
            selection={selection}
            noun={["short", "shorts"]}
            endpoint="/api/shorts/delete"
            description="They leave the Shorts shelf and feed. This can't be undone."
            onExport={() => setExportOpen(true)}
            onDeleted={(ids) => setShorts((list) => list.filter((s) => !ids.has(s.id)))}
          />
          <div className="cat-list">
            <div className="media-row has-access cat-head">
              <span className="head-main">
                <HeadSelect selection={selection} ids={visibleIds} label="Select all shorts" />
                Short
              </span>
              <span className="col-category">Category</span>
              <span>Access</span>
              <span>Visibility</span>
              <span className="col-date">Created</span>
              <span />
            </div>
            {visible.map((short) => {
              const open = () => navigate(shortPath(short.id));
              return (
                <div
                  key={short.id}
                  className={`media-row has-access${short.enabled ? "" : " is-off"}`}
                  role="link"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                >
                  <span className="media-main">
                    <RowSelect selection={selection} id={short.id} label={`Select ${short.title}`} />
                    <Thumb src={short.thumbnailSmall || short.thumbnail} duration={short.durationSeconds} show={showThumbs} size="short" />
                    <span className="media-text">
                      <span className="media-title">
                        {short.title}
                      </span>
                      <span className="media-sub mono">{short.videoUrl}</span>
                    </span>
                  </span>
                  <span className="col-category">{short.category?.name || <span className="muted">—</span>}</span>
                  <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <Segmented
                      value={short.free ? "free" : "pro"}
                      onChange={(next) => (next === "free") !== short.free && setFree(short, next === "free")}
                      options={ACCESS_OPTIONS}
                    />
                  </span>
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
                        short.shareUrl && { label: "Copy short link", icon: Copy, onSelect: () => copyLink(short.shareUrl, "Short link copied") },
                        short.free
                          ? { label: "Make Pro", icon: Crown, onSelect: () => setFree(short, false) }
                          : { label: "Make free", icon: Crown, onSelect: () => setFree(short, true) },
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

      <CsvImportDialog config={IMPORT} open={importOpen} onOpenChange={setImportOpen} onImported={load} />
      <CsvExportDialog
        config={EXPORT}
        open={exportOpen}
        onOpenChange={setExportOpen}
        rows={{ selected: visible.filter((s) => selection.has(s.id)), shown: visible, all: shorts || [] }}
      />
    </div>
  );
}
