// "My settings": what each person may change about their own account and screen. Never anyone else's.
import express from "express";
import bcrypt from "bcryptjs";
import { one, q, log } from "./db.js";
import { Form, Invalid, REQUIRED, notFound, toId } from "./check.js";
import { PREFS, prefsOf } from "../shared/choices.js";
import { canEmail, sendEmail } from "./notify.js";

const r = express.Router();
export default r;

r.get("/my-settings", async (req, res) => {
  const u = await one("SELECT username, email, personal_email, phone, last_login FROM users WHERE id = $1", [req.user.id]);
  const { n } = await one("SELECT COUNT(*) AS n FROM session WHERE sess->>'uid' = $1 AND sid <> $2 AND expire > now()", [String(req.user.id), req.sessionID]);
  res.json({ me: { ...u, name: req.user.name, role_label: req.user.role_label }, elsewhere: n });
});

r.put("/my-settings", async (req, res) => {
  const f = new Form(req.body);
  for (const k in PREFS) f.choice(k, PREFS[k], { def: PREFS[k][0][0] });
  const d = f.done();
  const quiet = req.body.quiet === true, wanted = { ...d, quiet, quiet_from: String(req.body.quiet_from || ""), quiet_to: String(req.body.quiet_to || "") };
  const prefs = prefsOf(wanted);
  if (quiet) for (const k of ["quiet_from", "quiet_to"]) if (prefs[k] !== wanted[k]) throw new Invalid({ [k]: "Enter a time, for example 20:00." });
  await q("UPDATE users SET prefs = $1 WHERE id = $2", [prefs, req.user.id]);
  res.json({ prefs });
});

/** The person's own face, shown to colleagues beside their name. The page makes it a small square JPEG first. */
r.put("/my-settings/photo", async (req, res) => {
  const image = Buffer.from(String(req.body.image || "").replace(/^data:image\/jpeg;base64,/, ""), "base64");
  if (image.length < 4 || image.length > 200000 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) throw new Invalid({ photo: "Choose a photo." });
  await q("INSERT INTO user_photos (user_id, image) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET image = $2", [req.user.id, image]);
  res.json({ ok: true });
});
r.delete("/my-settings/photo", async (req, res) => {
  await q("DELETE FROM user_photos WHERE user_id = $1", [req.user.id]);
  res.json({ ok: true });
});
r.get("/photos/:id", async (req, res) => {
  const row = toId(req.params.id) && (await one("SELECT image FROM user_photos WHERE user_id = $1", [toId(req.params.id)]));
  if (!row) throw notFound();
  res.type("jpeg").send(row.image);
});

/** Password reset codes go to this number, so changing it needs the password. */
r.put("/my-settings/phone", async (req, res) => {
  const f = new Form(req.body);
  const phone = f.str("phone", { max: 30 }), digits = phone.replace(/\D/g, "").length;
  if (phone && (digits < 9 || digits > 15 || /[^\d\s+()-]/.test(phone))) f.err("phone", "Enter a phone number, for example +265 999 123 456.");
  const pw = String(req.body.password || "");
  if (!pw) f.err("password", REQUIRED);
  f.done();
  const u = await one("SELECT password FROM users WHERE id = $1", [req.user.id]);
  if (!(await bcrypt.compare(pw, u.password))) throw new Invalid({ password: "That is not your password." });
  await q("UPDATE users SET phone = $1 WHERE id = $2", [phone, req.user.id]);
  await log(req.user.id, "Changed own phone number");
  res.json({ phone });
});

/** Notifications are copied to this address, so changing it needs the password. */
r.put("/my-settings/personal-email", async (req, res) => {
  const f = new Form(req.body);
  const email = f.email("personal_email").toLowerCase();
  const pw = String(req.body.password || "");
  if (!pw) f.err("password", REQUIRED);
  f.done();
  const u = await one("SELECT password, personal_email FROM users WHERE id = $1", [req.user.id]);
  if (!(await bcrypt.compare(pw, u.password))) throw new Invalid({ password: "That is not your password." });
  await q("UPDATE users SET personal_email = $1 WHERE id = $2", [email, req.user.id]);
  await log(req.user.id, email ? "Changed own personal email for notifications" : "Removed own personal email for notifications");
  res.json({ personal_email: email });
  // So the person can see it arrives, and notices a wrong address.
  if (email && email !== u.personal_email && canEmail())
    await sendEmail(email, "Clarkes Office: notifications will come here", "This address will now get a copy of your office notifications and reminders. If you did not expect this, ignore it and tell the office.\n")
      .catch(e => console.error("Confirmation email not sent:", e.message));
});

r.post("/my-settings/sign-out-others", async (req, res) => {
  const { rowCount } = await q("DELETE FROM session WHERE sess->>'uid' = $1 AND sid <> $2", [String(req.user.id), req.sessionID]);
  await log(req.user.id, "Signed out own other devices");
  res.json({ ended: rowCount });
});
