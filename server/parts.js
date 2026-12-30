// Some web servers stall on a large request body (the cPanel server here does above about 100 KB).
// So the browser sends anything large in small pieces, then makes the real request with an empty body
// and the X-Parts header. This puts the pieces together, and the routes see an ordinary request.
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import express from "express";
import { config } from "./config.js";
import { HttpError } from "./check.js";

const MAX_PIECE = 64 * 1024, MAX_PIECES = 800, JSON_LIMIT = 6 * 1024 * 1024;
const root = () => path.join(config.DOCS_DIR, ".parts");
const folder = (req, id) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(400, "Bad request.");
  return path.join(root(), `${req.user.id}-${id}`); // nobody can reach another person's pieces
};
const remove = dir => fs.rmSync(dir, { recursive: true, force: true });

/** Pieces left behind by a connection that dropped are removed after an hour. */
function sweep() {
  for (const name of fs.existsSync(root()) ? fs.readdirSync(root()) : []) {
    const dir = path.join(root(), name);
    try { if (Date.now() - fs.statSync(dir).mtimeMs > 3600_000) remove(dir); } catch { /* already gone */ }
  }
}

const parts = express.Router();
export default parts;

parts.post("/parts/:id/:n", express.raw({ type: "application/octet-stream", limit: MAX_PIECE }), (req, res) => {
  const n = Number(req.params.n), dir = folder(req, req.params.id);
  if (!Number.isInteger(n) || n < 0 || n >= MAX_PIECES || !Buffer.isBuffer(req.body)) throw new HttpError(400, "Bad request.");
  if (n === 0) sweep();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, String(n)), req.body, { mode: 0o600 });
  res.json({});
});

parts.use(async (req, res, next) => {
  const id = req.get("x-parts");
  if (!id) return next();
  const dir = folder(req, id), count = Number(req.get("x-parts-count"));
  const type = req.get("x-parts-type") || "";
  if (!Number.isInteger(count) || count < 1 || count > MAX_PIECES) throw new HttpError(400, "Bad request.");
  let body;
  try { body = Buffer.concat(Array.from({ length: count }, (_, n) => fs.readFileSync(path.join(dir, String(n))))); }
  catch { throw new HttpError(400, "Part of the upload did not arrive. Please try again."); }
  finally { remove(dir); }
  // Finish the real (empty) request first, so nothing waits on it later
  if (!req.readableEnded) await new Promise(done => { req.on("end", done); req.resume(); });
  if (type.startsWith("application/json")) {
    if (body.length > JSON_LIMIT) throw new HttpError(413, "That is too large to save.");
    try { req.body = JSON.parse(body.toString("utf8")); } catch { throw new HttpError(400, "Bad request."); }
  } else if (type.startsWith("multipart/form-data")) {
    req.headers["content-type"] = type;
    req.headers["content-length"] = String(body.length);
    req.pipe = to => Readable.from([body]).pipe(to);
    req.unpipe = () => req;
  }
  next();
});
