// Company mailboxes, made with cPanel's own command. What is asked goes in through its input,
// never on the command line, where other programs on the server could read a password.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { config } from "./config.js";
import { HttpError } from "./check.js";

let fake = null;
/** Tests replace cPanel. */
export function setCpanel(f) { fake = f || null; }
export const canMakeMailboxes = () => Boolean(fake || (config.CPANEL_UAPI && existsSync(config.CPANEL_UAPI)));

function run(fn, args) {
  if (fake) return fake(fn, args);
  return new Promise((ok, no) => {
    const child = execFile(config.CPANEL_UAPI, ["--input=json", "--output=json", "Email", fn], { timeout: 30000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      try { if (err) throw err; ok(JSON.parse(stdout).result); }
      catch (e) { console.error("cPanel:", fn, e.code || e.message); no(new HttpError(502, "The server's email control could not be reached. Try again in a few minutes.")); }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(args));
  });
}

async function call(fn, args) {
  const r = await run(fn, args);
  if (!r?.status) throw new HttpError(502, `The server refused: ${(r?.errors || []).join(" ").slice(0, 300) || "no reason given"}`);
  return r.data;
}

export const listMailboxes = async () => (await call("list_pops", {})).map(m => String(m.email).toLowerCase())
  .filter(a => a.endsWith(`@${config.COMPANY_EMAIL_DOMAIN}`)).sort();
export const addMailbox = (name, password) => call("add_pop", { email: name, domain: config.COMPANY_EMAIL_DOMAIN, password, quota: 1024 });
/** Removes the mailbox and every message in it. */
export const deleteMailbox = name => call("delete_pop", { email: name, domain: config.COMPANY_EMAIL_DOMAIN });
