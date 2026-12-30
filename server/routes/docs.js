// The document library: letters and spreadsheets written in the system, Word and Excel files brought in
// to be edited here, and any other file kept as it is. Documents on a case follow that case's access;
// documents on no case are firm documents that all staff can open.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import { config } from "../config.js";
import { all, one, q, params, like, paged, log } from "../db.js";
import { HttpError, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { allow, matterVis, matterOptions, canSeeMatter } from "../access.js";
import { cleanHtml, letterToDocx, MAX_BODY } from "../richtext.js";
import { sheetToXlsx, xlsxToSheet, csvToSheet, docxToHtml, sheetToCsv } from "../convert.js";
import { cleanSheet, blankSheet } from "../../shared/sheet.js";
import { ALLOWED_FILES, MAX_FILE_MB, DOC_KINDS, label } from "../../shared/choices.js";

const r = express.Router();
export default r;
r.use(allow("usesDocuments"));

const EDITABLE = { ".docx": "letter", ".xlsx": "sheet", ".csv": "sheet" };
const INLINE = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };

/** Which documents this person can open. The query must LEFT JOIN matters as m. */
function docVis(u, P) {
  return `(d.matter_id IS NULL OR ${u.can.seesCaseWork ? matterVis(u, "m", P) : "FALSE"})`;
}
const FROM = `FROM documents d LEFT JOIN matters m ON m.id = d.matter_id JOIN users b ON b.id = d.uploaded_by LEFT JOIN users e ON e.id = d.updated_by`;
const COLS = `d.id, d.kind, d.title, d.matter_id, d.original_name, d.uploaded_at AS created_at, COALESCE(d.updated_at, d.uploaded_at) AS changed_at,
  m.number AS matter_number, m.title AS matter_title, uname(b) AS created_by_name, COALESCE(uname(e), uname(b)) AS changed_by_name`;
const docOut = d => ({ ...d, kind_label: label(DOC_KINDS, d.kind), ext: d.original_name ? path.extname(d.original_name).toLowerCase() : "" });

export async function listForMatter(matterId) {
  return (await all(`SELECT ${COLS} ${FROM} WHERE d.matter_id = $1 ORDER BY changed_at DESC, d.id DESC`, [matterId])).map(docOut);
}

async function getDoc(u, rawId) {
  const id = toId(rawId);
  if (!id) throw notFound();
  const P = params();
  const d = await one(`SELECT ${COLS}, d.body, d.sheet, d.revision, d.file_path, d.uploaded_by ${FROM} WHERE d.id = ${P(id)} AND ${docVis(u, P)}`, P.values);
  if (!d) throw notFound();
  return docOut(d);
}
const canDelete = (u, d) => u.can.administers || d.uploaded_by === u.id;

/** The case a document goes on: none, or one this person can open. */
async function pickMatter(u, raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  if (!u.can.seesCaseWork) throw new Invalid({ matter_id: "Your role cannot put documents on a case. Leave this empty." });
  const id = toId(raw);
  if (!id || !(await canSeeMatter(u, id))) throw new Invalid({ matter_id: "Select a valid choice. That choice is not one of the available choices." });
  return id;
}
function cleanTitle(raw, errors) {
  const t = String(raw ?? "").trim();
  if (!t) errors.title = REQUIRED;
  else if (t.length > 160) errors.title = "Ensure this value has at most 160 characters.";
  return t;
}
const where = d => (d.matter_number ? ` on ${d.matter_number}` : " (firm document)");

// ---- Lists

r.get("/", async (req, res) => {
  const u = req.user, P = params(), cond = [docVis(u, P)];
  const text = String(req.query.q || "").trim(), kind = String(req.query.kind || ""), onCase = String(req.query.case || "");
  if (text) { const t = P(like(text)); cond.push(`(d.title ILIKE ${t} OR d.original_name ILIKE ${t} OR m.number ILIKE ${t} OR m.title ILIKE ${t})`); }
  if (DOC_KINDS.some(([v]) => v === kind)) cond.push(`d.kind = ${P(kind)}`);
  if (onCase === "firm") cond.push("d.matter_id IS NULL");
  else if (toId(onCase)) cond.push(`d.matter_id = ${P(toId(onCase))}`);
  const list = await paged(`SELECT ${COLS} ${FROM} WHERE ${cond.join(" AND ")} ORDER BY changed_at DESC, d.id DESC`, P, req.query.page);
  res.json({ ...list, rows: list.rows.map(docOut), kinds: DOC_KINDS });
});

r.get("/options", async (req, res) => {
  res.json({ matters: req.user.can.seesCaseWork ? await matterOptions(req.user) : [], kinds: DOC_KINDS, max_mb: MAX_FILE_MB, files: ALLOWED_FILES });
});

// ---- Writing a new letter or spreadsheet

r.post("/", async (req, res) => {
  const u = req.user, b = req.body || {}, errors = {};
  const kind = b.kind === "sheet" ? "sheet" : b.kind === "letter" ? "letter" : null;
  if (!kind) errors.kind = REQUIRED;
  const title = cleanTitle(b.title, errors);
  if (kind === "letter" && String(b.body || "").length > MAX_BODY) errors._ = "This document is too long to save.";
  if (Object.keys(errors).length) throw new Invalid(errors);
  const matterId = await pickMatter(u, b.matter_id);
  const sheet = kind === "sheet" ? cleanSheet(b.sheet) || blankSheet() : null;
  const d = await one(`INSERT INTO documents (kind, title, matter_id, body, sheet, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [kind, title, matterId, kind === "letter" ? cleanHtml(b.body) : "", sheet, u.id]);
  const full = await getDoc(u, d.id);
  await log(u.id, `Created ${kind === "letter" ? "letter" : "spreadsheet"} '${title}'${where(full)}`);
  res.status(201).json({ id: d.id });
});

// ---- Uploading, with Word and Excel files made editable if asked

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1, fields: 6 },
  fileFilter(req, file, cb) {
    const ok = ALLOWED_FILES.includes(path.extname(file.originalname).toLowerCase());
    if (!ok) req.badType = true;
    cb(null, ok);
  },
}).single("file");

/** Keeps the file in data/documents/<case id or "firm">/<random name>; returns the path to store. */
function store(buffer, ext, matterId) {
  const folder = String(matterId || "firm");
  fs.mkdirSync(path.join(config.DOCS_DIR, folder), { recursive: true });
  const rel = `${folder}/${crypto.randomUUID().replace(/-/g, "")}${ext}`;
  fs.writeFileSync(path.join(config.DOCS_DIR, rel), buffer, { mode: 0o600 });
  return rel;
}

/** Turns a Word, Excel or CSV file into an editable letter or sheet. */
async function convert(buffer, ext) {
  try {
    if (ext === ".docx") return { kind: "letter", ...(await docxToHtml(buffer)) };
    if (ext === ".xlsx") return { kind: "sheet", ...(await xlsxToSheet(buffer)) };
    if (ext === ".csv") return { kind: "sheet", ...csvToSheet(buffer.toString("utf8")) };
  } catch (e) {
    if (e.tooBig) throw new Invalid({ file: "This spreadsheet is too big to edit here (more than 2,000 rows). Untick “make it editable” to keep it as a file." });
    throw new Invalid({ file: "This file could not be read. It may be damaged or password protected. Untick “make it editable” to keep it as a file." });
  }
  return null;
}

r.post("/upload", async (req, res) => {
  const u = req.user;
  await new Promise((resolve, reject) => upload(req, res, err => {
    if (err?.code === "LIMIT_FILE_SIZE") return reject(new Invalid({ file: `The file is larger than ${MAX_FILE_MB} MB.` }));
    if (err) return reject(new Invalid({ file: "The file could not be uploaded. Try again." }));
    resolve();
  }));
  const f = req.file, errors = {};
  if (req.badType) errors.file = "This type of file is not accepted.";
  else if (!f) errors.file = REQUIRED;
  const original = f ? Buffer.from(f.originalname, "latin1").toString("utf8").slice(0, 255) : "";
  const ext = path.extname(original).toLowerCase();
  const title = cleanTitle(String(req.body.title || "").trim() || path.basename(original, ext), errors);
  if (Object.keys(errors).length) throw new Invalid(errors);
  const matterId = await pickMatter(u, req.body.matter_id);
  const wantsEdit = ["1", "true", "on"].includes(String(req.body.convert || ""));
  const made = wantsEdit && EDITABLE[ext] ? await convert(f.buffer, ext) : null;
  const filePath = store(f.buffer, ext, matterId);
  const d = await one(`INSERT INTO documents (kind, title, matter_id, body, sheet, file_path, original_name, uploaded_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [made?.kind || "file", title, matterId, made?.body || "", made?.sheet || null, filePath, original, u.id]);
  const full = await getDoc(u, d.id);
  await log(u.id, `${made ? "Imported" : "Uploaded"} '${title}'${where(full)}`);
  res.status(201).json({ id: d.id, note: made?.note || "" });
});

// ---- One document

r.get("/:id", async (req, res) => {
  const d = await getDoc(req.user, req.params.id);
  const { file_path, uploaded_by, ...out } = d;
  res.json({ ...out, has_file: Boolean(file_path), can_delete: canDelete(req.user, d), opens_inline: Boolean(INLINE[d.ext]),
    can_convert: d.kind === "file" && Boolean(EDITABLE[d.ext]) });
});

r.put("/:id", async (req, res) => {
  const u = req.user, d = await getDoc(u, req.params.id), b = req.body || {}, errors = {};
  const title = cleanTitle(b.title ?? d.title, errors);
  if (d.kind === "letter" && String(b.body ?? "").length > MAX_BODY) errors._ = "This document is too long to save.";
  if (Object.keys(errors).length) throw new Invalid(errors);
  const matterId = "matter_id" in b ? await pickMatter(u, b.matter_id) : d.matter_id;
  const body = d.kind === "letter" && "body" in b ? cleanHtml(b.body) : d.body;
  const sheet = d.kind === "sheet" && "sheet" in b ? cleanSheet(b.sheet) || d.sheet : d.sheet;
  const row = await one(`UPDATE documents SET title = $1, matter_id = $2, body = $3, sheet = $4, revision = revision + 1, updated_by = $5, updated_at = now()
    WHERE id = $6 AND revision = $7 RETURNING revision`, [title, matterId, body, sheet, u.id, d.id, Number(b.revision) || 0]);
  if (!row) throw new HttpError(409, "Someone else saved this document while you were working on it. Copy your changes, reload the page, and add them again.");
  await log(u.id, `Edited '${title}'${where(await getDoc(u, d.id))}`);
  res.json({ revision: row.revision });
});

r.delete("/:id", async (req, res) => {
  const u = req.user, d = await getDoc(u, req.params.id);
  if (!canDelete(u, d)) throw new HttpError(403, "Only the person who added this document, or a partner, can delete it.");
  await q("DELETE FROM documents WHERE id = $1", [d.id]);
  if (d.file_path) fs.rm(path.join(config.DOCS_DIR, d.file_path), { force: true }, () => {});
  await log(u.id, `Deleted '${d.title}'${where(d)}`);
  res.json({ ok: true });
});

/** The file as it was uploaded. PDFs and pictures can open in the browser; everything else downloads. */
r.get("/:id/file", async (req, res) => {
  const d = await getDoc(req.user, req.params.id);
  const file = d.file_path && path.join(config.DOCS_DIR, d.file_path);
  if (!file || !fs.existsSync(file)) throw notFound();
  const inline = req.query.inline === "1" && INLINE[d.ext];
  await log(req.user.id, `${inline ? "Opened" : "Downloaded"} '${d.title}'${where(d)}`);
  if (inline) {
    res.set({ "Content-Type": inline, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(d.original_name)}` });
    return res.sendFile(file);
  }
  res.download(file, d.original_name);
});

const fileName = (title, ext) => `${title.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 100) || "document"}${ext}`;
const send = (res, buffer, type, name) => {
  res.set({ "Content-Type": type, "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'")}"; filename*=UTF-8''${encodeURIComponent(name)}` });
  res.send(buffer);
};

/** A letter as Word, or a spreadsheet as Excel or CSV, with the letterhead. */
r.get("/:id/export/:format", async (req, res) => {
  const d = await getDoc(req.user, req.params.id), format = req.params.format;
  const firm = await one("SELECT * FROM firm_settings WHERE id = 1");
  let out;
  if (d.kind === "letter" && format === "docx") out = [await letterToDocx(d, firm), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"];
  else if (d.kind === "sheet" && format === "xlsx") out = [await sheetToXlsx(d, firm), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"];
  else if (d.kind === "sheet" && format === "csv") out = [Buffer.from(sheetToCsv(d), "utf8"), "text/csv; charset=utf-8", ".csv"];
  else throw notFound();
  await log(req.user.id, `Exported '${d.title}' as ${format.toUpperCase()}${where(d)}`);
  send(res, out[0], out[1], fileName(d.title, out[2]));
});

/** Makes an editable copy of an uploaded Word, Excel or CSV file. The uploaded file stays as it is. */
r.post("/:id/convert", async (req, res) => {
  const u = req.user, d = await getDoc(u, req.params.id);
  if (d.kind !== "file" || !EDITABLE[d.ext]) throw new Invalid({ _: "Only Word (.docx), Excel (.xlsx) and CSV files can be made editable." });
  const file = d.file_path && path.join(config.DOCS_DIR, d.file_path);
  if (!file || !fs.existsSync(file)) throw notFound();
  const buffer = fs.readFileSync(file);
  const made = await convert(buffer, d.ext);
  const copy = store(buffer, d.ext, d.matter_id);
  const row = await one(`INSERT INTO documents (kind, title, matter_id, body, sheet, file_path, original_name, uploaded_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [made.kind, `${d.title} (editable)`.slice(0, 160), d.matter_id, made.body || "", made.sheet || null, copy, d.original_name, u.id]);
  await log(u.id, `Made an editable copy of '${d.title}'${where(d)}`);
  res.status(201).json({ id: row.id, note: made.note || "" });
});

/** The document as one file to attach to an email, if this person may open it: the upload itself, or a letter or spreadsheet as Word or Excel. */
export async function documentFile(u, rawId) {
  if (!u.can.usesDocuments) throw notFound();
  const d = await getDoc(u, rawId);
  if (d.kind === "file") {
    const file = d.file_path && path.join(config.DOCS_DIR, d.file_path);
    if (!file || !fs.existsSync(file)) throw notFound();
    return { title: d.title, name: d.original_name, make: async () => fs.readFileSync(file) };
  }
  const make = async () => (d.kind === "letter" ? letterToDocx : sheetToXlsx)(d, await one("SELECT * FROM firm_settings WHERE id = 1")).then(Buffer.from);
  return { title: d.title, name: fileName(d.title, d.kind === "letter" ? ".docx" : ".xlsx"), make };
}
