// Staff accounts, firm settings and the activity log. Partners only.
import express from "express";
import { all, one, q, params, paged, log } from "../db.js";
import { Form, Invalid, notFound, toId } from "../check.js";
import { allow } from "../access.js";
import { hashPassword, passwordProblems } from "../auth.js";
import { config } from "../config.js";
import { ROLES, label } from "../../shared/choices.js";

const r = express.Router();
export default r;
const partner = allow("isPartner");

const STAFF = "SELECT id, username, first_name, last_name, email, phone, role, is_active, must_change_password, last_login, uname(u) AS name FROM users u";
const staffOut = s => ({ ...s, role_label: label(ROLES, s.role) });

r.get("/staff", partner, async (req, res) => {
  res.json({ staff: (await all(`${STAFF} ORDER BY is_active DESC, first_name, last_name, username`)).map(staffOut) });
});

r.get("/staff/:id", partner, async (req, res) => {
  const id = toId(req.params.id);
  const s = id && (await one(`${STAFF} WHERE id = $1`, [id]));
  if (!s) throw notFound();
  res.json({ staff: staffOut(s) });
});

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
  // Every account uses the person's company email, so reminders reach them and nobody signs up with a private address.
  const email = f.email("email").toLowerCase();
  f.data.email = email;
  const domain = config.COMPANY_EMAIL_DOMAIN;
  if (!email) f.err("email", `Enter their company email address, ending in @${domain}.`);
  else if (!f.errors.email && !email.endsWith(`@${domain}`)) f.err("email", `Use their company email address, ending in @${domain}.`);
  else if (await one("SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2", [email, existing?.id || 0]))
    f.err("email", "Another staff account already uses this email address.");
  f.str("phone", { max: 30 });
  f.bool("is_active");
  const pw = String(req.body.new_password || "");
  if (!existing && !pw) f.err("new_password", "This field is required.");
  if (pw) {
    const problems = passwordProblems(pw, f.data);
    if (problems.length) f.err("new_password", problems.join(" "));
  }
  if (existing && existing.id === me.id && (f.data.role !== "partner" || !f.data.is_active))
    f.err("_", "You cannot remove your own administrator access.");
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

r.post("/staff", partner, async (req, res) => res.status(201).json(await saveStaff(req)));
r.put("/staff/:id", partner, async (req, res) => {
  const id = toId(req.params.id);
  const s = id && (await one("SELECT id FROM users WHERE id = $1", [id]));
  if (!s) throw notFound();
  res.json(await saveStaff(req, s));
});

const FIRM = ["name", "address", "phone", "email", "tax_number", "vat_rate", "payment_details", "invoice_days", "booking_open"];

r.get("/firm", partner, async (req, res) => res.json({ firm: await one("SELECT * FROM firm_settings WHERE id = 1") }));

r.put("/firm", partner, async (req, res) => {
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

r.get("/activity", partner, async (req, res) => {
  const P = params();
  res.json(await paged("SELECT a.id, a.at, a.action, uname(u) AS who FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC", P, req.query.page, 50));
});
