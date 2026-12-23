// "Forgot your password?" Sends a one-time link to the company email and a 6-digit code to the phone.
// The answer is always the same, so nobody can use this page to find out who has an account.
import crypto from "node:crypto";
import express from "express";
import { one, q, log } from "../db.js";
import { Invalid, REQUIRED } from "../check.js";
import { hashPassword, passwordProblems } from "../auth.js";
import { canEmail, canSms, sendEmail, sendSms } from "../notify.js";

const r = express.Router();
export default r;

const MINUTES = 30, MAX_TRIES = 5;
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const EXPIRED = "This reset link or code is wrong or has expired. Ask for a new one.";

/** The one active account matching a username, company email or phone number, or nothing. */
async function findUser(who) {
  const s = String(who || "").trim().toLowerCase();
  if (!s) return null;
  const byName = await one("SELECT * FROM users WHERE is_active AND (username = $1 OR lower(email) = $1)", [s]);
  if (byName) return byName;
  const digits = s.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15 || /[a-z@]/.test(s)) return null;
  const rows = (await q(`SELECT * FROM users WHERE is_active AND length(regexp_replace(phone, '\\D', '', 'g')) >= 9
    AND right(regexp_replace(phone, '\\D', '', 'g'), 9) = $1`, [digits.slice(-9)])).rows;
  return rows.length === 1 ? rows[0] : null; // two people sharing a number: ask a partner instead
}

r.post("/forgot", async (req, res) => {
  const who = String(req.body.who || "").trim().slice(0, 160);
  if (!who) throw new Invalid({ who: REQUIRED });
  const answer = { ok: true, email: canEmail(), sms: canSms() };
  const recent = await one(`SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE lower(asked_for) = lower($1)) AS same
    FROM password_resets WHERE created_at > now() - interval '1 hour'`, [who]);
  if (recent.same >= 3 || recent.n >= 30) return res.json(answer);
  const u = await findUser(who);
  if (!u) return res.json(answer);
  const token = crypto.randomBytes(32).toString("base64url");
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
  const firm = await one("SELECT name FROM firm_settings WHERE id = 1");
  const link = `${req.protocol}://${req.get("host")}/reset?token=${token}`;
  const sent = [];
  if (u.email && canEmail()) {
    try {
      await sendEmail(u.email, `${firm.name}: reset your password`,
        `Someone asked to reset the password for ${u.username} on the ${firm.name} office system.\n\n`
        + `To choose a new password, open this link within ${MINUTES} minutes:\n${link}\n\n`
        + "If this was not you, ignore this email and tell a partner. Your password has not been changed.");
      sent.push("email");
    } catch (e) { console.error(`Reset email to ${u.email} failed: ${e.message}`); }
  }
  if (u.phone && canSms()) {
    try {
      await sendSms(u.phone, `${firm.name}: your password reset code is ${code}. It works for ${MINUTES} minutes. Do not share it.`);
      sent.push("sms");
    } catch (e) { console.error(`Reset SMS to ${u.phone} failed: ${e.message}`); }
  }
  await q(`INSERT INTO password_resets (user_id, token_hash, code_hash, sent_by, asked_for, expires_at)
    VALUES ($1, $2, $3, $4, $5, now() + interval '${MINUTES} minutes')`, [u.id, sha(token), sent.includes("sms") ? sha(code) : null, sent.join(","), who]);
  await log(u.id, sent.length ? `Asked for a password reset (sent by ${sent.join(" and ")})` : "Asked for a password reset (nothing could be sent: a partner must call)");
  res.json(answer);
});

/** Is this link still good? Shows whose password is being reset. */
r.get("/reset/:token", async (req, res) => {
  const row = await one(`SELECT u.username FROM password_resets p JOIN users u ON u.id = p.user_id
    WHERE p.token_hash = $1 AND p.used_at IS NULL AND p.expires_at > now() AND u.is_active`, [sha(req.params.token)]);
  res.json(row ? { ok: true, username: row.username } : { ok: false, error: EXPIRED });
});

r.post("/reset", async (req, res) => {
  const b = req.body, errors = {};
  let row, u;
  if (b.token) {
    row = await one("SELECT * FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()", [sha(b.token)]);
  } else {
    if (!String(b.who || "").trim()) errors.who = REQUIRED;
    if (!String(b.code || "").trim()) errors.code = REQUIRED;
    if (Object.keys(errors).length) throw new Invalid(errors);
    u = await findUser(b.who);
    row = u && await one(`SELECT * FROM password_resets WHERE user_id = $1 AND code_hash IS NOT NULL AND used_at IS NULL
      AND expires_at > now() ORDER BY id DESC LIMIT 1`, [u.id]);
    if (row && row.attempts >= MAX_TRIES) row = null;
    if (row && sha(String(b.code).replace(/\D/g, "")) !== row.code_hash) {
      await q("UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1", [row.id]);
      throw new Invalid({ code: row.attempts + 1 >= MAX_TRIES ? "Too many wrong codes. Ask for a new one." : "That code is not right. Check the text message and try again." });
    }
  }
  if (!row) throw new Invalid({ _: EXPIRED });
  u = await one("SELECT * FROM users WHERE id = $1 AND is_active", [row.user_id]);
  if (!u) throw new Invalid({ _: EXPIRED });
  const p1 = String(b.new_password1 || ""), p2 = String(b.new_password2 || "");
  if (!p1) errors.new_password1 = REQUIRED;
  if (!p2) errors.new_password2 = REQUIRED;
  else if (p1 !== p2) errors.new_password2 = "The two password fields didn't match.";
  else { const problems = passwordProblems(p2, u); if (problems.length) errors.new_password2 = problems.join(" "); }
  if (Object.keys(errors).length) throw new Invalid(errors);
  // The person chose this password themselves, so they need not change it again. Every other session ends.
  await q("UPDATE users SET password = $1, must_change_password = false WHERE id = $2", [await hashPassword(p1), u.id]);
  await q("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [u.id]);
  await q("DELETE FROM login_failures WHERE username = $1", [u.username]);
  await log(u.id, `Reset own password by ${b.token ? "email link" : "text message code"}`);
  res.json({ ok: true, username: u.username });
});
