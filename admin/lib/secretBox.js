// AES-256-GCM with the key from SECRETS_KEY, which stays out of the database, so a copy of the
// database alone can't reveal what is stored with it (workflow variables, workspace database URLs).
const crypto = require("node:crypto");

const FORMAT = "v1";

// Any passphrase works; hashing it gives the 32 bytes AES-256 needs.
function masterKey() {
  const raw = String(process.env.SECRETS_KEY || "").trim();
  return raw ? crypto.createHash("sha256").update(raw).digest() : null;
}

// The name is authenticated data, so a value moved onto another name fails to decrypt.
function encrypt(name, value, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(name));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [FORMAT, iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

function decrypt(name, blob, key) {
  const [format, iv, tag, data] = String(blob).split(":");
  if (format !== FORMAT || !data) throw new Error("Unknown format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAAD(Buffer.from(name));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

module.exports = { masterKey, encrypt, decrypt };
