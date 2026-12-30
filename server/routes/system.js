// System actions for IT support only: make a backup now, restart the system, and read the recent error log.
// No case or client data passes through here.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import express from "express";
import { ROOT } from "../config.js";
import { allow } from "../access.js";
import { log } from "../db.js";
import { recentErrors } from "../system.js";

const r = express.Router();
export default r;
r.use(allow("runsSystem"));

r.get("/errors", (req, res) => res.json({ errors: recentErrors() }));

/** Tells the running system to restart cleanly (Passenger watches tmp/restart.txt). */
r.post("/restart", async (req, res) => {
  const dir = path.join(ROOT, "tmp");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "restart.txt"), new Date().toISOString());
  await log(req.user.id, "Restarted the system");
  res.json({ ok: true });
});

let running = false;
/** Runs the backup script in the background; the dashboard's "last backup" updates when it finishes. */
r.post("/backup", async (req, res) => {
  if (!running) {
    running = true;
    const child = spawn(process.execPath, [path.join(ROOT, "server", "scripts", "backup.js")], { cwd: ROOT, env: process.env, stdio: "ignore" });
    const done = () => { running = false; };
    child.on("exit", done);
    child.on("error", done);
    await log(req.user.id, "Started a backup");
  }
  res.json({ started: true });
});
