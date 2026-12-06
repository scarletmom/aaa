const { getPool } = require("./db");

const LIST_TTL_MS = 30 * 1000;

// The admin (linkproxy) creates the same table; whichever starts first on a database makes it and seeds these.
const CREATE_PRO_PLANS = `
CREATE TABLE IF NOT EXISTS pro_plans (
  id               VARCHAR(16)   NOT NULL,
  name             VARCHAR(40)   NOT NULL,
  amount           INT UNSIGNED  NOT NULL,
  original_amount  INT UNSIGNED  NULL,
  days             INT UNSIGNED  NULL,
  badge            VARCHAR(24)   NOT NULL DEFAULT '',
  is_featured      TINYINT(1)    NOT NULL DEFAULT 0,
  is_enabled       TINYINT(1)    NOT NULL DEFAULT 1,
  sort_order       INT           NOT NULL DEFAULT 0,
  updated_at       TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

// Amounts in US cents; days null is lifetime. Also served if the database can't be read before the first load.
const DEFAULT_PLANS = [
  { id: "month", name: "1 month", amount: 159, originalAmount: null, days: 30, badge: "", featured: false },
  { id: "quarter", name: "3 months", amount: 299, originalAmount: null, days: 90, badge: "", featured: false },
  { id: "lifetime", name: "Lifetime", amount: 999, originalAmount: null, days: null, badge: "Best value", featured: true },
];

async function seedDefaults() {
  const [rows] = await getPool().query("SELECT 1 FROM pro_plans LIMIT 1");
  if (rows.length) return;
  await getPool().query(
    "INSERT IGNORE INTO pro_plans (id, name, amount, original_amount, days, badge, is_featured, sort_order) VALUES ?",
    [DEFAULT_PLANS.map((p, index) => [p.id, p.name, p.amount, p.originalAmount, p.days, p.badge, p.featured ? 1 : 0, index])]
  );
}

let tableReady = null;
function ensureTable() {
  tableReady ||= getPool()
    .query(CREATE_PRO_PLANS)
    .then(seedDefaults)
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
}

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
  await ensureTable();
  const [rows] = await getPool().query("SELECT * FROM pro_plans WHERE is_enabled = 1 ORDER BY sort_order, id");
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

module.exports = { listEnabled, ensureTable };
