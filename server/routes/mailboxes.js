// Company email addresses: make new ones and delete unused ones. Nothing here can open or reset a mailbox.
import express from "express";
import { config } from "../config.js";
import { all, one, log } from "../db.js";
import { Form, HttpError, Invalid, REQUIRED } from "../check.js";
import { allow } from "../access.js";
import { canMakeMailboxes, listMailboxes, addMailbox, deleteMailbox } from "../cpanel.js";

const r = express.Router();
export default r;

const may = allow("createsMailboxes");
const NAME = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const ready = () => { if (!canMakeMailboxes()) throw new HttpError(503, "Company email addresses cannot be managed on this server."); };

/** Addresses that must stay, each with the reason. */
async function kept() {
  const out = {};
  for (const u of await all("SELECT lower(email) AS email FROM users WHERE is_active AND email <> ''")) out[u.email] = "Used by a staff account. Switch the account off first.";
  const firm = (await one("SELECT email FROM firm_settings WHERE id = 1"))?.email;
  for (const a of [`info@${config.COMPANY_EMAIL_DOMAIN}`, config.DEFAULT_FROM_EMAIL, firm])
    if (a) out[a.toLowerCase()] = "The firm's own address. The website and system use it.";
  return out;
}

r.get("/mailboxes", may, async (req, res) => {
  const available = canMakeMailboxes();
  res.json({ available, domain: config.COMPANY_EMAIL_DOMAIN, rows: available ? await listMailboxes() : [], kept: await kept() });
});

r.post("/mailboxes", may, async (req, res) => {
  ready();
  const f = new Form(req.body);
  const name = f.str("name", { max: 40, required: true }).toLowerCase().replace(new RegExp(`@${config.COMPANY_EMAIL_DOMAIN.replaceAll(".", "\\.")}$`), "");
  const password = String(req.body.password || "");
  if (name && !NAME.test(name)) f.err("name", "Use letters and numbers. A dot, dash or underscore can go between them.");
  if (!password) f.err("password", REQUIRED);
  else if (password.length < 12 || password.length > 100) f.err("password", "Use 12 to 100 characters.");
  else if (name && password.toLowerCase().includes(name)) f.err("password", "Do not put the address name in the password.");
  if (password !== String(req.body.again || "")) f.err("again", "The two passwords are not the same.");
  if (Object.keys(f.errors).length) throw new Invalid(f.errors);
  const address = `${name}@${config.COMPANY_EMAIL_DOMAIN}`;
  if ((await listMailboxes()).includes(address)) throw new Invalid({ name: `${address} already exists.` });
  await addMailbox(name, password);
  await log(req.user.id, `Created the email address ${address}`);
  res.json({ address });
});

r.post("/mailboxes/delete", may, async (req, res) => {
  ready();
  const address = String(req.body.address || "").toLowerCase();
  if (!(await listMailboxes()).includes(address)) throw new HttpError(404, "There is no such address.");
  const why = (await kept())[address];
  if (why) throw new HttpError(409, why);
  if (String(req.body.typed || "").trim().toLowerCase() !== address) throw new Invalid({ typed: "Type the whole address to confirm." });
  await deleteMailbox(address.slice(0, address.lastIndexOf("@")));
  await log(req.user.id, `Deleted the email address ${address}`);
  res.json({ address });
});
