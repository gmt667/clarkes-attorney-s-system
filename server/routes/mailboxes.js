// New company email addresses. It only makes new ones: nothing here can open, reset or remove a mailbox.
import express from "express";
import { config } from "../config.js";
import { log } from "../db.js";
import { Form, HttpError, Invalid, REQUIRED } from "../check.js";
import { allow } from "../access.js";
import { canMakeMailboxes, listMailboxes, addMailbox } from "../cpanel.js";

const r = express.Router();
export default r;

const may = allow("createsMailboxes");
const NAME = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const ready = () => { if (!canMakeMailboxes()) throw new HttpError(503, "Creating email addresses is not set up on this server."); };

r.get("/mailboxes", may, async (req, res) => {
  const available = canMakeMailboxes();
  res.json({ available, domain: config.COMPANY_EMAIL_DOMAIN, rows: available ? await listMailboxes() : [] });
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
