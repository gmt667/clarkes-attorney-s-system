// Today page, search and conflict check.
import { isLawyer, label, REPORT_PERIODS } from "../../shared/choices.js";
import express from "express";
import { all, one, params, like, log } from "../db.js";
import { systemReport } from "../system.js";
import { activityVis, allow, matterVis, clientVis, eventVis, invoiceVis, apptVis, APPT_ROW, MATTER_ROW, INVOICE_ROW, EVENT_ROW,
  matterOut, eventFor, invoiceOut, apptOut } from "../access.js";
import { localDate } from "../../shared/time.js";

const r = express.Router();
export default r;

r.get("/dashboard", async (req, res) => {
  const u = req.user, today = localDate(), out = { today };
  let P = params();
  out.open_matters = (await one(`SELECT COUNT(*) AS n FROM matters m WHERE m.status = 'open' AND ${matterVis(u, "m", P)}`, P.values)).n;
  if (u.can.seesDates) {
    P = params();
    const ev = (await all(`${EVENT_ROW} WHERE NOT e.done AND e.start < now() + interval '14 days' AND ${eventVis(u, P)} ORDER BY e.start`, P.values)).map(e => eventFor(u, e));
    out.overdue = ev.filter(e => e.overdue);
    out.coming = ev.filter(e => !e.overdue);
  } else out.overdue = out.coming = [];
  if (u.can.seesAppointments) {
    P = params();
    const vis = apptVis(u, "a", P);
    out.requests = (await all(`SELECT a.* FROM appointments a WHERE a.status = 'requested' AND ${vis} ORDER BY a.created_at`, P.values)).map(apptOut);
    P = params();
    out.appointments = (await all(`${APPT_ROW}
      WHERE a.status = 'confirmed' AND (a.start AT TIME ZONE current_setting('TimeZone'))::date = ${P(today)} AND ${apptVis(u, "a", P)}
      ORDER BY a.start, a.id`, P.values)).map(apptOut);
  }
  if (u.can.seesInvoices) {
    P = params();
    const unpaid = (await all(`${INVOICE_ROW} WHERE i.status = 'issued' AND i.balance > 0 AND ${invoiceVis(u, P)} ORDER BY i.id DESC`, P.values)).map(invoiceOut);
    out.unpaid_count = unpaid.length;
    out.owed = unpaid.reduce((s, i) => s + Math.round(Number(i.balance) * 100), 0) / 100;
    out.late = unpaid.filter(i => i.due < today);
  }
  // Each role has its own Today page; these are the parts only one role sees.
  const month = today.slice(0, 7) + "-01";
  if (u.can.administers) {
    out.workload = await all(`SELECT u.id, uname(u) AS name, u.role,
        (SELECT COUNT(*) FROM matters m WHERE m.lead_id = u.id AND m.status = 'open') AS open_cases,
        (SELECT COUNT(*) FROM events e WHERE e.assigned_to = u.id AND NOT e.done AND e.start >= now() AND e.start < now() + interval '14 days') AS coming,
        (SELECT COUNT(*) FROM events e WHERE e.assigned_to = u.id AND NOT e.done AND e.start < now()) AS overdue
      FROM users u WHERE u.is_active AND u.role IN ('partner', 'lawyer', 'consultant') ORDER BY u.first_name, u.last_name`);
    out.figures = await one(`SELECT
        (SELECT COUNT(*) FROM clients WHERE created_at >= $1::date) AS new_clients,
        (SELECT COUNT(*) FROM matters WHERE opened >= $1::date) AS new_cases,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE date >= $1::date) AS paid_month,
        (SELECT COUNT(*) FROM invoices WHERE status = 'draft') AS drafts,
        (SELECT COUNT(*) FROM users WHERE is_active AND role <> 'it') AS staff`, [month]);
  }
  if (u.can.managesStaff) {
    // Forgotten passwords that could not be emailed or texted: a partner calls the person and sets a temporary one.
    out.reset_requests = await all(`SELECT DISTINCT ON (u.id) u.id, uname(u) AS name, u.phone, u.email, p.created_at
      FROM password_resets p JOIN users u ON u.id = p.user_id
      WHERE p.sent_by = '' AND p.used_at IS NULL AND p.created_at > now() - interval '3 days' AND u.is_active AND (u.role <> 'it' OR ${u.can.runsSystem})
      ORDER BY u.id, p.created_at DESC`);
    P = params();
    out.activity = await all(`SELECT a.at, a.action, uname(u) AS who FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE ${activityVis(u, P)} ORDER BY a.id DESC LIMIT 8`, P.values);
  }
  if (u.can.runsSystem) out.system = await systemReport();
  if (u.role === "admin") {
    out.staff = await all("SELECT role, COUNT(*) AS n FROM users WHERE is_active AND role <> 'it' GROUP BY role");
    out.not_signed_in = await all("SELECT id, uname(u) AS name FROM users u WHERE is_active AND last_login IS NULL AND role <> 'it' ORDER BY first_name, last_name, username");
  }
  if (u.role === "intern") {
    P = params();
    out.documents = await all(`SELECT d.id, d.title, m.number, COALESCE(d.updated_at, d.uploaded_at) AS changed_at FROM documents d JOIN matters m ON m.id = d.matter_id
      WHERE ${matterVis(u, "m", P)} ORDER BY changed_at DESC LIMIT 8`, P.values);
  }
  if ((isLawyer(u.role) || u.role === "intern")) {
    P = params();
    out.my_matters = (await all(`${MATTER_ROW} WHERE m.status = 'open' AND ${matterVis(u, "m", P)} ORDER BY m.id DESC LIMIT 10`, P.values)).map(matterOut);
  }
  if (u.can.tasksOnly) {
    P = params();
    out.done_month = (await one(`SELECT COUNT(*) AS n FROM events e WHERE e.done AND ${eventVis(u, P)} AND e.start >= ${P(month)}::date`, P.values)).n;
    P = params();
    out.done = (await all(`${EVENT_ROW} WHERE e.done AND e.start > now() - interval '30 days' AND ${eventVis(u, P)} ORDER BY e.start DESC LIMIT 15`, P.values)).map(e => eventFor(u, e));
  }
  if (u.role === "admin") { // the front desk
    out.week = (await all(`${APPT_ROW}
      WHERE a.status = 'confirmed' AND a.start::date > $1::date AND a.start::date <= $1::date + 7 ORDER BY a.start`, [today])).map(apptOut);
  }
  if (u.can.decidesRequests) out.staff_waiting = (await one("SELECT COUNT(*) AS n FROM staff_requests WHERE status = 'waiting' AND user_id <> $1", [u.id])).n;
  // The last two weeks of reports from colleagues, on every dashboard.
  out.reports = (await all(`SELECT s.id, s.period, s.updated_at, uname(w) AS name FROM staff_reports s JOIN users w ON w.id = s.user_id
    WHERE s.user_id <> $1 AND (s.shared OR $2) AND s.updated_at > now() - interval '14 days' ORDER BY s.updated_at DESC LIMIT 5`, [u.id, u.can.decidesRequests]))
    .map(x => ({ ...x, period_label: label(REPORT_PERIODS, x.period) }));
  res.json(out);
});

r.get("/search", async (req, res) => {
  const u = req.user, q = String(req.query.q || "").trim();
  if (!q) return res.json({ q, clients: [], matters: [], invoices: [] });
  let P = params();
  const t = P(like(q));
  const clients = await all(`SELECT c.id, c.name, c.phone FROM clients c WHERE (c.name ILIKE ${t} OR c.phone ILIKE ${t} OR c.email ILIKE ${t})
    AND ${clientVis(u, "c", P)} ORDER BY c.name LIMIT 20`, P.values);
  P = params();
  const t2 = P(like(q));
  const matters = (await all(`${MATTER_ROW} WHERE (m.title ILIKE ${t2} OR m.number ILIKE ${t2} OR c.name ILIKE ${t2}
    OR m.opposing_party ILIKE ${t2} OR m.court_number ILIKE ${t2}) AND ${matterVis(u, "m", P)} ORDER BY m.id DESC LIMIT 20`, P.values)).map(matterOut);
  P = params();
  const t3 = P(like(q));
  const invoices = (await all(`${INVOICE_ROW} WHERE (i.number ILIKE ${t3} OR c.name ILIKE ${t3}) AND ${invoiceVis(u, P)}
    ORDER BY i.id DESC LIMIT 20`, P.values)).map(invoiceOut);
  res.json({ q, clients, matters, invoices });
});

// Words found in many names, which would match half the firm
const COMMON = new Set(["ltd", "limited", "company", "and", "the", "mrs", "miss", "group", "malawi"]);

/** Searches the whole firm, including cases the person cannot open, but returns only enough to go and ask. */
r.get("/conflicts", allow("editsCases"), async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 3) return res.json({ q, searched: false });
  let words = q.split(/\s+/).filter(w => w.length >= 3 && !COMMON.has(w.toLowerCase().replace(/^[.,]+|[.,]+$/g, "")));
  if (!words.length) words = [q];
  const P = params();
  const match = cols => "(" + words.map(w => { const p = P(like(w)); return cols.map(c => `${c} ILIKE ${p}`).join(" OR "); }).join(" OR ") + ")";
  const clients = await all(`SELECT name FROM clients WHERE ${match(["name", "contact_person"])} ORDER BY name LIMIT 50`, P.values);
  const P2 = params();
  const match2 = cols => "(" + words.map(w => { const p = P2(like(w)); return cols.map(c => `${c} ILIKE ${p}`).join(" OR "); }).join(" OR ") + ")";
  const against = await all(`SELECT m.number, m.title, m.opposing_party, uname(l) AS lead_name FROM matters m JOIN users l ON l.id = m.lead_id
    WHERE ${match2(["m.opposing_party", "m.title"])} ORDER BY m.id DESC LIMIT 50`, P2.values);
  await log(req.user.id, `Conflict check: ${q}`);
  res.json({ q, searched: true, clients, against });
});
