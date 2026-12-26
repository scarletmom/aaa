import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft, ChevronRight, Copy, Download, Ellipsis, ExternalLink, FileUp, PencilLine, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { formatCount, formatDate, teraboxVideoPath } from "../lib/content.js";
import { useCopyLink } from "../lib/copyLink.js";
import { Button, Select, Switch, TextInput, Tip } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, Thumb, isSetupError, useThumbnailsPref } from "../ui/site.jsx";
import CsvImportDialog from "../ui/CsvImportDialog.jsx";
import CsvExportDialog from "../ui/CsvExportDialog.jsx";
import { TERABOX_COLUMNS } from "../lib/exportColumns.js";
import { HeaderActions, HeaderPlus } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";
import { BulkBar, HeadSelect, RowSelect, useSelection } from "../ui/bulk.jsx";
import { useUrlFilters } from "../lib/urlFilters.js";

const IMPORT = {
  title: "Import Terabox videos",
  endpoint: "/api/terabox-videos/import",
  uploadsEndpoint: "/api/terabox-videos/thumbnail-uploads",
  noun: "video",
  intro: (
    <>
      Paste CSV, or choose or drop a file. Columns: <span className="mono">id, file_name, thumbnail, duration, views, created_at, url</span>. The header row is optional.
      Blank views count as 0 and a blank created_at is the time of the import. Thumbnails are uploaded to our image host after the import and the videos switched to
      the new links. Rows whose id or url is already saved are skipped; rows without a url stay off the site.
    </>
  ),
};

const EXPORT = { file: "terabox-videos", noun: ["video", "videos"], columns: TERABOX_COLUMNS };
const PAGE_SIZE = 50;

const byNewest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt) || b.id - a.id;
const SORTS = {
  newest: { label: "Newest first", compare: byNewest },
  oldest: { label: "Oldest first", compare: (a, b) => -byNewest(a, b) },
  "most-viewed": { label: "Most viewed", compare: (a, b) => b.views - a.views || byNewest(a, b) },
  "least-viewed": { label: "Least viewed", compare: (a, b) => a.views - b.views || byNewest(a, b) },
};

function Stat({ label, value, note }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value mono">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

function Pager({ page, pages, total, onPage }) {
  const first = (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);
  return (
    <nav className="list-pager" aria-label="Pages">
      <span className="list-pager-range mono">
        {formatCount(first)}–{formatCount(last)} of {formatCount(total)}
      </span>
      <div className="list-pager-buttons">
        <Button variant="ghost" size="sm" icon={ChevronLeft} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page" />
        <span className="list-pager-page mono">
          {page} / {pages}
        </span>
        <Button variant="ghost" size="sm" icon={ChevronRight} onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page" />
      </div>
    </nav>
  );
}

export default function TeraboxVideos() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const copyLink = useCopyLink();
  const [params, setParam, setParams] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const sort = SORTS[params.get("sort")] ? params.get("sort") : "newest";
  const [videos, setVideos] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [showThumbs, setShowThumbs] = useThumbnailsPref();
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const listRef = useRef(null);

  const load = () =>
    api("/api/terabox-videos")
      .then(setVideos)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));

  useEffect(() => {
    load();
  }, []);

  const visible = useMemo(
    () => (videos || []).filter((v) => !query || `${v.title} ${v.key} ${v.teraboxUrl}`.toLowerCase().includes(query)).sort(SORTS[sort].compare),
    [videos, query, sort]
  );

  const published = videos?.filter((v) => v.public).length ?? 0;
  const views = videos?.reduce((sum, v) => sum + v.views, 0) ?? 0;

  // The page lives in the address so coming back from a video's editor returns to it; a new search starts at page 1.
  const pages = Math.max(Math.ceil(visible.length / PAGE_SIZE), 1);
  const page = Math.min(Math.max(Number.parseInt(params.get("page"), 10) || 1, 1), pages);
  const shown = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const visibleIds = useMemo(() => visible.map((v) => v.id), [visible]);
  const selection = useSelection(visibleIds);
  const goToPage = (next) => {
    setParams((current) => {
      const updated = new URLSearchParams(current);
      if (next > 1) updated.set("page", String(next));
      else updated.delete("page");
      return updated;
    });
    listRef.current?.scrollIntoView({ block: "start" });
  };

  const remove = async (video) => {
    const ok = await confirm({
      title: `Delete “${video.title}”`,
      description: "It leaves the Terabox Videos page. Playing its link again on the site saves it as a new video. This can't be undone.",
      confirmLabel: "Delete video",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/terabox-videos/${video.id}`, { method: "DELETE" });
      setVideos((list) => list.filter((v) => v.id !== video.id));
      toast(`Deleted “${video.title}”`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1>Terabox videos</h1>
        </div>
        {!setupNeeded &&
          (phone ? (
            <HeaderActions>
              <Menu
                trigger={<HeaderPlus label="Import or export" />}
                items={[
                  { label: "Import CSV", icon: FileUp, onSelect: () => setImportOpen(true) },
                  videos?.length > 0 && { label: "Export CSV", icon: Download, onSelect: () => setExportOpen(true) },
                ]}
              />
            </HeaderActions>
          ) : (
            <div className="home-head-actions">
              <Button icon={Download} disabled={!videos?.length} onClick={() => setExportOpen(true)}>
                Export CSV
              </Button>
              <Button variant="primary" icon={FileUp} onClick={() => setImportOpen(true)}>
                Import CSV
              </Button>
            </div>
          ))}
      </div>

      {videos && videos.length > 0 && (
        <div className="stat-row">
          <Stat label="Videos" value={formatCount(videos.length)} note="total" />
          <Stat label="Public" value={formatCount(published)} note={`${formatCount(videos.length - published)} without a Terabox URL`} />
          <Stat label="Views" value={formatCount(views)} note="all time" />
        </div>
      )}

      {setupNeeded ? (
        <SetupNotice />
      ) : videos === null ? (
        <div className="cat-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cat-row post-skeleton" />
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="empty-state">
          <h2>No Terabox videos yet</h2>
          <p>Import a CSV of videos, or play a Terabox link on the site. Every row shows up here, finished or not</p>
        </div>
      ) : (
        <>
          <div className="content-toolbar">
            <TextInput
              type="search"
              icon={Search}
              className="toolbar-search"
              placeholder="Search title, key or Terabox URL"
              aria-label="Search Terabox videos by title, key or Terabox URL"
              value={rawQuery}
              onChange={(e) => setParam("q", e.target.value, { replace: true })}
            />
            <Select
              value={sort}
              onChange={(value) => setParam("sort", value, { fallback: "newest" })}
              className="toolbar-select"
              aria-label="Sort"
              options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
            />
            <div className="spacer" />
            <Tip label="Off keeps the list light on mobile data">
              <span>
                <Switch checked={showThumbs} onChange={setShowThumbs} label="Thumbnails" />
              </span>
            </Tip>
          </div>
          <BulkBar
            selection={selection}
            noun={["video", "videos"]}
            endpoint="/api/terabox-videos/delete"
            description="They leave the Terabox Videos page. Playing one of their links again on the site saves it as a new video. This can't be undone."
            onExport={() => setExportOpen(true)}
            onDeleted={(ids) => setVideos((list) => list.filter((v) => !ids.has(v.id)))}
            matching={{ count: visible.length, select: () => selection.setMany(visibleIds, true) }}
          />
          <div className="cat-list" ref={listRef}>
            <div className="media-row has-views cat-head">
              <span className="head-main">
                <HeadSelect selection={selection} ids={shown.map((v) => v.id)} label="Select every video on this page" />
                Video
              </span>
              <span className="col-category">Key</span>
              <span>Status</span>
              <span className="col-views">Views</span>
              <span className="col-date">Added</span>
              <span />
            </div>
            {shown.map((video) => {
              const open = () => navigate(teraboxVideoPath(video.id));
              return (
                <div
                  key={video.id}
                  className={`media-row has-views${video.public ? "" : " is-off"}`}
                  role="link"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                >
                  <span className="media-main">
                    <RowSelect selection={selection} id={video.id} label={`Select ${video.title}`} />
                    <Thumb src={video.thumbnailSmall || video.thumbnail} duration={video.duration} show={showThumbs} />
                    <span className="media-text">
                      <span className="media-title">{video.title}</span>
                      <span className="media-sub mono">{video.teraboxUrl || "No Terabox URL yet"}</span>
                    </span>
                  </span>
                  <span className="col-category mono">{video.key}</span>
                  <span>
                    <span className={`visibility${video.public ? " is-live" : ""}`}>
                      <span className="dot" />
                      {video.public ? "Public" : "Disabled"}
                    </span>
                  </span>
                  <span className="col-views mono">{formatCount(video.views)}</span>
                  <span className="col-date muted">{formatDate(video.createdAt)}</span>
                  <span onClick={(e) => e.stopPropagation()}>
                    <Menu
                      trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label="Video actions" />}
                      items={[
                        { label: "Edit", icon: PencilLine, onSelect: open },
                        video.public && video.shareUrl && { label: "Copy short link", icon: Copy, onSelect: () => copyLink(video.shareUrl, "Short link copied") },
                        video.teraboxUrl && { label: "Open on Terabox", icon: ExternalLink, onSelect: () => window.open(video.teraboxUrl, "_blank", "noopener") },
                        "separator",
                        { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(video) },
                      ]}
                    />
                  </span>
                </div>
              );
            })}
            {visible.length === 0 && <div className="wf-none">Nothing matches “{params.get("q")}”</div>}
          </div>
          {pages > 1 && <Pager page={page} pages={pages} total={visible.length} onPage={goToPage} />}
        </>
      )}

      <CsvImportDialog config={IMPORT} open={importOpen} onOpenChange={setImportOpen} onImported={load} />
      <CsvExportDialog
        config={EXPORT}
        open={exportOpen}
        onOpenChange={setExportOpen}
        rows={{ selected: visible.filter((v) => selection.has(v.id)), shown: visible, all: videos || [] }}
      />
    </div>
  );
}
