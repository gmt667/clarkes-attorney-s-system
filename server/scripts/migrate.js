// Creates the database if it is missing, then adds any missing tables. Usage: npm run migrate
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { config, requireConfig } from "../config.js";

const SCHEMA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "database", "schema.sql");

export async function createDatabaseIfMissing(url) {
  const probe = new pg.Client({ connectionString: url });
  try {
    await probe.connect();
    return false;
  } catch (e) {
    if (e.code !== "3D000") throw e; // 3D000: database does not exist
  } finally {
    await probe.end().catch(() => {});
  }
  const u = new URL(url);
  const name = decodeURIComponent(u.pathname.slice(1));
  u.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
  } finally {
    await admin.end();
  }
  return true;
}

export async function migrate({ url = config.DATABASE_URL, quiet = false } = {}) {
  if (await createDatabaseIfMissing(url) && !quiet) console.log("Created the database.");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("SELECT pg_advisory_lock(727001)");
    await c.query(fs.readFileSync(SCHEMA, "utf8"));
    await c.query("SELECT pg_advisory_unlock(727001)");
  } finally {
    await c.end();
  }
  fs.mkdirSync(config.DOCS_DIR, { recursive: true });
  if (!quiet) console.log("Database is up to date.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig();
  migrate().catch(e => { console.error(e.message); process.exit(1); });
}
