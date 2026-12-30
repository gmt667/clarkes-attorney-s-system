// Reads one person's own mailbox over a secure connection, with the email password they typed themselves.
import { config } from "./config.js";

const PAGE = 30, MAX_MESSAGE = 30 * 1024 * 1024;
let fake = null;
/** Tests replace the mail server. */
export function setMailbox(f) { fake = f || null; }
export const canReadMail = () => Boolean(fake || config.IMAP_HOST);

/** A wrong password, as opposed to a server that cannot be reached. */
export class WrongPassword extends Error {}

const who = a => (a || []).map(p => (p.name ? `${p.name} <${p.address}>` : p.address)).filter(Boolean).join(", ");

// For a message sent only as a web page. The result is shown as plain words, never as a page.
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const plain = html => String(html || "").replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, "")
  .replace(/<br\b[^>]*>|<\/(p|div|tr|li|h[1-6]|table)\s*>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (all, e) => e[0] !== "#" ? ENTITIES[e.toLowerCase()] ?? all
    : String.fromCodePoint(Math.min(Number(e[1].toLowerCase() === "x" ? `0${e.slice(1)}` : e.slice(1)), 0x10ffff)))
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();

async function connect(address, password) {
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({ host: config.IMAP_HOST, port: config.IMAP_PORT, secure: true, auth: { user: address, pass: password },
    logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000 });
  client.on("error", () => {}); // reported by the call that was waiting
  try { await client.connect(); } catch (e) {
    client.close();
    if (e.authenticationFailed) throw new WrongPassword();
    throw e;
  }
  return client;
}

async function inInbox(address, password, work) {
  const client = await connect(address, password);
  try {
    const lock = await client.getMailboxLock("INBOX");
    try { return await work(client); } finally { lock.release(); }
  } finally { await client.logout().catch(() => client.close()); }
}

const real = (address, password) => ({
  check: () => inInbox(address, password, async () => true),
  list: () => inInbox(address, password, async client => {
    const total = client.mailbox.exists, rows = [];
    if (total) for await (const m of client.fetch(`${Math.max(1, total - PAGE + 1)}:*`, { uid: true, envelope: true, flags: true })) {
      rows.push({ uid: m.uid, from: who(m.envelope.from), subject: m.envelope.subject || "(no subject)", at: m.envelope.date, read: m.flags.has("\\Seen") });
    }
    return { total, rows: rows.reverse() };
  }),
  read: uid => inInbox(address, password, async client => {
    const head = await client.fetchOne(String(uid), { size: true }, { uid: true });
    if (!head) return null;
    if (head.size > MAX_MESSAGE) return { tooLarge: true };
    const m = await client.fetchOne(String(uid), { source: true }, { uid: true });
    const { simpleParser } = await import("mailparser");
    const p = await simpleParser(m.source, { skipImageLinks: true });
    await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }).catch(() => {});
    const list = x => who([x].flat().filter(Boolean).flatMap(a => a.value));
    return {
      from: list(p.from), replyTo: (p.replyTo || p.from)?.value?.[0]?.address || "", to: list(p.to), cc: list(p.cc),
      subject: p.subject || "(no subject)", at: p.date, text: p.text?.trim() ? p.text : plain(p.html),
      // Sent from this system, so the screen can show the firm's own logo under it (its own copy, never one from the message)
      logo: p.attachments.some(a => a.cid === "firm-logo") && String(p.from?.value?.[0]?.address || "").toLowerCase().endsWith(`@${config.COMPANY_EMAIL_DOMAIN}`),
      files: p.attachments.filter(a => !a.related).map((a, i) => ({ name: a.filename || `attachment-${i + 1}`, content: a.content })),
    };
  }),
});

export const mailbox = (address, password) => (fake || real)(address, password);
