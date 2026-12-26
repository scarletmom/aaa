const { getPool } = require("./db");

const LIST_TTL_MS = 30 * 1000;

// Served if the database can't be read before the first load; the schema starts new databases with the same plans.
// Amounts in US cents; days null is lifetime.
const DEFAULT_PLANS = [
  { id: "month", name: "1 month", amount: 159, originalAmount: null, days: 30, badge: "", featured: false },
  { id: "quarter", name: "3 months", amount: 299, originalAmount: null, days: 90, badge: "", featured: false },
  { id: "lifetime", name: "Lifetime", amount: 999, originalAmount: null, days: null, badge: "Best value", featured: true },
];

const toPlan = (row) => ({
  id: row.id,
  name: row.name,
  amount: Number(row.amount),
  originalAmount: row.original_amount === null ? null : Number(row.original_amount),
  days: row.days === null ? null : Number(row.days),
  badge: row.badge || "",
  featured: Boolean(row.is_featured),
});

async function loadEnabled() {
  const { rows } = await getPool().query("SELECT * FROM pro_plans WHERE is_enabled ORDER BY sort_order, id");
  return rows.map(toPlan);
}

// Admin edits show up within LIST_TTL_MS. A failed refresh keeps serving the last list.
let cached = null;
let loading = null;

/** The plans on sale, in display order. */
async function listEnabled() {
  if (cached && Date.now() - cached.loadedAt < LIST_TTL_MS) return cached.plans;
  loading ||= loadEnabled()
    .then((plans) => {
      cached = { plans, loadedAt: Date.now() };
      return plans;
    })
    .catch((err) => {
      console.error(`pro plans refresh failed: ${err.message}`);
      cached = { plans: cached?.plans ?? DEFAULT_PLANS, loadedAt: Date.now() };
      return cached.plans;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

module.exports = { listEnabled };
