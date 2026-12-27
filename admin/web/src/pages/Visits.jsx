import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Dialog } from "radix-ui";
import { Bot, ChevronRight, Monitor, Search, Smartphone, Tablet, UserRound, X } from "lucide-react";
import { api } from "../lib/api.js";
import { formatCount, formatDate } from "../lib/content.js";
import { Button, Select, TextInput } from "../ui/controls.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, isSetupError } from "../ui/site.jsx";
import { PlanBadge, UserId } from "../ui/members.jsx";
import { pickParam, useUrlFilters } from "../lib/urlFilters.js";

const AD_FILTERS = [
  { value: "all", label: "All visitors" },
  { value: "blocked", label: "Ads blocked" },
  { value: "clear", label: "Ads not blocked" },
];
const DEVICE_ICONS = { mobile: Smartphone, tablet: Tablet, desktop: Monitor, bot: Bot };

const flag = (code) => (/^[A-Z]{2}$/.test(code || "") ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");

const timeFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function timeAgo(iso) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return timeFormat.format(new Date(iso));
}

function AdBlockCell({ blocked }) {
  if (blocked === null) return <span className="visit-ads visit-ads-unknown" title="Not checked: an older visit, or the page closed before the check finished">—</span>;
  return blocked ? <span className="visit-ads visit-ads-on">Blocked</span> : <span className="visit-ads">No</span>;
}

const viewsText = (views) => `${formatCount(views)} page ${views === 1 ? "view" : "views"}`;

const percent = (share) => `${Math.round(share * 100)}%`;

const place = (v) => [v.city, v.region].filter(Boolean).join(", ") || v.country || "Unknown location";

function connectionText(v) {
  const parts = [v.connectionType, v.downlinkMbps !== null && `${v.downlinkMbps} Mbps`, v.rttMs !== null && `${v.rttMs} ms RTT`].filter(Boolean);
  return parts.join(" · ");
}

function Stat({ label, value, note }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value mono">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

function Detail({ label, wide = false, children }) {
  if (!children) return null;
  return (
    <div className={`visit-detail ${wide ? "is-wide" : ""}`}>
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

function MemberLink({ member, onPick }) {
  return (
    <button
      type="button"
      className="visit-member"
      title={`Show ${member.name}'s visits`}
      onClick={(e) => {
        e.stopPropagation();
        onPick(member.id);
      }}
    >
      <UserRound size={12} strokeWidth={2} />
      {member.name}
    </button>
  );
}

const deviceText = (d) => [d.browser || "Unknown browser", d.os].filter(Boolean).join(" on ");

function MemberSummary({ member, onClear }) {
  const signedOut = member.visits - member.signedIn;
  return (
    <section className="member-summary" aria-label={`Visits by ${member.name}`}>
      <div className="member-summary-head">
        <div>
          <h2>
            {member.name} <PlanBadge role={member.role} />
          </h2>
          <UserId id={member.id} />
          <p className="home-sub">
            {member.visits
              ? `${formatCount(member.visits)} page views from ${formatDate(member.firstAt)} to ${formatDate(member.lastAt)} · ${member.ips} ${member.ips === 1 ? "IP" : "IPs"} · ${member.browsers} ${member.browsers === 1 ? "browser" : "browsers"}`
              : `No visits recorded since they joined on ${formatDate(member.joinedAt)}`}
          </p>
          {signedOut > 0 && <p className="member-summary-note">{formatCount(signedOut)} of them were from the same browsers while signed out.</p>}
          {member.adBlock?.count > 0 && (
            <p className="member-summary-note">
              Ads were blocked on {formatCount(member.adBlock.count)} page {member.adBlock.count === 1 ? "load" : "loads"}, last on {formatDate(member.adBlock.lastAt)}.
            </p>
          )}
        </div>
        <div className="member-summary-actions">
          <Link to={`/users?q=${encodeURIComponent(member.name)}`} className="btn btn-ghost btn-sm">
            Plan
          </Link>
          <Button variant="ghost" size="sm" icon={X} onClick={onClear}>
            All visits
          </Button>
        </div>
      </div>
      {member.places.length > 0 && (
        <div className="member-facts">
          <span className="member-facts-label">Places</span>
          {member.places.map((p) => (
            <span key={`${p.code}:${p.city}`} className="visit-country" title={`Last ${new Date(p.lastAt).toLocaleString()}`}>
              <span aria-hidden="true">{flag(p.code)}</span>
              {[p.city, p.region !== p.city && p.region, p.country].filter(Boolean).join(", ") || "Unknown location"}
              <span className="mono">{formatCount(p.count)}</span>
            </span>
          ))}
        </div>
      )}
      {member.devices.length > 0 && (
        <div className="member-facts">
          <span className="member-facts-label">Devices</span>
          {member.devices.map((d) => {
            const DeviceIcon = DEVICE_ICONS[d.device] || Monitor;
            return (
              <span key={`${d.device}:${d.os}:${d.browser}`} className="visit-country" title={`Last ${new Date(d.lastAt).toLocaleString()}`}>
                <DeviceIcon size={13} aria-hidden="true" />
                {deviceText(d)}
                <span className="mono">{formatCount(d.count)}</span>
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}

function VisitorDetails({ visitor: v, onPickMember }) {
  const map = v.latitude !== null && `https://www.google.com/maps?q=${v.latitude},${v.longitude}`;
  return (
    <div className="visitor-details">
      <Detail label="IP address">
        <span className="mono">{v.ip}</span>
      </Detail>
      <Detail label="Location">{[v.city, v.region, v.postal, v.country].filter(Boolean).join(", ")}</Detail>
      <Detail label="Coordinates">
        {map && (
          <a href={map} target="_blank" rel="noreferrer" className="mono">
            {v.latitude}, {v.longitude}
            {v.accuracyKm ? ` (±${v.accuracyKm} km)` : ""}
          </a>
        )}
      </Detail>
      <Detail label="ISP">{v.isp && `${v.isp}${v.asn ? ` (AS${v.asn})` : ""}`}</Detail>
      <Detail label="Connection">{connectionText(v)}</Detail>
      <Detail label="Timezone">{[v.timezone, v.clientTimezone && v.clientTimezone !== v.timezone && `device says ${v.clientTimezone}`].filter(Boolean).join(", ")}</Detail>
      <Detail label="Device">{[v.device, v.os, v.browser].filter(Boolean).join(" · ")}</Detail>
      <Detail label="Screen">{v.screen}</Detail>
      <Detail label="Language">{v.language}</Detail>
      <Detail label="Member">{v.member && <MemberLink member={v.member} onPick={onPickMember} />}</Detail>
      <Detail label="User ID" wide>{v.member && <UserId id={v.member.id} />}</Detail>
      <Detail label="Visitor ID">{v.visitorId && <span className="mono">{v.visitorId}</span>}</Detail>
      <Detail label="User agent" wide>{v.userAgent && <span className="mono visit-ua">{v.userAgent}</span>}</Detail>
    </div>
  );
}

function HistoryItem({ visit: v, visitor }) {
  const notes = [
    v.referrer && `from ${v.referrer}`,
    v.ip !== visitor.ip && `${v.ip}, ${place(v)}`,
    v.member && v.member.id !== visitor.member?.id && `as ${v.member.name}`,
    v.site === "videos" && "Old videos site",
  ].filter(Boolean);
  return (
    <li className="visit-history-item">
      <span className="visit-history-page">
        <span className="mono">{v.path || "/"}</span>
        {notes.length > 0 && <span className="visit-history-note">{notes.join(" · ")}</span>}
      </span>
      {v.adBlocked && <span className="visit-ads visit-ads-on">Ads blocked</span>}
      <time dateTime={v.at} title={new Date(v.at).toLocaleString()}>
        {timeFormat.format(new Date(v.at))}
      </time>
    </li>
  );
}

function VisitorDialog({ visitor, onPickMember }) {
  const { toast } = useFeedback();
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const url = `/api/visits/${encodeURIComponent(visitor.visitor)}`;

  useEffect(() => {
    let current = true;
    api(url)
      .then((result) => current && setHistory(result))
      .catch((err) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, [url]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const more = await api(`${url}?before=${history.next}`);
      setHistory((current) => ({ visits: [...current.visits, ...more.visits], next: more.next }));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Dialog.Content className="dialog visitor-dialog" aria-describedby={undefined}>
      <div className="visitor-dialog-head">
        <div>
          <Dialog.Title className="dialog-title">
            {visitor.member ? visitor.member.name : <><span aria-hidden="true">{flag(visitor.countryCode)}</span> {place(visitor)}</>}
          </Dialog.Title>
          <p className="dialog-text">
            {viewsText(visitor.views)}
          </p>
        </div>
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm" icon={X} aria-label="Close" />
        </Dialog.Close>
      </div>
      <div className="visitor-dialog-body">
        <VisitorDetails visitor={visitor} onPickMember={onPickMember} />
        <h3 className="visit-history-title">Pages visited</h3>
        {error ? (
          <p className="form-error">{error}</p>
        ) : !history ? (
          <p className="visit-history-loading">Loading…</p>
        ) : (
          <ol className="visit-history">
            {history.visits.map((v) => (
              <HistoryItem key={v.id} visit={v} visitor={visitor} />
            ))}
          </ol>
        )}
        {history?.next && (
          <div className="visit-more">
            <Button size="sm" onClick={loadMore} loading={loadingMore}>
              Load older pages
            </Button>
          </div>
        )}
      </div>
    </Dialog.Content>
  );
}

export default function Visits() {
  const { toast } = useFeedback();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim();
  const user = params.get("user") || "";
  const ads = pickParam(params, "ads", AD_FILTERS.map((f) => f.value), "all");
  const setAds = (value) => setFilter("ads", value, { fallback: "all" });
  const [data, setData] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState(null);
  const request = useRef(0);

  const url = (before) =>
    `/api/visits?${new URLSearchParams({ q: query, ...(user ? { user } : {}), ...(ads !== "all" ? { ads } : {}), ...(before ? { before } : {}) })}`;

  const setQuery = (value) => setFilter("q", value, { replace: true });

  const pickMember = (id) => {
    setOpen(null);
    setFilter("user", id);
  };

  useEffect(() => {
    const id = ++request.current;
    const timer = setTimeout(
      () =>
        api(url())
          .then((result) => id === request.current && setData(result))
          .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error"))),
      query ? 300 : 0
    );
    return () => clearTimeout(timer);
  }, [query, user, ads]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const more = await api(url(data.next));
      setData((current) => ({ ...current, visitors: [...current.visitors, ...more.visitors], next: more.next }));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoadingMore(false);
    }
  };

  if (setupNeeded) {
    return (
      <div className="home">
        <div className="home-head">
          <h1>Visits</h1>
        </div>
        <SetupNotice />
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1>Visits</h1>
        </div>
      </div>

      {data?.member && <MemberSummary member={data.member} onClear={() => pickMember("")} />}

      {summary && (
        <>
          <div className="stat-row">
            <Stat label="Last 24 hours" value={formatCount(summary.today)} note="page views" />
            <Stat label="Last 7 days" value={formatCount(summary.week)} note="page views" />
            <Stat label="Visitors" value={formatCount(summary.visitorsWeek)} note="unique, last 7 days" />
            {summary.adBlock && (
              <Stat
                label="Ad blocker"
                value={percent(summary.adBlock.share)}
                note={`${formatCount(summary.adBlock.visitorsWeek)} visitors, ${formatCount(summary.adBlock.week)} page loads, last 7 days`}
              />
            )}
          </div>
          {summary.adBlock?.browsers.length > 0 && (
            <div className="visit-countries" aria-label="Visitors blocking ads by browser, last 7 days">
              <span className="member-facts-label">Blocking ads</span>
              {summary.adBlock.browsers.map((b) => (
                <span key={b.browser || "unknown"} className="visit-country">
                  {b.browser || "Unknown browser"}
                  <span className="mono">{formatCount(b.count)}</span>
                </span>
              ))}
              {summary.adBlock.braveVisitors > 0 && (
                <span className="visit-country" title="Brave identifies itself as Chrome; these visitors were on Brave">
                  Brave Shields
                  <span className="mono">{formatCount(summary.adBlock.braveVisitors)}</span>
                </span>
              )}
            </div>
          )}
          {summary.countries.length > 0 && (
            <div className="visit-countries" aria-label="Top countries, last 7 days">
              {summary.countries.map((c) => (
                <span key={c.code} className="visit-country">
                  <span aria-hidden="true">{flag(c.code)}</span>
                  {c.name}
                  <span className="mono">{formatCount(c.count)}</span>
                </span>
              ))}
            </div>
          )}
        </>
      )}

      <div className="content-toolbar">
        <TextInput
          type="search"
          icon={Search}
          className="toolbar-search"
          placeholder="Search member, IP, place or page"
          aria-label="Search visits by member, IP, city, country, ISP or page"
          value={rawQuery}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select value={ads} onChange={setAds} className="toolbar-select" aria-label="Ad blocker" options={AD_FILTERS} />
      </div>

      {data === null ? (
        <div className="post-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="visit-row post-skeleton" />
          ))}
        </div>
      ) : data.visitors.length === 0 ? (
        <div className="empty-state">
          <h2>{query || user || ads !== "all" ? "No visitors match" : "No visits yet"}</h2>
          <p>
            {query
              ? `Nothing matches “${query}”`
              : ads !== "all"
              ? `No visitors with ads ${ads === "blocked" ? "blocked" : "not blocked"} yet`
              : "Visits show up here once people open the blogsite"}
          </p>
        </div>
      ) : (
        <div className="post-list">
          <div className="visit-row cat-head">
            <span>Location</span>
            <span>Network</span>
            <span className="col-device">Device</span>
            <span className="col-page">Last page</span>
            <span>Ad blocker</span>
            <span className="visit-when">Last visit</span>
          </div>
          {data.visitors.map((v) => {
            const DeviceIcon = DEVICE_ICONS[v.device] || Monitor;
            return (
              <div
                key={v.visitor}
                className="visit-row"
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                onClick={() => setOpen(v)}
                onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(v))}
              >
                <span className="visit-cell">
                  <span className="visit-main">
                    <span aria-hidden="true">{flag(v.countryCode)}</span> {place(v)}
                  </span>
                  <span className="visit-sub">
                    {v.member ? <MemberLink member={v.member} onPick={pickMember} /> : v.city || v.region ? v.country : ""}
                  </span>
                </span>
                <span className="visit-cell">
                  <span className="visit-main mono">{v.ip}</span>
                  <span className="visit-sub">{v.isp || "Unknown ISP"}</span>
                </span>
                <span className="visit-cell col-device">
                  <span className="visit-main">
                    <DeviceIcon size={14} aria-label={v.device} /> {v.browser || "Unknown browser"}
                  </span>
                  <span className="visit-sub">{[v.os, v.connectionType].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="visit-cell col-page">
                  <span className="visit-main mono">{v.path || "/"}</span>
                  <span className="visit-sub">{[viewsText(v.views), v.site === "videos" && "Old videos site"].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="visit-cell">
                  <AdBlockCell blocked={v.adBlocked} />
                </span>
                <span className="visit-when">
                  <span>{timeAgo(v.at)}</span>
                  <ChevronRight size={14} className="visit-chevron" aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {data?.next && (
        <div className="visit-more">
          <Button onClick={loadMore} loading={loadingMore}>
            Load more visitors
          </Button>
        </div>
      )}

      <Dialog.Root open={Boolean(open)} onOpenChange={(isOpen) => !isOpen && setOpen(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          {open && <VisitorDialog visitor={open} onPickMember={pickMember} />}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
