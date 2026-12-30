// Sends email (SMTP from .env) and SMS (Africa's Talking, if set in .env).
// Tests replace both with setSenders() so nothing leaves the machine.
import { config } from "./config.js";

let mailer = null, sms = null, staff = null;

// The system's own emails go through an email account (EMAIL_HOST) or, on a server that hosts the firm's
// mailboxes, through SENDMAIL from the address in DEFAULT_FROM_EMAIL, which needs no password.
export const canEmail = () => Boolean(mailer || mailOptions());
export function mailOptions(c = config) {
  if (c.EMAIL_HOST) return { host: c.EMAIL_HOST, port: c.EMAIL_PORT, secure: c.EMAIL_PORT === 465,
    auth: c.EMAIL_HOST_USER ? { user: c.EMAIL_HOST_USER, pass: c.EMAIL_HOST_PASSWORD } : undefined };
  if (c.SENDMAIL && c.DEFAULT_FROM_EMAIL.endsWith(`@${c.COMPANY_EMAIL_DOMAIN}`)) return { sendmail: true, path: c.SENDMAIL, newline: "unix" };
  return null;
}
export const canSms = () => Boolean(sms || (config.SMS_API_KEY && config.SMS_USERNAME));

export function setSenders({ email, text, staffEmail } = {}) { mailer = email || null; sms = text || null; staff = staffEmail || null; }

/** Email a person writes themselves (routes/email.js). Separate from the system's own emails above, which are set up as above. */
export const canStaffEmail = () => Boolean(staff || config.SENDMAIL);
export async function sendStaffEmail(message) {
  if (!staff) {
    const nodemailer = (await import("nodemailer")).default;
    // Attachments are always passed as contents, never as a path or address to read
    staff = nodemailer.createTransport({ sendmail: true, path: config.SENDMAIL, newline: "unix", disableFileAccess: true, disableUrlAccess: true });
  }
  await staff.sendMail(message);
}

export async function sendEmail(to, subject, text) {
  if (!mailer) {
    const options = mailOptions();
    if (!options) throw new Error("No email account is set in .env.");
    const nodemailer = (await import("nodemailer")).default;
    const t = nodemailer.createTransport(options);
    mailer = { sendMail: m => t.sendMail(m) };
  }
  await mailer.sendMail({ from: config.DEFAULT_FROM_EMAIL, to, subject, text });
}

/** Phone numbers as +265XXXXXXXXX. Local numbers starting 0 are taken as Malawian. */
export function intlPhone(p) {
  let d = String(p || "").replace(/[^\d+]/g, "");
  if (d.startsWith("00")) d = "+" + d.slice(2);
  if (d.startsWith("0")) d = "+265" + d.slice(1);
  if (!d.startsWith("+")) d = "+" + d;
  return d.replace(/(?!^)\+/g, "");
}

export async function sendSms(to, message) {
  if (sms) return sms.send(intlPhone(to), message);
  if (!canSms()) throw new Error("No SMS service is set in .env.");
  const body = new URLSearchParams({ username: config.SMS_USERNAME, to: intlPhone(to), message });
  if (config.SMS_SENDER) body.set("from", config.SMS_SENDER);
  const host = config.SMS_USERNAME === "sandbox" ? "api.sandbox.africastalking.com" : "api.africastalking.com";
  const r = await fetch(`https://${host}/version1/messaging`, {
    method: "POST", body,
    headers: { apiKey: config.SMS_API_KEY, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
  });
  if (!r.ok) throw new Error(`SMS service answered ${r.status}`);
  const data = await r.json().catch(() => ({}));
  const status = data?.SMSMessageData?.Recipients?.[0]?.status;
  if (status && status !== "Success") throw new Error(`SMS not sent: ${status}`);
}
