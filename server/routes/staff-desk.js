// What staff ask of the firm and report to it: leave, loans and other requests, and work reports.
// Requests are private: each person reads their own, and partners and administrators read and answer everyone's.
// Reports are read by everyone in the office; only partners and administrators answer them. Nobody answers their own.
import express from "express";
import { all, one, q, log } from "../db.js";
import { Form, HttpError, notFound, denied, toId, REQUIRED } from "../check.js";
import { tell } from "../notices.js";
import { label, REQUEST_KINDS, LEAVE_KINDS, MONEY_KINDS, REQUEST_STATUS, REPORT_PERIODS, TIMED_REPORTS, requestLabel } from "../../shared/choices.js";
import { addDays, localDate } from "../../shared/time.js";

const r = express.Router();
export default r;

const REQUESTS = "SELECT s.*, u.prefs->>'gender' AS gender, uname(u) AS name, uname(d) AS decided_name FROM staff_requests s JOIN users u ON u.id = s.user_id LEFT JOIN users d ON d.id = s.decided_by";
const REPORTS = "SELECT s.*, uname(u) AS name, uname(d) AS reviewed_name FROM staff_reports s JOIN users u ON u.id = s.user_id LEFT JOIN users d ON d.id = s.reviewed_by";
const requestOut = ({ gender, ...s }) => ({ ...s, kind_label: requestLabel(s.kind, gender), status_label: label(REQUEST_STATUS, s.status) });
const reportOut = s => ({ ...s, period_label: label(REPORT_PERIODS, s.period) });

/** Partners and administrators other than this person. */
const deciders = async me => (await all("SELECT id FROM users WHERE is_active AND role IN ('partner', 'admin') AND id <> $1", [me])).map(p => p.id);
/** Once one person has answered, the others no longer have it waiting in their bell. */
const settled = (key, from) => q("UPDATE notices SET read_at = now() WHERE key = $1 AND user_id <> $2 AND read_at IS NULL", [key, from]);
/** Someone else's row, for a partner or administrator to answer. */
async function toAnswer(req, sql) {
  if (!req.user.can.decidesRequests) throw denied();
  const id = toId(req.params.id), row = id && (await one(`${sql} WHERE s.id = $1`, [id]));
  if (!row) throw notFound();
  if (row.user_id === req.user.id) throw new HttpError(403, "Someone else must answer your own.");
  return row;
}

r.get("/requests", async (req, res) => {
  const u = req.user, out = { mine: (await all(`${REQUESTS} WHERE s.user_id = $1 ORDER BY s.id DESC LIMIT 100`, [u.id])).map(requestOut) };
  if (u.can.decidesRequests) {
    out.waiting = (await all(`${REQUESTS} WHERE s.status = 'waiting' AND s.user_id <> $1 ORDER BY s.id`, [u.id])).map(requestOut);
    out.answered = (await all(`${REQUESTS} WHERE s.status IN ('approved', 'declined') AND s.user_id <> $1 ORDER BY s.decided_at DESC LIMIT 50`, [u.id])).map(requestOut);
    out.away = (await all(`${REQUESTS} WHERE s.status = 'approved' AND s.end_date >= $1 ORDER BY s.start_date`, [localDate()])).map(requestOut);
  }
  res.json(out);
});

r.post("/requests", async (req, res) => {
  const f = new Form(req.body);
  const kind = f.choice("kind", REQUEST_KINDS), leave = LEAVE_KINDS.includes(kind), money = MONEY_KINDS.includes(kind);
  if (leave) {
    const from = f.date("start_date"), to = f.date("end_date");
    if (from && to && to < from) f.err("end_date", "The last day cannot be before the first day.");
  }
  if (money) {
    f.decimal("amount", { min: 1 });
    f.int("months", { min: 1, max: 60 });
  }
  f.str("reason", { max: 2000, required: !leave });
  const d = f.done();
  const { id } = await one(`INSERT INTO staff_requests (user_id, kind, start_date, end_date, amount, months, reason) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [req.user.id, kind, d.start_date ?? null, d.end_date ?? null, d.amount ?? null, d.months ?? null, d.reason]);
  // The kind is left out: notices are also emailed, and why someone is away is private.
  await tell(await deciders(req.user.id), { key: `request:${id}`, title: `New staff request from ${req.user.name}`, url: "/requests" });
  res.status(201).json({ id });
});

r.post("/requests/:id/decide", async (req, res) => {
  const row = await toAnswer(req, REQUESTS);
  const f = new Form(req.body);
  f.choice("status", REQUEST_STATUS.filter(([v]) => ["approved", "declined"].includes(v)));
  f.str("answer", { max: 1000 });
  const d = f.done();
  const { rowCount } = await q("UPDATE staff_requests SET status = $2, answer = $3, decided_by = $4, decided_at = now() WHERE id = $1 AND status = 'waiting'",
    [row.id, d.status, d.answer, req.user.id]);
  if (!rowCount) throw new HttpError(409, "This request has already been answered or cancelled.");
  await log(req.user.id, `${label(REQUEST_STATUS, d.status)} a staff request from ${row.name}`);
  await settled(`request:${row.id}`, row.user_id);
  await tell([row.user_id], { key: `request:${row.id}:answer`, title: `Your request was ${d.status}`, url: "/requests" });
  res.json({ ok: true });
});

r.post("/requests/:id/cancel", async (req, res) => {
  const { rowCount } = await q("UPDATE staff_requests SET status = 'cancelled' WHERE id = $1 AND user_id = $2 AND status = 'waiting'", [toId(req.params.id), req.user.id]);
  if (!rowCount) throw notFound();
  res.json({ ok: true });
});

r.get("/reports", async (req, res) => {
  const u = req.user, out = { today: localDate(), mine: (await all(`${REPORTS} WHERE s.user_id = $1 ORDER BY s.start_date DESC, s.id DESC LIMIT 60`, [u.id])).map(reportOut) };
  const decides = u.can.decidesRequests;
  const order = decides ? "(s.reviewed_at IS NULL) DESC, s.updated_at DESC" : "s.updated_at DESC";
  const team = (await all(`${REPORTS} WHERE s.user_id <> $1 AND (s.shared OR $2) ORDER BY ${order} LIMIT 100`, [u.id, decides])).map(reportOut);
  // A reply is between the writer and the person who answered.
  out.team = decides ? team : team.map(x => ({ ...x, reply: "" }));
  res.json(out);
});

/** Sends a report. Sending the same day, week, month, quarter or year again replaces it, until someone has read and answered it. */
r.post("/reports", async (req, res) => {
  const f = new Form(req.body);
  const period = f.choice("period", REPORT_PERIODS), date = f.date("date");
  if (date && date > localDate()) f.err("date", "Choose today or an earlier day.");
  if (!f.str("done", { max: 5000 })) f.err("done", REQUIRED);
  f.str("problems", { max: 2000 });
  f.str("plans", { max: 2000 });
  const d = f.done();
  const month = Number(date.slice(5, 7));
  const start = period === "week" ? addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7))
    : period === "month" ? `${date.slice(0, 7)}-01`
    : period === "quarter" ? `${date.slice(0, 4)}-${String(month - ((month - 1) % 3)).padStart(2, "0")}-01`
    : period === "year" ? `${date.slice(0, 4)}-01-01` : date;
  // IT support's account is not shown to the office, so its reports stay with partners and administrators.
  const shared = req.user.role !== "it";
  const again = !TIMED_REPORTS.includes(period) ? "" :
    `ON CONFLICT (user_id, period, start_date) WHERE period IN ('day', 'week', 'month', 'quarter', 'year')
     DO UPDATE SET done = $4, problems = $5, plans = $6, shared = $7, updated_at = now() WHERE staff_reports.reviewed_at IS NULL`;
  const row = await one(`INSERT INTO staff_reports (user_id, period, start_date, done, problems, plans, shared) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ${again} RETURNING id`, [req.user.id, period, start, d.done, d.problems, d.plans, shared]);
  if (!row) throw new HttpError(409, "That report has already been answered, so it cannot be changed.");
  const to = shared ? (await all("SELECT id FROM users WHERE is_active AND id <> $1", [req.user.id])).map(p => p.id) : await deciders(req.user.id);
  // The report itself is not emailed: it can name clients, and some copies go to personal addresses.
  await tell(to, { key: `report:${row.id}`, title: `${label(REPORT_PERIODS, period)} report from ${req.user.name}`, url: "/reports", later: true });
  res.status(201).json({ id: row.id });
});

r.post("/reports/:id/reply", async (req, res) => {
  const row = await toAnswer(req, REPORTS);
  const f = new Form(req.body);
  f.str("reply", { max: 2000 });
  const d = f.done();
  const { rowCount } = await q("UPDATE staff_reports SET reply = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1 AND reviewed_at IS NULL", [row.id, d.reply, req.user.id]);
  if (!rowCount) throw new HttpError(409, "This report has already been answered.");
  await tell([row.user_id], { key: `report:${row.id}:read`, title: "Your report has been read", url: "/reports" });
  res.json({ ok: true });
});
