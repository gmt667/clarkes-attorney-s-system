// How the system itself is doing, for the IT dashboard. Numbers and dates only: nothing about cases or clients.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config, ROOT } from "./config.js";
import { all, one } from "./db.js";
import { canEmail, canStaffEmail } from "./notify.js";
import { LOCK_AFTER, LOCK_MINUTES } from "./auth.js";

// The newest server errors, kept only in memory, shown on the IT dashboard. Never written to disk.
const errorLog = [];
export function noteError(e) {
  errorLog.unshift({ at: new Date().toISOString(), message: String(e?.stack || e?.message || e).split("\n")[0].slice(0, 300) });
  errorLog.length = Math.min(errorLog.length, 50);
}
export const recentErrors = () => errorLog.slice(0, 15);

const read = f => { try { return fs.readFileSync(path.join(ROOT, ".git", f), "utf8").trim(); } catch { return ""; } };
/** The short code of the version that is running, as `git log` shows it. */
function version() {
  const head = read("HEAD"), ref = head.startsWith("ref: ") && head.slice(5);
  return ((ref ? read(ref) || new RegExp(`^([0-9a-f]{40}) ${ref}$`, "m").exec(read("packed-refs"))?.[1] : head) || "").slice(0, 7);
}
function lastBackup() {
  const dir = config.BACKUP_DIR || path.join(os.homedir(), "backups", "system");
  try { return new Date(Math.max(...fs.readdirSync(dir).map(f => fs.statSync(path.join(dir, f))).filter(s => s.isFile() || s.isDirectory()).map(s => +s.mtime))); } catch { return null; }
}
function disk() { try { const s = fs.statfsSync(config.DOCS_DIR); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { try { const s = fs.statfsSync(ROOT); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; } } }

export async function systemReport() {
  const at = lastBackup();
  return {
    version: version(), node: process.version, started: new Date(Date.now() - process.uptime() * 1000), disk: disk(), backup: at && !Number.isNaN(+at) ? at : null,
    database: (await one("SELECT pg_database_size(current_database()) AS n")).n, staff_email: canStaffEmail(), system_email: canEmail(), errors: recentErrors(),
    online: (await one("SELECT COUNT(DISTINCT sess->>'uid') AS n FROM session WHERE sess->>'uid' IS NOT NULL AND expire > now()")).n,
    locked: await all(`SELECT u.id, uname(u) AS name, MAX(f.at) AS at FROM login_failures f JOIN users u ON u.username = f.username
      WHERE f.at >= now() - interval '${LOCK_MINUTES} minutes' GROUP BY u.id HAVING COUNT(*) >= ${LOCK_AFTER}`),
    failures: (await one("SELECT COUNT(*) AS n FROM login_failures WHERE at > now() - interval '1 day'")).n,
    staff: await all("SELECT id, uname(u) AS name, role, last_login, totp_secret IS NOT NULL AS two_factor, must_change_password FROM users u WHERE is_active ORDER BY last_login DESC NULLS LAST, id"),
  };
}
