// Who can see what. Every list and every record is read through these, so a lawyer only ever
// gets the cases they lead or are on the team for.
import { all, params } from "./db.js";
import { denied } from "./check.js";
import { label, AREAS, MATTER_STATUS, EVENT_KINDS, APPT_STATUS, INVOICE_STATUS } from "../shared/choices.js";
import { localDate } from "../shared/time.js";

/** Route guard: only staff whose role has this ability (see abilities in shared/choices.js). */
export const allow = ability => (req, res, next) => (req.user.can[ability] ? next() : next(denied()));

// Each returns an SQL condition. P collects the parameters (see params in db.js).
export function matterVis(u, a, P) {
  if (u.can.noCases) return "FALSE";
  if (u.can.seesAllMatters) return "TRUE";
  const id = P(u.id);
  return `(${a}.lead_id = ${id} OR EXISTS (SELECT 1 FROM matter_team t WHERE t.matter_id = ${a}.id AND t.user_id = ${id}))`;
}
export function clientVis(u, a, P) {
  if (u.can.noCases) return "FALSE";
  if (u.can.seesAllMatters) return "TRUE";
  return `(${a}.created_by = ${P(u.id)} OR EXISTS (SELECT 1 FROM matters vm WHERE vm.client_id = ${a}.id AND ${matterVis(u, "vm", P)}))`;
}
/** For events as `e`; the query must join matters as `m`. */
export function eventVis(u, P) {
  if (u.can.tasksOnly) return `e.assigned_to = ${P(u.id)}`;
  return u.can.seesCaseWork ? matterVis(u, "m", P) : "FALSE";
}
/** For invoices; the query must join matters as `m`. */
export const invoiceVis = (u, P) => (u.can.seesInvoices ? matterVis(u, "m", P) : "FALSE");
export function apptVis(u, a, P) {
  if (["partner", "admin", "secretary"].includes(u.role)) return "TRUE";
  return u.role === "lawyer" ? `EXISTS (SELECT 1 FROM appointment_lawyers v WHERE v.appointment_id = ${a}.id AND v.user_id = ${P(u.id)})` : "FALSE";
}

/** For the activity log as `a`. It names clients, cases and documents, so IT reads only the lines about accounts, sign-in and the
 *  website, and their own. Listed by what is allowed: a new kind of line stays hidden from IT until it is added here. */
export function activityVis(u, P) {
  // IT is the outside hosting account: the firm's own people never see its actions, nor the line that created it.
  if (u.can.administers) return "((a.user_id IS NULL AND a.action NOT LIKE '%(IT support)%') OR u.role <> 'it')";
  return `(a.user_id = ${P(u.id)} OR a.action ~ '^((Added|Edited|Suspended|Reactivated|Deleted) staff account |Reset the password of |Turned (on|off) |Signed (in with|out) |Changed own |Chose own username |Reset own password|Asked for a password reset|(Posted|Changed|Removed) the picture )')`;
}

// Shared row shapes for lists.
/** Appointments as `a`, with the ids and names of all their lawyers. */
export const APPT_ROW = `SELECT a.*, w.lawyers, w.lawyer_name FROM appointments a CROSS JOIN LATERAL (
  SELECT COALESCE(array_agg(l.id ORDER BY l.first_name, l.last_name, l.username), '{}') AS lawyers,
    COALESCE(string_agg(uname(l), ', ' ORDER BY l.first_name, l.last_name, l.username), '') AS lawyer_name
  FROM appointment_lawyers al JOIN users l ON l.id = al.user_id WHERE al.appointment_id = a.id) w`;
export const MATTER_ROW = `SELECT m.id, m.number, m.title, m.area, m.status, m.client_id, c.name AS client_name, uname(l) AS lead_name
  FROM matters m JOIN clients c ON c.id = m.client_id JOIN users l ON l.id = m.lead_id`;
export const INVOICE_ROW = `SELECT i.id, i.number, i.date, i.due, i.status, i.total, i.paid, i.balance, m.title AS matter_title,
  c.name AS client_name FROM invoice_view i JOIN matters m ON m.id = i.matter_id JOIN clients c ON c.id = m.client_id`;
export const EVENT_ROW = `SELECT e.*, m.number AS matter_number, m.title AS matter_title, uname(au) AS assigned_name
  FROM events e JOIN matters m ON m.id = e.matter_id JOIN users au ON au.id = e.assigned_to`;

export const matterOut = m => ({ ...m, area_label: label(AREAS, m.area), status_label: label(MATTER_STATUS, m.status) });
export const eventOut = e => ({ ...e, kind_label: label(EVENT_KINDS, e.kind), overdue: !e.done && new Date(e.start) < new Date() });
/** What this person may read of a date. Logistics get the file number but not whose case it is. */
export const eventFor = (u, e) => ({ ...eventOut(e), matter_title: u.role === "logistics" ? "" : e.matter_title });
export const apptOut = a => ({ ...a, area_label: label(AREAS, a.area), status_label: label(APPT_STATUS, a.status) });

/** [css class, label] for an invoice, from its status, balance and due date. */
export function invoiceState(i, today = localDate()) {
  if (i.status !== "issued") return [i.status, label(INVOICE_STATUS, i.status)];
  if (Number(i.balance) <= 0) return ["paid", "Paid"];
  if (i.due < today) return ["overdue", "Overdue"];
  return Number(i.paid) ? ["part", "Part paid"] : ["issued", "Unpaid"];
}
export const invoiceOut = i => { const [state, state_label] = invoiceState(i); return { ...i, state, state_label }; };

// What forms may offer. Like the old system, a value already saved is always offered too,
// so editing an old record never loses it.
const keep = (current, col = "id") => (current ? ` OR ${col} = ${Number(current)}` : "");

/** Who can lead a case or take an appointment. The administrator is not a lawyer, so is not offered. */
export const lawyerOptions = current => {
  const ids = [current].flat().map(Number).filter(Boolean);
  return all(`SELECT id, uname(u) AS name FROM users u WHERE (is_active AND role IN ('lawyer', 'partner'))${ids.length ? ` OR id IN (${ids.join(",")})` : ""}
       ORDER BY first_name, last_name, username`);
};
export const teamOptions = current => {
  const ids = (current || []).map(Number).filter(Boolean);
  return all(`SELECT id, uname(u) AS name FROM users u WHERE (is_active AND role IN ('lawyer', 'partner', 'intern'))${ids.length ? ` OR id IN (${ids.join(",")})` : ""}
       ORDER BY first_name, last_name, username`);
};
export const peopleOptions = current =>
  all(`SELECT id, uname(u) AS name FROM users u WHERE (is_active AND role NOT IN ('accounts', 'it'))${keep(current)} ORDER BY first_name, last_name, username`);
export function clientOptions(u, current) {
  const P = params();
  return all(`SELECT c.id, c.name FROM clients c WHERE ${clientVis(u, "c", P)}${keep(current, "c.id")} ORDER BY c.name`, P.values);
}
export function matterOptions(u, { current, openOnly = false } = {}) {
  const P = params();
  return all(`SELECT m.id, m.number || ' ' || m.title AS name FROM matters m
    WHERE (${matterVis(u, "m", P)}${openOnly ? " AND m.status <> 'closed'" : ""})${keep(current, "m.id")} ORDER BY m.id DESC`, P.values);
}

/** Can this person open this case? */
export async function canSeeMatter(person, matterId) {
  const P = params();
  const rows = await all(`SELECT 1 FROM matters m WHERE m.id = ${P(matterId)} AND ${matterVis(person, "m", P)}`, P.values);
  return rows.length > 0;
}
