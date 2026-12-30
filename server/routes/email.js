// Email from the system. Each person writes from their own company address, set on their staff account, and replies go to
// their own mailbox. The server's mail program sends it, so nobody's email password is kept here.
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import { config, ROOT } from "../config.js";
import { all, one, q, params, log } from "../db.js";
import { Form, HttpError, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { apptVis, clientVis, matterVis } from "../access.js";
import { canStaffEmail, sendStaffEmail } from "../notify.js";
import { invoiceFile } from "./invoices.js";
import { documentFile } from "./docs.js";
import { ownAddress, ownMessage } from "./inbox.js";
import { ALLOWED_FILES } from "../../shared/choices.js";
import { SIGNATURE } from "../../shared/signature.js";
import { fmt, mwk } from "../../shared/time.js";

const MAX_MB = 15, MAX_FILES = 5, MAX_PEOPLE = 25, MAX_HOUR = 100;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_FILES, fields: 12, fieldSize: 200 * 1024 } }).any();
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

const LOGO = () => ({ filename: "clarkes-logo.png", content: fs.readFileSync(path.join(ROOT, "client", "public", "signature-logo.png")), cid: "firm-logo", contentDisposition: "inline" });
const escape = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const block = (s, style) => `<div style="white-space:pre-wrap;${style}">${escape(s)}</div>`;
/** The message with the firm's logo and signature under it, as plain text and as a formatted copy. */
const signed = body => ({
  text: `${body.trimEnd()}\n\n-- \n${SIGNATURE}\n`,
  html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2430">${block(body.trimEnd(), "")}`
    + `<p style="margin:24px 0 12px"><img src="cid:firm-logo" width="180" alt="Clarkes Attorneys"></p>${block(SIGNATURE, "font-size:12px;color:#5b6675")}</div>`,
});

const r = express.Router();
export default r;

r.get("/email", async (req, res) => {
  const u = req.user, P = params();
  const contacts = await all(`SELECT c.name, c.email FROM clients c WHERE c.email <> '' AND ${clientVis(u, "c", P)} ORDER BY c.name LIMIT 500`, P.values);
  const sent = await all("SELECT id, recipients, subject, at FROM sent_emails WHERE user_id = $1 ORDER BY id DESC LIMIT 30", [u.id]);
  res.json({ from: ownAddress(u), ready: canStaffEmail(), domain: config.COMPANY_EMAIL_DOMAIN, contacts, sent, signature: ["", "", "Kind regards,", u.name, u.role_label].join("\n") });
});

/** What to start with when Email is pressed on a client, case, appointment, invoice or document. */
r.get("/email/draft", async (req, res) => {
  const u = req.user, P = params(), draft = { to: "", subject: "", dear: "" };
  const id = k => toId(req.query[k]);
  if (req.query.reply) {
    const m = await ownMessage(req, req.query.reply);
    const quoted = m.text.slice(0, 8000).trimEnd().split("\n").map(l => `> ${l}`).join("\n");
    Object.assign(draft, { to: m.replyTo, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
      quoted: `On ${fmt(m.at || new Date(), "j F Y, H:i")}, ${m.from} wrote:\n${quoted}` });
  } else if (req.query.client) {
    const c = id("client") && await one(`SELECT name, email FROM clients c WHERE c.id = ${P(id("client"))} AND ${clientVis(u, "c", P)}`, P.values);
    if (!c) throw notFound();
    Object.assign(draft, { to: c.email, dear: c.name });
  } else if (req.query.case) {
    const m = id("case") && await one(`SELECT m.number, m.title, c.name, c.email FROM matters m JOIN clients c ON c.id = m.client_id WHERE m.id = ${P(id("case"))} AND ${matterVis(u, "m", P)}`, P.values);
    if (!m) throw notFound();
    Object.assign(draft, { to: m.email, dear: m.name, subject: `${m.title} (our file ${m.number})` });
  } else if (req.query.appointment) {
    const a = id("appointment") && await one(`SELECT name, email FROM appointments a WHERE a.id = ${P(id("appointment"))} AND ${apptVis(u, "a", P)}`, P.values);
    if (!a) throw notFound();
    Object.assign(draft, { to: a.email, dear: a.name, subject: "Your enquiry to Clarkes Attorneys" });
  } else if (req.query.invoice) {
    const f = await invoiceFile(u, req.query.invoice);
    Object.assign(draft, { to: f.invoice.client_email, dear: f.invoice.client_name, subject: `Invoice ${f.invoice.number}`, attached: f.name,
      text: `Please find attached our invoice ${f.invoice.number}, dated ${fmt(f.invoice.date, "j F Y")}. ${Number(f.invoice.balance) > 0 ? `The amount due is MWK ${mwk(f.invoice.balance)}, payable by ${fmt(f.invoice.due, "j F Y")}.` : "It is paid in full. Thank you."}` });
  } else if (req.query.document) {
    const f = await documentFile(u, req.query.document);
    Object.assign(draft, { subject: f.title, attached: f.name, text: `Please find attached: ${f.title}.` });
  }
  res.json(draft);
});

/** "a@b.mw, Name <c@d.mw>; e@f.mw" as a list, or a mistake on the field. */
function people(f, field, required) {
  const list = f.raw(field).split(/[,;\n]+/).map(s => (/<([^<>]*)>/.exec(s)?.[1] ?? s).trim().toLowerCase()).filter(Boolean);
  const wrong = list.find(a => a.length > 254 || !ADDRESS.test(a));
  if (required && !list.length) f.err(field, REQUIRED);
  else if (wrong) f.err(field, `“${wrong.slice(0, 80)}” is not an email address. Put a comma between two addresses.`);
  return [...new Set(list)];
}

r.post("/email", async (req, res) => {
  const u = req.user, from = ownAddress(u);
  await new Promise((resolve, reject) => upload(req, res, err => {
    if (["LIMIT_FILE_SIZE", "LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE"].includes(err?.code)) return reject(new Invalid({ files: `Attach at most ${MAX_FILES} files, ${MAX_MB} MB together.` }));
    if (err) return reject(new Invalid({ _: "The email could not be read. Try again." }));
    resolve();
  }));
  if (!canStaffEmail()) throw new HttpError(503, "Email is not set up on the server yet.");
  if (!from) throw new HttpError(400, `Your account has no company email address ending in @${config.COMPANY_EMAIL_DOMAIN}. Ask the administrator to add it.`);
  const f = new Form(req.body);
  const to = people(f, "to", true), cc = people(f, "cc").filter(a => !to.includes(a));
  if (to.length + cc.length > MAX_PEOPLE) f.err("to", `Send to at most ${MAX_PEOPLE} people at a time.`);
  const subject = f.str("subject", { max: 200, required: true }).replace(/\s+/g, " ");
  const body = f.str("body", { max: 50000, required: true });
  const files = (req.files || []).map(x => ({ filename: Buffer.from(x.originalname, "latin1").toString("utf8").slice(0, 200), content: x.buffer }));
  const bad = files.find(x => !ALLOWED_FILES.includes(path.extname(x.filename).toLowerCase()));
  if (bad) f.err("files", `“${bad.filename}” is not a type of file that can be sent.`);
  f.done();
  // Checked again here, so nobody can attach what they may not open
  if (req.body.invoice) { const x = await invoiceFile(u, req.body.invoice); files.unshift({ filename: x.name, content: await x.make() }); }
  if (req.body.document) { const x = await documentFile(u, req.body.document); files.unshift({ filename: x.name, content: await x.make() }); }
  if (files.reduce((n, x) => n + x.content.length, 0) > MAX_MB * 1024 * 1024) throw new Invalid({ files: `The files are larger than ${MAX_MB} MB together.` });
  const { n } = await one("SELECT COALESCE(SUM(people), 0)::int AS n FROM sent_emails WHERE user_id = $1 AND at > now() - interval '1 hour'", [u.id]);
  if (n + to.length + cc.length > MAX_HOUR) throw new Invalid({ _: `You can email ${MAX_HOUR} people an hour. Wait a while, then send the rest.` });

  // Their own copy goes only in the delivery list, not in the message, so the other people do not see it
  const bcc = ["1", "true", "on"].includes(String(req.body.copy || "")) && ![...to, ...cc].includes(from) ? [from] : [];
  try {
    await sendStaffEmail({ from: { name: u.name, address: from }, to, cc, subject, ...signed(body), attachments: [...files, LOGO()], envelope: { from, to: [...to, ...cc, ...bcc] } });
  } catch (e) {
    console.error("Email from", from, "failed:", e.message);
    throw new HttpError(502, "The email was not sent. Your message is still here: try again in a few minutes.");
  }
  const all_ = [...to, ...cc];
  await q("INSERT INTO sent_emails (user_id, recipients, people, subject, body, attachments) VALUES ($1, $2, $3, $4, $5, $6)",
    [u.id, all_.join(", "), all_.length, subject, body, files.map(x => x.filename).join("\n")]);
  await log(u.id, `Emailed ${all_.slice(0, 3).join(", ")}${all_.length > 3 ? ` and ${all_.length - 3} more` : ""}`);
  res.status(201).json({ ok: true });
});

/** One of the person's own sent emails. Nobody else can read it here. */
r.get("/email/sent/:id", async (req, res) => {
  const id = toId(req.params.id);
  const e = id && await one("SELECT id, recipients, subject, body, attachments, at FROM sent_emails WHERE id = $1 AND user_id = $2", [id, req.user.id]);
  if (!e) throw notFound();
  res.json(e);
});
