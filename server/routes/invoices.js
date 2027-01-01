import express from "express";
import { invoicePdf } from "../invoice-pdf.js";
import { all, one, q, tx, params, paged, log, nextNumber } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId } from "../check.js";
import { allow, invoiceVis, INVOICE_ROW, invoiceOut, matterOptions } from "../access.js";
import { PAY_METHODS, label } from "../../shared/choices.js";
import { addDays, cents, localDate, mwk } from "../../shared/time.js";

const r = express.Router();
export default r;
const see = allow("seesInvoices"), manage = allow("managesInvoices");

r.get("/", see, async (req, res) => {
  const show = ["all", "paid", "unpaid", "overdue", "draft"].includes(req.query.show) ? req.query.show : "all";
  const P = params();
  let where = invoiceVis(req.user, P);
  if (show === "paid") where += " AND i.status = 'issued' AND i.balance <= 0";
  if (show === "unpaid") where += " AND i.balance > 0";
  if (show === "overdue") where += ` AND i.status = 'issued' AND i.balance > 0 AND i.due < ${P(localDate())}`;
  if (show === "draft") where += " AND i.status = 'draft'";
  const sql = `${INVOICE_ROW} WHERE ${where} ORDER BY i.id DESC`;
  const owed = (await one(`SELECT COALESCE(SUM(balance), 0) AS owed FROM (${sql}) x`, P.values)).owed;
  const page = await paged(sql, P, req.query.page);
  page.rows = page.rows.map(invoiceOut);
  res.json({ ...page, show, owed });
});

r.get("/options", manage, async (req, res) => {
  const s = await one("SELECT vat_rate, invoice_days FROM firm_settings WHERE id = 1");
  const today = localDate();
  res.json({ matters: await matterOptions(req.user), defaults: { date: today, due: addDays(today, s.invoice_days), vat_rate: s.vat_rate } });
});

async function getInvoice(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const i = await one(`SELECT i.*, m.number AS matter_number, m.title AS matter_title, c.name AS client_name, c.address AS client_address,
    c.phone AS client_phone, c.email AS client_email
    FROM invoice_view i JOIN matters m ON m.id = i.matter_id JOIN clients c ON c.id = m.client_id WHERE i.id = ${P(id)} AND ${invoiceVis(u, P)}`, P.values);
  if (!i) throw notFound();
  return invoiceOut(i);
}

/** The invoice with its lines and payments, if this person may see it. */
async function fullInvoice(u, rawId) {
  const inv = await getInvoice(u, rawId);
  inv.lines = await all("SELECT *, ROUND(quantity * rate, 2) AS total FROM invoice_lines WHERE invoice_id = $1 ORDER BY id", [inv.id]);
  inv.payments = (await all("SELECT * FROM payments WHERE invoice_id = $1 ORDER BY date, id", [inv.id]))
    .map(p => ({ ...p, method_label: label(PAY_METHODS, p.method) }));
  return inv;
}

/** The PDF, if this person may see the invoice. A draft or cancelled one is not for clients, so it cannot be emailed. */
export async function invoiceFile(u, rawId, loaded) {
  const invoice = loaded || await fullInvoice(u, rawId);
  if (!loaded && invoice.status !== "issued") throw new HttpError(400, "Only an issued invoice can be emailed.");
  return { invoice, name: `Invoice ${invoice.number.replace(/[^\w.-]+/g, "-")}.pdf`, make: async () => invoicePdf(invoice, await one("SELECT * FROM firm_settings WHERE id = 1")) };
}

// The invoice as a PDF file to download, attach to an email or send on WhatsApp.
r.get("/:id/pdf", see, async (req, res) => {
  const inv = await fullInvoice(req.user, req.params.id);
  const { name, make } = await invoiceFile(req.user, req.params.id, inv), pdf = await make();
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `${req.query.view ? "inline" : "attachment"}; filename="${name}"` });
  res.send(pdf);
});

r.get("/:id", see, async (req, res) => {
  const inv = await fullInvoice(req.user, req.params.id);
  const out = { invoice: inv };
  if (req.query.form && req.user.can.managesInvoices) out.options = { matters: await matterOptions(req.user, { current: inv.matter_id }) };
  res.json(out);
});

async function readInvoice(u, body, inv) {
  const f = new Form(body);
  f.pick("matter_id", await matterOptions(u, { current: inv?.matter_id }));
  f.date("date");
  f.date("due");
  f.decimal("vat_rate", { min: 0, max: 100, digits: 5, def: 0 });
  f.str("notes");
  if (f.data.date && f.data.due && f.data.due < f.data.date) f.err("due", "The due date is before the invoice date.");
  // Lines with no description and no rate are ignored, like the blank row at the end of the form.
  const lines = (Array.isArray(body.lines) ? body.lines : [])
    .filter(l => l && !l.delete && [l.description, l.rate].some(v => String(v ?? "").trim()));
  const lineErrors = lines.map(l => {
    const lf = new Form(l);
    lf.str("description", { max: 240, required: true });
    lf.decimal("quantity", { min: 0.01, digits: 8, def: 1 });
    lf.decimal("rate", { min: 0 });
    l.clean = { id: toId(l.id), ...lf.data };
    return lf.ok() ? null : lf.errors;
  });
  if (!lines.length) f.err("lines", "Add at least one line of work or charges.");
  if (lineErrors.some(Boolean)) f.err("line_errors", lineErrors);
  return { ...f.done(), lines: lines.map(l => l.clean) };
}

async function saveLines(invoiceId, lines) {
  const keep = lines.map(l => l.id).filter(Boolean);
  await q(`DELETE FROM invoice_lines WHERE invoice_id = $1${keep.length ? ` AND id <> ALL($2::int[])` : ""}`, keep.length ? [invoiceId, keep] : [invoiceId]);
  for (const l of lines) {
    const upd = l.id && (await q("UPDATE invoice_lines SET description = $1, quantity = $2, rate = $3 WHERE id = $4 AND invoice_id = $5",
      [l.description, l.quantity, l.rate, l.id, invoiceId])).rowCount;
    if (!upd) await q("INSERT INTO invoice_lines (invoice_id, description, quantity, rate) VALUES ($1, $2, $3, $4)", [invoiceId, l.description, l.quantity, l.rate]);
  }
}

r.post("/", manage, async (req, res) => {
  const d = await readInvoice(req.user, req.body);
  const inv = await tx(async () => {
    const number = await nextNumber("INV", localDate().slice(0, 4));
    const row = await one(`INSERT INTO invoices (number, matter_id, date, due, vat_rate, notes, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, number`, [number, d.matter_id, d.date, d.due, d.vat_rate, d.notes, req.user.id]);
    await saveLines(row.id, d.lines);
    await log(req.user.id, `Created invoice ${row.number}`);
    return row;
  });
  res.status(201).json({ id: inv.id });
});

r.put("/:id", manage, async (req, res) => {
  const inv = await getInvoice(req.user, req.params.id);
  const d = await readInvoice(req.user, req.body, inv);
  await tx(async () => {
    const cur = await one("SELECT status FROM invoices WHERE id = $1 FOR UPDATE", [inv.id]);
    if (cur.status !== "draft") throw new HttpError(409, "An issued invoice cannot be changed. Cancel it and make a new one.");
    await q("UPDATE invoices SET matter_id = $1, date = $2, due = $3, vat_rate = $4, notes = $5 WHERE id = $6",
      [d.matter_id, d.date, d.due, d.vat_rate, d.notes, inv.id]);
    await saveLines(inv.id, d.lines);
    await log(req.user.id, `Edited invoice ${inv.number}`);
  });
  res.json({ id: inv.id });
});

r.post(["/:id/issue", "/:id/void"], manage, async (req, res) => {
  const action = req.path.endsWith("/issue") ? "issue" : "void";
  const inv = await getInvoice(req.user, req.params.id);
  const msg = await tx(async () => {
    const cur = await one("SELECT status FROM invoices WHERE id = $1 FOR UPDATE", [inv.id]);
    if (action === "issue" && cur.status === "draft") {
      await q("UPDATE invoices SET status = 'issued' WHERE id = $1", [inv.id]);
      return "Invoice issued. It can no longer be edited.";
    }
    if (action === "void" && cur.status !== "void") {
      if ((await one("SELECT COUNT(*) AS n FROM payments WHERE invoice_id = $1", [inv.id])).n)
        throw new HttpError(409, "This invoice has payments recorded, so it cannot be cancelled.");
      await q("UPDATE invoices SET status = 'void' WHERE id = $1", [inv.id]);
      return "Invoice cancelled.";
    }
    return null;
  });
  if (msg) await log(req.user.id, `${msg.split(".")[0]}: ${inv.number}`);
  res.json({ message: msg });
});

r.post("/:id/payments", manage, async (req, res) => {
  const inv = await getInvoice(req.user, req.params.id);
  await tx(async () => {
    await q("SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [inv.id]);
    const cur = await one("SELECT status, balance FROM invoice_view WHERE id = $1", [inv.id]);
    if (cur.status !== "issued") throw notFound();
    const f = new Form(req.body);
    f.decimal("amount", { min: 0.01 });
    f.date("date");
    f.choice("method", PAY_METHODS, { def: "bank" });
    f.str("reference", { max: 80 });
    if (f.data.amount && !f.errors.amount && cents(f.data.amount) > cents(cur.balance))
      f.err("amount", `This is more than the balance of MWK ${mwk(cur.balance)}.`);
    const d = f.done();
    await q("INSERT INTO payments (invoice_id, amount, date, method, reference, received_by) VALUES ($1, $2, $3, $4, $5, $6)",
      [inv.id, d.amount, d.date, d.method, d.reference, req.user.id]);
    await log(req.user.id, `Recorded payment of MWK ${mwk(d.amount)} on ${inv.number}`);
  });
  res.status(201).json({ ok: true });
});
