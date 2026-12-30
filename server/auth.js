// Sign-in, sessions, passwords and the checks every request goes through.
import express from "express";
import session from "express-session";
import pgSession from "connect-pg-simple";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "./config.js";
import { pool, one, q, log } from "./db.js";
import { HttpError, Invalid, REQUIRED } from "./check.js";
import { checkCode, WRONG_CODE } from "./twofactor.js";
import { abilities, label, prefsOf, ROLES } from "../shared/choices.js";

export const LOCK_AFTER = 5, LOCK_MINUTES = 15;

export function sessions() {
  // The bell checks by itself all day. That must not count as the person being active, or nobody would ever be signed out.
  class Store extends pgSession(session) {
    touch(sid, sess, done) { return sess.background ? done?.(null) : super.touch(sid, sess, done); }
  }
  return session({
    store: new Store({ pool, tableName: "session", ttl: config.SESSION_HOURS * 3600, pruneSessionInterval: 3600 }),
    name: "office.sid",
    secret: config.SECRET_KEY,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    // No maxAge: the cookie ends when the browser closes. The server ends it after 4 idle hours.
    cookie: { httpOnly: true, sameSite: "lax", secure: config.HTTPS },
  });
}

/** Marks a request the page made by itself. Not saved with the session. */
export function background(req, res, next) {
  if (req.session) Object.defineProperty(req.session, "background", { value: true, enumerable: false });
  next();
}

// Stored in the session, so changing someone's password signs them out everywhere else.
const stamp = hash => hash.slice(-12);

export function userOut(u) {
  return {
    id: u.id, username: u.username, first_name: u.first_name, last_name: u.last_name,
    name: `${u.first_name} ${u.last_name}`.trim() || u.username,
    role: u.role, role_label: label(ROLES, u.role), must_change_password: u.must_change_password, two_factor: Boolean(u.totp_secret), prefs: prefsOf(u.prefs), can: abilities(u.role),
  };
}

export async function loadUser(req, res, next) {
  const id = req.session?.uid;
  if (id) {
    const u = await one("SELECT * FROM users WHERE id = $1", [id]);
    if (u && u.is_active && req.session.pw === stamp(u.password)) req.user = { ...userOut(u), email: u.email };
    else await new Promise(r => req.session.destroy(r));
  }
  next();
}

const OPEN = new Set(["/login", "/login/code", "/logout", "/me", "/public/firm", "/public/book", "/public/enquiry", "/public/gallery", "/public/forgot", "/public/reset"]);
const OPEN_PREFIX = ["/public/reset/", "/public/gallery/"];
const PASSWORD_ONLY = new Set(["/me", "/password", "/logout"]);

/** Lets pages on the firm's website send the contact form here and show the pictures posted here. No other route answers another site. */
export function websiteCors(req, res, next) {
  res.vary("Origin");
  const origin = String(req.get("origin") || "").toLowerCase();
  req.fromWebsite = config.WEBSITE_ORIGINS.includes(origin);
  if (req.fromWebsite) res.set("Access-Control-Allow-Origin", origin);
  if (req.method !== "OPTIONS") return next();
  if (req.fromWebsite) res.set({ "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type, X-Office", "Access-Control-Max-Age": "3600" });
  res.sendStatus(204);
}

/**
 * Every API route needs a signed-in person unless it is listed in OPEN, so a new route
 * cannot be left open by mistake. Changes must also come from this site's own pages.
 */
export function guard(req, res, next) {
  if (!["GET", "HEAD"].includes(req.method)) {
    const origin = req.get("origin");
    if (req.get("x-office") !== "1" || (origin && !req.fromWebsite && new URL(origin).host !== req.host))
      return next(new HttpError(403, "This request did not come from the office system."));
  }
  if (OPEN.has(req.path) || OPEN_PREFIX.some(p => req.path.startsWith(p))) return next();
  if (!req.user) return next(new HttpError(401, "Please sign in."));
  if (req.user.must_change_password && !PASSWORD_ONLY.has(req.path))
    return next(new HttpError(403, "Choose your own password to continue.", { must_change_password: true }));
  next();
}

const COMMON = new Set(["password", "password1", "password12", "password123", "password1234", "qwertyuiop", "1234567890",
  "iloveyou12", "welcome123", "letmein123", "administrator", "changeme123", "abcdefghij", "qwerty12345", "football12",
  "monkey1234", "sunshine12", "princess12", "baseball12", "superman12", "passw0rd12", "trustno1234", "malawi2024", "malawi2025", "malawi2026"]);

const PW_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A random temporary password that is easy to read out or type on a phone: three groups of four, no look-alike letters. */
export function tempPassword(person = {}) {
  for (;;) {
    const s = Array.from({ length: 12 }, () => PW_CHARS[crypto.randomInt(PW_CHARS.length)]).join("");
    const pw = `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
    if (!passwordProblems(pw, person).length) return pw;
  }
}

/** The same rules as before: 10+ characters, not common, not only digits, not like the person's name. */
export function passwordProblems(pw, person = {}) {
  const out = [];
  const low = pw.toLowerCase();
  for (const [field, what] of [["username", "username"], ["first_name", "first name"], ["last_name", "last name"], ["email", "email address"]]) {
    const v = String(person[field] || "").toLowerCase().split("@")[0];
    if (v.length >= 3 && (low.includes(v) || v.includes(low))) { out.push(`The password is too similar to the ${what}.`); break; }
  }
  if (pw.length < 10) out.push("This password is too short. It must contain at least 10 characters.");
  if (COMMON.has(low)) out.push("This password is too common.");
  if (/^\d+$/.test(pw)) out.push("This password is entirely numeric.");
  return out;
}

export const hashPassword = pw => bcrypt.hash(pw, config.BCRYPT_ROUNDS);
const DUMMY = bcrypt.hashSync("not-a-real-password", 4);

function begin(req, values) {
  return new Promise((resolve, reject) => req.session.regenerate(err => {
    if (err) return reject(err);
    Object.assign(req.session, values);
    req.session.save(e => (e ? reject(e) : resolve()));
  }));
}

/** Five wrong passwords or codes in 15 minutes lock the username for a while. */
async function checkLock(username) {
  const { n } = await one(`SELECT COUNT(*) AS n FROM login_failures WHERE username = $1 AND at >= now() - interval '${LOCK_MINUTES} minutes'`, [username]);
  if (n >= LOCK_AFTER) throw new Invalid({ _: `Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.` });
}

/** The last step of signing in. Tells them when their account was used before, so they notice if it was not them. */
async function signIn(req, u) {
  await q("DELETE FROM login_failures WHERE username = $1", [u.username]);
  await q("UPDATE users SET last_login = now() WHERE id = $1", [u.id]);
  await begin(req, { uid: u.id, pw: stamp(u.password) });
  return { user: userOut(u), last_login: u.last_login };
}
const CODE_MINUTES = 10;

export const authRoutes = express.Router();

authRoutes.get("/me", async (req, res) => {
  const firm = await one("SELECT * FROM firm_settings WHERE id = 1");
  res.json({ user: req.user || null, firm, company_domain: req.user?.can.managesStaff ? config.COMPANY_EMAIL_DOMAIN : undefined });
});

authRoutes.post("/login", async (req, res) => {
  const name = String(req.body.username || "").trim().toLowerCase().slice(0, 150);
  const pw = String(req.body.password || "");
  const errors = {};
  if (!name) errors.username = REQUIRED;
  if (!pw) errors.password = REQUIRED;
  if (Object.keys(errors).length) throw new Invalid(errors);
  await checkLock(name);
  const u = await one("SELECT * FROM users WHERE username = $1", [name]);
  const match = await bcrypt.compare(pw, u?.password?.startsWith("$2") ? u.password : DUMMY).catch(() => false) && Boolean(u?.password?.startsWith("$2"));
  if (!u || !match || !u.is_active) {
    await q("INSERT INTO login_failures (username) VALUES ($1)", [name]);
    throw new Invalid({ _: "Please enter a correct username and password. Note that both fields may be case-sensitive." });
  }
  if (u.totp_secret) {
    // The password alone opens nothing. Wrong tries still count until the code is right too.
    await begin(req, { half: { id: u.id, pw: stamp(u.password), at: Date.now() } });
    return res.json({ need_code: true });
  }
  res.json(await signIn(req, u));
});

/** The second step, for staff with two-factor sign-in on. */
authRoutes.post("/login/code", async (req, res) => {
  const half = req.session?.half;
  const u = half && Date.now() - half.at < CODE_MINUTES * 60000 && await one("SELECT * FROM users WHERE id = $1 AND is_active", [half.id]);
  if (!u || half.pw !== stamp(u.password)) throw new Invalid({ _: "That took too long. Type your password again." });
  if (!String(req.body.code || "").trim()) throw new Invalid({ code: REQUIRED });
  await checkLock(u.username);
  const how = u.totp_secret ? await checkCode(u.id, req.body.code) : "off"; // turned off by the administrator a moment ago
  if (!how) {
    await q("INSERT INTO login_failures (username) VALUES ($1)", [u.username]);
    throw new Invalid({ code: WRONG_CODE });
  }
  if (how === "backup") await log(u.id, "Signed in with a backup code");
  res.json(await signIn(req, u));
});

authRoutes.post("/logout", (req, res) => {
  if (!req.session) return res.json({ ok: true });
  req.session.destroy(() => { res.clearCookie("office.sid"); res.json({ ok: true }); });
});

authRoutes.post("/password", async (req, res) => {
  const { old_password = "", new_password1 = "", new_password2 = "" } = req.body;
  const u = await one("SELECT * FROM users WHERE id = $1", [req.user.id]);
  const errors = {};
  if (!old_password) errors.old_password = REQUIRED;
  else if (!(await bcrypt.compare(String(old_password), u.password))) errors.old_password = "Your old password was entered incorrectly. Please enter it again.";
  if (!new_password1) errors.new_password1 = REQUIRED;
  if (!new_password2) errors.new_password2 = REQUIRED;
  else if (new_password1 !== new_password2) errors.new_password2 = "The two password fields didn't match.";
  else {
    const problems = passwordProblems(String(new_password2), u);
    if (problems.length) errors.new_password2 = problems.join(" ");
  }
  // At first sign-in the username is temporary too: the person may keep it or choose their own.
  let username = u.username;
  if (u.must_change_password && req.body.username !== undefined) {
    username = String(req.body.username).trim().toLowerCase();
    if (!username) errors.username = REQUIRED;
    else if (username.length > 150 || !/^[\w.@+-]+$/.test(username)) errors.username = "Use only letters, numbers and @ . + - _";
    else if (await one("SELECT 1 FROM users WHERE username = $1 AND id <> $2", [username, u.id])) errors.username = "That username is taken. Choose another.";
  }
  if (Object.keys(errors).length) throw new Invalid(errors);
  const hash = await hashPassword(String(new_password1));
  await q("UPDATE users SET password = $1, username = $2, must_change_password = false WHERE id = $3", [hash, username, u.id]);
  req.session.pw = stamp(hash);
  await log(u.id, username !== u.username ? `Chose own username ${username} (was ${u.username}) and password` : "Changed own password");
  res.json({ ok: true });
});
