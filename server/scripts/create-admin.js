// Creates the administrator (the Managing Partner) if there is no active partner or administrator yet.
// Everyone else is added by the administrator on the Staff page.
// The starting password is made at random and shown once, here; the administrator must choose their own
// at first sign-in. Usage: npm run create-admin
import { pathToFileURL } from "node:url";
import { requireConfig } from "../config.js";

export const ADMIN = {
  username: "geoffrey",
  first_name: "Geoffrey Mustafa",
  last_name: "Taumbe",
  email: "geoffrey@clarkesattorneys.mw",
};

export async function createAdmin({ quiet = false } = {}) {
  const { one, q, log } = await import("../db.js");
  const { hashPassword, tempPassword } = await import("../auth.js");
  if (await one("SELECT 1 FROM users WHERE role IN ('partner', 'admin') AND is_active")) {
    if (!quiet) console.log("An administrator already exists. Nothing changed.");
    return null;
  }
  const taken = await one("SELECT 1 FROM users WHERE username = $1", [ADMIN.username]);
  const username = taken ? `${ADMIN.username}.admin` : ADMIN.username;
  const password = tempPassword({ ...ADMIN, username });
  const u = await one(`INSERT INTO users (username, first_name, last_name, email, role, password, must_change_password)
    VALUES ($1, $2, $3, $4, 'partner', $5, true) RETURNING id`,
    [username, ADMIN.first_name, ADMIN.last_name, ADMIN.email, await hashPassword(password)]);
  await log(null, `Created administrator account ${username}`);
  if (!quiet) {
    console.log("Administrator account created.");
    console.log(`  Username: ${username}`);
    console.log(`  Starting password: ${password}`);
    console.log("  Write it down now: it is not shown again. You must choose your own password at first sign-in.");
    console.log("Add the rest of the staff on the Staff page.");
  }
  return { id: u.id, username, password };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig();
  const { pool } = await import("../db.js");
  createAdmin().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
