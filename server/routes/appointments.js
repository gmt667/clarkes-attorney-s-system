import express from "express";
import { all, one, q, params, paged, log } from "../db.js";
import { Form, Invalid, notFound, toId } from "../check.js";
import { allow, apptVis, apptOut, lawyerOptions, clientOptions } from "../access.js";
import { AREAS, APPT_STATUS, label } from "../../shared/choices.js";
import { fmt, fromLocal, localDate } from "../../shared/time.js";
import { tell, tellFrontDesk } from "../notices.js";
import { canEmail, sendEmail } from "../notify.js";

const r = express.Router();
export default r;
const see = allow("seesAppointments");
const MAX_MESSAGE = 4200; // the website's contact form: a subject of 160 and a message of 4000

async function getAppt(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const a = await one(`SELECT a.* FROM appointments a WHERE a.id = ${P(id)} AND ${apptVis(u, "a", P)}`, P.values);
  if (!a) throw notFound();
  return apptOut(a);
}

const ROW = "SELECT a.*, uname(l) AS lawyer_name FROM appointments a LEFT JOIN users l ON l.id = a.lawyer_id";

r.get("/appointments", see, async (req, res) => {
  const u = req.user, show = req.query.show === "all" ? "all" : "coming";
  let P = params();
  const vis = apptVis(u, "a", P);
  const sql = show === "coming"
    ? `${ROW} WHERE ${vis} AND a.status = 'confirmed' AND a.start >= ${P(fromLocal(`${localDate()}T00:00`))} ORDER BY a.start, a.id`
    : `${ROW} WHERE ${vis} AND a.status <> 'requested' ORDER BY a.start DESC NULLS LAST, a.id DESC`;
  const page = await paged(sql, P, req.query.page);
  page.rows = page.rows.map(apptOut);
  P = params();
  const requests = (await all(`${ROW} WHERE ${apptVis(u, "a", P)} AND a.status = 'requested' ORDER BY a.created_at`, P.values)).map(apptOut);
  res.json({ ...page, show, requests });
});

async function options(u, a) {
  return {
    lawyers: await lawyerOptions(a?.lawyer_id, u.role === "lawyer" ? u.id : null),
    clients: await clientOptions(u, a?.client_id),
  };
}

r.get("/appointments/options", see, async (req, res) => res.json(await options(req.user)));

r.get("/appointments/:id", see, async (req, res) => {
  const a = await getAppt(req.user, req.params.id);
  res.json({ appointment: a, options: await options(req.user, a) });
});

async function readAppt(u, body, a) {
  const opts = await options(u, a);
  const f = new Form(body);
  f.str("name", { max: 160, required: true });
  f.str("phone", { max: 40, required: true });
  f.email("email");
  f.pick("client_id", opts.clients, { required: false });
  f.choice("area", AREAS, { def: "other" });
  f.pick("lawyer_id", opts.lawyers, { required: false });
  f.datetime("start", { required: false });
  f.int("minutes", { min: 10, max: 480, def: 30 });
  f.choice("status", APPT_STATUS, { def: "confirmed" });
  f.str("message", { max: MAX_MESSAGE });
  const d = f.data;
  if (u.role === "lawyer" && !d.lawyer_id && !f.errors.lawyer_id) f.err("lawyer_id", "Choose yourself.");
  if (!f.ok()) f.done();
  if (["confirmed", "done"].includes(d.status)) {
    for (const k of ["lawyer_id", "start"]) if (!d[k]) f.err(k, "Needed to confirm the appointment.");
    f.done();
  }
  if (d.status === "confirmed") {
    // The same lawyer cannot be in two appointments, or in an appointment during a court date or meeting.
    const end = new Date(+d.start + d.minutes * 60000);
    const name = (await one("SELECT uname(u) AS n FROM users u WHERE id = $1", [d.lawyer_id])).n;
    const clash = await one(`SELECT start FROM appointments WHERE lawyer_id = $1 AND status = 'confirmed' AND id <> $2
      AND start < $3 AND start + minutes * interval '1 minute' > $4 ORDER BY start LIMIT 1`, [d.lawyer_id, a?.id || 0, end, d.start]);
    if (clash) f.err("start", `${name} already has an appointment at ${fmt(clash.start, "H:i")}.`);
    const court = await one(`SELECT start FROM events WHERE assigned_to = $1 AND NOT done AND kind IN ('court', 'meeting')
      AND start < $2 AND start > $3 ORDER BY start LIMIT 1`, [d.lawyer_id, end, new Date(+d.start - 3600000)]);
    if (court && !clash) f.err("start", `${name} has a court date or meeting at ${fmt(court.start, "H:i")}.`);
  }
  return f.done();
}
/** A lawyer is told when someone else books them. */
async function tellLawyer(u, id, d) {
  if (d.status !== "confirmed" || d.lawyer_id === u.id) return;
  await tell([d.lawyer_id], { key: `appointment:${id}:${+d.start}:booked`, title: `New appointment: ${fmt(d.start, "D j M, H:i")}`, body: `With ${d.name}`, url: `/appointments/${id}` });
}
const FIELDS = ["name", "phone", "email", "client_id", "area", "lawyer_id", "start", "minutes", "status", "message"];

r.post("/appointments", see, async (req, res) => {
  const d = await readAppt(req.user, req.body);
  const a = await one(`INSERT INTO appointments (${FIELDS.join(", ")}) VALUES (${FIELDS.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, FIELDS.map(f => d[f]));
  await tellLawyer(req.user, a.id, d);
  await log(req.user.id, `Saved appointment for ${d.name} (${label(APPT_STATUS, d.status)})`);
  res.status(201).json({ id: a.id });
});

r.put("/appointments/:id", see, async (req, res) => {
  const a = await getAppt(req.user, req.params.id);
  const d = await readAppt(req.user, req.body, a);
  const moved = +new Date(d.start || 0) !== +new Date(a.start || 0);
  const news = moved || d.lawyer_id !== a.lawyer_id || d.status !== a.status;
  await q(`UPDATE appointments SET ${FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ")}${moved ? ", reminded_at = NULL" : ""} WHERE id = $${FIELDS.length + 1}`,
    [...FIELDS.map(f => d[f]), a.id]);
  if (news) await tellLawyer(req.user, a.id, d);
  await log(req.user.id, `Saved appointment for ${d.name} (${label(APPT_STATUS, d.status)})`);
  res.json({ id: a.id });
});

// ---- Public page

export const publicRoutes = express.Router();

publicRoutes.get("/firm", async (req, res) => {
  res.json(await one("SELECT name, phone, email, booking_open FROM firm_settings WHERE id = 1"));
});

/** Only accepts a request; it never shows who is free or who else has booked. */
publicRoutes.post("/book", async (req, res) => {
  const firm = await one("SELECT booking_open FROM firm_settings WHERE id = 1");
  if (!firm.booking_open) return res.status(409).json({ closed: true, error: "Online requests are closed at the moment." });
  const f = new Form(req.body);
  f.str("name", { max: 160, required: true });
  f.str("phone", { max: 40, required: true });
  f.email("email");
  f.choice("area", AREAS, { def: "other" });
  f.date("preferred", { required: false });
  f.str("message", { max: 1000 });
  if (f.data.preferred && f.data.preferred < localDate()) f.err("preferred", "Choose today or a later date.");
  const d = f.done();
  if (String(req.body.website || "")) return res.status(201).json({ ok: true }); // hidden trap for spam robots
  await addRequest(d, "New appointment request");
  res.status(201).json({ ok: true });
});

/** The website's contact form. It is open even when online booking is closed. */
publicRoutes.post("/enquiry", async (req, res) => {
  const f = new Form(req.body);
  f.str("name", { max: 160, required: true });
  f.str("phone", { max: 40, required: true });
  f.email("email");
  f.str("subject", { max: 160, required: true });
  f.choice("area", AREAS, { def: "other" });
  f.str("message", { max: 4000, required: true });
  const d = f.done();
  if (String(req.body.website || "")) return res.status(201).json({ ok: true });
  await addRequest({ ...d, preferred: null, message: `Subject: ${d.subject}\n\n${d.message}` }, "New website enquiry");
  res.status(201).json({ ok: true });
  // It is already on the Appointments page, so a problem with email does not lose it.
  if (canEmail()) {
    const { email } = await one("SELECT email FROM firm_settings WHERE id = 1");
    if (email) await sendEmail(email, `Website enquiry: ${d.subject}`,
      `${d.name}\nPhone: ${d.phone}\nEmail: ${d.email || "not given"}\nAbout: ${label(AREAS, d.area)}\n\n${d.message}\n\nThis enquiry is also on the Appointments page of the office system.`)
      .catch(e => console.error("Website enquiry email not sent:", e.message));
  }
});

async function addRequest(d, news) {
  const recent = await one(`SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE phone = $1) AS same FROM appointments
    WHERE from_website AND created_at >= now() - interval '1 hour'`, [d.phone]);
  if (recent.same >= 3 || recent.n >= 40) throw new Invalid({ _: "We have received many requests. Please call the office instead." });
  const a = await one(`INSERT INTO appointments (name, phone, email, area, preferred, message, status, from_website)
    VALUES ($1, $2, $3, $4, $5, $6, 'requested', true) RETURNING id`, [d.name, d.phone, d.email, d.area, d.preferred, d.message]);
  await tellFrontDesk({ key: `request:${a.id}`, title: news, body: `${d.name}, ${label(AREAS, d.area)}`, url: `/appointments/${a.id}` })
    .catch(e => console.error("Notice not saved:", e.message));
}
