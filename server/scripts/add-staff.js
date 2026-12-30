// Adds a staff account from the server:  npm run add-staff -- USERNAME ROLE EMAIL "First name" "Last name"
// The temporary password goes into a private file, never on the screen. They choose their own at first sign-in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const { requireConfig, config } = await import("../config.js");
requireConfig();
const { one, pool, log } = await import("../db.js");
const { hashPassword, tempPassword } = await import("../auth.js");
const { ROLES, label, values } = await import("../../shared/choices.js");

const stop = m => { console.error(m); process.exit(1); };
const [username = "", role = "", email = "", first = "", last = ""] = process.argv.slice(2).map(s => s.trim());
if (!/^[a-z0-9_.@+-]+$/.test(username) || !first) stop('Use: npm run add-staff -- username role email "First name" "Last name"');
if (!values(ROLES).includes(role)) stop(`The role must be one of: ${values(ROLES).join(", ")}`);
if (!email.toLowerCase().endsWith(`@${config.COMPANY_EMAIL_DOMAIN}`)) stop(`The email must end in @${config.COMPANY_EMAIL_DOMAIN}`);
if (await one("SELECT 1 FROM users WHERE username = $1 OR (is_active AND lower(email) = $2)", [username, email.toLowerCase()])) stop("That username, or an active account with that email, is already there. Nothing was changed.");
const pw = tempPassword({ username, first_name: first, last_name: last, email });
const file = path.join(os.homedir(), `sign-in-${username}.txt`);
fs.writeFileSync(file, `Clarkes office system\n\nUsername: ${username}\nTemporary password: ${pw}\n\nYou will choose your own at first sign-in. Then delete this file.\n`, { mode: 0o600, flag: "wx" });
try {
  await one("INSERT INTO users (username, first_name, last_name, email, role, password, must_change_password) VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING id", [username, first, last, email.toLowerCase(), role, await hashPassword(pw)]);
  await log(null, `Added staff account ${username} (${label(ROLES, role)}) on the server`);
} catch (e) { fs.rmSync(file); throw e; }
console.log(`Added ${first} ${last}, ${label(ROLES, role)}. The temporary password is in ${file}`);
await pool.end();
