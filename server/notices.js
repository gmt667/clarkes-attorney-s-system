// The bell: tells people about new enquiries and work given to them, and reminds them of what is coming.
// Titles never name a client, because they can pop up on a screen others can see. Names go in the body, shown only in the system.
import express from "express";
import { all, one, q, params } from "./db.js";
import { eventVis, APPT_ROW } from "./access.js";
import { EVENT_KINDS, label } from "../shared/choices.js";
import { addDays, fmt, localDate } from "../shared/time.js";
import { config } from "./config.js";
import { canEmail, sendEmail } from "./notify.js";

const HOUR = 3600000;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Tells these people once. A problem here never stops the work that caused it. */
export async function tell(userIds, { key, title, body = "", url = "/", later = false }) {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  if (!ids.length) return;
  const { rows } = await q(`INSERT INTO notices (user_id, key, title, body, url) SELECT id, $2, $3, $4, $5 FROM users WHERE id = ANY($1) AND is_active
    ON CONFLICT (user_id, key) DO NOTHING RETURNING user_id`, [ids, key, title.slice(0, 200), body.slice(0, 400), url]);
  // Keys ending ":soon" are not emailed here: the morning reminder email covers those.
  if (!rows.length || key.endsWith(":soon")) return;
  const sending = emailNotice(rows.map(n => n.user_id), title, url);
  // "later": nobody waits on the screen while a whole office is emailed.
  if (later) sending.catch(e => console.error("Notification emails not sent:", e.message));
  else await sending;
}

/** A copy by email, to the work address and any personal one. Only the title and a link: titles never name a client. */
async function emailNotice(ids, title, url) {
  if (!canEmail()) return;
  const people = await all("SELECT email, personal_email FROM users WHERE id = ANY($1)", [ids]);
  for (const to of new Set(people.flatMap(p => [p.email, p.personal_email]).filter(Boolean)))
    await sendEmail(to, `Clarkes Office: ${title}`, `${title}\n\nSign in to see it: ${config.APP_URL}${url}\n`)
      .catch(e => console.error("Notification email not sent:", e.message));
}

/** New requests from the website go to the administrator, who runs the front desk, and the partners. */
export async function tellFrontDesk(notice) {
  const people = await all("SELECT id FROM users WHERE is_active AND role IN ('partner', 'admin')");
  await tell(people.map(p => p.id), notice);
}

/** Adds the reminders this person is due. Runs whenever their screen checks, so it needs no timer on the server. */
async function remind(u) {
  const now = Date.now(), today = localDate();
  const add = (key, title, body, url) => tell([u.id], { key, title, body, url });

  const P = params();
  const events = await all(`SELECT e.*, m.number FROM events e JOIN matters m ON m.id = e.matter_id
    WHERE NOT e.done AND e.assigned_to = ${P(u.id)} AND e.start < now() + interval '61 days' AND ${eventVis(u, P)}`, P.values);
  for (const e of events) {
    const at = +new Date(e.start), kind = label(EVENT_KINDS, e.kind);
    if (at < now) continue;
    const near = at - now <= HOUR;
    if (near) await add(`date:${e.id}:${at}:hour`, `${kind} at ${fmt(e.start, "H:i")} today`, `${e.title}, ${e.number}`, `/dates/${e.id}`);
    else if (localDate(e.start) <= addDays(today, e.remind_days))
      await add(`date:${e.id}:${at}:soon`, `Coming up: ${kind.toLowerCase()}, ${fmt(e.start, "D j M, H:i")}`, `${e.title}, ${e.number}`, `/dates/${e.id}`);
  }
  const late = events.filter(e => +new Date(e.start) < now).length;
  if (late) await add(`outcomes:${today}`, `${plural(late, "past date")} with no outcome recorded`, "Record what happened, and the next date if there is one.", "/");

  if (u.can.seesAppointments) {
    const desk = u.role === "admin";
    for (const a of await all(`${APPT_ROW}
        WHERE a.status = 'confirmed' AND a.start >= now() AND a.start::date <= $1::date AND ($2 OR $3 = ANY(w.lawyers))`, [addDays(today, 1), desk, u.id])) {
      const at = +new Date(a.start), body = desk ? `${a.name}, with ${a.lawyer_name}` : `With ${a.name}`;
      if (at - now <= HOUR / 2) await add(`appointment:${a.id}:${at}:now`, `Appointment at ${fmt(a.start, "H:i")} today`, body, `/appointments/${a.id}`);
      else if (!desk) await add(`appointment:${a.id}:${at}:soon`, `Appointment on ${fmt(a.start, "D j M, H:i")}`, body, `/appointments/${a.id}`);
    }
  }
  if (["partner", "admin"].includes(u.role)) {
    const { n } = await one("SELECT COUNT(*) AS n FROM appointments WHERE status = 'requested' AND created_at < now() - interval '1 day'");
    if (n) await add(`waiting:${today}`, `${plural(n, "enquiry").replace("enquirys", "enquiries")} waiting more than a day`, "Phone them, then confirm or cancel the request.", "/appointments");
  }
  if (u.can.managesInvoices) {
    const i = await one(`SELECT COUNT(*) FILTER (WHERE due < $1::date) AS late, COUNT(*) FILTER (WHERE due >= $1::date) AS soon
      FROM invoice_view WHERE status = 'issued' AND balance > 0 AND due <= $1::date + 3`, [today]);
    const parts = [i.late && `${plural(i.late, "invoice")} overdue`, i.soon && `${plural(i.soon, "invoice")} due within 3 days`].filter(Boolean);
    if (parts.length) await add(`invoices:${today}`, parts.join(", "), "Send a reminder or record the payment.", i.late ? "/invoices?show=overdue" : "/invoices?show=unpaid");
  }
  await q("DELETE FROM notices WHERE user_id = $1 AND created_at < now() - interval '90 days'", [u.id]);
}

const r = express.Router();
export default r;

r.get("/notifications", async (req, res) => {
  await remind(req.user);
  const rows = await all("SELECT id, title, body, url, created_at, read_at IS NOT NULL AS read FROM notices WHERE user_id = $1 ORDER BY id DESC LIMIT 30", [req.user.id]);
  const { n } = await one("SELECT COUNT(*) AS n FROM notices WHERE user_id = $1 AND read_at IS NULL", [req.user.id]);
  res.json({ rows, unread: n });
});

/** Marks one as read, or all of them up to the newest the person has seen. */
r.post("/notifications/read", async (req, res) => {
  const id = Number(req.body?.id) || 0, upTo = Number(req.body?.up_to) || 0;
  await q("UPDATE notices SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND (id = $2 OR id <= $3)", [req.user.id, id, upTo]);
  res.json({ ok: true });
});
