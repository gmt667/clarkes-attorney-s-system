// Two-factor sign-in, for staff who turn it on: after the password, a 6-digit code from an app on their phone
// (Google Authenticator, Microsoft Authenticator and others). The codes follow RFC 6238.
import crypto from "node:crypto";
import express from "express";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { config } from "./config.js";
import { one, q, tx, log } from "./db.js";
import { Invalid, REQUIRED } from "./check.js";

const STEP = 30, B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BACKUPS = 8, SETUP_MINUTES = 15;
export const WRONG_CODE = "That code is not right. Check the newest code in your app and try again.";

export function base32(buf) {
  let bits = "", out = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}
function unbase32(s) {
  let bits = "";
  for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) || []).map(b => parseInt(b, 2)));
}
export function totp(secret, step = Math.floor(Date.now() / 1000 / STEP)) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", unbase32(secret)).update(msg).digest(), at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, "0");
}
/** The time step a code belongs to, or null. Phones may be half a minute out, so the steps either side count too. */
function stepOf(secret, code) {
  const now = Math.floor(Date.now() / 1000 / STEP);
  return [now, now - 1, now + 1].find(s => crypto.timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code))) ?? null;
}

// The secret is stored encrypted, so a copy of the database alone cannot make codes.
const key = () => crypto.createHash("sha256").update(`two-factor:${config.SECRET_KEY}`).digest();
export function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function open(sealed) {
  try {
    const b = Buffer.from(sealed, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { return null; }
}

const clean = code => String(code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const sha = s => crypto.createHash("sha256").update(s).digest("hex");

/** Checks a code from the app, or a backup code. Each works once. */
export async function checkCode(userId, typed) {
  const code = clean(typed);
  const u = await one("SELECT totp_secret FROM users WHERE id = $1", [userId]);
  if (/^\d{6}$/.test(code)) {
    const secret = u?.totp_secret && open(u.totp_secret), step = secret ? stepOf(secret, code) : null;
    if (step === null) return null;
    // One statement, so the same code cannot be used twice, even at the same moment
    return (await q("UPDATE users SET totp_step = $1 WHERE id = $2 AND totp_step < $1", [step, userId])).rowCount ? "app" : null;
  }
  if (!/^[a-z0-9]{10}$/.test(code)) return null;
  return (await q("DELETE FROM backup_codes WHERE user_id = $1 AND code_hash = $2", [userId, sha(code)])).rowCount ? "backup" : null;
}

async function needPassword(req) {
  const pw = String(req.body.password || "");
  if (!pw) throw new Invalid({ password: REQUIRED });
  const u = await one("SELECT password FROM users WHERE id = $1", [req.user.id]);
  if (!(await bcrypt.compare(pw, u.password))) throw new Invalid({ password: "That is not your password." });
}

export async function turnOff(userId) {
  await tx(async () => {
    await q("UPDATE users SET totp_secret = NULL, totp_step = 0 WHERE id = $1", [userId]);
    await q("DELETE FROM backup_codes WHERE user_id = $1", [userId]);
  });
}

const r = express.Router();
export default r;

r.get("/two-factor", async (req, res) => {
  const { n } = await one("SELECT COUNT(*) AS n FROM backup_codes WHERE user_id = $1", [req.user.id]);
  res.json({ on: req.user.two_factor, backup_codes: n });
});

/** Step 1: their password again, then a new secret to scan. Nothing changes until step 2 proves the phone has it. */
r.post("/two-factor/start", async (req, res) => {
  if (req.user.two_factor) throw new Invalid({ _: "It is already on." });
  await needPassword(req);
  const secret = base32(crypto.randomBytes(20));
  req.session.totp = { sealed: seal(secret), at: Date.now() };
  const name = encodeURIComponent("Clarkes Office");
  const url = `otpauth://totp/${name}:${encodeURIComponent(req.user.username)}?secret=${secret}&issuer=${name}`;
  res.json({ secret: secret.match(/.{4}/g).join(" "), qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }) });
});

/** Step 2: a code from the phone turns it on, and gives the backup codes once. */
r.post("/two-factor/confirm", async (req, res) => {
  const s = req.session.totp;
  if (!s || Date.now() - s.at > SETUP_MINUTES * 60000) throw new Invalid({ _: "That took too long. Start again." });
  const code = clean(req.body.code), secret = open(s.sealed);
  const step = /^\d{6}$/.test(code) && secret ? stepOf(secret, code) : null;
  if (step === null) throw new Invalid({ code: WRONG_CODE });
  const codes = Array.from({ length: BACKUPS }, () => base32(crypto.randomBytes(7)).slice(0, 10).toLowerCase());
  await tx(async () => {
    await q("UPDATE users SET totp_secret = $1, totp_step = $2 WHERE id = $3", [s.sealed, step, req.user.id]);
    await q("DELETE FROM backup_codes WHERE user_id = $1", [req.user.id]);
    for (const c of codes) await q("INSERT INTO backup_codes (user_id, code_hash) VALUES ($1, $2)", [req.user.id, sha(c)]);
    await log(req.user.id, "Turned on two-factor sign-in");
  });
  delete req.session.totp;
  res.json({ codes: codes.map(c => `${c.slice(0, 5)}-${c.slice(5)}`) });
});

r.post("/two-factor/off", async (req, res) => {
  await needPassword(req);
  await turnOff(req.user.id);
  await log(req.user.id, "Turned off own two-factor sign-in");
  res.json({ ok: true });
});
