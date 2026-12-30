// Calendar, court dates and deadlines.
import express from "express";
import { all, one, q, tx, params, log } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { allow, eventVis, apptVis, EVENT_ROW, eventFor, matterOptions, peopleOptions, canSeeMatter } from "../access.js";
import { tell } from "../notices.js";
import { abilities, EVENT_KINDS, label } from "../../shared/choices.js";
import { addDays, fmt, fromLocal, localDate } from "../../shared/time.js";

const r = express.Router();
export default r;
const see = allow("seesDates"), manage = allow("managesDates");

async function getEvent(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const e = await one(`${EVENT_ROW} WHERE e.id = ${P(id)} AND ${eventVis(u, P)}`, P.values);
  if (!e) throw notFound();
  return eventFor(u, e);
}

r.get("/calendar", see, async (req, res) => {
  const u = req.user, today = localDate();
  const m = /^(\d{4})-(\d{2})$/.exec(String(req.query.month || ""));
  const first = m && +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2]}-01` : today.slice(0, 8) + "01";
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday first
  const start = addDays(first, -weekday);
  const weeks = [];
  for (let d = start; weeks.length < 6; ) {
    const week = [];
    for (let i = 0; i < 7; i++, d = addDays(d, 1)) week.push({ date: d, inside: d.slice(0, 7) === first.slice(0, 7), items: [] });
    weeks.push(week);
    if (d.slice(0, 7) !== first.slice(0, 7)) break;
  }
  const lo = fromLocal(`${start}T00:00`), hi = fromLocal(`${addDays(weeks.at(-1)[6].date, 1)}T00:00`);
  const byDay = new Map(weeks.flat().map(c => [c.date, c.items]));
  let P = params();
  for (const e of await all(`${EVENT_ROW} WHERE e.start >= ${P(lo)} AND e.start < ${P(hi)} AND ${eventVis(u, P)}`, P.values))
    byDay.get(localDate(e.start))?.push({ start: e.start, text: e.title, kind: e.kind, done: e.done, url: `/dates/${e.id}` });
  P = params();
  for (const a of await all(`SELECT a.* FROM appointments a WHERE a.status = 'confirmed' AND a.start >= ${P(lo)} AND a.start < ${P(hi)}
    AND ${apptVis(u, "a", P)}`, P.values))
    byDay.get(localDate(a.start))?.push({ start: a.start, text: a.name, kind: "appointment", url: `/appointments/${a.id}` });
  for (const items of byDay.values()) items.sort((a, b) => new Date(a.start) - new Date(b.start));
  const prev = addDays(first, -1).slice(0, 7), next = addDays(first, 32).slice(0, 7);
  res.json({ first, today, prev, next, weeks });
});

async function options(u, e) {
  return { matters: await matterOptions(u, { current: e?.matter_id, openOnly: true }), people: await peopleOptions(e?.assigned_to) };
}

r.get("/dates/options", manage, async (req, res) => res.json(await options(req.user)));

r.get("/dates/:id", see, async (req, res) => {
  const e = await getEvent(req.user, req.params.id);
  res.json({ event: e, options: req.query.form && req.user.can.managesDates ? await options(req.user, e) : undefined });
});

async function readEvent(u, body, e) {
  const opts = await options(u, e);
  const f = new Form(body);
  f.choice("kind", EVENT_KINDS, { def: "court" });
  f.str("title", { max: 160, required: true });
  f.pick("matter_id", opts.matters);
  f.datetime("start");
  f.str("place", { max: 160 });
  f.pick("assigned_to", opts.people);
  f.int("remind_days", { min: 0, max: 60, def: 3 });
  const d = f.data;
  if (d.matter_id && d.assigned_to) {
    const p = await one("SELECT id, role, uname(u) AS name FROM users u WHERE id = $1", [d.assigned_to]);
    const can = abilities(p.role); // a process server or logistics person needs only the task, not the case
    if (!can.tasksOnly && !(await canSeeMatter({ id: p.id, role: p.role, can }, d.matter_id)))
      f.err("assigned_to", `${p.name} does not have access to this case. Add them to the case first.`);
  }
  return f.done();
}
const FIELDS = ["kind", "title", "matter_id", "start", "place", "assigned_to", "remind_days"];
/** People are told when someone else gives them a date, or moves it. */
async function tellPerson(u, id, d, number) {
  if (d.assigned_to === u.id) return;
  await tell([d.assigned_to], { key: `date:${id}:${+d.start}:given`, title: `${label(EVENT_KINDS, d.kind)} for you: ${fmt(d.start, "D j M, H:i")}`, body: `${d.title}, ${number}`, url: `/dates/${id}` });
}
const caseNo = id => one("SELECT number FROM matters WHERE id = $1", [id]).then(m => m.number);

r.post("/dates", manage, async (req, res) => {
  const d = await readEvent(req.user, req.body);
  const e = await one(`INSERT INTO events (${FIELDS.join(", ")}) VALUES (${FIELDS.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, FIELDS.map(f => d[f]));
  await tellPerson(req.user, e.id, d, await caseNo(d.matter_id));
  await log(req.user.id, `Added date '${d.title}' on ${await caseNo(d.matter_id)}`);
  res.status(201).json({ id: e.id });
});

r.put("/dates/:id", manage, async (req, res) => {
  const e = await getEvent(req.user, req.params.id);
  if (e.done) throw new HttpError(409, "This date already has an outcome, so it can no longer be changed.");
  const d = await readEvent(req.user, req.body, e);
  const moved = +new Date(d.start) !== +new Date(e.start);
  await q(`UPDATE events SET ${FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ")}${moved ? ", reminded_at = NULL" : ""} WHERE id = $${FIELDS.length + 1}`,
    [...FIELDS.map(f => d[f]), e.id]);
  if (moved || d.assigned_to !== e.assigned_to) await tellPerson(req.user, e.id, d, await caseNo(d.matter_id));
  await log(req.user.id, `Edited date '${d.title}' on ${await caseNo(d.matter_id)}`);
  res.json({ id: e.id });
});

/** Records what happened. If the hearing was adjourned, the next date goes straight into the calendar. */
r.post("/dates/:id/outcome", see, async (req, res) => {
  const result = await tx(async () => {
    const e = await getEvent(req.user, req.params.id);
    if (!req.user.can.managesDates && e.assigned_to !== req.user.id) throw new HttpError(403, "Only the person responsible can record this outcome.");
    await q("SELECT 1 FROM events WHERE id = $1 FOR UPDATE", [e.id]);
    const fresh = await one("SELECT done FROM events WHERE id = $1", [e.id]);
    if (fresh.done) throw new HttpError(409, "This date already has an outcome, so it can no longer be changed.");
    const f = new Form(req.body);
    f.str("outcome", { required: true });
    f.datetime("next_start", { required: false });
    const d = f.done();
    if (!d.outcome) throw new Invalid({ outcome: REQUIRED });
    await q("UPDATE events SET done = true, outcome = $1 WHERE id = $2", [d.outcome, e.id]);
    await log(req.user.id, `Recorded outcome of '${e.title}' on ${e.matter_number}`);
    if (!req.user.can.managesDates) {
      const { lead_id } = await one("SELECT lead_id FROM matters WHERE id = $1", [e.matter_id]);
      await tell([lead_id], { key: `date:${e.id}:outcome`, title: `Done: ${e.kind_label.toLowerCase()}, ${e.matter_number}`, body: `${req.user.name}: ${d.outcome}`, url: `/dates/${e.id}` });
    }
    if (!d.next_start) return { matter: e.matter_id };
    const n = await one(`INSERT INTO events (matter_id, kind, title, start, place, assigned_to, remind_days)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [e.matter_id, e.kind, e.title, d.next_start, e.place, e.assigned_to, e.remind_days]);
    return { next: n.id };
  });
  res.json(result);
});
