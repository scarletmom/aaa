import { Copy, Crown } from "lucide-react";
import { useFeedback } from "./overlays.jsx";

export const PLANS = [
  { value: "member", label: "Member", perk: "Can't watch videos" },
  { value: "member-lite", label: "Member Lite", perk: "Watches videos, with ads" },
  { value: "member-pro", label: "Member Pro", perk: "Watches videos, no ads" },
];

export const PLAN_LABELS = Object.fromEntries(PLANS.map((plan) => [plan.value, plan.label]));

export function PlanBadge({ role }) {
  return (
    <span className={`plan-badge is-${role}`}>
      {role === "member-pro" && <Crown size={12} strokeWidth={2} />}
      {PLAN_LABELS[role] || role}
    </span>
  );
}

export const visitsPath = (publicId) => `/visits?user=${encodeURIComponent(publicId)}`;

/** The member's public id, the one Visits filters by (`?user=`), with a copy button. */
export function UserId({ id }) {
  const { toast } = useFeedback();
  const copy = async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(id);
      toast("User ID copied");
    } catch {
      toast("Couldn't copy the user ID", "error");
    }
  };
  return (
    <span className="user-id">
      <span className="user-id-label">User ID</span>
      <span className="user-id-value mono">{id}</span>
      <button type="button" className="user-id-copy" aria-label="Copy user ID" title="Copy user ID" onClick={copy}>
        <Copy size={13} strokeWidth={1.75} />
      </button>
    </span>
  );
}
