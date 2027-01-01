// Staff accounts, firm settings and the activity log. The administrator and partners only.
import express from "express";
import { all, one, q, tx, params, paged, log } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId } from "../check.js";
import { activityVis, allow } from "../access.js";
import { hashPassword, passwordProblems, tempPassword } from "../auth.js";
import { turnOff } from "../twofactor.js";
import { config } from "../config.js";
import { ROLES, abilities, label, values } from "../../shared/choices.js";
import { LANGUAGES, PARTS, WORDS } from "../../shared/languages.js";

const r = express.Router();
export default r;
const admin = allow("administers"), settings = allow("managesSettings"), staffAdmin = allow("managesStaff");

const TOP = ["partner", "admin"];
// IT is the outside hosting account. It is made and changed only on the server (npm run add-staff), never through these pages,
// and the firm's own people (partners and administrators) do not see it here. So no role may manage an 'it' account from the web.
const webManaged = role => role !== "it";
/** Each side looks after the accounts it should: IT not the firm's leaders, the firm not IT. */
function mayManage(me, role) {
  if (!webManaged(role)) throw new HttpError(403, "This account is looked after on the server, not from here.");
  if (!me.can.administers && TOP.includes(role)) throw new HttpError(403, "Only an administrator or partner can change this account.");
}
/** The accounts this person may see on the Staff page and in the activity log. IT accounts are left out for everyone here. */
const visibleStaff = () => "role <> 'it'";

const STAFF = "SELECT id, username, first_name, last_name, email, phone, role, is_active, must_change_password, last_login, totp_secret IS NOT NULL AS two_factor, uname(u) AS name FROM users u";
const staffOut = s => ({ ...s, role_label: label(ROLES, s.role) });

r.get("/staff", staffAdmin, async (req, res) => {
  res.json({ staff: (await all(`${STAFF} WHERE ${visibleStaff()} ORDER BY is_active DESC, first_name, last_name, username`)).map(staffOut) });
});

async function staffById(rawId) {
  const id = toId(rawId);
  const s = id && (await one(`${STAFF} WHERE id = $1 AND ${visibleStaff()}`, [id]));
  if (!s) throw notFound();
  return s;
}

/** True if anything on file points at this person (clients, cases, notes, documents, dates, invoices, payments...). */
async function hasWork(id) {
  // Read from the database itself, so a table added later is checked too. The log does not count,
  // nor does what is deleted with the account: notices, reset links, page visits.
  const refs = await all(`SELECT c.conrelid::regclass::text AS tbl, quote_ident(a.attname) AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass
      AND c.confdeltype <> 'c' AND c.conrelid <> 'audit_log'::regclass`);
  for (const { tbl, col } of refs) if (await one(`SELECT 1 FROM ${tbl} WHERE ${col} = $1 LIMIT 1`, [id])) return true;
  return false;
}

r.get("/staff/:id", staffAdmin, async (req, res) => {
  const s = await staffById(req.params.id);
  res.json({ staff: { ...staffOut(s), locked: !req.user.can.administers && TOP.includes(s.role), can_delete: s.id !== req.user.id && !(await hasWork(s.id)) } });
});

/** A new temporary password, shown once. They must choose their own at next sign-in; other sign-ins end. */
r.post("/staff/:id/password", staffAdmin, async (req, res) => {
  const s = await staffById(req.params.id);
  mayManage(req.user, s.role);
  if (s.id === req.user.id) throw new HttpError(400, "Change your own password from Change password in your menu.");
  const pw = tempPassword(s);
  await q("UPDATE users SET password = $1, must_change_password = true WHERE id = $2", [await hashPassword(pw), s.id]);
  await q("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [s.id]);
  await q("DELETE FROM login_failures WHERE username = $1", [s.username]); // also lifts a sign-in lock
  await log(req.user.id, `Reset the password of staff account ${s.username}`);
  res.json({ staff: staffOut(s), password: pw });
});

/** For someone who lost their phone and their backup codes. */
r.post("/staff/:id/two-factor-off", staffAdmin, async (req, res) => {
  const s = await staffById(req.params.id);
  mayManage(req.user, s.role);
  if (s.id === req.user.id) throw new HttpError(400, "Turn off your own from Two-factor sign-in in your menu.");
  await turnOff(s.id);
  await log(req.user.id, `Turned off two-factor sign-in for staff account ${s.username}`);
  res.json({ message: `${s.name} can now sign in with only the password. Ask them to turn two-factor sign-in on again.` });
});

r.post(["/staff/:id/suspend", "/staff/:id/reactivate"], staffAdmin, async (req, res) => {
  const s = await staffById(req.params.id);
  const on = req.path.endsWith("/reactivate");
  mayManage(req.user, s.role);
  if (s.id === req.user.id) throw new HttpError(400, "You cannot suspend your own account.");
  if (on && s.email && await emailTaken(s.email, s.id)) throw new HttpError(409, `${s.email} now belongs to another account. Change the email here first.`);
  await q("UPDATE users SET is_active = $1 WHERE id = $2", [on, s.id]);
  await log(req.user.id, `${on ? "Reactivated" : "Suspended"} staff account ${s.username}`);
  res.json({ message: on ? `${s.name} can sign in again.` : `${s.name} is suspended and signed out. Their work stays on file.` });
});

/** Only for an account with no work on file, such as one made by mistake. Anyone else is suspended instead. */
r.delete("/staff/:id", staffAdmin, async (req, res) => {
  const s = await staffById(req.params.id);
  mayManage(req.user, s.role);
  if (s.id === req.user.id) throw new HttpError(400, "You cannot delete your own account.");
  const refused = new HttpError(409, `${s.name} has work on file (clients, cases, documents, dates or invoices), so the account cannot be deleted. Suspend it instead.`);
  if (await hasWork(s.id)) throw refused;
  try {
    await tx(async () => {
      // Their lines in the activity log stay, marked with the deleted username.
      await q(`UPDATE audit_log SET user_id = NULL, action = left(action || ' (by ' || $2 || ', account since deleted)', 240) WHERE user_id = $1`, [s.id, s.username]);
      await q("DELETE FROM users WHERE id = $1", [s.id]);
      await log(req.user.id, `Deleted staff account ${s.username} (${label(ROLES, s.role)})`);
    });
  } catch (e) {
    if (e.code === "23503") throw refused; // work was added a moment ago
    throw e;
  }
  res.json({ message: `The account of ${s.name} is deleted.` });
});

const emailTaken = (email, id) => one("SELECT 1 FROM users WHERE is_active AND lower(email) = lower($1) AND id <> $2", [email, id || 0]);

async function saveStaff(req, existing) {
  const me = req.user;
  const f = new Form(req.body);
  f.str("first_name", { max: 150, required: true });
  f.str("last_name", { max: 150 });
  const username = f.str("username", { max: 150, required: true }).toLowerCase();
  f.data.username = username;
  if (username && !/^[\w.@+-]+$/.test(username)) f.err("username", "Use only letters, numbers and @ . + - _");
  else if (username && (await one("SELECT 1 FROM users WHERE username = $1 AND id <> $2", [username, existing?.id || 0])))
    f.err("username", "That username is taken.");
  f.choice("role", ROLES, { def: "lawyer" });
  if (!webManaged(f.data.role)) f.err("role", "The IT support account is set up on the server, not from here.");
  else if (!me.can.administers && TOP.includes(f.data.role)) f.err("role", "Only an administrator or partner can give this role.");
  if (existing && !webManaged(existing.role)) throw new HttpError(403, "This account is looked after on the server, not from here.");
  // Every account uses the person's company email, so reminders reach them and nobody signs up with a private address.
  const email = f.email("email").toLowerCase();
  f.data.email = email;
  const domain = config.COMPANY_EMAIL_DOMAIN;
  if (!email) f.err("email", `Enter their company email address, ending in @${domain}.`);
  else if (!f.errors.email && !email.endsWith(`@${domain}`)) f.err("email", `Use their company email address, ending in @${domain}.`);
  else if (await emailTaken(email, existing?.id)) // someone who has left does not keep the address
    f.err("email", "Another staff account already uses this email address.");
  f.str("phone", { max: 30 });
  f.bool("is_active");
  const pw = String(req.body.new_password || "");
  if (!existing && !pw) f.err("new_password", "This field is required.");
  if (pw) {
    const problems = passwordProblems(pw, f.data);
    if (problems.length) f.err("new_password", problems.join(" "));
  }
  if (existing && existing.id === me.id && ((me.can.administers ? !abilities(f.data.role).administers : f.data.role !== me.role) || !f.data.is_active))
    f.err("_", "You cannot change your own role or suspend yourself.");
  const d = f.done();
  const sets = ["first_name", "last_name", "username", "role", "email", "phone", "is_active"];
  const vals = sets.map(k => d[k]);
  let id = existing?.id;
  if (existing) {
    let extra = "";
    if (pw) { vals.push(await hashPassword(pw), existing.id !== me.id); extra = `, password = $${vals.length - 1}, must_change_password = $${vals.length}`; }
    vals.push(existing.id);
    await q(`UPDATE users SET ${sets.map((k, i) => `${k} = $${i + 1}`).join(", ")}${extra} WHERE id = $${vals.length}`, vals);
    if (pw) await q("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [existing.id]);
  } else {
    vals.push(await hashPassword(pw));
    id = (await one(`INSERT INTO users (${sets.join(", ")}, password, must_change_password) VALUES (${vals.map((_, i) => `$${i + 1}`).join(", ")}, true) RETURNING id`, vals)).id;
  }
  await log(me.id, `${existing ? "Edited" : "Added"} staff account ${d.username} (${label(ROLES, d.role)})`);
  // Changing your own password here signs you out, as it would on any other device.
  return { id, relogin: Boolean(pw && existing && existing.id === me.id) };
}

r.post("/staff", staffAdmin, async (req, res) => res.status(201).json(await saveStaff(req)));
r.put("/staff/:id", staffAdmin, async (req, res) => {
  const id = toId(req.params.id);
  const s = id && (await one("SELECT id, role FROM users WHERE id = $1", [id]));
  if (!s) throw notFound();
  mayManage(req.user, s.role);
  res.json(await saveStaff(req, s));
});

const FIRM = ["name", "address", "phone", "email", "tax_number", "vat_rate", "payment_details", "invoice_days", "booking_open"];

r.get("/firm", settings, async (req, res) => res.json({ firm: await one("SELECT * FROM firm_settings WHERE id = 1") }));

r.put("/firm", settings, async (req, res) => {
  const f = new Form(req.body);
  f.str("name", { max: 120, required: true });
  f.str("address");
  f.str("phone", { max: 80 });
  f.email("email");
  f.str("tax_number", { max: 40 });
  f.decimal("vat_rate", { min: 0, max: 100, digits: 5, def: 0 });
  f.str("payment_details");
  f.int("invoice_days", { min: 0, max: 32767, def: 30 });
  f.bool("booking_open");
  const d = f.done();
  await q(`UPDATE firm_settings SET ${FIRM.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = 1`, FIRM.map(k => d[k]));
  await log(req.user.id, "Changed firm settings");
  res.json({ firm: await one("SELECT * FROM firm_settings WHERE id = 1") });
});

// The greeting and menu words in one language
r.put("/languages/:code", settings, async (req, res) => {
  const code = req.params.code, language = label(LANGUAGES, code);
  if (!values(LANGUAGES).includes(code)) throw notFound();
  const words = {};
  for (const k of [...values(PARTS), ...WORDS]) {
    const v = String(req.body[k] || "").trim();
    if (v.length > 60) throw new Invalid({ [k]: "Use 60 characters or fewer." });
    if (v) words[k] = v;
  }
  await q("UPDATE firm_settings SET words = jsonb_set(words, $1, $2) WHERE id = 1", [[code], JSON.stringify(words)]);
  await log(req.user.id, `Changed the ${language} words`);
  res.json({ ok: true });
});

r.get("/activity", staffAdmin, async (req, res) => {
  const P = params();
  res.json(await paged(`SELECT a.id, a.at, a.action, uname(u) AS who FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE ${activityVis(req.user, P)} ORDER BY a.id DESC`, P, req.query.page, 50));
});
