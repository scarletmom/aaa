const { getPool, transaction, oncePerDatabase } = require("./db");
const { InputError, trim, isOn } = require("./inputs");

// The videos server creates the same table and seeds the same plans; whichever starts first on a database does it.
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

const DEFAULT_PLANS = [
  ["month", "1 month", 159, null, 30, "", 0, 0],
  ["quarter", "3 months", 299, null, 90, "", 0, 1],
  ["lifetime", "Lifetime", 999, null, null, "Best value", 1, 2],
];

const ensureTable = oncePerDatabase(async () => {
  await getPool().query(CREATE_PRO_PLANS);
  const [rows] = await getPool().query("SELECT 1 FROM pro_plans LIMIT 1");
  if (rows.length) return;
  await getPool().query(
    "INSERT IGNORE INTO pro_plans (id, name, amount, original_amount, days, badge, is_featured, sort_order) VALUES ?",
    [DEFAULT_PLANS]
  );
});

const MAX_PLANS = 8;
const MAX_CENTS = 100000;
const MAX_DAYS = 3650;
const PLAN_ID = /^[a-z0-9-]{1,16}$/;

const toPlan = (row) => ({
  id: row.id,
  name: row.name,
  amount: Number(row.amount),
  originalAmount: row.original_amount === null ? null : Number(row.original_amount),
  days: row.days === null ? null : Number(row.days),
  badge: row.badge || "",
  featured: Boolean(row.is_featured),
  enabled: Boolean(row.is_enabled),
});

async function list() {
  await ensureTable();
  const [rows] = await getPool().query("SELECT * FROM pro_plans ORDER BY sort_order, id");
  return rows.map(toPlan);
}

/** "$1.59", "1.59" or "2" as cents; NaN when it isn't a price. */
function parseCents(value) {
  const text = trim(value, 16).replace(/^\$/, "");
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN;
  return Math.round(Number(text) * 100);
}

function slugFor(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 12) || "plan";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Checks the whole list the editor sends; errors are keyed "<row>.<field>" so the page can show them in place. */
function plansInput(body) {
  const given = Array.isArray(body?.plans) ? body.plans : [];
  const errors = {};
  if (!given.length) errors.plans = "Keep at least one plan.";
  if (given.length > MAX_PLANS) errors.plans = `Up to ${MAX_PLANS} plans.`;

  const taken = new Set(given.map((plan) => String(plan?.id || "")).filter((id) => PLAN_ID.test(id)));
  let featuredSeen = false;
  const plans = given.slice(0, MAX_PLANS).map((plan, index) => {
    const at = (field, message) => (errors[`${index}.${field}`] = message);
    const name = trim(plan?.name, 40);
    const amount = parseCents(plan?.price);
    const originalAmount = parseCents(plan?.originalPrice);
    const daysText = trim(plan?.days, 6);
    const days = daysText ? Number(daysText) : null;

    if (!name) at("name", "Name is required.");
    if (amount === null) at("price", "Price is required.");
    else if (Number.isNaN(amount) || amount < 1 || amount > MAX_CENTS) at("price", "Use a price like 1.59, up to 1000.");
    if (Number.isNaN(originalAmount) || originalAmount > MAX_CENTS) at("originalPrice", "Use a price like 2.99, or leave it empty.");
    else if (originalAmount !== null && amount > 0 && originalAmount <= amount) at("originalPrice", "Must be more than the price.");
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)) at("days", `Whole days from 1 to ${MAX_DAYS}, or empty for lifetime.`);

    let id = String(plan?.id || "");
    if (!PLAN_ID.test(id)) {
      id = slugFor(name, taken);
      taken.add(id);
    }
    const featured = isOn(plan?.featured) && !featuredSeen;
    featuredSeen ||= featured;
    return { id, name, amount, originalAmount, days, badge: trim(plan?.badge, 24), featured, enabled: isOn(plan?.enabled) };
  });
  if (!errors.plans && plans.length && !plans.some((plan) => plan.enabled)) errors.plans = "Keep at least one plan on sale.";
  if (Object.keys(errors).length) throw new InputError(errors);
  return plans;
}

/**
 * Makes the table exactly this list, in this order. Removing a plan is safe: each checkout keeps the days it was
 * started with, so a buyer who is still paying for a removed plan still gets it.
 */
async function replaceAll(body) {
  const plans = plansInput(body);
  await ensureTable();
  await transaction(async (connection) => {
    await connection.query("DELETE FROM pro_plans WHERE id NOT IN (?)", [plans.map((plan) => plan.id)]);
    for (const [index, plan] of plans.entries()) {
      await connection.query(
        `INSERT INTO pro_plans (id, name, amount, original_amount, days, badge, is_featured, is_enabled, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), amount = VALUES(amount), original_amount = VALUES(original_amount),
           days = VALUES(days), badge = VALUES(badge), is_featured = VALUES(is_featured), is_enabled = VALUES(is_enabled),
           sort_order = VALUES(sort_order)`,
        [plan.id, plan.name, plan.amount, plan.originalAmount, plan.days, plan.badge, plan.featured ? 1 : 0, plan.enabled ? 1 : 0, index]
      );
    }
  });
  return list();
}

module.exports = { list, replaceAll };
