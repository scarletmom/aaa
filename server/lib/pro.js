const crypto = require("node:crypto");
const { config } = require("./config");
const { getPool } = require("./db");
const accounts = require("./accounts");

const proPlans = require("./proPlans");

// Checkouts made before pro_checkouts stored their days were for these plans, priced in code back then.
const LEGACY_PLAN_DAYS = { week: 14, month: 30, quarter: 90, lifetime: null };

/** The days a paid checkout grants (null for lifetime), stored when it started so admin edits can't change it. */
function checkoutDays(checkout) {
  if (checkout.days !== null) return checkout.days || null;
  if (Object.hasOwn(LEGACY_PLAN_DAYS, checkout.plan)) return LEGACY_PLAN_DAYS[checkout.plan];
  throw new Error(`unknown plan ${checkout.plan}`);
}

const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;

// Longer timed plans show how much they save against buying the shortest one again and again.
function savingsBadge(plan, plans) {
  const timed = plans.filter((other) => other.days);
  if (!plan.days || !timed.length) return null;
  const shortest = timed.reduce((a, b) => (b.days < a.days ? b : a));
  if (plan === shortest) return null;
  const percent = Math.floor((1 - plan.amount / ((shortest.amount * plan.days) / shortest.days)) * 100);
  return percent >= 5 ? `Save ${percent}%` : null;
}

function discountBadge(plan) {
  if (!plan.originalAmount || plan.originalAmount <= plan.amount) return null;
  const percent = Math.floor((1 - plan.amount / plan.originalAmount) * 100);
  return percent >= 1 ? `${percent}% off` : null;
}

/** The plans as the blogsite shows them, in display order. */
async function listPlans() {
  const plans = await proPlans.listEnabled();
  return plans.map((plan) => {
    const price = dollars(plan.amount);
    const badge = plan.badge || discountBadge(plan) || savingsBadge(plan, plans);
    return {
      id: plan.id,
      name: plan.name,
      price,
      ...(plan.originalAmount > plan.amount && { originalPrice: dollars(plan.originalAmount) }),
      period: plan.days ? `${plan.days} days of Pro` : "Pay once, Pro forever",
      cta: `Get ${plan.name.toLowerCase()} for ${price}`,
      ...(badge && { badge }),
      ...(plan.featured && { featured: true }),
    };
  });
}

const REQUEST_TIMEOUT_MS = 15000;
const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

// Our record of each checkout. Dodo only ever sees `ref`, never the account number (the login secret).
const CREATE_CHECKOUTS = `
CREATE TABLE IF NOT EXISTS pro_checkouts (
  ref             CHAR(16)     NOT NULL,
  account_key     CHAR(64)     NOT NULL,
  plan            VARCHAR(16)  NOT NULL,
  amount          INT          NOT NULL,
  session_id      VARCHAR(64)  NULL,
  payment_id      VARCHAR(64)  NULL,
  status          VARCHAR(16)  NOT NULL DEFAULT 'pending',
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at         DATETIME(3)  NULL,
  PRIMARY KEY (ref),
  UNIQUE KEY pro_checkouts_payment (payment_id),
  KEY pro_checkouts_session (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

class ProError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const enabled = () => Boolean(config.dodo.apiKey);
const apiBase = () => (config.dodo.apiKey.startsWith("dodo_live_") ? "https://live.dodopayments.com" : "https://test.dodopayments.com");

async function addDaysColumn() {
  const [rows] = await getPool().query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pro_checkouts' AND COLUMN_NAME = 'days' LIMIT 1"
  );
  if (rows.length) return;
  // 0 is lifetime; NULL marks a checkout from before plans were edited in the admin.
  await getPool()
    .query("ALTER TABLE pro_checkouts ADD COLUMN days INT UNSIGNED NULL AFTER amount")
    .catch((err) => {
      if (err.code !== "ER_DUP_FIELDNAME") throw err;
    });
}

async function start() {
  await getPool().query(CREATE_CHECKOUTS);
  await addDaysColumn();
  await proPlans.ensureTable();
}

async function dodo(path, { method = "GET", body } = {}) {
  const response = await fetch(apiBase() + path, {
    method,
    headers: {
      Authorization: `Bearer ${config.dodo.apiKey}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Dodo ${method} ${path} answered HTTP ${response.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}

/** Starts a Dodo checkout for `planId` and returns the page to send the buyer to. */
async function createCheckout(account, planId) {
  if (!enabled()) throw new ProError("Payments aren't open yet. Please try again soon.", 503, "payments_off");
  const plan = (await proPlans.listEnabled()).find((p) => p.id === planId);
  if (!plan) throw new ProError("That plan isn't on sale any more. Please choose again.", 400, "bad_plan");
  if (account.role === accounts.ROLES.memberPro && !account.proUntil) {
    throw new ProError("Your account already has Pro for good.", 409, "already_pro");
  }

  const ref = crypto.randomBytes(12).toString("base64url");
  await getPool().execute("INSERT INTO pro_checkouts (ref, account_key, plan, amount, days) VALUES (?, ?, ?, ?, ?)", [
    ref,
    account.key,
    planId,
    plan.amount,
    plan.days ?? 0,
  ]);
  const session = await dodo("/checkouts", {
    method: "POST",
    body: {
      product_cart: [{ product_id: config.dodo.productId, quantity: 1, amount: plan.amount }],
      return_url: new URL(`videos/?pro=${ref}`, config.newsSite).href,
      metadata: { ref, plan: planId },
    },
  });
  if (!session.checkout_url) throw new Error("Dodo returned no checkout_url");
  await getPool().execute("UPDATE pro_checkouts SET session_id = ? WHERE ref = ?", [session.session_id || null, ref]);
  return session.checkout_url;
}

/** Standard Webhooks signature: HMAC-SHA256 over "id.timestamp.body" with the base64 secret after "whsec_". */
function verifyWebhook(headers, rawBody) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  const signatures = String(headers["webhook-signature"] || "");
  if (!config.dodo.webhookSecret || !id || !timestamp || !signatures) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const key = Buffer.from(config.dodo.webhookSecret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();
  return signatures.split(" ").some((entry) => {
    const [version, signature] = entry.split(",");
    if (version !== "v1" || !signature) return false;
    const given = Buffer.from(signature, "base64");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

// Dodo's statuses that end a payment without money taken.
const FAILED_STATUSES = new Set(["failed", "cancelled"]);

/** Dodo's own view of a checkout: its payment if one was made, read from the API rather than trusted from a URL or webhook. */
async function dodoPaymentFor(checkout) {
  if (!checkout.session_id) return null;
  const session = await dodo(`/checkouts/${encodeURIComponent(checkout.session_id)}`);
  return session.payment_id ? dodo(`/payments/${encodeURIComponent(session.payment_id)}`) : null;
}

// Adaptive pricing can charge the buyer in their own currency; the settlement amount is then in USD.
function usdCents(payment) {
  if (payment.currency === "USD") return Number(payment.total_amount);
  if (payment.settlement_currency === "USD") return Number(payment.settlement_amount);
  return null;
}

/**
 * Asks Dodo how the checkout `ref` went and grants its plan once it succeeded. Safe to call any number of times,
 * from the buyer's return or from the webhook. Resolves to "paid", "pending", "unpaid" (no payment made) or "failed".
 */
async function settle(ref) {
  const [rows] = await getPool().execute("SELECT * FROM pro_checkouts WHERE ref = ?", [ref]);
  const checkout = rows[0];
  if (!checkout) return "failed";
  if (checkout.status !== "pending") return checkout.status;

  // Ask Dodo before taking the row lock: never hold a lock across a network call.
  const payment = await dodoPaymentFor(checkout);
  if (!payment) return "unpaid";
  if (payment.metadata?.ref !== ref) return "failed";
  // Not stored: the buyer can retry a declined card on the same checkout.
  if (FAILED_STATUSES.has(payment.status)) return "failed";
  if (payment.status !== "succeeded") return "pending";
  const paid = usdCents(payment);
  if (paid === null) {
    console.error(`pro: payment ${payment.payment_id} settled in ${payment.settlement_currency}, not USD; not granted`);
    return "pending";
  }

  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [locked] = await connection.execute("SELECT account_key, plan, days, status FROM pro_checkouts WHERE ref = ? FOR UPDATE", [ref]);
    if (locked[0].status !== "pending") {
      await connection.rollback();
      return locked[0].status;
    }
    await accounts.grantPro(connection, locked[0].account_key, checkoutDays(locked[0]));
    await connection.execute("UPDATE pro_checkouts SET status = 'paid', payment_id = ?, paid_at = NOW(3) WHERE ref = ?", [
      payment.payment_id,
      ref,
    ]);
    await connection.commit();
    console.log(`pro: ${locked[0].plan} granted for checkout ${ref} (${paid}¢ USD)`);
    return "paid";
  } catch (err) {
    await connection.rollback().catch(() => {});
    throw err;
  } finally {
    connection.release();
  }
}

/** The buyer's own check after returning from Dodo; only the account that started the checkout may ask. */
async function confirm(account, ref) {
  if (!enabled()) throw new ProError("Payments aren't open yet. Please try again soon.", 503, "payments_off");
  const [rows] = await getPool().execute("SELECT account_key FROM pro_checkouts WHERE ref = ?", [String(ref)]);
  if (!rows.length || rows[0].account_key !== account.key) {
    throw new ProError("That checkout wasn't found.", 404, "checkout_not_found");
  }
  return settle(String(ref));
}

// Payments from the business's other products reach this webhook too; they carry no ref of ours.
async function handleWebhook(event) {
  if (!String(event?.type || "").startsWith("payment.")) return;
  const ref = event.data?.metadata?.ref;
  if (typeof ref === "string" && ref) await settle(ref);
}

module.exports = { listPlans, ProError, enabled, start, createCheckout, confirm, verifyWebhook, handleWebhook };
