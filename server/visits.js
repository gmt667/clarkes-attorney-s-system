// "Used before you": who opened each page last. A page about one record is answered only if the person may open that record.
import express from "express";
import { all, one, q, params } from "./db.js";
import { notFound, toId } from "./check.js";
import { apptVis, clientVis, eventVis, invoiceVis, matterVis } from "./access.js";

const LISTS = {
  "/cases": u => !u.can.noCases, "/clients": u => !u.can.noCases, "/calendar": u => u.can.seesDates, "/appointments": u => u.can.seesAppointments,
  "/invoices": u => u.can.seesInvoices, "/documents": u => u.can.usesDocuments, "/conflict-check": u => u.can.editsCases,
  "/website-pictures": u => u.can.postsToWebsite, "/posters": u => u.can.postsToWebsite,
  "/staff": u => u.can.managesStaff, "/settings": u => u.can.managesSettings, "/activity": u => u.can.managesStaff,
};
const RECORDS = {
  cases: (u, P) => `matters m WHERE ${matterVis(u, "m", P)} AND m.id = `,
  clients: (u, P) => `clients c WHERE ${clientVis(u, "c", P)} AND c.id = `,
  dates: (u, P) => `events e JOIN matters m ON m.id = e.matter_id WHERE ${eventVis(u, P)} AND e.id = `,
  appointments: (u, P) => `appointments a WHERE ${apptVis(u, "a", P)} AND a.id = `,
  invoices: (u, P) => `invoices i JOIN matters m ON m.id = i.matter_id WHERE ${invoiceVis(u, P)} AND i.id = `,
  // As in routes/docs.js: a document on a case follows the case, one on no case is for all who use documents
  documents: (u, P) => `documents d LEFT JOIN matters m ON m.id = d.matter_id WHERE ${u.can.usesDocuments} AND (d.matter_id IS NULL OR (${u.can.seesCaseWork} AND ${matterVis(u, "m", P)})) AND d.id = `,
  staff: u => `users u WHERE ${u.can.managesStaff} AND ${u.can.runsSystem ? "TRUE" : "u.role <> 'it'"} AND u.id = `,
};

/** The page's own address if this person may open it. Editing counts as the same page. */
async function pageFor(u, raw) {
  const path = String(raw || "").replace(/\/edit$/, "");
  if (Object.hasOwn(LISTS, path)) return LISTS[path](u) ? path : null;
  const [, kind, n] = /^\/([a-z]+)\/(\d+)$/.exec(path) || [], id = toId(n);
  if (!id || !Object.hasOwn(RECORDS, kind)) return null;
  const P = params(), from = RECORDS[kind](u, P);
  return (await one(`SELECT 1 FROM ${from}${P(id)}`, P.values)) ? `/${kind}/${id}` : null;
}

const r = express.Router();
export default r;

/** Notes that this person opened the page, and returns who else did, newest first. */
r.post("/visits", async (req, res) => {
  const page = await pageFor(req.user, req.body.page);
  if (!page) throw notFound();
  const others = await all(`SELECT uname(u) AS name, v.at FROM page_visits v JOIN users u ON u.id = v.user_id
    WHERE v.page = $1 AND v.user_id <> $2 ORDER BY v.at DESC LIMIT 5`, [page, req.user.id]);
  await q(`INSERT INTO page_visits (page, user_id) VALUES ($1, $2) ON CONFLICT (page, user_id) DO UPDATE SET at = now()`, [page, req.user.id]);
  res.json({ others });
});
