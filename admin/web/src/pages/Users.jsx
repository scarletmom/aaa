import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Dialog } from "radix-ui";
import { ChevronRight, Copy, Eye, Globe, KeyRound, Search, X } from "lucide-react";
import { api } from "../lib/api.js";
import { formatCount, formatDate } from "../lib/content.js";
import { Button, Segmented, TextInput } from "../ui/controls.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, isSetupError } from "../ui/site.jsx";
import { PLANS, PLAN_LABELS, PlanBadge, UserId, visitsPath } from "../ui/members.jsx";
import { pickParam, useUrlFilters } from "../lib/urlFilters.js";

const TABS = [{ value: "all", label: "All" }, ...PLANS];
const DAY_MS = 24 * 60 * 60 * 1000;
const QUICK_DAYS = [
  { days: 7, label: "1 week" },
  { days: 30, label: "1 month" },
  { days: 365, label: "1 year" },
];

const timeFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function seenText(iso) {
  if (!iso) return "Never signed in";
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "Seen just now";
  if (seconds < 3600) return `Seen ${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `Seen ${Math.floor(seconds / 3600)}h ago`;
  return `Seen ${timeFormat.format(new Date(iso))}`;
}

const placeText = (place) => [place.city, place.code || place.country].filter(Boolean).join(", ") || "Unknown place";

function planNote(account) {
  if (account.role === "pro") return account.proUntil ? `Until ${formatDate(account.proUntil)}` : "Lifetime";
  if (account.proEnded) return `Pro ended ${formatDate(account.proEnded)}`;
  return "";
}

// <input type="date"> works in the browser's local day; Pro then lasts to the end of that day.
const dayInput = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const endOfDay = (day) => new Date(`${day}T23:59:59.999`).toISOString();

function Stat({ label, value, note }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value mono">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

function LoginNumber({ account, onIssued }) {
  const { confirm, toast } = useFeedback();
  const [number, setNumber] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const show = async () => {
    setBusy(true);
    setError("");
    try {
      const { accountNumber } = await api(`/api/users/${account.key}/number`);
      setNumber(accountNumber || "");
      setMissing(!accountNumber);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const issue = async () => {
    const ok = await confirm({
      title: "Give a new login number?",
      description: `${account.name}'s old number stops working and they're signed out on every device. Their plan, Pro time, payments and visits stay. Whoever gets the new number owns the account, so only send it once you're sure it's really them.`,
      confirmLabel: "Give new number",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/users/${account.key}/new-number`, { method: "POST" });
      setNumber(result.accountNumber);
      setIsNew(true);
      onIssued(account.key, result.account);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      toast("Login number copied");
    } catch {
      toast("Couldn't copy the number", "error");
    }
  };

  return (
    <div className={`login-number${number ? " is-issued" : ""}`}>
      {number ? (
        <div role="status">
          <span className="login-number-label">{isNew ? "New login number" : "Login number"}</span>
          <div className="login-number-row">
            <span className="login-number-value mono">{number}</span>
            <Button size="sm" variant="secondary" icon={Copy} onClick={copy}>
              Copy
            </Button>
          </div>
          <p className="form-hint">{isNew ? "The old number no longer works." : "Whoever has it can use the account, so only send it once you're sure it's really them."}</p>
        </div>
      ) : (
        <div className="login-number-row">
          <span className="form-hint">
            {missing ? "This number isn't saved yet. It will be the next time they sign in with it. If they lost it, give them a new one." : "Lost their login number?"}
          </span>
          {missing ? (
            <Button size="sm" variant="secondary" icon={KeyRound} loading={busy} onClick={issue}>
              New login number
            </Button>
          ) : (
            <Button size="sm" variant="secondary" icon={Eye} loading={busy} onClick={show}>
              Show login number
            </Button>
          )}
        </div>
      )}
      {number && !isNew && (
        <Button size="sm" variant="ghost" icon={KeyRound} loading={busy} onClick={issue}>
          Replace with a new number
        </Button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PlanDialog({ account, onClose, onSaved, onIssued }) {
  const { toast } = useFeedback();
  const [role, setRole] = useState(account.role);
  const [length, setLength] = useState(account.role === "pro" && account.proUntil ? "until" : "lifetime");
  const [until, setUntil] = useState(dayInput(account.proUntil || Date.now() + 30 * DAY_MS));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const timed = role === "pro" && length === "until";
  const proUntil = timed ? endOfDay(until) : null;
  const currentUntil = account.role === "pro" && account.proUntil ? dayInput(account.proUntil) : null;
  const unchanged = role === account.role && (timed ? until : null) === currentUntil;
  const losesPaidPro = account.role === "pro" && role !== "pro" && account.paidCheckouts > 0;

  const save = async (e) => {
    e.preventDefault();
    if (timed && (!until || new Date(proUntil).getTime() <= Date.now())) return setError("Pick a day after today.");
    setSaving(true);
    setError("");
    try {
      const saved = await api(`/api/users/${account.key}/plan`, { method: "PUT", body: { role, proUntil } });
      onSaved(saved);
      toast(`${saved.name} is now ${PLAN_LABELS[saved.role]}${saved.proUntil ? ` until ${formatDate(saved.proUntil)}` : ""}`);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const keepOpenWhileSaving = (e) => saving && e.preventDefault();

  return (
    <Dialog.Content className="dialog plan-dialog" onEscapeKeyDown={keepOpenWhileSaving} onInteractOutside={keepOpenWhileSaving} aria-describedby={undefined}>
      <form onSubmit={save}>
        <div className="category-dialog-head">
          <div>
            <Dialog.Title className="dialog-title">Change plan</Dialog.Title>
            <p className="dialog-text">{account.name}</p>
            {account.publicId && <UserId id={account.publicId} />}
          </div>
          <Dialog.Close asChild>
            <Button variant="ghost" size="sm" icon={X} aria-label="Close" disabled={saving} />
          </Dialog.Close>
        </div>

        <div className="plan-options" role="radiogroup" aria-label="Plan">
          {PLANS.map((plan) => (
            <label key={plan.value} className={`plan-option${role === plan.value ? " is-selected" : ""}`}>
              <input type="radio" name="plan" value={plan.value} checked={role === plan.value} onChange={() => setRole(plan.value)} />
              <span>
                <span className="plan-option-title">
                  {plan.label}
                  {plan.value === account.role && <span className="plan-current">Current</span>}
                </span>
                <span className="plan-option-perk">{plan.perk}</span>
              </span>
            </label>
          ))}
        </div>

        {role === "pro" && (
          <div className="plan-length">
            <Segmented
              value={length}
              onChange={setLength}
              options={[
                { value: "lifetime", label: "Lifetime" },
                { value: "until", label: "Until a date" },
              ]}
            />
            {timed && (
              <div className="plan-until">
                <TextInput type="date" value={until} min={dayInput(Date.now() + DAY_MS)} onChange={(e) => setUntil(e.target.value)} aria-label="Pro until" />
                <div className="plan-quick">
                  {QUICK_DAYS.map((quick) => (
                    <Button key={quick.days} size="sm" variant="ghost" onClick={() => setUntil(dayInput(Date.now() + quick.days * DAY_MS))}>
                      {quick.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {losesPaidPro && <p className="plan-warning">This person paid for Pro. Changing the plan doesn't refund the payment.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <p className="form-hint plan-hint">They get the new plan the next time they open the blogsite.</p>

        <LoginNumber account={account} onIssued={onIssued} />

        <div className="dialog-actions">
          {account.publicId && (
            <Link to={visitsPath(account.publicId)} className="btn btn-ghost btn-md plan-visits">
              <Globe size={16} strokeWidth={1.75} />
              Visits
            </Link>
          )}
          <Dialog.Close asChild>
            <Button variant="ghost" disabled={saving}>
              Cancel
            </Button>
          </Dialog.Close>
          <Button type="submit" variant="primary" loading={saving} disabled={unchanged}>
            Save plan
          </Button>
        </div>
      </form>
    </Dialog.Content>
  );
}

export default function Users() {
  const { toast } = useFeedback();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim();
  const setQuery = (value) => setFilter("q", value, { replace: true });
  const tab = pickParam(params, "plan", TABS.map((t) => t.value), "all");
  const setTab = (value) => setFilter("plan", value, { fallback: "all" });
  const [data, setData] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [editing, setEditing] = useState(null);
  const request = useRef(0);

  const url = (offset) => `/api/users?${new URLSearchParams({ role: tab, q: query, ...(offset ? { offset } : {}) })}`;

  const load = () => {
    const id = ++request.current;
    return api(url())
      .then((result) => id === request.current && setData(result))
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));
  };

  useEffect(() => {
    const timer = setTimeout(load, query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [tab, query]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const more = await api(url(data.next));
      setData((current) => ({ ...current, accounts: [...current.accounts, ...more.accounts], next: more.next }));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoadingMore(false);
    }
  };

  // A new number changes the account's key, so the row and the open dialog follow it.
  const onIssued = (oldKey, updated) => {
    setData((current) => ({ ...current, accounts: current.accounts.map((a) => (a.key === oldKey ? updated : a)) }));
    setEditing(updated);
  };

  // Counts and tab membership change with the plan, so the first page is read again.
  const onSaved = (saved) => {
    setData((current) => ({ ...current, accounts: current.accounts.map((a) => (a.key === saved.key ? saved : a)) }));
    load();
  };

  if (setupNeeded) {
    return (
      <div className="home">
        <div className="home-head">
          <h1>Users</h1>
        </div>
        <SetupNotice />
      </div>
    );
  }

  const counts = data?.counts;

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1>Users</h1>
        </div>
      </div>

      {counts && (
        <div className="stat-row">
          <Stat label="Users" value={formatCount(counts.total)} note={`${formatCount(counts.week)} joined in the last 7 days`} />
          <Stat label="Free" value={formatCount(counts.free)} note="videos with ads" />
          <Stat label="Pro" value={formatCount(counts.pro)} note="videos, no ads" />
        </div>
      )}

      <div className="content-tabs" role="tablist" aria-label="Filter by plan">
        {TABS.map((item) => (
          <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className="content-tab" onClick={() => setTab(item.value)}>
            {item.label}
            {counts && <span className="content-tab-count mono">{formatCount(item.value === "all" ? counts.total : counts[item.value])}</span>}
          </button>
        ))}
      </div>

      <div className="content-toolbar">
        <TextInput
          type="search"
          icon={Search}
          className="toolbar-search"
          placeholder="Search name or account number"
          aria-label="Search users by name or account number"
          value={rawQuery}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {data === null ? (
        <div className="post-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="user-row post-skeleton" />
          ))}
        </div>
      ) : data.accounts.length === 0 ? (
        <div className="empty-state">
          <h2>{query ? "No users match" : "Nobody on this plan"}</h2>
          <p>
            {query
              ? `Nothing matches “${query}”.${data.numberSearch ? "" : " To search by a number that isn't saved yet, add the server's ACCOUNT_PEPPER to this app's .env."}`
              : "People show up here once they register on the blogsite."}
          </p>
        </div>
      ) : (
        <div className="post-list">
          <div className="user-row cat-head">
            <span>Name</span>
            <span>Plan</span>
            <span className="col-seen">Activity</span>
            <span />
          </div>
          {data.accounts.map((account) => (
            <button key={account.key} type="button" className="user-row" onClick={() => setEditing(account)}>
              <span className="visit-cell">
                <span className="visit-main">{account.name}</span>
                <span className="visit-sub">Joined {formatDate(account.createdAt)}</span>
              </span>
              <span className="visit-cell">
                <PlanBadge role={account.role} />
                <span className="visit-sub">{planNote(account)}</span>
              </span>
              <span className="visit-cell col-seen">
                <span className="visit-main">{seenText(account.lastSeenAt)}</span>
                <span className="visit-sub">
                  {account.lastPlace ? `${placeText(account.lastPlace)} · ` : ""}
                  {account.devices} {account.devices === 1 ? "device" : "devices"}
                  {account.paidCheckouts > 0 && ` · ${account.paidCheckouts} paid`}
                </span>
              </span>
              <ChevronRight size={16} strokeWidth={1.75} className="muted" />
            </button>
          ))}
        </div>
      )}

      {data?.next && (
        <div className="visit-more">
          <Button onClick={loadMore} loading={loadingMore}>
            Load more members
          </Button>
        </div>
      )}

      <Dialog.Root open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          {editing && <PlanDialog account={editing} onClose={() => setEditing(null)} onSaved={onSaved} onIssued={onIssued} />}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
