const { getPool, transaction } = require("./db");
const { InputError, trim, isOn } = require("./inputs");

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
  const { rows } = await getPool().query("SELECT * FROM pro_plans ORDER BY sort_order, id");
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
  await transaction(async (tx) => {
    await tx.query("DELETE FROM pro_plans WHERE id <> ALL(?)", [plans.map((plan) => plan.id)]);
    for (const [index, plan] of plans.entries()) {
      await tx.query(
        `INSERT INTO pro_plans (id, name, amount, original_amount, days, badge, is_featured, is_enabled, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, amount = EXCLUDED.amount, original_amount = EXCLUDED.original_amount,
           days = EXCLUDED.days, badge = EXCLUDED.badge, is_featured = EXCLUDED.is_featured, is_enabled = EXCLUDED.is_enabled,
           sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
        [plan.id, plan.name, plan.amount, plan.originalAmount, plan.days, plan.badge, plan.featured, plan.enabled, index]
      );
    }
  });
  return list();
}

module.exports = { list, replaceAll };
