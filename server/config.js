// Settings. Everything that differs between a laptop and the live server is in .env.
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(ROOT, ".env"), quiet: true });

const env = process.env;
const flag = name => ["1", "true", "yes"].includes(String(env[name] || "0").toLowerCase());

export const config = {
  SECRET_KEY: env.SECRET_KEY || "",
  DATABASE_URL: env.DATABASE_URL || "",
  DEBUG: flag("DEBUG"),
  HTTPS: flag("HTTPS"),
  PORT: Number(env.PORT || 8000),
  HOST: env.HOST || "127.0.0.1",
  ALLOWED_HOSTS: (env.ALLOWED_HOSTS || "localhost,127.0.0.1").split(",").map(h => h.trim().toLowerCase()).filter(Boolean),
  // The firm's website. Its contact form sends enquiries here from these addresses.
  WEBSITE_ORIGINS: (env.WEBSITE_ORIGINS || "https://clarkesattorneys.mw,https://www.clarkesattorneys.mw").split(",").map(o => o.trim().toLowerCase().replace(/\/+$/, "")).filter(Boolean),
  EMAIL_HOST: env.EMAIL_HOST || "",
  EMAIL_PORT: Number(env.EMAIL_PORT || 587),
  EMAIL_HOST_USER: env.EMAIL_HOST_USER || "",
  EMAIL_HOST_PASSWORD: env.EMAIL_HOST_PASSWORD || "",
  DEFAULT_FROM_EMAIL: env.DEFAULT_FROM_EMAIL || env.EMAIL_HOST_USER || "office@localhost",
  // Where staff open the system, for the link in notification emails.
  APP_URL: (env.APP_URL || "https://system.clarkesattorneys.mw").replace(/\/+$/, ""),
  // The server's own mail program, for example /usr/sbin/sendmail on cPanel. With it, staff can email from their own company address.
  SENDMAIL: env.SENDMAIL || "",
  // Where staff read their mail. On the server that sends it, that is mail.<company domain>.
  // cPanel's own command, which makes mailboxes. Only there on a cPanel server.
  CPANEL_UAPI: env.CPANEL_UAPI ?? (env.SENDMAIL ? "/usr/bin/uapi" : ""),
  IMAP_HOST: env.IMAP_HOST || (env.SENDMAIL ? `mail.${(env.COMPANY_EMAIL_DOMAIN || "clarkesattorneys.mw").toLowerCase().replace(/^@/, "")}` : ""),
  IMAP_PORT: Number(env.IMAP_PORT || 993),
  // Text messages for password reset codes, through Africa's Talking. Leave empty for no SMS.
  SMS_USERNAME: env.SMS_USERNAME || "",
  SMS_API_KEY: env.SMS_API_KEY || "",
  SMS_SENDER: env.SMS_SENDER || "",
  // Staff accounts must use an email address at this domain.
  COMPANY_EMAIL_DOMAIN: (env.COMPANY_EMAIL_DOMAIN || "clarkesattorneys.mw").toLowerCase().replace(/^@/, ""),
  BCRYPT_ROUNDS: Number(env.BCRYPT_ROUNDS || 12),
  // Client documents are never served by URL; they go through a route that checks access.
  DOCS_DIR: env.DOCS_DIR || path.join(ROOT, "data", "documents"),
  BACKUP_DIR: env.BACKUP_DIR || "", // where the nightly copies go, to show the last one; default ~/backups/system
  SESSION_HOURS: 4, // signed out after 4 hours without activity
};

export function requireConfig() {
  if (!config.SECRET_KEY) throw new Error("No SECRET_KEY. Run setup first: npm run setup");
  if (!config.DATABASE_URL) throw new Error("No DATABASE_URL in .env. Set it to postgres://user:password@localhost:5432/clarkes_office");
}
