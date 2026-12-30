// Saves the database (with pg_dump) and a copy of all documents into backups/backup-<date>/.
// Usage: npm run backup. Backups contain confidential files: copy them off the server and keep them encrypted.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { config, requireConfig, ROOT } from "../config.js";

function findPgDump() {
  const name = process.platform === "win32" ? "pg_dump.exe" : "pg_dump";
  const base = "C:\\Program Files\\PostgreSQL";
  if (process.platform === "win32" && fs.existsSync(base)) {
    const versions = fs.readdirSync(base).filter(v => fs.existsSync(path.join(base, v, "bin", name))).sort((a, b) => b - a);
    if (versions.length) return path.join(base, versions[0], "bin", name);
  }
  return name; // on PATH
}

requireConfig();
const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
// The same place the IT dashboard reads for "last backup", so a backup run from there shows up at once.
const base = config.BACKUP_DIR || path.join(os.homedir(), "backups", "system");
const out = path.join(base, `backup-${stamp}`);
fs.mkdirSync(out, { recursive: true });
try {
  execFileSync(findPgDump(), ["--dbname", config.DATABASE_URL, "--format", "custom", "--exclude-table-data", "session", "--file", path.join(out, "office.dump")], { stdio: "inherit" });
} catch {
  console.error("pg_dump failed. Check that PostgreSQL's bin folder is installed and DATABASE_URL is right.");
  process.exit(1);
}
if (fs.existsSync(config.DOCS_DIR)) fs.cpSync(config.DOCS_DIR, path.join(out, "documents"), { recursive: true });
console.log(`Saved ${out}`);
console.log("Restore with: pg_restore --clean --dbname <DATABASE_URL> office.dump, and copy documents back to data/documents.");
