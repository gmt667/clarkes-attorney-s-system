import express from "express";
import { all, one, q, tx, params, paged, log } from "../db.js";
import { Form, Invalid, notFound, toId } from "../check.js";
import { allow, apptVis, apptOut, APPT_ROW as ROW, lawyerOptions, clientOptions } from "../access.js";
import { AREAS, APPT_STATUS, label, isLawyer } from "../../shared/choices.js";
import { fmt, fromLocal, localDate } from "../../shared/time.js";
import { tell, tellFrontDesk } from "../notices.js";
import { canEmail, sendEmail } from "../notify.js";

const r = express.Router();
export default r;
const see = allow("seesAppointments");
const MAX_MESSAGE = 4200; // room for the website's contact form: a subject of 160 and a message of 4000

async function getAppt(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const a = await one(`${ROW} WHERE a.id = ${P(id)} AND ${apptVis(u, "a", P)}`, P.values);
  if (!a) throw notFound();
  return apptOut(a);
}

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
    lawyers: await lawyerOptions(a?.lawyers),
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
  f.pickMany("lawyers", opts.lawyers);
  f.datetime("start", { required: false });
  f.int("minutes", { min: 10, max: 480, def: 30 });
  f.choice("status", APPT_STATUS, { def: "confirmed" });
  f.str("message", { max: MAX_MESSAGE });
  const d = f.data;
  if (isLawyer(u.role) && !d.lawyers.includes(u.id) && !f.errors.lawyers) f.err("lawyers", "Keep yourself ticked, or you will lose access to this appointment.");
  if (!f.ok()) f.done();
  if (["confirmed", "done"].includes(d.status)) {
    if (!d.lawyers.length) f.err("lawyers", "Choose at least one lawyer to confirm the appointment.");
    if (!d.start) f.err("start", "Needed to confirm the appointment.");
    f.done();
  }
  if (d.status === "confirmed") {
    // None of the lawyers can be in two appointments, or in an appointment during a court date or meeting.
    const end = new Date(+d.start + d.minutes * 60000), busy = [];
    for (const id of d.lawyers) {
      const name = (await one("SELECT uname(u) AS n FROM users u WHERE id = $1", [id])).n;
      const clash = await one(`SELECT b.start FROM appointments b JOIN appointment_lawyers l ON l.appointment_id = b.id
        WHERE l.user_id = $1 AND b.status = 'confirmed' AND b.id <> $2
        AND b.start < $3 AND b.start + b.minutes * interval '1 minute' > $4 ORDER BY b.start LIMIT 1`, [id, a?.id || 0, end, d.start]);
      if (clash) { busy.push(`${name} already has an appointment at ${fmt(clash.start, "H:i")}.`); continue; }
      const court = await one(`SELECT start FROM events WHERE assigned_to = $1 AND NOT done AND kind IN ('court', 'meeting')
        AND start < $2 AND start > $3 ORDER BY start LIMIT 1`, [id, end, new Date(+d.start - 3600000)]);
      if (court) busy.push(`${name} has a court date or meeting at ${fmt(court.start, "H:i")}.`);
    }
    if (busy.length) f.err("start", busy.join(" "));
  }
  return f.done();
}
/** Each lawyer is told once when someone else books them for this time. */
async function tellLawyers(u, id, d) {
  if (d.status !== "confirmed") return;
  await tell(d.lawyers.filter(x => x !== u.id), { key: `appointment:${id}:${+d.start}:booked`, title: `New appointment: ${fmt(d.start, "D j M, H:i")}`, body: `With ${d.name}`, url: `/appointments/${id}` });
}
/** Lawyers who stay keep their reminder, unless the time moved. */
async function saveLawyers(id, lawyers, moved) {
  await q("DELETE FROM appointment_lawyers WHERE appointment_id = $1 AND user_id <> ALL($2)", [id, lawyers]);
  if (moved) await q("UPDATE appointment_lawyers SET reminded_at = NULL WHERE appointment_id = $1", [id]);
  for (const l of lawyers) await q("INSERT INTO appointment_lawyers (appointment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, l]);
}
const FIELDS = ["name", "phone", "email", "client_id", "area", "start", "minutes", "status", "message"];

r.post("/appointments", see, async (req, res) => {
  const d = await readAppt(req.user, req.body);
  const a = await tx(async () => {
    const row = await one(`INSERT INTO appointments (${FIELDS.join(", ")}) VALUES (${FIELDS.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, FIELDS.map(f => d[f]));
    await saveLawyers(row.id, d.lawyers);
    return row;
  });
  await tellLawyers(req.user, a.id, d);
  await log(req.user.id, `Saved appointment for ${d.name} (${label(APPT_STATUS, d.status)})`);
  res.status(201).json({ id: a.id });
});

r.put("/appointments/:id", see, async (req, res) => {
  const a = await getAppt(req.user, req.params.id);
  const d = await readAppt(req.user, req.body, a);
  const moved = +new Date(d.start || 0) !== +new Date(a.start || 0);
  await tx(async () => {
    await q(`UPDATE appointments SET ${FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ")} WHERE id = $${FIELDS.length + 1}`, [...FIELDS.map(f => d[f]), a.id]);
    await saveLawyers(a.id, d.lawyers, moved);
  });
  await tellLawyers(req.user, a.id, d);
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
  await addRequest(d, "New appointment request", req.body.website);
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
  await addRequest({ ...d, preferred: null, message: `Subject: ${d.subject}\n\n${d.message}` }, "New website enquiry", req.body.website);
  res.status(201).json({ ok: true });
  // It is already on the Appointments page, so a problem with email does not lose it.
  if (canEmail()) {
    const { email } = await one("SELECT email FROM firm_settings WHERE id = 1");
    if (email) await sendEmail(email, `Website enquiry: ${d.subject}`,
      `${d.name}\nPhone: ${d.phone}\nEmail: ${d.email || "not given"}\nAbout: ${label(AREAS, d.area)}\n\n${d.message}\n\nThis enquiry is also on the Appointments page of the office system.`)
      .catch(e => console.error("Website enquiry email not sent:", e.message));
  }
});

const ROBOT = "[This may be an automatic message]";

/** trap is a hidden field that robots fill in. Browsers sometimes fill it in for real people too, so the request is
 *  marked for the office to judge, never thrown away without a word. Only a flood of marked ones is refused. */
async function addRequest(d, news, trap) {
  if (String(trap || "")) {
    const { n } = await one("SELECT COUNT(*) AS n FROM appointments WHERE from_website AND created_at >= now() - interval '1 hour' AND starts_with(message, $1)", [ROBOT]);
    if (n >= 5) throw new Invalid({ _: "We could not accept this request. Please call the office instead." });
    d = { ...d, message: `${ROBOT}\n\n${d.message}`.slice(0, MAX_MESSAGE) };
  }
  const recent = await one(`SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE phone = $1) AS same FROM appointments
    WHERE from_website AND created_at >= now() - interval '1 hour'`, [d.phone]);
  if (recent.same >= 3 || recent.n >= 40) throw new Invalid({ _: "We have received many requests. Please call the office instead." });
  const a = await one(`INSERT INTO appointments (name, phone, email, area, preferred, message, status, from_website)
    VALUES ($1, $2, $3, $4, $5, $6, 'requested', true) RETURNING id`, [d.name, d.phone, d.email, d.area, d.preferred, d.message]);
  await tellFrontDesk({ key: `request:${a.id}`, title: news, body: `${d.name}, ${label(AREAS, d.area)}`, url: `/appointments/${a.id}` })
    .catch(e => console.error("Notice not saved:", e.message));
}
