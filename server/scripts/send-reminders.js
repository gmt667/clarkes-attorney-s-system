// Emails staff about coming court dates, deadlines and tomorrow's appointments. Run once every morning.
// Usage: npm run reminders. Reminders carry the file number, never the client's name.
import { pathToFileURL } from "node:url";
import { config, requireConfig } from "../config.js";

export async function sendReminders({ transport, log = console } = {}) {
  const { all, q } = await import("../db.js");
  const { fmt, localDate, addDays } = await import("../../shared/time.js");
  const { label, EVENT_KINDS } = await import("../../shared/choices.js");
  if (!transport) {
    if (!config.EMAIL_HOST) throw new Error("No email account is set in .env, so no reminders were sent.");
    const nodemailer = (await import("nodemailer")).default;
    transport = nodemailer.createTransport({
      host: config.EMAIL_HOST, port: config.EMAIL_PORT, secure: config.EMAIL_PORT === 465,
      auth: config.EMAIL_HOST_USER ? { user: config.EMAIL_HOST_USER, pass: config.EMAIL_HOST_PASSWORD } : undefined,
    });
  }
  const today = localDate(), now = new Date();
  const jobs = [];
  for (const e of await all(`SELECT e.*, m.number, u.email, u.is_active, uname(u) AS person FROM events e JOIN matters m ON m.id = e.matter_id
      JOIN users u ON u.id = e.assigned_to WHERE NOT e.done AND e.reminded_at IS NULL AND e.start >= now()`)) {
    if (localDate(e.start) <= addDays(today, e.remind_days))
      jobs.push({ done: "UPDATE events SET reminded_at = $1 WHERE id = $2", ids: [e.id], row: e, subject: `${label(EVENT_KINDS, e.kind)}: ${e.title}`, detail: `File: ${e.number}\nPlace: ${e.place || "not given"}` });
  }
  for (const a of await all(`SELECT a.*, l.user_id, u.email, u.is_active, uname(u) AS person FROM appointments a
      JOIN appointment_lawyers l ON l.appointment_id = a.id JOIN users u ON u.id = l.user_id
      WHERE a.status = 'confirmed' AND l.reminded_at IS NULL AND a.start >= now() AND a.start::date <= $1::date`, [addDays(today, 1)]))
    jobs.push({ done: "UPDATE appointment_lawyers SET reminded_at = $1 WHERE appointment_id = $2 AND user_id = $3", ids: [a.id, a.user_id], row: a, subject: "Appointment", detail: `With: ${a.name}\nPhone: ${a.phone}` });
  let sent = 0, failed = 0;
  for (const { done, ids, row, subject, detail } of jobs) {
    if (!row.email || !row.is_active) { log.error(`Not sent, no email address or inactive account: ${row.person} (${subject})`); failed++; continue; }
    try {
      await transport.sendMail({ from: config.DEFAULT_FROM_EMAIL, to: row.email, subject: `Reminder: ${subject}`,
        text: `${subject}\n${fmt(row.start, "l j F Y, H:i")}\n${detail}\n` });
    } catch (ex) {
      log.error(`Could not send to ${row.email}: ${ex.message}`); failed++; continue;
    }
    await q(done, [now, ...ids]);
    sent++;
  }
  log.log(`${sent} sent, ${failed} not sent`);
  return { sent, failed };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig();
  const { pool } = await import("../db.js");
  sendReminders().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
