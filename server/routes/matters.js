import express from "express";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { all, one, q, tx, params, like, paged, log, nextNumber } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { allow, matterVis, eventVis, invoiceVis, MATTER_ROW, INVOICE_ROW, EVENT_ROW, matterOut, eventOut, invoiceOut,
  lawyerOptions, teamOptions, clientOptions } from "../access.js";
import { AREAS, MATTER_STATUS, values, isLawyer } from "../../shared/choices.js";
import { localDate } from "../../shared/time.js";
import { listForMatter } from "./docs.js";

const r = express.Router();
export default r;

export async function getMatter(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const m = await one(`SELECT m.*, c.name AS client_name, uname(l) AS lead_name FROM matters m
    JOIN clients c ON c.id = m.client_id JOIN users l ON l.id = m.lead_id WHERE m.id = ${P(id)} AND ${matterVis(u, "m", P)}`, P.values);
  if (!m) throw notFound();
  return matterOut(m);
}

const teamOf = id => all("SELECT u.id, uname(u) AS name FROM matter_team t JOIN users u ON u.id = t.user_id WHERE t.matter_id = $1 ORDER BY u.first_name, u.last_name, u.username", [id]);

async function options(u, m) {
  const team = m ? (await teamOf(m.id)).map(t => t.id) : [];
  return {
    clients: await clientOptions(u, m?.client_id),
    lawyers: await lawyerOptions(m?.lead_id),
    team: await teamOptions(team),
  };
}

r.get("/", async (req, res) => {
  const g = req.query, s = String(g.q || "").trim();
  const status = g.status === undefined ? "open" : String(g.status), area = String(g.area || "");
  const P = params();
  let where = matterVis(req.user, "m", P);
  if (s) { const t = P(like(s)); where += ` AND (m.title ILIKE ${t} OR m.number ILIKE ${t} OR c.name ILIKE ${t} OR m.court_number ILIKE ${t})`; }
  if (values(MATTER_STATUS).includes(status)) where += ` AND m.status = ${P(status)}`;
  if (values(AREAS).includes(area)) where += ` AND m.area = ${P(area)}`;
  const page = await paged(`${MATTER_ROW} WHERE ${where} ORDER BY m.id DESC`, P, g.page);
  page.rows = page.rows.map(matterOut);
  res.json({ ...page, q: s, status, area });
});

r.get("/options", allow("editsCases"), async (req, res) => {
  res.json({ ...(await options(req.user)), today: localDate() });
});

r.get("/:id", async (req, res) => {
  const u = req.user, m = await getMatter(u, req.params.id);
  m.team = await teamOf(m.id);
  const out = { matter: m, events: [], notes: [], documents: [], invoices: [] };
  if (!u.can.seesCaseWork) m.description = "";
  else {
    const P = params();
    out.events = (await all(`${EVENT_ROW} WHERE e.matter_id = ${P(m.id)} AND ${eventVis(u, P)} ORDER BY e.done, e.start`, P.values)).map(eventOut);
    out.notes = await all("SELECT n.*, uname(a) AS author_name FROM notes n JOIN users a ON a.id = n.author_id WHERE n.matter_id = $1 ORDER BY n.created_at DESC, n.id DESC", [m.id]);
    out.documents = await listForMatter(m.id);
  }
  if (u.can.seesInvoices) {
    const P = params();
    out.invoices = (await all(`${INVOICE_ROW} WHERE i.matter_id = ${P(m.id)} AND ${invoiceVis(u, P)} ORDER BY i.id DESC`, P.values)).map(invoiceOut);
  }
  if (u.can.editsCases && req.query.form) out.options = await options(u, m);
  res.json(out);
});

async function readMatter(u, body, m) {
  const opts = await options(u, m);
  const f = new Form(body);
  f.str("title", { max: 200, required: true });
  f.pick("client_id", opts.clients);
  f.choice("area", AREAS, { def: "litigation" });
  if (m) f.choice("status", MATTER_STATUS);
  f.pick("lead_id", opts.lawyers);
  for (const k of ["opposing_party", "opposing_counsel"]) f.str(k, { max: 200 });
  f.str("court", { max: 160 });
  f.str("court_number", { max: 80 });
  f.date("opened");
  f.str("description");
  f.pickMany("team", opts.team);
  const d = f.data;
  if (isLawyer(u.role) && d.lead_id && d.lead_id !== u.id && !d.team.includes(u.id))
    f.err("team", "Keep yourself as lead or on the team, or you will lose access to this case.");
  return f.done();
}
const FIELDS = ["title", "client_id", "area", "lead_id", "opposing_party", "opposing_counsel", "court", "court_number", "opened", "description"];

async function saveTeam(id, team) {
  await q("DELETE FROM matter_team WHERE matter_id = $1", [id]);
  for (const uid of team) await q("INSERT INTO matter_team (matter_id, user_id) VALUES ($1, $2)", [id, uid]);
}

r.post("/", allow("editsCases"), async (req, res) => {
  const d = await readMatter(req.user, req.body);
  const m = await tx(async () => {
    const number = await nextNumber("CA", localDate().slice(0, 4));
    const row = await one(`INSERT INTO matters (number, ${FIELDS.join(", ")}) VALUES ($1, ${FIELDS.map((_, i) => `$${i + 2}`).join(", ")})
      RETURNING id, number, title`, [number, ...FIELDS.map(f => d[f])]);
    await saveTeam(row.id, d.team);
    await log(req.user.id, `Opened case ${row.number} ${row.title}`);
    return row;
  });
  res.status(201).json({ id: m.id, number: m.number });
});

r.put("/:id", allow("editsCases"), async (req, res) => {
  const m = await getMatter(req.user, req.params.id);
  const d = await readMatter(req.user, req.body, m);
  const closed = d.status === "closed" ? m.closed || localDate() : null;
  await tx(async () => {
    await q(`UPDATE matters SET ${FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ")}, status = $${FIELDS.length + 1}, closed = $${FIELDS.length + 2}
      WHERE id = $${FIELDS.length + 3}`, [...FIELDS.map(f => d[f]), d.status, closed, m.id]);
    await saveTeam(m.id, d.team);
    await log(req.user.id, `Edited case ${m.number} ${d.title}`);
  });
  res.json({ id: m.id });
});

r.post("/:id/notes", allow("seesCaseWork"), async (req, res) => {
  const m = await getMatter(req.user, req.params.id);
  const text = String(req.body.text || "").trim();
  if (!text) throw new Invalid({ text: REQUIRED });
  await q("INSERT INTO notes (matter_id, text, author_id) VALUES ($1, $2, $3)", [m.id, text.replace(/\r\n/g, "\n"), req.user.id]);
  await log(req.user.id, `Added note to ${m.number}`);
  res.status(201).json({ ok: true });
});

/** Removes a case and everything filed under it. One with invoices that went out, or money paid, is a financial record and stays. */
r.post("/:id/delete", allow("deletesRecords"), async (req, res) => {
  const m = await getMatter(req.user, req.params.id);
  if (String(req.body.typed || "").trim().toLowerCase() !== m.number.toLowerCase()) throw new Invalid({ typed: `Type ${m.number} to confirm.` });
  const files = await tx(async () => {
    const kept = await one(`SELECT 1 FROM invoices i WHERE i.matter_id = $1 AND (i.status <> 'draft' OR EXISTS (SELECT 1 FROM payments p WHERE p.invoice_id = i.id))`, [m.id]);
    if (kept) throw new HttpError(409, "This case has invoices or payments, which the firm must keep. Close the case instead.");
    const docs = await all("SELECT file_path FROM documents WHERE matter_id = $1", [m.id]);
    for (const table of ["invoices", "documents", "notes", "events", "matter_team"]) await q(`DELETE FROM ${table} WHERE matter_id = $1`, [m.id]);
    await q("DELETE FROM matters WHERE id = $1", [m.id]);
    await log(req.user.id, `Deleted case ${m.number} ${m.title}`);
    return docs.map(d => d.file_path).filter(Boolean);
  });
  for (const file of files) fs.rm(path.join(config.DOCS_DIR, file), { force: true }, () => {});
  res.json({ ok: true });
});
