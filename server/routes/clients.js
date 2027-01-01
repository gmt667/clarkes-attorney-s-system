import express from "express";
import { all, one, q, tx, params, like, paged, log } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId } from "../check.js";
import { allow, clientVis, matterVis, invoiceVis, MATTER_ROW, INVOICE_ROW, matterOut, invoiceOut } from "../access.js";
import { CLIENT_KINDS, label } from "../../shared/choices.js";

const r = express.Router();
export default r;

export async function getClient(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const c = await one(`SELECT c.* FROM clients c WHERE c.id = ${P(id)} AND ${clientVis(u, "c", P)}`, P.values);
  if (!c) throw notFound();
  return { ...c, kind_label: label(CLIENT_KINDS, c.kind) };
}

function readClient(body) {
  const f = new Form(body);
  f.choice("kind", CLIENT_KINDS, { def: "person" });
  f.str("name", { max: 160, required: true });
  f.str("contact_person", { max: 120 });
  f.str("phone", { max: 40 });
  f.email("email");
  f.str("id_number", { max: 60 });
  f.str("address");
  f.str("notes");
  return f.done();
}
const FIELDS = ["kind", "name", "contact_person", "phone", "email", "id_number", "address", "notes"];

r.get("/", async (req, res) => {
  const s = String(req.query.q || "").trim();
  const P = params();
  let where = clientVis(req.user, "c", P);
  if (s) { const t = P(like(s)); where += ` AND (c.name ILIKE ${t} OR c.phone ILIKE ${t} OR c.contact_person ILIKE ${t})`; }
  const page = await paged(`SELECT c.id, c.name, c.kind, c.contact_person, c.phone,
    (SELECT COUNT(*) FROM matters x WHERE x.client_id = c.id) AS n FROM clients c WHERE ${where} ORDER BY c.name, c.id`, P, req.query.page);
  page.rows = page.rows.map(c => ({ ...c, kind_label: label(CLIENT_KINDS, c.kind) }));
  res.json({ ...page, q: s });
});

r.get("/:id", async (req, res) => {
  const u = req.user, client = await getClient(u, req.params.id);
  let P = params();
  const matters = (await all(`${MATTER_ROW} WHERE m.client_id = ${P(client.id)} AND ${matterVis(u, "m", P)} ORDER BY m.id DESC`, P.values)).map(matterOut);
  P = params();
  const invoices = u.can.seesInvoices
    ? (await all(`${INVOICE_ROW} WHERE m.client_id = ${P(client.id)} AND ${invoiceVis(u, P)} ORDER BY i.id DESC`, P.values)).map(invoiceOut)
    : [];
  res.json({ client, matters, invoices });
});

r.post("/", allow("managesClients"), async (req, res) => {
  const d = readClient(req.body);
  const c = await one(`INSERT INTO clients (${FIELDS.join(", ")}, created_by) VALUES (${FIELDS.map((_, i) => `$${i + 1}`).join(", ")}, $${FIELDS.length + 1})
    RETURNING id, name`, [...FIELDS.map(f => d[f]), req.user.id]);
  await log(req.user.id, `Added client ${c.name}`);
  res.status(201).json({ id: c.id });
});

r.put("/:id", allow("managesClients"), async (req, res) => {
  const c = await getClient(req.user, req.params.id);
  const d = readClient(req.body);
  await q(`UPDATE clients SET ${FIELDS.map((f, i) => `${f} = $${i + 1}`).join(", ")} WHERE id = $${FIELDS.length + 1}`, [...FIELDS.map(f => d[f]), c.id]);
  await log(req.user.id, `Edited client ${d.name}`);
  res.json({ id: c.id });
});

/** A client can go once they have no cases. Their past appointments stay, no longer linked to them. */
r.post("/:id/delete", allow("deletesRecords"), async (req, res) => {
  const c = await getClient(req.user, req.params.id);
  if (String(req.body.typed || "").trim().toLowerCase() !== c.name.trim().toLowerCase()) throw new Invalid({ typed: "Type the client's full name to confirm." });
  await tx(async () => {
    if (await one("SELECT 1 FROM matters WHERE client_id = $1", [c.id])) throw new HttpError(409, "This client still has cases. Delete the cases first.");
    await q("UPDATE appointments SET client_id = NULL WHERE client_id = $1", [c.id]);
    await q("DELETE FROM clients WHERE id = $1", [c.id]);
    await log(req.user.id, `Deleted client ${c.name}`);
  });
  res.json({ ok: true });
});
