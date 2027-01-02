// Pictures for the gallery on the firm's public website, posted by the administrator and partners.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import { config } from "../config.js";
import { all, one, q, log } from "../db.js";
import { Form, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { allow } from "../access.js";
import { PICTURE_KINDS } from "../../shared/choices.js";

const MAX_MB = 10;
const FOLDER = "website"; // inside the documents folder, so backups include it
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1, fields: 6 } }).single("file");

/** What the file really is, from its first bytes; its name proves nothing. */
function pictureType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ".jpg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return ".webp";
  return null;
}
const TYPES = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const r = express.Router();
export default r;
r.use(allow("postsToWebsite"));

/** Changes when the picture does, so browsers fetch the new one. */
const address = p => `/api/public/gallery/${p.id}?v=${path.basename(p.file_path).slice(0, 8)}`;
const ROWS = `SELECT p.id, p.title, p.description, p.category, p.file_path, p.created_at, uname(u) AS posted_by_name
  FROM site_pictures p LEFT JOIN users u ON u.id = p.posted_by ORDER BY p.id DESC`;
r.get("/", async (req, res) => res.json({ rows: (await all(ROWS)).map(({ file_path, ...p }) => ({ ...p, image: address({ id: p.id, file_path }) })) }));

/** Reads the form, and saves the picture in it if there is one. */
async function readPicture(req, res, { needsFile }) {
  await new Promise((resolve, reject) => upload(req, res, err => {
    if (err?.code === "LIMIT_FILE_SIZE") return reject(new Invalid({ file: `The picture is larger than ${MAX_MB} MB.` }));
    if (err) return reject(new Invalid({ file: "The picture could not be uploaded. Try again." }));
    resolve();
  }));
  const f = new Form(req.body);
  f.str("title", { max: 120, required: true });
  f.str("description", { max: 500, required: true });
  f.choice("category", PICTURE_KINDS);
  f.int("width", { min: 1, max: 20000, def: 1 });
  f.int("height", { min: 1, max: 20000, def: 1 });
  const ext = req.file && pictureType(req.file.buffer);
  if (!req.file) { if (needsFile) f.err("file", REQUIRED); }
  else if (!ext) f.err("file", "Choose a JPG, PNG or WebP picture.");
  const { title, description, category, width, height } = f.done();
  if (!req.file) return { title, description, category };
  const shape = width / height;
  const rel = `${FOLDER}/${crypto.randomUUID().replace(/-/g, "")}${ext}`;
  fs.mkdirSync(path.join(config.DOCS_DIR, FOLDER), { recursive: true });
  fs.writeFileSync(path.join(config.DOCS_DIR, rel), req.file.buffer, { mode: 0o600 });
  return { title, description, category, rel, orientation: shape > 1.15 ? "landscape" : shape < 0.87 ? "portrait" : "square" };
}
const drop = rel => fs.rm(path.join(config.DOCS_DIR, rel), { force: true }, () => {});

r.post("/", async (req, res) => {
  const d = await readPicture(req, res, { needsFile: true });
  const p = await one("INSERT INTO site_pictures (title, description, category, orientation, file_path, posted_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    [d.title, d.description, d.category, d.orientation, d.rel, req.user.id]);
  await log(req.user.id, `Posted the picture '${d.title}' to the website`);
  res.status(201).json({ id: p.id });
});

/** Changes the title or group, and the picture itself if a new one is sent. */
r.put("/:id", async (req, res) => {
  const id = toId(req.params.id);
  const old = id && await one("SELECT * FROM site_pictures WHERE id = $1", [id]);
  if (!old) throw notFound();
  const d = await readPicture(req, res, { needsFile: false });
  await q("UPDATE site_pictures SET title = $1, description = $2, category = $3, orientation = $4, file_path = $5 WHERE id = $6",
    [d.title, d.description, d.category, d.orientation || old.orientation, d.rel || old.file_path, id]);
  if (d.rel) drop(old.file_path);
  await log(req.user.id, `Changed the picture '${d.title}' on the website`);
  res.json({ id });
});

r.delete("/:id", async (req, res) => {
  const id = toId(req.params.id);
  const p = id && await one("DELETE FROM site_pictures WHERE id = $1 RETURNING title, file_path", [id]);
  if (!p) throw notFound();
  drop(p.file_path);
  await log(req.user.id, `Removed the picture '${p.title}' from the website`);
  res.json({ ok: true });
});

// ---- What the website reads. Everything here is public.

export const publicGallery = express.Router();

publicGallery.get("/gallery", async (req, res) => {
  const rows = await all("SELECT id, title, description, category, orientation, file_path FROM site_pictures ORDER BY id DESC LIMIT 100");
  res.json({ pictures: rows.map(({ file_path, ...p }) => ({ ...p, category: PICTURE_KINDS.find(k => k[0] === p.category)?.[1] || "", image: address({ id: p.id, file_path }) })) });
});

publicGallery.get("/gallery/:id", async (req, res) => {
  const id = toId(req.params.id);
  const p = id && await one("SELECT file_path FROM site_pictures WHERE id = $1", [id]);
  const file = p && path.join(config.DOCS_DIR, p.file_path);
  if (!file || !fs.existsSync(file)) throw notFound();
  res.set({ "Content-Type": TYPES[path.extname(file)], "Cache-Control": "public, max-age=3600" });
  res.sendFile(file, { cacheControl: false, dotfiles: "allow" });
});
