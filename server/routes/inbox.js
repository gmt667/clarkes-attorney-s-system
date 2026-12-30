// The person's own inbox. They type their email password once in each sign-in; it is kept, encrypted,
// only in that sign-in and is gone when they sign out. Nobody else's mail can be opened with it.
import express from "express";
import { config } from "../config.js";
import { one, log } from "../db.js";
import { HttpError, Invalid, notFound, toId, REQUIRED } from "../check.js";
import { seal, open } from "../twofactor.js";
import { canReadMail, mailbox, WrongPassword } from "../mailbox.js";

const r = express.Router();
export default r;

const TRIES = 5;
const WRONG = "Wrong email password";

export const ownAddress = u => (String(u.email || "").toLowerCase().endsWith(`@${config.COMPANY_EMAIL_DOMAIN}`) ? u.email.toLowerCase() : null);
// Kept for one address only, so changing the address on an account does not carry the password across
const connected = req => (req.session.mail && req.session.mail.address === ownAddress(req.user) ? open(req.session.mail.sealed) : null);

async function reach(work) {
  try { return await work(); } catch (e) {
    if (e instanceof WrongPassword) throw new HttpError(409, "Your email password has changed. Connect your inbox again.");
    if (e instanceof HttpError) throw e;
    console.error("Mail server:", e.message);
    throw new HttpError(502, "The mail server could not be reached. Try again in a few minutes.");
  }
}

/** One message, for reading here or for starting a reply. */
export async function ownMessage(req, uid) {
  const password = connected(req), n = toId(uid);
  if (!password) throw new HttpError(409, "Connect your inbox first.");
  const m = n && await reach(() => mailbox(ownAddress(req.user), password).read(n));
  if (!m) throw notFound();
  if (m.tooLarge) throw new HttpError(413, "This message is too large to open here. Read it in webmail.");
  return m;
}

r.get("/inbox", async (req, res) => {
  const address = ownAddress(req.user), password = address && connected(req);
  const out = { address, ready: canReadMail(), domain: config.COMPANY_EMAIL_DOMAIN, connected: Boolean(password) };
  if (out.ready && password) {
    try { Object.assign(out, await mailbox(address, password).list()); }
    catch (e) {
      if (!(e instanceof WrongPassword)) { console.error("Mail server:", e.message); throw new HttpError(502, "The mail server could not be reached. Try again in a few minutes."); }
      delete req.session.mail; out.connected = false;
    }
  }
  res.json(out);
});

r.post("/inbox/connect", async (req, res) => {
  const address = ownAddress(req.user), password = String(req.body.password || "");
  if (!canReadMail()) throw new HttpError(503, "The inbox is not set up on the server.");
  if (!address) throw new HttpError(400, "Your account has no company email address.");
  if (!password || password.length > 200) throw new Invalid({ password: REQUIRED });
  // A few wrong tries, then a rest, so that this cannot be used to guess passwords
  const { n } = await one("SELECT COUNT(*) AS n FROM audit_log WHERE user_id = $1 AND action = $2 AND at > now() - interval '15 minutes'", [req.user.id, WRONG]);
  if (n >= TRIES) throw new Invalid({ password: "Too many wrong tries. Wait 15 minutes." });
  try { await reach(async () => { try { await mailbox(address, password).check(); } catch (e) { if (e instanceof WrongPassword) throw new Invalid({ password: "That is not the password for " + address + "." }); throw e; } }); }
  catch (e) { if (e instanceof Invalid) await log(req.user.id, WRONG); throw e; }
  req.session.mail = { address, sealed: seal(password) };
  res.json({ ok: true });
});

r.post("/inbox/disconnect", (req, res) => { delete req.session.mail; res.json({ ok: true }); });

r.get("/inbox/:uid", async (req, res) => {
  const m = await ownMessage(req, req.params.uid);
  res.json({ ...m, files: m.files.map(f => ({ name: f.name, size: f.content.length })) });
});

r.get("/inbox/:uid/files/:n", async (req, res) => {
  const m = await ownMessage(req, req.params.uid), f = m.files[Number(req.params.n)];
  if (!f) throw notFound();
  // Always saved, never shown in the page: an attachment comes from a stranger
  res.attachment(f.name).type("application/octet-stream").send(f.content);
});
