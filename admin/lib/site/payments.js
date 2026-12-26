// Dodo's payment webhook: turns a paid checkout into Pro. The server's lib/pro.js does the same when the buyer returns
// to the site; the lock on the checkout's row keeps the two from granting it twice.
const crypto = require("node:crypto");
const { getPool, transaction } = require("./db");

const API_KEY = (process.env.DODO_API_KEY || "").trim();
const WEBHOOK_SECRET = (process.env.DODO_WEBHOOK_SECRET || "").trim();
const API_BASE = `https://${API_KEY.startsWith("dodo_live_") ? "live" : "test"}.dodopayments.com`;

const REQUEST_TIMEOUT_MS = 15000;
const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

// Checkouts made before pro_checkouts stored their days were for these plans.
const LEGACY_PLAN_DAYS = { week: 14, month: 30, quarter: 90, lifetime: null };

const configured = () => Boolean(API_KEY && WEBHOOK_SECRET);

/** Standard Webhooks signature: HMAC-SHA256 over "id.timestamp.body" with the base64 secret after "whsec_". */
function verifyWebhook(headers, rawBody) {
  const id = headers["webhook-id"];
  const timestamp = Number(headers["webhook-timestamp"]);
  if (!configured() || !id || !timestamp) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const key = Buffer.from(WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${headers["webhook-timestamp"]}.${rawBody}`).digest();
  return String(headers["webhook-signature"] || "").split(" ").some((entry) => {
    const [version, signature] = entry.split(",");
    if (version !== "v1" || !signature) return false;
    const given = Buffer.from(signature, "base64");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

async function dodo(path) {
  const response = await fetch(API_BASE + path, {
    headers: { Authorization: `Bearer ${API_KEY}`, Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Dodo GET ${path} answered HTTP ${response.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}

/** The days a paid checkout grants, null for lifetime. */
function checkoutDays({ days, plan }) {
  if (days !== null) return days || null;
  if (Object.hasOwn(LEGACY_PLAN_DAYS, plan)) return LEGACY_PLAN_DAYS[plan];
  throw new Error(`unknown plan ${plan}`);
}

// Adds to any time left; Pro that never ends stays as it is.
async function grantPro(tx, accountKey, days) {
  const { rows: [account] } = await tx.query("SELECT role, pro_until FROM accounts WHERE account_key = ? FOR UPDATE", [accountKey]);
  if (!account) return console.error("payments: a paid checkout's account no longer exists");
  if (account.role === "pro" && !account.pro_until) return;
  const left = account.role === "pro" ? new Date(account.pro_until).getTime() : 0;
  const proUntil = days === null ? null : new Date(Math.max(left, Date.now()) + days * DAY_MS);
  await tx.query("UPDATE accounts SET role = 'pro', pro_until = ? WHERE account_key = ?", [proUntil, accountKey]);
}

/** Grants the checkout `ref` once Dodo's API confirms its payment. Safe to call any number of times. */
async function settle(ref) {
  const { rows: [checkout] } = await getPool().query("SELECT session_id, status FROM pro_checkouts WHERE ref = ?", [ref]);
  if (!checkout?.session_id || checkout.status !== "pending") return;

  // Found through our own checkout session: a buyer can put any `ref` on a payment of their own.
  const session = await dodo(`/checkouts/${encodeURIComponent(checkout.session_id)}`);
  if (!session.payment_id) return;
  const payment = await dodo(`/payments/${encodeURIComponent(session.payment_id)}`);
  if (payment.metadata?.ref !== ref || payment.status !== "succeeded") return;
  if (payment.currency !== "USD" && payment.settlement_currency !== "USD") {
    console.error(`payments: ${payment.payment_id} settled in ${payment.settlement_currency}, not USD; not granted`);
    return;
  }

  await transaction(async (tx) => {
    const { rows: [locked] } = await tx.query("SELECT account_key, plan, days, status FROM pro_checkouts WHERE ref = ? FOR UPDATE", [ref]);
    if (locked.status !== "pending") return;
    await grantPro(tx, locked.account_key, checkoutDays(locked));
    await tx.query("UPDATE pro_checkouts SET status = 'paid', payment_id = ?, paid_at = NOW() WHERE ref = ?", [payment.payment_id, ref]);
    console.log(`payments: ${locked.plan} granted for checkout ${ref}`);
  });
}

// Payments for the business's other products arrive here too; they carry no ref of ours.
async function handleWebhook(event) {
  if (!String(event?.type || "").startsWith("payment.")) return;
  const ref = event.data?.metadata?.ref;
  if (typeof ref === "string" && ref) await settle(ref);
}

module.exports = { configured, verifyWebhook, handleWebhook };
