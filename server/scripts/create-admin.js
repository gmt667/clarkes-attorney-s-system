// Creates the administrator (the Managing Partner) if there is no active partner yet.
// Everyone else is added by the administrator on the Staff page.
// The administrator must choose their own password at first sign-in. Usage: npm run create-admin
import { pathToFileURL } from "node:url";
import { requireConfig } from "../config.js";

export const ADMIN = {
  username: "geoffrey",
  first_name: "Geoffrey Mustafa",
  last_name: "Taumbe",
  email: "geoffrey@clarkesattorneys.mw",
  password: "Partner@Clarkes2026", // starting password only
};

export async function createAdmin({ quiet = false } = {}) {
  const { one, q, log } = await import("../db.js");
  const { hashPassword } = await import("../auth.js");
  if (await one("SELECT 1 FROM users WHERE role = 'partner' AND is_active")) {
    if (!quiet) console.log("An administrator already exists. Nothing changed.");
    return null;
  }
  const taken = await one("SELECT 1 FROM users WHERE username = $1", [ADMIN.username]);
  const username = taken ? `${ADMIN.username}.admin` : ADMIN.username;
  const u = await one(`INSERT INTO users (username, first_name, last_name, email, role, password, must_change_password)
    VALUES ($1, $2, $3, $4, 'partner', $5, true) RETURNING id`,
    [username, ADMIN.first_name, ADMIN.last_name, ADMIN.email, await hashPassword(ADMIN.password)]);
  await log(null, `Created administrator account ${username}`);
  if (!quiet) {
    console.log("Administrator account created.");
    console.log(`  Username: ${username}`);
    console.log(`  Starting password: ${ADMIN.password}  (you must choose your own at first sign-in)`);
    console.log("Add the rest of the staff on the Staff page.");
  }
  return { id: u.id, username };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig();
  const { pool } = await import("../db.js");
  createAdmin().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
