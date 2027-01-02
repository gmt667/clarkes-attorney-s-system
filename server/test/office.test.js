// The same checks the Django version had, run against a separate test database.
// It uses TEST_DATABASE_URL, or DATABASE_URL with "_test" added to the database name. That database is wiped.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.BCRYPT_ROUNDS = "4";
process.env.COMPANY_EMAIL_DOMAIN = "example.com";
process.env.SECRET_KEY ||= "test-secret";
process.env.DOCS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "office-docs-"));
const { config } = await import("../config.js");
const testUrl = process.env.TEST_DATABASE_URL || (() => {
  const u = new URL(config.DATABASE_URL);
  u.pathname = `${u.pathname}_test`;
  return u.toString();
})();
config.DATABASE_URL = process.env.DATABASE_URL = testUrl;
config.ALLOWED_HOSTS = ["127.0.0.1"];

const { migrate } = await import("../scripts/migrate.js");
const { default: request } = await import("supertest");
const { createApp } = await import("../app.js");
const { abilities, prefsOf, isQuiet, PICTURE_KINDS } = await import("../../shared/choices.js");
const { pool, one, q, all, nextNumber } = await import("../db.js");
const { hashPassword } = await import("../auth.js");
const { totp, base32 } = await import("../twofactor.js");
const { setSenders } = await import("../notify.js");
const { sendReminders } = await import("../scripts/send-reminders.js");
const { localDate, addDays, fromLocal, toLocalInput } = await import("../../shared/time.js");

const PW = "a-long-test-phrase-91";
let app, U, c, c2, m, m2;

before(async () => {
  await migrate({ url: testUrl, quiet: true });
  app = createApp();
});
after(async () => { await pool.end(); fs.rmSync(process.env.DOCS_DIR, { recursive: true, force: true }); });

beforeEach(async () => {
  await q(`TRUNCATE users, clients, matters, matter_team, notes, documents, events, appointments, invoices, invoice_lines,
    payments, counters, audit_log, login_failures, session RESTART IDENTITY CASCADE`);
  const hash = await hashPassword(PW);
  const mk = (username, role) => one("INSERT INTO users (username, first_name, role, email, password) VALUES ($1, $1, $2, $3, $4) RETURNING *",
    [username, role, `${username}@example.com`, hash]);
  U = { partner: await mk("pat", "partner"), lawyer: await mk("law", "lawyer"), secretary: await mk("sec", "admin"), accounts: await mk("acc", "intern") };
  U.other = await mk("other", "lawyer");
  c = await one("INSERT INTO clients (name, created_by) VALUES ('Mine Ltd', $1) RETURNING *", [U.lawyer.id]);
  c2 = await one("INSERT INTO clients (name, created_by) VALUES ('Hidden Client', $1) RETURNING *", [U.other.id]);
  m = await one("INSERT INTO matters (number, title, client_id, lead_id) VALUES ('CA/T/1', 'My case', $1, $2) RETURNING *", [c.id, U.lawyer.id]);
  m2 = await one("INSERT INTO matters (number, title, client_id, lead_id, opposing_party) VALUES ('CA/T/2', 'Secret case', $1, $2, 'Zebra Mining') RETURNING *", [c2.id, U.other.id]);
});

/** A signed-in browser for this person. */
async function as(who) {
  const agent = request.agent(app);
  const r = await agent.post("/api/login").set("X-Office", "1").set("Host", "127.0.0.1").send({ username: U[who].username, password: PW });
  assert.equal(r.status, 200, `login ${who}`);
  return wrap(agent);
}
function wrap(agent) {
  const h = r => r.set("Host", "127.0.0.1");
  return {
    get: url => h(agent.get(`/api${url}`)),
    post: (url, body) => h(agent.post(`/api${url}`)).set("X-Office", "1").send(body),
    put: (url, body) => h(agent.put(`/api${url}`)).set("X-Office", "1").send(body),
    raw: (method, url) => h(agent[method](`/api${url}`)).set("X-Office", "1"),
    upload: (url, fields, file) => { const r = h(agent.post(`/api${url}`)).set("X-Office", "1"); for (const k in fields) r.field(k, fields[k]); return file ? r.attach("file", file.data, file.name) : r; },
  };
}
const anon = () => wrap(request.agent(app));
const h = (who, method, url) => who.raw(method, url);
const at = (h, days = 1) => fromLocal(`${addDays(localDate(), days)}T${String(h).padStart(2, "0")}:00`);
const event = (extra = {}) => one(`INSERT INTO events (matter_id, title, start, assigned_to, kind) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
  [extra.matter || m.id, extra.title || "Hearing", extra.start || at(9), extra.who || U.lawyer.id, extra.kind || "court"]);
async function invoice(status = "draft") {
  const i = await one(`INSERT INTO invoices (number, matter_id, due, vat_rate, created_by, status) VALUES ($1, $2, $3, 10, $4, $5) RETURNING *`,
    [await nextNumber("INV", "2026"), m.id, localDate(), U.accounts.id, status]);
  await q("INSERT INTO invoice_lines (invoice_id, description, quantity, rate) VALUES ($1, 'Work', 2, 500)", [i.id]);
  return i;
}

test("every page needs a sign-in", async () => {
  const a = anon();
  for (const url of ["/dashboard", "/clients", "/clients/1", "/matters", "/matters/1", "/documents/1", "/calendar", "/dates/1", "/appointments",
    "/invoices", "/invoices/1", "/staff", "/firm", "/activity", "/search?q=x", "/conflicts?q=xyz"])
    assert.equal((await a.get(url)).status, 401, url);
  assert.equal((await a.post("/clients", { name: "x" })).status, 401);
  const me = await a.get("/me");
  assert.equal(me.status, 200);
  assert.equal(me.body.user, null);
});

test("codes match the published examples (RFC 6238)", () => {
  const secret = base32(Buffer.from("12345678901234567890"));
  for (const [t, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]]) assert.equal(totp(secret, Math.floor(t / 30)), code);
});

test("two-factor sign-in is optional, and the password alone is not enough once it is on", async () => {
  const s = await as("lawyer"), step = () => Math.floor(Date.now() / 30000);
  assert.deepEqual((await s.get("/two-factor")).body, { on: false, backup_codes: 0 });
  assert.equal((await s.post("/two-factor/start", { password: "wrong" })).status, 400);
  const setup = (await s.post("/two-factor/start", { password: PW })).body, secret = setup.secret.replace(/ /g, "");
  assert.match(setup.qr, /^data:image\/png/);
  assert.equal((await s.get("/me")).body.user.two_factor, false); // nothing yet
  assert.equal((await s.post("/two-factor/confirm", { code: "000" })).status, 400);
  const used = totp(secret, step() - 1);
  const { codes } = (await s.post("/two-factor/confirm", { code: used })).body;
  assert.equal(codes.length, 8);
  const row = await one("SELECT totp_secret FROM users WHERE id = $1", [U.lawyer.id]);
  assert.ok(!row.totp_secret.includes(secret));
  assert.ok(!JSON.stringify((await (await as("partner")).get("/staff")).body).includes(row.totp_secret));

  const a = anon(), login = () => a.post("/login", { username: "law", password: PW });
  assert.deepEqual((await login()).body, { need_code: true });
  assert.equal((await a.get("/clients")).status, 401);
  assert.equal((await a.get("/me")).body.user, null);
  assert.equal((await a.post("/login/code", { code: used })).status, 400); // each code works once
  const good = totp(secret, step());
  assert.equal((await a.post("/login/code", { code: good })).body.user.id, U.lawyer.id);
  assert.equal((await a.get("/clients")).status, 200);
  const b = anon();
  await b.post("/login", { username: "law", password: PW });
  assert.equal((await b.post("/login/code", { code: good })).status, 400);
  assert.equal((await b.post("/login/code", { code: codes[0].toUpperCase() })).status, 200);
  const d = anon();
  await d.post("/login", { username: "law", password: PW });
  for (let i = 0; i < 4; i++) assert.equal((await d.post("/login/code", { code: codes[0] })).status, 400);
  // Typing the right password again does not give more tries.
  await d.post("/login", { username: "law", password: PW });
  await d.post("/login/code", { code: "abcde-fghij" });
  assert.match((await d.post("/login/code", { code: codes[1] })).body.errors._, /Too many/);
  assert.match((await anon().post("/login/code", { code: codes[1] })).body.errors._, /password again/);
  await q("DELETE FROM login_failures");
  // Only the administrator can turn it off for someone else, and only with the password for yourself.
  assert.equal((await (await as("accounts")).post(`/staff/${U.lawyer.id}/two-factor-off`)).status, 403);
  assert.equal((await a.post("/two-factor/off", {})).status, 400);
  assert.equal((await (await as("partner")).post(`/staff/${U.lawyer.id}/two-factor-off`)).status, 200);
  assert.deepEqual((await s.get("/two-factor")).body, { on: false, backup_codes: 0 });
  assert.ok((await login()).body.last_login);
});

test("each page says who used it before, only to people who may open it", async () => {
  const p = await as("partner"), l = await as("lawyer"), o = await as("other"), acc = await as("accounts");
  const visit = async (s, page) => { const r = await s.post("/visits", { page }); return r.status === 200 ? r.body.others.map(x => x.name) : r.status; };
  assert.deepEqual(await visit(p, `/matters/${m.id}`), 404); // not an address of a page
  assert.deepEqual(await visit(p, `/cases/${m.id}`), []);
  assert.deepEqual(await visit(p, `/cases/${m.id}`), []); // not told about themselves
  assert.deepEqual(await visit(l, `/cases/${m.id}/edit`), ["pat"]);
  assert.deepEqual(await visit(p, `/cases/${m.id}`), ["law"]);
  assert.deepEqual(await visit(p, `/cases/${m2.id}`), []); // each page on its own
  const e = await event(), i = await invoice("issued"), t = await one("INSERT INTO appointments (name, phone) VALUES ('A', '1') RETURNING id");
  const doc = await one("INSERT INTO documents (matter_id, title, kind, uploaded_by) VALUES ($1, 'D', 'letter', $2) RETURNING id", [m.id, U.lawyer.id]);
  for (const page of [`/cases/${m.id}`, `/clients/${c.id}`, `/dates/${e.id}`, `/invoices/${i.id}`, `/appointments/${t.id}`, `/documents/${doc.id}`]) {
    assert.ok(Array.isArray(await visit(p, page)), page);
    assert.equal(await visit(o, page), 404, page);
  }
  assert.equal(await visit(acc, `/invoices/${i.id}`), 404);
  for (const page of [`/documents/${doc.id}`, `/dates/${e.id}`, "/appointments", "/staff"]) assert.equal(await visit(acc, page), 404, page);
  for (const page of ["/staff", `/staff/${U.other.id}`, "/activity", "/constructor", "/cases/1;x", ""]) assert.equal(await visit(l, page), 404, page);
  assert.equal((await anon().post("/visits", { page: "/cases" })).status, 401);
  // Opening pages is not work on file, so a mistaken account can still be deleted.
  const extra = await one("INSERT INTO users (username, first_name, role, email, password) VALUES ('x', 'x', 'lawyer', 'x@example.com', 'x') RETURNING id");
  await q("INSERT INTO page_visits (page, user_id) VALUES ('/cases', $1)", [extra.id]);
  await q("INSERT INTO notices (user_id, key, title) VALUES ($1, 'k', 't')", [extra.id]);
  assert.equal((await p.raw("delete", `/staff/${extra.id}`)).status, 200);
});

test("everyone has their own settings, and changes only their own", async () => {
  const PREF = { language: "tum", theme: "dark", accent: "teal", gender: "female", text: "large", rows: "compact", start: "/calendar", quiet: true, quiet_from: "19:30", quiet_to: "06:00" };
  await q("INSERT INTO users (username, first_name, role, email, password) SELECT 'int', 'int', 'intern', 'int@example.com', password FROM users WHERE username = 'pat'");
  U.intern = await one("SELECT * FROM users WHERE username = 'int'");
  for (const who of ["partner", "lawyer", "secretary", "accounts", "intern"]) {
    const s = await as(who);
    assert.equal((await s.get("/me")).body.user.prefs.theme, "light");
    assert.equal((await s.put("/my-settings", { ...PREF, role: "partner", id: U.partner.id })).status, 200, who);
    const { user } = (await s.get("/me")).body;
    assert.deepEqual(user.prefs, PREF);
    assert.equal(user.role, U[who].role);
  }
  const s = await as("lawyer"), s2 = await as("lawyer"), o = await as("other");
  assert.equal((await o.get("/me")).body.user.prefs.theme, "light");
  assert.ok((await s.put("/my-settings", { ...PREF, theme: "pink" })).body.errors.theme);
  assert.ok((await s.put("/my-settings", { ...PREF, start: "//evil.example" })).body.errors.start);
  assert.ok((await s.put("/my-settings", { ...PREF, quiet_to: "25:00" })).body.errors.quiet_to);
  const { me } = (await s.get("/my-settings")).body;
  assert.deepEqual([me.username, me.password], ["law", undefined]);
  // The phone number needs the password, because reset codes go to it.
  assert.ok((await s.put("/my-settings/phone", { phone: "+265 999 123 456" })).body.errors.password);
  assert.ok((await s.put("/my-settings/phone", { phone: "+265 999 123 456", password: "wrong" })).body.errors.password);
  assert.ok((await s.put("/my-settings/phone", { phone: "abc", password: PW })).body.errors.phone);
  assert.equal((await s.put("/my-settings/phone", { phone: "+265 999 123 456", password: PW })).status, 200);
  // Signs out this person elsewhere, and nobody else.
  assert.ok((await s.get("/my-settings")).body.elsewhere >= 1);
  assert.equal((await s.post("/my-settings/sign-out-others")).status, 200);
  assert.equal((await s2.get("/clients")).status, 401);
  assert.deepEqual([(await s.get("/clients")).status, (await o.get("/clients")).status], [200, 200]);
  assert.equal((await s.get("/my-settings")).body.elsewhere, 0);
  assert.equal((await anon().get("/my-settings")).status, 401);
  const night = prefsOf(PREF), day = prefsOf({ quiet: true, quiet_from: "12:00", quiet_to: "13:00" });
  assert.deepEqual(["19:29", "19:30", "23:59", "05:59", "06:00"].map(t => isQuiet(night, t)), [false, true, true, true, false]);
  assert.deepEqual([isQuiet(day, "12:30"), isQuiet(day, "13:00"), isQuiet(prefsOf({}), "23:00")], [true, false, false]);
});

test("everyone emails from their own company address", async () => {
  const mails = [];
  setSenders({ staffEmail: { sendMail: async m => { if (m.to[0].startsWith("fail")) throw new Error("no"); mails.push(m); } } });
  try {
    await q("INSERT INTO users (username, first_name, role, email, password) SELECT 'proc', 'Proc', 'process', 'proc@example.com', password FROM users WHERE username = 'pat'");
    U.process = await one("SELECT * FROM users WHERE username = 'proc'");
    const msg = { to: "Client <a@b.mw>, C@d.mw; a@b.mw", cc: "c@d.mw, e@f.mw", subject: "Hello", body: "Text", copy: "1" };
    for (const who of ["partner", "lawyer", "secretary", "accounts", "process"]) {
      const s = await as(who);
      assert.equal((await s.get("/email")).body.from, U[who].email);
      // A different sender in the form is ignored.
      assert.equal((await s.upload("/email", { ...msg, from: "boss@example.com" })).status, 201, who);
      const m = mails.at(-1);
      assert.ok(m.text.startsWith("Text") && m.text.includes("Legal Practitioners and Consultants") && m.html.includes("cid:firm-logo") && m.attachments.some(x => x.cid === "firm-logo"));
      assert.deepEqual([m.from.address, m.envelope.from, m.to, m.cc, m.envelope.to, m.bcc], [U[who].email, U[who].email, ["a@b.mw", "c@d.mw"], ["e@f.mw"], ["a@b.mw", "c@d.mw", "e@f.mw", U[who].email], undefined]);
    }
    const s = await as("lawyer"), o = await as("other"), acc = await as("accounts"), n = mails.length;
    const errs = async (x, file) => (await s.upload("/email", { ...msg, ...x }, file)).body.errors || {};
    assert.ok((await errs({ to: "" })).to);
    assert.ok((await errs({ to: "not an address" })).to);
    assert.ok((await errs({ cc: "a@b.mw\r\nBcc: x@y.mw" })).cc);
    assert.ok((await errs({ to: Array.from({ length: 26 }, (_, i) => `p${i}@x.mw`).join(","), cc: "" })).to);
    assert.ok((await errs({ subject: "" })).subject);
    assert.ok((await errs({}, { name: "run.exe", data: Buffer.from("x") })).files);
    assert.equal((await s.upload("/email", { ...msg, to: "fail@x.mw" })).status, 502);
    assert.equal(mails.length, n);
    // Attachments: only what the person may open.
    const i = await invoice("issued"), draft = await invoice();
    const doc = await one("INSERT INTO documents (matter_id, title, kind, body, uploaded_by) VALUES ($1, 'Advice', 'letter', '<p>Hi</p>', $2) RETURNING id", [m.id, U.lawyer.id]);
    await q("UPDATE clients SET email = 'mine@client.mw' WHERE id = $1", [c.id]);
    assert.equal((await s.get(`/email/draft?invoice=${i.id}`)).body.to, "mine@client.mw");
    assert.equal((await s.get(`/email/draft?case=${m.id}`)).body.to, "mine@client.mw");
    assert.equal((await s.upload("/email", { ...msg, invoice: i.id }, { name: "notes.txt", data: Buffer.from("n") })).status, 201);
    assert.deepEqual(mails.at(-1).attachments.filter(a => !a.cid).map(a => a.filename), [`Invoice ${i.number.replace(/\//g, "-")}.pdf`, "notes.txt"]);
    assert.equal(mails.at(-1).attachments[0].content.subarray(0, 4).toString(), "%PDF");
    assert.equal((await s.upload("/email", { ...msg, document: doc.id })).status, 201);
    assert.equal(mails.at(-1).attachments[0].filename, "Advice.docx");
    assert.equal((await s.upload("/email", { ...msg, invoice: draft.id })).status, 400);
    for (const x of [`invoice=${i.id}`, `document=${doc.id}`, `case=${m.id}`, `client=${c.id}`]) assert.equal((await o.get(`/email/draft?${x}`)).status, 404, x);
    assert.equal((await o.upload("/email", { ...msg, document: doc.id })).status, 404);
    assert.equal((await acc.upload("/email", { ...msg, document: doc.id })).status, 404);
    assert.ok(!JSON.stringify((await o.get("/email")).body.contacts).includes("mine@client.mw"));
    // What was sent is for the sender only.
    const mine = (await s.get("/email")).body.sent;
    assert.equal((await s.get(`/email/sent/${mine[0].id}`)).body.body, "Text");
    assert.equal((await (await as("partner")).get(`/email/sent/${mine[0].id}`)).status, 404);
    await q("UPDATE sent_emails SET people = 99 WHERE id = $1", [mine[0].id]);
    assert.match((await errs({}))._, /100 people an hour/);
    await q("UPDATE users SET email = 'law@gmail.com' WHERE id = $1", [U.lawyer.id]);
    assert.equal((await s.upload("/email", msg)).status, 400);
    assert.equal((await anon().get("/email")).status, 401);
    setSenders();
    assert.equal((await o.upload("/email", msg)).status, 503);
  } finally { setSenders(); }
});

test("IT support has full control of the firm and the system, but its account is server-only", async () => {
  await q("INSERT INTO users (username, first_name, role, email, password) SELECT 'tech', 'Tech', 'it', 'tech@example.com', password FROM users WHERE username = 'pat'");
  await q("INSERT INTO users (username, first_name, role, email, password) SELECT 'adm', 'Adm', 'admin', 'adm@example.com', password FROM users WHERE username = 'pat'");
  U.it = await one("SELECT * FROM users WHERE username = 'tech'");
  U.admin = await one("SELECT * FROM users WHERE username = 'adm'");
  const s = await as("it"), p = await as("partner"), e = await event(), i = await invoice("issued");
  // Full access to the whole firm, the same as a partner.
  for (const url of ["/staff", "/activity", "/website", "/dashboard", "/email", "/my-settings", "/firm", "/invoices", "/calendar",
    "/documents", "/appointments", "/conflicts?q=zebra", "/matters/options", `/matters/${m.id}`, `/clients/${c.id}`, `/dates/${e.id}`, `/invoices/${i.id}`])
    assert.equal((await s.get(url)).status, 200, url);
  assert.equal((await s.post("/clients", { name: "New Client", kind: "person" })).status, 201);
  // IT support sees invoices but does not make them; the administrator and partners do.
  assert.equal((await s.get("/invoices/options")).status, 403);
  assert.equal((await s.post("/invoices", {})).status, 403);
  // The system dashboard, and the system actions only IT has.
  const { body: d } = await s.get("/dashboard");
  assert.ok(d.system.database > 0 && d.system.staff.length === 7 && d.system.online >= 1 && Array.isArray(d.system.errors));
  assert.equal((await p.get("/dashboard")).body.system, undefined);
  assert.deepEqual((await s.post("/system/backup")).body, { started: true });
  assert.equal((await s.post("/system/restart")).status, 200);
  fs.rmSync(path.join(process.cwd(), "tmp", "restart.txt"), { force: true });
  assert.equal((await s.get("/system/errors")).status, 200);
  for (const act of ["backup", "restart"]) assert.equal((await p.post(`/system/${act}`)).status, 403, act);
  assert.equal((await p.get("/system/errors")).status, 403);
  // Manages every account, including partners and administrators.
  assert.equal((await s.get(`/staff/${U.partner.id}`)).status, 200);
  assert.equal((await s.post(`/staff/${U.other.id}/password`)).status, 200); // reset a lawyer's password
  for (const role of ["partner", "admin", "lawyer"])
    assert.equal((await s.post("/staff", { first_name: "N", username: `n_${role}`, email: `n_${role}@example.com`, role, is_active: true, new_password: "another-phrase-77" })).status, 201, role);
  // But the IT account itself is made and changed only on the server.
  assert.ok((await s.post("/staff", { first_name: "N", username: "it2", email: "it2@example.com", role: "it", is_active: true, new_password: "another-phrase-77" })).body.errors.role, "no IT from the web");
  assert.equal((await s.put(`/staff/${U.it.id}`, { first_name: "Tech", username: "tech", email: "tech@example.com", role: "it", is_active: true, new_password: "" })).status, 403);
  // The firm's own people cannot see or touch the IT account, but they CAN see its actions in the audit log.
  for (const a of [p, await as("admin")]) {
    assert.ok(!(await a.get("/staff")).body.staff.some(x => x.role === "it"), "IT off the firm's staff list");
    assert.equal((await a.get(`/staff/${U.it.id}`)).status, 404);
    assert.equal((await a.post(`/staff/${U.it.id}/password`)).status, 404);
    assert.ok((await a.post("/staff", { first_name: "N", username: "itx", email: "itx@example.com", role: "it", is_active: true, new_password: "another-phrase-77" })).body.errors.role, "firm cannot create IT");
    assert.ok(!(((await a.get("/dashboard")).body.staff) || []).some(x => x.role === "it"), "IT left out of the admin's staff counts");
  }
  // A powerful account is auditable: the firm sees that IT reset a password.
  assert.match(JSON.stringify((await (await as("admin")).get("/activity")).body), /Reset the password of staff account oth/);
  assert.equal((await (await as("accounts")).get("/staff")).status, 403);
});

test("changes need the office header", async () => {
  const agent = request.agent(app);
  await agent.post("/api/login").set("X-Office", "1").set("Host", "127.0.0.1").send({ username: "law", password: PW });
  const r = await agent.post("/api/clients").set("Host", "127.0.0.1").send({ name: "Sneaky" });
  assert.equal(r.status, 403);
});

test("pages open for each role", async () => {
  const inv = await invoice("issued"), e = await event();
  const a = await one("WITH n AS (INSERT INTO appointments (name, phone, start) VALUES ('A', '1', $2) RETURNING id) INSERT INTO appointment_lawyers (appointment_id, user_id) SELECT id, $1 FROM n RETURNING appointment_id AS id", [U.lawyer.id, at(12)]);
  const common = ["/dashboard", "/clients", `/clients/${c.id}`, "/matters", `/matters/${m.id}`, "/search?q=mine"];
  const work = ["/matters/options", "/conflicts?q=zebra", "/calendar", "/calendar?month=2025-02", "/dates/options", `/dates/${e.id}`,
    "/appointments", "/appointments?show=all", "/appointments/options", `/appointments/${a.id}`];
  const bills = ["/invoices", "/invoices?show=all", `/invoices/${inv.id}`];
  const manage = ["/invoices/options"], admin = ["/staff", "/activity"];
  const can = { partner: [...common, ...work, ...bills, ...manage, ...admin], lawyer: [...common, ...work, ...bills] };
  for (const [role, ok] of Object.entries(can)) {
    const s = await as(role);
    for (const url of can.partner) assert.equal((await s.get(url)).status === 200, ok.includes(url), `${role} ${url}`);
  }
});

test("each role gets its own Today page", async () => {
  const keys = { partner: "workload", lawyer: "my_matters" };
  for (const [role, key] of Object.entries(keys)) {
    const d = (await (await as(role)).get("/dashboard")).body;
    for (const [r2, k2] of Object.entries(keys)) assert.equal(k2 in d, r2 === role, `${role} sees ${k2}`);
  }
  const acc = (await (await as("accounts")).get("/dashboard")).body;
  assert.deepEqual([acc.overdue, acc.coming], [[], []]);
  assert.equal(acc.requests, undefined);
});

test("the administrator does all a partner does, but is not a lawyer", async () => {
  U.admin = await one("INSERT INTO users (username, first_name, role, email, password) SELECT 'adm', 'adm', 'admin', 'adm@example.com', password FROM users WHERE username = 'pat' RETURNING *");
  const e = await event(), inv = await invoice("issued"), s = await as("admin");
  assert.deepEqual(abilities("admin"), { ...abilities("partner"), createsMailboxes: false, managesSettings: true, postsToWebsite: true }); // partners make email addresses, not the upkeep
  for (const url of ["/staff", "/firm", "/activity", "/website", "/appointments", "/documents", "/calendar", "/invoices", "/invoices/options", "/conflicts?q=zebra",
    `/matters/${m2.id}`, `/clients/${c2.id}`, `/dates/${e.id}`, `/invoices/${inv.id}`]) assert.equal((await s.get(url)).status, 200, url);
  // Not offered as a lawyer or on a team, refused if sent anyway, and not in the lawyers' workload.
  const opt = (await s.get("/matters/options")).body.options || (await s.get("/matters/options")).body;
  assert.ok(!JSON.stringify([opt.leads, opt.lead, opt.lawyers, opt.team]).includes('"adm"') && JSON.stringify(opt).includes('"law"'));
  assert.ok(!JSON.stringify((await s.get("/appointments/options")).body.options?.lawyers ?? (await s.get("/appointments/options")).body).includes('"adm"'));
  const form = (await s.get(`/matters/${m.id}?form=1`)).body.matter;
  assert.equal((await s.put(`/matters/${m.id}`, { ...form, lead_id: U.admin.id })).status, 400);
  assert.equal((await s.put(`/matters/${m.id}`, form)).status, 200);
  const names = (await s.get("/dashboard")).body.workload.map(w => w.name);
  assert.ok(names.includes("law") && !names.includes("adm"));
  await anon().post("/public/enquiry", { name: "Visitor", phone: "0991234567", subject: "Lease", message: "Help", area: "property" });
  assert.ok((await s.get("/notifications")).body.rows.some(n => n.title === "New website enquiry"));
  assert.equal((await s.post(`/staff/${U.partner.id}/password`)).status, 200);
  const me = { first_name: "adm", username: "adm", email: "adm@example.com", is_active: true };
  assert.equal((await s.put(`/staff/${U.admin.id}`, { ...me, role: "secretary" })).status, 400);
});

test("a lawyer cannot reach other lawyers' cases", async () => {
  const o = await as("other");
  assert.equal((await o.upload("/documents/upload", { title: "Private", matter_id: m2.id }, { data: Buffer.from("x"), name: "a.pdf" })).status, 201);
  const d = await one("SELECT id FROM documents");
  const e = await event({ matter: m2.id, title: "Hush", who: U.other.id });
  const dl = await o.get(`/documents/${d.id}/file`).buffer(true).parse((res, cb) => { let s = ""; res.on("data", x => (s += x)); res.on("end", () => cb(null, s)); });
  assert.equal(dl.body, "x");
  const law = await as("lawyer");
  for (const url of [`/matters/${m2.id}`, `/documents/${d.id}`, `/documents/${d.id}/file`, `/dates/${e.id}`, `/clients/${c2.id}`]) assert.equal((await law.get(url)).status, 404, url);
  assert.equal((await law.put(`/matters/${m2.id}`, {})).status, 404);
  assert.equal((await law.post(`/matters/${m2.id}/notes`, { text: "x" })).status, 404);
  assert.ok(!JSON.stringify((await law.get("/search?q=secret")).body).includes("CA/T/2"));
  assert.ok(JSON.stringify((await law.get("/conflicts?q=zebra")).body).includes("CA/T/2"));
  assert.equal((await (await as("accounts")).get(`/documents/${d.id}`)).status, 404);
});

test("interns, process servers and logistics see only what they need", async () => {
  for (const role of ["intern", "process", "logistics"])
    U[role] = await one("INSERT INTO users (username, first_name, role, email, password) SELECT $1::varchar, $1::varchar, $1::varchar, $1 || '@example.com', password FROM users WHERE username = 'pat' RETURNING *", [role]);
  const law = await as("lawyer"), intern = await as("intern"), process = await as("process"), logistics = await as("logistics");
  const e = await event();
  const files = [`/matters/${m.id}`, `/clients/${c.id}`, `/dates/${e.id}`];
  const never = ["/invoices", "/appointments", "/conflicts?q=zebra", "/matters/options", "/dates/options", "/staff", "/website"];
  for (const s of [intern, process, logistics]) {
    for (const url of files) assert.equal((await s.get(url)).status, 404, url);
    for (const url of never) assert.equal((await s.get(url)).status, 403, url);
    assert.equal((await s.post("/clients", { name: "x" })).status, 403);
    assert.equal((await s.post("/matters", {})).status, 403);
    assert.equal((await s.post("/dates", {})).status, 403);
    assert.equal((await s.get("/dashboard")).status, 200);
  }
  // An intern joins a case through its team, and still sees no other case.
  const form = (await law.get(`/matters/${m.id}?form=1`)).body;
  assert.ok(form.options.team.some(t => t.id === U.intern.id) && !form.options.team.some(t => t.id === U.process.id));
  assert.equal((await law.put(`/matters/${m.id}`, { ...form.matter, team: [U.intern.id] })).status, 200);
  for (const url of files) assert.equal((await intern.get(url)).status, 200, url);
  assert.equal((await intern.get(`/matters/${m2.id}`)).status, 404);
  assert.equal((await intern.post(`/matters/${m.id}/notes`, { text: "Research" })).status, 201);
  assert.equal((await intern.put(`/matters/${m.id}`, form.matter)).status, 403);
  assert.equal((await intern.put(`/clients/${c.id}`, { name: "x" })).status, 403);
  assert.equal((await intern.post(`/dates/${e.id}/outcome`, { outcome: "Not mine" })).status, 403);
  // Tasks: only their own, and not the case behind them.
  const give = async (who, kind) => (await law.post("/dates", { kind, title: "Take the papers", matter_id: m.id, start: toLocalInput(at(10)), place: "Area 3", assigned_to: U[who].id, remind_days: 3 })).body.id;
  const serve = await give("process", "service"), errand = await give("logistics", "errand");
  const one1 = (await process.get(`/dates/${serve}`)).body.event, two = (await logistics.get(`/dates/${errand}`)).body.event;
  assert.deepEqual([one1.matter_number, one1.matter_title], ["CA/T/1", "My case"]);
  assert.deepEqual([two.matter_number, two.matter_title], ["CA/T/1", ""]);
  assert.equal((await process.get(`/dates/${errand}`)).status, 404);
  assert.equal((await process.post(`/dates/${errand}/outcome`, { outcome: "x" })).status, 404);
  for (const [s, id] of [[process, serve], [logistics, errand]]) {
    assert.deepEqual((await s.get("/dashboard")).body.coming.map(x => x.id), [id]);
    assert.equal((await s.get("/calendar")).status, 200);
    assert.equal((await s.get("/documents")).status, 403);
    assert.equal((await s.get(`/matters/${m.id}`)).status, 404);
    const all = JSON.stringify([(await s.get("/matters?status=all")).body, (await s.get("/clients")).body, (await s.get("/search?q=mine")).body, (await s.get("/notifications")).body]);
    assert.ok(!/Mine Ltd|My case/.test(all));
  }
  assert.ok(!JSON.stringify([(await logistics.get("/dashboard")).body, (await logistics.get("/calendar")).body]).includes("My case"));
  assert.equal((await process.post(`/dates/${serve}/outcome`, { outcome: "Received by J. Phiri, 10:20" })).status, 200);
  assert.ok((await law.get("/notifications")).body.rows.some(n => n.title === "Done: serving papers, CA/T/1" && /J\. Phiri/.test(n.body)));
});

test("a bad file is refused", async () => {
  const s = await as("lawyer");
  const r = await s.upload("/documents/upload", { title: "V", matter_id: m.id }, { data: Buffer.from("x"), name: "v.exe" });
  assert.equal(r.status, 400);
  assert.match(r.body.errors.file, /not accepted/);
  assert.equal((await one("SELECT COUNT(*) AS n FROM documents")).n, 0);
});

test("case numbers run in order and a lawyer keeps their own access", async () => {
  const s = await as("lawyer");
  const d = { title: "New", client_id: c.id, area: "ip", lead_id: U.lawyer.id, opened: "2026-01-05" };
  for (let i = 0; i < 2; i++) assert.equal((await s.post("/matters", d)).status, 201);
  const y = localDate().slice(0, 4);
  const nums = (await pool.query("SELECT number FROM matters WHERE title = 'New' ORDER BY id")).rows.map(r => r.number);
  assert.deepEqual(nums, [`CA/${y}/0001`, `CA/${y}/0002`]);
  const r = await s.post("/matters", { ...d, lead_id: U.other.id });
  assert.equal(r.status, 400);
  assert.match(r.body.errors.team, /lose access/);
});

test("an adjournment makes the next date", async () => {
  const s = await as("lawyer");
  const e = await event();
  const r = await s.post(`/dates/${e.id}/outcome`, { outcome: "Adjourned", next_start: toLocalInput(at(10, 30)) });
  assert.equal(r.status, 200);
  assert.equal((await one("SELECT done FROM events WHERE id = $1", [e.id])).done, true);
  assert.equal(+(await one("SELECT start FROM events WHERE NOT done")).start, +at(10, 30));
  assert.equal((await s.put(`/dates/${e.id}`, {})).status, 409);
});

test("double booking is refused", async () => {
  const s = await as("secretary");
  await event({ start: at(9) });
  const d = { name: "V", phone: "1", area: "ip", lawyers: [U.lawyer.id], minutes: 60, status: "confirmed" };
  assert.equal((await s.post("/appointments", { ...d, start: toLocalInput(at(14)) })).status, 201);
  for (const h of [14, 9]) assert.equal((await s.post("/appointments", { ...d, start: toLocalInput(at(h)) })).status, 400, `${h}:00`);
  assert.equal((await s.post("/appointments", { ...d, start: toLocalInput(at(15)) })).status, 201);
});

test("an appointment can have several lawyers", async () => {
  const sec = await as("secretary"), law = await as("lawyer"), other = await as("other");
  const v = { name: "Mr Banda", phone: "1", area: "ip", minutes: 60, status: "confirmed", start: toLocalInput(at(14)) };
  assert.ok((await sec.post("/appointments", { ...v, lawyers: [] })).body.errors.lawyers);
  assert.ok((await sec.post("/appointments", { ...v, lawyers: [U.lawyer.id, U.accounts.id] })).body.errors.lawyers);
  const { id } = (await sec.post("/appointments", { ...v, lawyers: [U.lawyer.id, U.other.id] })).body;
  const seen = async s => (await s.get("/appointments")).body.rows;
  assert.deepEqual((await seen(sec)).map(a => a.lawyer_name), ["law, other"]);
  const told = async s => (await s.get("/notifications")).body.rows.filter(n => n.title.startsWith("New appointment")).length;
  for (const s of [law, other]) { assert.equal((await seen(s)).length, 1); assert.equal(await told(s), 1); }
  // Either of them being busy stops a second booking, and the message says who.
  const r = await sec.post("/appointments", { ...v, lawyers: [U.partner.id, U.other.id] });
  assert.match(r.body.errors.start, /^other already has an appointment/);
  assert.equal((await sec.post("/appointments", { ...v, lawyers: [U.partner.id] })).status, 201);
  // One is emailed and the other's email fails: only the second is tried again.
  const quiet = { log() {}, error() {} }, sent = [];
  let broken = true;
  const transport = { sendMail: async m => { if (broken && m.to === "other@example.com") throw new Error("no"); sent.push(m.to); } };
  await q("UPDATE appointments SET start = now() + interval '3 hours'");
  await sendReminders({ transport, log: quiet }); broken = false;
  await sendReminders({ transport, log: quiet }); await sendReminders({ transport, log: quiet });
  assert.deepEqual(sent.filter(x => x !== "pat@example.com").sort(), ["law@example.com", "other@example.com"]);
  // A lawyer may add or remove others, but not themselves. Whoever is removed no longer sees it.
  assert.ok((await law.put(`/appointments/${id}`, { ...v, lawyers: [U.other.id] })).body.errors.lawyers);
  assert.equal((await law.put(`/appointments/${id}`, { ...v, lawyers: [U.lawyer.id] })).status, 200);
  assert.equal((await other.get(`/appointments/${id}`)).status, 404);
  assert.equal(await told(law), 1);
});

test("appointments from before keep their lawyer when the database is updated", async () => {
  await q("ALTER TABLE appointments ADD COLUMN lawyer_id int REFERENCES users, ADD COLUMN reminded_at timestamptz");
  const a = await one("INSERT INTO appointments (name, phone, lawyer_id, start, reminded_at) VALUES ('Old', '1', $1, now(), now()) RETURNING id", [U.lawyer.id]);
  await migrate({ url: testUrl, quiet: true });
  await migrate({ url: testUrl, quiet: true });
  const rows = (await pool.query("SELECT appointment_id, user_id, reminded_at IS NOT NULL AS reminded FROM appointment_lawyers")).rows;
  assert.deepEqual(rows, [{ appointment_id: a.id, user_id: U.lawyer.id, reminded: true }]);
});

test("public booking", async () => {
  const a = anon();
  const d = { name: "Visitor", phone: "099", area: "ip", website: "" };
  assert.equal((await a.post("/public/book", d)).status, 201);
  await a.post("/public/book", { ...d, website: "spam" });
  const rows = (await pool.query("SELECT status FROM appointments")).rows;
  assert.deepEqual(rows.map(r => r.status), ["requested", "requested"]); // the marked one is kept too
  let r;
  for (let i = 0; i < 3; i++) r = await a.post("/public/book", d);
  assert.match(r.body.errors._, /Please call the office/);
  assert.equal((await one("SELECT COUNT(*) AS n FROM appointments")).n, 3);
});

test("website enquiry", async () => {
  const { setSenders } = await import("../notify.js");
  const SITE = "https://clarkesattorneys.mw", mails = [];
  setSenders({ email: { sendMail: async m => mails.push(m) } });
  await q("UPDATE firm_settings SET booking_open = false, email = 'office@example.com' WHERE id = 1");
  const send = (path, origin, d) => request(app).post(`/api${path}`).set("Origin", origin).set("X-Office", "1").send(d);
  const d = { name: "Visitor", phone: "0991234567", email: "v@example.com", area: "property", subject: "Lease", message: "x".repeat(4000) };
  try {
    const pre = await request(app).options("/api/public/enquiry").set("Origin", SITE);
    assert.deepEqual([pre.status, pre.headers["access-control-allow-origin"]], [204, SITE]);
    assert.equal((await request(app).options("/api/public/enquiry").set("Origin", "https://evil.example")).headers["access-control-allow-origin"], undefined);
    const ok = await send("/public/enquiry", SITE, d);
    assert.deepEqual([ok.status, ok.headers["access-control-allow-origin"]], [201, SITE]);
    assert.equal((await send("/public/enquiry", "https://evil.example", d)).status, 403);
    // The website may use the enquiry route and nothing else.
    for (const p of ["/public/book", "/login", "/clients"]) assert.equal((await send(p, SITE, d)).status, 403, p);
    const bad = await send("/public/enquiry", SITE, { ...d, message: "x".repeat(4001) });
    assert.deepEqual([bad.status, Object.keys(bad.body.errors)], [400, ["message"]]);
    assert.equal((await send("/public/enquiry", SITE, { ...d, website: "spam" })).status, 201);
    const s = await as("secretary");
    const { requests } = (await s.get("/appointments")).body;
    // A browser may fill in the hidden field for a real person: kept, and marked.
    assert.equal(requests.length, 2);
    assert.ok(requests[1].message.startsWith("[This may be an automatic message]\n\nSubject: Lease"));
    assert.equal(requests[0].message, `Subject: Lease\n\n${d.message}`);
    // Staff can save it, long message and all.
    const { id } = requests[0];
    assert.equal((await s.put(`/appointments/${id}`, { ...requests[0], status: "cancelled" })).status, 200);
    assert.deepEqual(mails.filter(m => m.to === "office@example.com").map(m => m.subject), Array(2).fill("Website enquiry: Lease"));
    // Partners and the administrator are also told by email, with no name in it.
    assert.ok(mails.some(m => m.to === "sec@example.com" && m.subject === "Clarkes Office: New website enquiry" && !m.text.includes("Visitor")));
  } finally {
    setSenders();
    await q("UPDATE firm_settings SET booking_open = true WHERE id = 1");
  }
});

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);

test("website pictures", async () => {
  const s = await as("secretary"), a = anon();
  const d = { title: "Open day", description: "Visitors at our office.", category: "event", width: "1600", height: "900" };
  for (const who of ["lawyer", "accounts", "partner"]) assert.equal((await (await as(who)).upload("/website", d, { data: JPG, name: "a.jpg" })).status, 403, who);
  assert.equal((await a.upload("/website", d, { data: JPG, name: "a.jpg" })).status, 401);
  const fake = await s.upload("/website", d, { data: Buffer.from("<script>alert(1)</script>"), name: "a.jpg" });
  assert.deepEqual([fake.status, Object.keys(fake.body.errors)], [400, ["file"]]);
  const { id } = (await s.upload("/website", d, { data: JPG, name: "a.jpg" })).body;
  assert.equal((await a.get("/public/gallery")).body.pictures[0].description, "Visitors at our office.");
  const bare = await s.upload("/website", { title: "Open day", category: "event" }, { data: JPG, name: "a.jpg" });
  assert.deepEqual([bare.status, Object.keys(bare.body.errors)], [400, ["description"]]);
  const list = await a.get("/public/gallery").set("Origin", "https://clarkesattorneys.mw");
  assert.equal(list.headers["access-control-allow-origin"], "https://clarkesattorneys.mw");
  assert.deepEqual(list.body.pictures, [{ id, title: "Open day", description: "Visitors at our office.", category: "Firm Event", orientation: "landscape", image: list.body.pictures[0].image }]);
  const before = list.body.pictures[0].image;
  assert.ok(before.startsWith(`/api/public/gallery/${id}?v=`));
  const file = await a.get(`/public/gallery/${id}`);
  assert.deepEqual([file.status, file.headers["content-type"], file.body.length], [200, "image/jpeg", JPG.length]);
  // Changing the words keeps the picture; a new picture gets a new address.
  const now = async () => (await a.get("/public/gallery")).body.pictures[0];
  assert.equal((await h(await as("lawyer"), "put", `/website/${id}`).field("title", "No").field("category", "event").field("description", "x")).status, 403);
  assert.equal((await h(s, "put", `/website/${id}`).field("title", "Law Week").field("category", "notice").field("description", "Our week of talks.")).status, 200);
  assert.deepEqual([(await now()).title, (await now()).category, (await now()).image], ["Law Week", "Firm Notice", before]);
  await h(s, "put", `/website/${id}`).field("title", "Law Week").field("category", "notice").field("description", "Our week of talks.").field("width", "600").field("height", "900").attach("file", Buffer.concat([JPG, JPG]), "b.jpg");
  assert.equal((await now()).orientation, "portrait");
  assert.notEqual((await now()).image, before);
  assert.equal((await a.get(`/public/gallery/${id}`)).body.length, JPG.length * 2);
  assert.equal(fs.readdirSync(path.join(process.env.DOCS_DIR, "website")).length, 1);
  assert.equal((await h(s, "delete", `/website/${id}`)).status, 200);
  assert.equal((await a.get(`/public/gallery/${id}`)).status, 404);
});

test("notifications: enquiries to reception and partners, reminders to each person", async () => {
  const people = {};
  for (const w of ["partner", "secretary", "lawyer", "other", "accounts"]) people[w] = await as(w);
  const titles = async w => (await people[w].get("/notifications")).body.rows.map(n => n.title);
  await anon().post("/public/enquiry", { name: "Visitor", phone: "0991234567", subject: "Lease", message: "Help", area: "property" });
  assert.deepEqual(await titles("secretary"), ["New website enquiry"]);
  assert.deepEqual(await titles("partner"), ["New website enquiry"]);
  for (const w of ["lawyer", "accounts"]) assert.deepEqual(await titles(w), [], w);
  // Checking again adds nothing; reading is each person's own.
  const seen = (await people.secretary.get("/notifications")).body;
  assert.equal(seen.unread, 1);
  await people.secretary.post("/notifications/read", { up_to: seen.rows[0].id });
  assert.equal((await people.secretary.get("/notifications")).body.unread, 0);
  assert.equal((await people.partner.get("/notifications")).body.unread, 1);
  await people.lawyer.post("/notifications/read", { id: seen.rows[0].id });
  // Dates: the person they are assigned to, and nobody else.
  await event({ start: at(9, 2) });
  await event({ start: at(9, 30) });
  await event({ start: new Date(Date.now() + 20 * 60000), title: "Soon" });
  await event({ start: at(9, -1) });
  const mine = await titles("lawyer");
  assert.equal(mine.length, 3);
  assert.ok(mine.some(t => /^Coming up: court date/.test(t)) && mine.some(t => /^Court date at/.test(t)) && mine.includes("1 past date with no outcome recorded"));
  assert.deepEqual(await titles("other"), []);
  // Given by someone else
  await people.secretary.post("/dates", { kind: "meeting", title: "Plan", matter_id: m.id, start: toLocalInput(at(10, 40)), assigned_to: U.lawyer.id, remind_days: 3 });
  assert.ok((await titles("lawyer"))[0].startsWith("Meeting for you:"));
  // Money: the administrator and partners
  const i = await invoice("issued");
  await q("UPDATE invoices SET due = $1 WHERE id = $2", [addDays(localDate(), -3), i.id]);
  assert.ok((await titles("secretary")).includes("1 invoice overdue"));
  assert.equal((await titles("partner"))[0], "1 invoice overdue");
  assert.equal((await titles("lawyer")).length, 4);
  // No title names the visitor or client.
  for (const w in people) for (const t of await titles(w)) assert.ok(!/Visitor|Mine Ltd/.test(t), t);
});

test("checking for notifications does not keep someone signed in", async () => {
  const s = await as("secretary");
  const end = async () => +(await one("SELECT expire FROM session")).expire;
  await q("UPDATE session SET expire = now() + interval '1 hour'");
  const before = await end();
  assert.equal((await s.get("/notifications")).status, 200);
  assert.equal(await end(), before);
  await s.get("/dashboard");
  assert.ok(await end() > before);
});

test("the invoice list can be filtered", async () => {
  const s = await as("partner");
  const open = await invoice("issued"), late = await invoice("issued"), paid = await invoice("issued"), draft = await invoice();
  await q("UPDATE invoices SET due = $1 WHERE id = $2", [addDays(localDate(), -3), late.id]);
  await q("INSERT INTO payments (invoice_id, date, amount, method, received_by) VALUES ($1, $2, 1100, 'cash', $3)", [paid.id, localDate(), U.partner.id]);
  const list = async show => (await s.get(`/invoices${show}`)).body.rows.map(i => i.id).sort((a, b) => a - b);
  assert.deepEqual(await list(""), [open.id, late.id, paid.id, draft.id]);
  assert.deepEqual(await list("?show=all"), [open.id, late.id, paid.id, draft.id]);
  assert.deepEqual(await list("?show=paid"), [paid.id]);
  assert.deepEqual(await list("?show=unpaid"), [open.id, late.id]);
  assert.deepEqual(await list("?show=overdue"), [late.id]);
  assert.deepEqual(await list("?show=draft"), [draft.id]);
});

test("invoice life", async () => {
  const s = await as("secretary");
  const d = { matter_id: m.id, date: "2026-01-01", due: "2026-01-31", vat_rate: "10",
    lines: [{ description: "A", quantity: "1.5", rate: "1000" }, { description: "B", quantity: "1", rate: "500" }, { description: "", quantity: "1", rate: "" }] };
  const made = await s.post("/invoices", d);
  assert.equal(made.status, 201);
  const u = `/invoices/${made.body.id}`;
  const view = async () => (await s.get(u)).body.invoice;
  let i = await view();
  assert.deepEqual([i.subtotal, i.vat, i.total, i.balance].map(Number), [2000, 200, 2200, 0]);
  await s.post(`${u}/issue`);
  i = await view();
  assert.deepEqual([Number(i.balance), i.state], [2200, "overdue"]);
  assert.equal((await s.put(u, d)).status, 409);
  const p = { date: "2026-01-02", method: "cash" };
  const over = await s.post(`${u}/payments`, { ...p, amount: "2200.01" });
  assert.match(over.body.errors.amount, /more than the balance/);
  await s.post(`${u}/payments`, { ...p, amount: "200" });
  assert.equal((await s.post(`${u}/void`)).status, 409);
  i = await view();
  assert.deepEqual([i.status, Number(i.balance)], ["issued", 2000]);
  await s.post(`${u}/payments`, { ...p, amount: "2000" });
  assert.equal((await view()).state, "paid");
  assert.equal((await (await as("lawyer")).post(`${u}/void`)).status, 403);
});

test("sign-in lock and temporary password", async () => {
  const a = anon();
  for (let i = 0; i < 5; i++) await a.post("/login", { username: "law", password: "no" });
  const locked = await a.post("/login", { username: "law", password: PW });
  assert.match(locked.body.errors._, /Too many/);
  const p = await as("partner");
  const r = await p.post("/staff", { first_name: "N", username: "Newbie", email: "newbie@example.com", role: "intern", is_active: true, new_password: "temporary-pass-22" });
  assert.equal(r.status, 201);
  const n = anon();
  await n.post("/login", { username: "newbie", password: "temporary-pass-22" });
  const blocked = await n.get("/matters");
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.must_change_password, true);
  assert.equal((await n.post("/password", { old_password: "temporary-pass-22", new_password1: PW, new_password2: PW })).status, 200);
  assert.equal((await n.get("/matters")).status, 200);
});

test("a changed password signs the person out elsewhere", async () => {
  const s = await as("lawyer");
  const p = await as("partner");
  await p.put(`/staff/${U.lawyer.id}`, { first_name: "law", username: "law", email: "law@example.com", role: "lawyer", is_active: true, new_password: "another-phrase-77" });
  assert.equal((await s.get("/matters")).status, 401);
});

test("a partner resets a password: the old one stops working and a temporary one is shown once", async () => {
  const s = await as("lawyer");
  const p = await as("partner");
  const r = await p.post(`/staff/${U.lawyer.id}/password`);
  assert.equal(r.status, 200);
  assert.match(r.body.password, /^\w{4}-\w{4}-\w{4}$/);
  assert.equal((await s.get("/matters")).status, 401);
  assert.notEqual((await anon().post("/login", { username: "law", password: PW })).status, 200);
  const n = anon();
  assert.equal((await n.post("/login", { username: "law", password: r.body.password })).status, 200);
  assert.equal((await n.get("/matters")).body.must_change_password, true);
  assert.equal((await p.post(`/staff/${U.partner.id}/password`)).status, 400);
  assert.equal((await (await as("accounts")).post(`/staff/${U.partner.id}/password`)).status, 403);
});

test("a suspended account is signed out and cannot sign in until reactivated", async () => {
  const s = await as("lawyer");
  const p = await as("partner");
  assert.equal((await p.post(`/staff/${U.lawyer.id}/suspend`)).status, 200);
  assert.equal((await s.get("/matters")).status, 401);
  assert.notEqual((await anon().post("/login", { username: "law", password: PW })).status, 200);
  assert.equal((await p.post(`/staff/${U.lawyer.id}/reactivate`)).status, 200);
  await as("lawyer");
  assert.equal((await p.post(`/staff/${U.partner.id}/suspend`)).status, 400);
});

test("only an account with no work on file can be deleted; the activity log keeps its lines", async () => {
  const p = await as("partner");
  assert.equal((await p.get(`/staff/${U.lawyer.id}`)).body.staff.can_delete, false);
  assert.equal((await p.raw("delete", `/staff/${U.lawyer.id}`)).status, 409);
  await q("INSERT INTO audit_log (user_id, action) VALUES ($1, 'Changed own password')", [U.secretary.id]);
  assert.equal((await p.get(`/staff/${U.secretary.id}`)).body.staff.can_delete, true);
  assert.equal((await (await as("accounts")).raw("delete", `/staff/${U.secretary.id}`)).status, 403);
  assert.equal((await p.raw("delete", `/staff/${U.secretary.id}`)).status, 200);
  assert.equal(await one("SELECT 1 FROM users WHERE id = $1", [U.secretary.id]), undefined);
  assert.ok(await one("SELECT 1 FROM audit_log WHERE user_id IS NULL AND action LIKE '%(by sec, account since deleted)'"));
  assert.ok(await one("SELECT 1 FROM audit_log WHERE action LIKE 'Deleted staff account sec%'"));
  assert.equal((await p.raw("delete", `/staff/${U.partner.id}`)).status, 400);
});

test("an invoice carries the client's phone and email for sending it", async () => {
  await q("UPDATE clients SET phone = '0999 123 456', email = 'mine@example.org' WHERE id = $1", [c.id]);
  const i = await invoice("issued");
  const r = await (await as("secretary")).get(`/invoices/${i.id}`);
  assert.equal(r.body.invoice.client_phone, "0999 123 456");
  assert.equal(r.body.invoice.client_email, "mine@example.org");
});

test("an invoice downloads as a PDF, only for people who can see it", async () => {
  const i = await invoice("issued");
  const r = await (await as("secretary")).get(`/invoices/${i.id}/pdf`).buffer(true);
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "application/pdf");
  assert.match(r.headers["content-disposition"], /^attachment; filename="Invoice INV-2026-\d+\.pdf"$/);
  assert.equal(r.body.subarray(0, 5).toString(), "%PDF-");
  await q("UPDATE matters SET lead_id = $1 WHERE id = $2", [U.other.id, m.id]);
  assert.equal((await (await as("lawyer")).get(`/invoices/${i.id}/pdf`)).status, 404);
  assert.equal((await anon().get(`/invoices/${i.id}/pdf`)).status, 401);
});

test("a partner cannot lock themselves out", async () => {
  const p = await as("partner");
  const r = await p.put(`/staff/${U.partner.id}`, { first_name: "P", username: "pat", email: "pat@example.com", role: "lawyer", is_active: true });
  assert.equal(r.status, 400);
  assert.equal((await one("SELECT role FROM users WHERE id = $1", [U.partner.id])).role, "partner");
});

test("reminders are sent once, without the client's name", async () => {
  await event({ start: at(9, 2), title: "H" });
  await event({ start: at(9, 20), title: "Far" });
  const sent = [];
  const transport = { sendMail: async msg => { sent.push(msg); } };
  const quiet = { log() {}, error() {} };
  for (let i = 0; i < 2; i++) await sendReminders({ transport, log: quiet });
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].text.includes("My case"));
  assert.ok(sent[0].text.includes("CA/T/1"));
});

test("notifications and reminders are also emailed to the personal address, without names", async () => {
  const sent = [];
  setSenders({ email: { sendMail: async msg => { sent.push(msg); } } });
  try {
    const law = await as("lawyer");
    assert.equal((await law.put("/my-settings/personal-email", { personal_email: "me@home.test", password: "wrong" })).status, 400);
    assert.equal((await law.put("/my-settings/personal-email", { personal_email: "me@home.test", password: PW })).status, 200);
    sent.length = 0;
    await event({ start: new Date(Date.now() + 20 * 60000), title: "Mine Ltd hearing" });
    await law.get("/notifications");
    await law.get("/notifications");
    assert.deepEqual(sent.map(s => s.to).sort(), ["law@example.com", "me@home.test"]);
    assert.ok(sent.every(s => !s.text.includes("Mine Ltd")));
    sent.length = 0;
    await sendReminders({ transport: { sendMail: async msg => { sent.push(msg); } }, log: { log() {}, error() {} } });
    const own = sent.find(s => s.to === "me@home.test");
    assert.ok(own.text.includes("CA/T/1") && !own.subject.includes("Mine Ltd") && !own.text.includes("Mine Ltd"));
  } finally { setSenders(); }
});

test("a legal consultant has a lawyer's access", async () => {
  await q("UPDATE users SET role = 'consultant' WHERE id = $1", [U.lawyer.id]);
  const who = await as("lawyer");
  assert.deepEqual(abilities("consultant"), abilities("lawyer"));
  assert.equal((await who.get(`/matters/${m.id}`)).status, 200);
  assert.equal((await who.get(`/matters/${m2.id}`)).status, 404);
  assert.ok((await who.get("/appointments/options")).body.lawyers.some(l => l.id === U.lawyer.id));
});

test("only the administrator is created; staff need a company email", async () => {
  await q("TRUNCATE users RESTART IDENTITY CASCADE");
  const { createAdmin } = await import("../scripts/create-admin.js");
  const made = await createAdmin({ quiet: true });
  assert.equal(made.username, "geoffrey");
  assert.match(made.password, /^\w{4}-\w{4}-\w{4}$/);
  assert.equal(await createAdmin({ quiet: true }), null);
  assert.equal((await one("SELECT COUNT(*) AS n FROM users")).n, 1);
  const a = anon();
  const r = await a.post("/login", { username: "geoffrey", password: made.password });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, "partner");
  assert.equal(r.body.user.must_change_password, true);
  assert.equal((await a.get("/staff")).status, 403);
  await a.post("/password", { old_password: made.password, new_password1: PW, new_password2: PW });
  const base = { first_name: "Alice", username: "alice", role: "intern", is_active: true, new_password: "temporary-pass-22" };
  assert.match((await a.post("/staff", base)).body.errors.email, /company email/);
  assert.match((await a.post("/staff", { ...base, email: "alice@gmail.com" })).body.errors.email, /ending in @example.com/);
  assert.equal((await a.post("/staff", { ...base, email: "Alice@Example.com" })).status, 201);
  assert.match((await a.post("/staff", { ...base, username: "alice2", email: "alice@example.com" })).body.errors.email, /already uses/);
  const b = anon();
  const s = await b.post("/login", { username: "alice", password: "temporary-pass-22" });
  assert.deepEqual([s.body.user.role, s.body.user.must_change_password], ["intern", true]);
  // The username is temporary too: she picks her own along with her password.
  const pw = { old_password: "temporary-pass-22", new_password1: PW, new_password2: PW };
  assert.match((await b.post("/password", { ...pw, username: "geoffrey" })).body.errors.username, /taken/);
  assert.match((await b.post("/password", { ...pw, username: "alice k" })).body.errors.username, /letters/);
  assert.equal((await b.post("/password", { ...pw, username: "Alice.K" })).status, 200);
  assert.equal((await b.get("/clients")).status, 200);
  assert.equal((await anon().post("/login", { username: "alice", password: PW })).status, 400);
  assert.equal((await anon().post("/login", { username: "alice.k", password: PW })).status, 200);
  // Once chosen, the username can no longer be changed from the password page.
  const c2 = await anon();
  await c2.post("/login", { username: "alice.k", password: PW });
  await c2.post("/password", { old_password: PW, new_password1: "yet-another-phrase-5", new_password2: "yet-another-phrase-5", username: "other.name" });
  assert.equal((await one("SELECT username FROM users WHERE email = 'alice@example.com'")).username, "alice.k");
});

test("forgot password: link by email, code by text, or a partner calls", async () => {
  const { setSenders } = await import("../notify.js");
  const mails = [], texts = [];
  await q("UPDATE users SET phone = '0999 123 456' WHERE username = 'law'");
  const a = anon();
  const ask = who => a.post("/public/forgot", { who });
  // Nothing can be sent: same answer, and the partner's dashboard shows the request.
  setSenders();
  const none = await ask("law");
  assert.deepEqual([none.status, none.body.email, none.body.sms], [200, false, false]);
  assert.deepEqual((await ask("nobody-here")).body, none.body);
  const p = await as("partner");
  assert.deepEqual((await p.get("/dashboard")).body.reset_requests.map(r => r.name), ["law"]);
  // Email link
  setSenders({ email: { sendMail: async m => mails.push(m) }, text: { send: async (to, msg) => texts.push({ to, msg }) } });
  await ask("LAW@example.com");
  assert.equal(mails.length, 1);
  const token = /token=([\w-]+)/.exec(mails[0].text)[1];
  assert.equal((await a.get(`/public/reset/${token}`)).body.username, "law");
  assert.match((await a.post("/public/reset", { token, new_password1: "short", new_password2: "short" })).body.errors.new_password2, /too short/);
  assert.equal((await a.post("/public/reset", { token, new_password1: "fresh-new-phrase-1", new_password2: "fresh-new-phrase-1" })).status, 200);
  assert.equal((await a.post("/public/reset", { token, new_password1: "fresh-new-phrase-2", new_password2: "fresh-new-phrase-2" })).status, 400);
  assert.equal((await anon().post("/login", { username: "law", password: "fresh-new-phrase-1" })).status, 200);
  assert.deepEqual((await p.get("/dashboard")).body.reset_requests, []);
  // Text message code, found by phone number in any format
  await ask("+265 999 123 456");
  assert.equal(texts.at(-1).to, "+265999123456");
  const code = /(\d{6})/.exec(texts.at(-1).msg)[1];
  const wrong = code === "000000" ? "111111" : "000000";
  assert.match((await a.post("/public/reset", { who: "0999123456", code: wrong, new_password1: PW, new_password2: PW })).body.errors.code, /not right/);
  assert.equal((await a.post("/public/reset", { who: "0999123456", code, new_password1: PW, new_password2: PW })).status, 200);
  assert.equal((await anon().post("/login", { username: "law", password: PW })).status, 200);
  // Five wrong codes lock that code
  await ask("law");
  const c2 = /(\d{6})/.exec(texts.at(-1).msg)[1];
  for (let i = 0; i < 5; i++) await a.post("/public/reset", { who: "law", code: c2 === "000000" ? "111111" : "000000", new_password1: PW, new_password2: PW });
  assert.equal((await a.post("/public/reset", { who: "law", code: c2, new_password1: PW, new_password2: PW })).status, 400);
  // At most three requests an hour for the same name
  const before = mails.length;
  for (let i = 0; i < 3; i++) await ask("law");
  assert.ok(mails.length - before <= 1);
  setSenders();
});

// ---- Documents written in the system

const binary = r => r.buffer(true).parse((res, cb) => { const parts = []; res.on("data", x => parts.push(x)); res.on("end", () => cb(null, Buffer.concat(parts))); });

test("letters keep only safe formatting, and go to Word with the letterhead and back", async () => {
  const s = await as("lawyer");
  const body = `<p style="text-align:center;color:red">Dear <b>Sir</b></p><script>alert(1)</script><img src=x onerror="alert(2)"><ol><li>First</li><li>Second</li></ol>`;
  const made = await s.post("/documents", { kind: "letter", title: "Demand letter", matter_id: m.id, body });
  assert.equal(made.status, 201);
  const d = (await s.get(`/documents/${made.body.id}`)).body;
  assert.equal(d.kind, "letter");
  assert.ok(d.body.includes('<p style="text-align:center">Dear <b>Sir</b></p>'), d.body);
  assert.ok(!/script|onerror|img|color/.test(d.body), d.body);

  const word = await binary(s.get(`/documents/${d.id}/export/docx`));
  assert.equal(word.status, 200);
  assert.match(word.headers["content-type"], /wordprocessingml/);
  assert.match(word.headers["content-disposition"], /Demand letter\.docx/);
  assert.equal(word.body.subarray(0, 2).toString(), "PK");
  assert.ok(word.body.includes("word/header1.xml") && word.body.includes("word/media/"), "letterhead with pictures");

  const back = await s.upload("/documents/upload", { title: "Back again", convert: "1" }, { data: word.body, name: "Demand letter.docx" });
  assert.equal(back.status, 201);
  const again = (await s.get(`/documents/${back.body.id}`)).body;
  assert.equal(again.kind, "letter");
  assert.match(again.body, /Dear <strong>Sir<\/strong>/);
  assert.match(again.body, /<li>First<\/li>/);
  assert.equal(again.has_file, true, "the original file is kept");
  assert.equal(again.matter_id, null);
});

test("spreadsheets work out formulas and go to Excel and CSV and back", async () => {
  const ExcelJS = (await import("exceljs")).default;
  const s = await as("accounts");
  const cells = [["Item", "Fee"], ["Drafting", "1,000"], ["Filing", "250"], ["Total", "=SUM(B2:B3)"], ["VAT", "=B4*16.5%"]];
  const made = await s.post("/documents", { kind: "sheet", title: "Fees: 2026", sheet: { header: true, cells } });
  assert.equal(made.status, 201);
  const id = made.body.id;

  const xl = await binary(s.get(`/documents/${id}/export/xlsx`));
  assert.equal(xl.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xl.body);
  const ws = wb.worksheets[0];
  assert.equal(ws.name, "Fees  2026");
  assert.equal(ws.getImages().length, 2, "both logos");
  assert.equal(ws.getCell("C1").value, "CLARKES ATTORNEYS");
  assert.deepEqual(ws.getCell("B10").value, { formula: "SUM(B8:B9)", result: 1250 });
  assert.equal(ws.getCell("B11").value.result, 206.25);
  assert.equal(ws.getCell("B8").value, 1000);

  const back = await s.upload("/documents/upload", { convert: "on" }, { data: xl.body, name: "fees.xlsx" });
  assert.equal(back.status, 201);
  const again = (await s.get(`/documents/${back.body.id}`)).body;
  assert.equal(again.title, "fees");
  assert.deepEqual(again.sheet.cells.map(r => r.slice(0, 2)), [["Item", "Fee"], ["Drafting", "1000"], ["Filing", "250"], ["Total", "=SUM(B2:B3)"], ["VAT", "=B4*16.5%"]]);

  const csv = await s.get(`/documents/${id}/export/csv`);
  assert.match(csv.text, /Total,1250\r\nVAT,206.25/);
  const fromCsv = await s.upload("/documents/upload", { convert: "1" }, { data: Buffer.from('a;b\n"x;y";2\n'), name: "list.csv" });
  assert.deepEqual((await s.get(`/documents/${fromCsv.body.id}`)).body.sheet.cells, [["a", "b"], ["x;y", "2"]]);

  // Two people saving at once: the second is told, and nothing is lost silently.
  const first = await s.put(`/documents/${id}`, { revision: 1, sheet: { cells: [["changed"]] } });
  assert.equal(first.status, 200);
  const second = await s.put(`/documents/${id}`, { revision: 1, sheet: { cells: [["mine"]] } });
  assert.equal(second.status, 409);
  assert.deepEqual((await s.get(`/documents/${id}`)).body.sheet.cells, [["changed"]]);
});

test("documents follow the case's access; firm documents are open to all staff", async () => {
  const o = await as("other"), law = await as("lawyer"), acc = await as("accounts"), pat = await as("partner");
  const secret = (await o.post("/documents", { kind: "letter", title: "Secret letter", matter_id: m2.id, body: "<p>x</p>" })).body.id;
  const firm = (await o.post("/documents", { kind: "letter", title: "Office notice", body: "<p>All staff</p>" })).body.id;
  for (const url of [`/documents/${secret}`, `/documents/${secret}/export/docx`]) assert.equal((await law.get(url)).status, 404, url);
  assert.equal((await law.put(`/documents/${secret}`, { revision: 1, body: "<p>y</p>" })).status, 404);
  assert.equal((await law.post("/documents", { kind: "letter", title: "Sneak", matter_id: m2.id })).status, 400);
  assert.equal((await acc.post("/documents", { kind: "letter", title: "Fee note", matter_id: m.id })).status, 400);
  assert.equal((await acc.get(`/documents/${secret}`)).status, 404);
  assert.equal((await acc.get(`/documents/${firm}`)).status, 200);
  const titles = who => who.get("/documents").then(r => r.body.rows.map(d => d.title));
  assert.deepEqual(await titles(law), ["Office notice"]);
  assert.deepEqual((await titles(pat)).sort(), ["Office notice", "Secret letter"]);
  assert.equal((await law.get(`/matters/${m2.id}`)).status, 404);
  assert.deepEqual((await pat.get(`/matters/${m2.id}`)).body.documents.map(d => d.title), ["Secret letter"]);

  assert.equal((await law.put(`/documents/${firm}`, { revision: 1, body: "<p>Edited by law</p>" })).status, 200);
  assert.equal((await h(law, "delete", `/documents/${firm}`)).status, 403);
  assert.equal((await h(pat, "delete", `/documents/${firm}`)).status, 200);
  assert.equal((await o.get(`/documents/${firm}`)).status, 404);
  assert.match((await one("SELECT action FROM audit_log ORDER BY id DESC LIMIT 1")).action, /Deleted 'Office notice' \(firm document\)/);
});

test("an uploaded PDF opens in the browser, and a Word upload can be made editable later", async () => {
  const s = await as("secretary");
  const pdf = await s.upload("/documents/upload", { title: "Judgment", matter_id: m.id }, { data: Buffer.from("%PDF-1.4 test"), name: "judgment.pdf" });
  assert.equal(pdf.status, 201);
  const d = (await s.get(`/documents/${pdf.body.id}`)).body;
  assert.deepEqual([d.kind, d.opens_inline, d.can_convert, d.file_path], ["file", true, false, undefined]);
  const open = await binary(s.get(`/documents/${d.id}/file?inline=1`));
  assert.equal(open.headers["content-type"], "application/pdf");
  assert.match(open.headers["content-disposition"], /^inline/);
  assert.equal(open.body.toString(), "%PDF-1.4 test");

  const made = (await s.post("/documents", { kind: "letter", title: "Draft", body: "<p>Hello <i>there</i></p>" })).body.id;
  const word = (await binary(s.get(`/documents/${made}/export/docx`))).body;
  const kept = (await s.upload("/documents/upload", { title: "As sent" }, { data: word, name: "sent.docx" })).body.id;
  const k = (await s.get(`/documents/${kept}`)).body;
  assert.deepEqual([k.kind, k.can_convert], ["file", true]);
  const copy = await s.post(`/documents/${kept}/convert`, {});
  assert.equal(copy.status, 201);
  const c2doc = (await s.get(`/documents/${copy.body.id}`)).body;
  assert.equal(c2doc.title, "As sent (editable)");
  assert.match(c2doc.body, /Hello <em>there<\/em>/);
  assert.equal((await s.upload("/documents/upload", { convert: "1" }, { data: Buffer.from("not a zip"), name: "broken.docx" })).status, 400);
});

test("sign-in works behind a web server on the same machine, and forged sites are still refused", async () => {
  const saved = config.ALLOWED_HOSTS;
  config.ALLOWED_HOSTS = ["127.0.0.1", "system.example.com"];
  try {
    // What Apache sends on: its own address in Host, the real one in X-Forwarded-Host.
    const via = (origin) => request(app).post("/api/login").set("Host", "127.0.0.1:3000").set("X-Forwarded-Host", "system.example.com")
      .set("Origin", origin).set("X-Office", "1").send({ username: U.partner.username, password: PW });
    assert.equal((await via("https://system.example.com")).status, 200);
    assert.equal((await via("https://evil.example.net")).status, 403);
    const direct = await request(app).post("/api/login").set("Host", "127.0.0.1").set("Origin", "http://127.0.0.1")
      .set("X-Office", "1").send({ username: U.partner.username, password: PW });
    assert.equal(direct.status, 200);
    const other = await request(app).get("/api/me").set("Host", "127.0.0.1").set("X-Forwarded-Host", "unknown.example.org");
    assert.equal(other.status, 400, "addresses not in ALLOWED_HOSTS are refused");
  } finally { config.ALLOWED_HOSTS = saved; }
});

test("large uploads can be sent in pieces", async () => {
  const s = await as("secretary"), other = await as("lawyer"), id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const send = async (buf, type) => {
    const count = Math.ceil(buf.length / 40_000);
    for (let n = 0; n < count; n++)
      assert.equal((await s.raw("post", `/parts/${id}/${n}`).set("Content-Type", "application/octet-stream").send(buf.subarray(n * 40_000, (n + 1) * 40_000))).status, 200);
    return { "X-Parts": id, "X-Parts-Count": String(count), "X-Parts-Type": type };
  };
  // A picture larger than the server accepts in one go
  const picture = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300_000, 7)]);
  const form = Buffer.concat([
    Buffer.from('--XX\r\nContent-Disposition: form-data; name="title"\r\n\r\nBig poster\r\n--XX\r\nContent-Disposition: form-data; name="description"\r\n\r\nA large poster.\r\n--XX\r\nContent-Disposition: form-data; name="category"\r\n\r\n'),
    Buffer.from(PICTURE_KINDS[0][0]),
    Buffer.from('\r\n--XX\r\nContent-Disposition: form-data; name="file"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'),
    picture, Buffer.from("\r\n--XX--\r\n")]);
  let headers = await send(form, "multipart/form-data; boundary=XX");
  // Nobody else can use them
  assert.equal((await other.raw("post", "/clients").set(headers)).status, 400);
  const posted = await s.raw("post", "/website").set(headers);
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const saved = await s.raw("get", `/public/gallery/${posted.body.id}`).buffer(true).parse((res, done) => {
    const got = []; res.on("data", c => got.push(c)); res.on("end", () => done(null, Buffer.concat(got)));
  });
  assert.ok(picture.equals(saved.body));
  // Ordinary saves too
  headers = await send(Buffer.from(JSON.stringify({ name: "Sent In Pieces", kind: "person", notes: "x".repeat(90_000) })), "application/json");
  assert.equal((await s.raw("post", "/clients").set(headers)).status, 201);
  // Pieces are used once
  assert.equal((await s.raw("post", "/clients").set(headers)).status, 400);
});

test("system email can use the server's own mail program, only when a company sender is set", async () => {
  const { mailOptions } = await import("../notify.js");
  const base = { EMAIL_HOST: "", SENDMAIL: "/usr/sbin/sendmail", COMPANY_EMAIL_DOMAIN: "clarkesattorneys.mw" };
  assert.equal(mailOptions({ ...base, DEFAULT_FROM_EMAIL: "office@localhost" }), null);
  assert.equal(mailOptions({ ...base, DEFAULT_FROM_EMAIL: "info@clarkesattorneys.mw" }).sendmail, true);
});

test("each person reads only their own inbox, with a password they type", async () => {
  const { setMailbox, WrongPassword } = await import("../mailbox.js");
  const asked = [];
  setMailbox((address, password) => {
    const check = async () => { asked.push(address); if (password !== `mail-${address}`) throw new WrongPassword(); };
    return {
      check,
      list: async () => { await check(); return { total: 1, rows: [{ uid: 7, from: "a@b.mw", subject: "For " + address, read: false }] }; },
      read: async uid => { await check(); return uid === 7 ? { from: "A <a@b.mw>", replyTo: "a@b.mw", to: address, cc: "", subject: "Lease", text: "Hello\nthere", files: [{ name: "x.html", content: Buffer.from("<b>x</b>") }] } : null; },
    };
  });
  try {
    const law = await as("lawyer"), boss = await as("partner");
    assert.equal((await law.get("/inbox")).body.connected, false);
    assert.equal((await law.get("/inbox/7")).status, 409);
    assert.ok((await law.post("/inbox/connect", { password: "guess" })).body.errors.password);
    assert.equal((await law.post("/inbox/connect", { password: `mail-${U.lawyer.email}` })).status, 200);
    assert.equal((await law.get("/inbox")).body.rows[0].subject, "For " + U.lawyer.email);
    // Nobody else gets it from that sign-in, and it is stored encrypted
    assert.equal((await boss.get("/inbox")).body.connected, false);
    assert.ok(!JSON.stringify((await q("SELECT sess FROM session")).rows).includes(`mail-${U.lawyer.email}`));
    const file = await law.get("/inbox/7/files/0");
    assert.match(file.headers["content-disposition"], /^attachment/);
    assert.equal(file.headers["content-type"], "application/octet-stream");
    const draft = (await law.get("/email/draft?reply=7")).body;
    assert.deepEqual([draft.to, draft.subject], ["a@b.mw", "Re: Lease"]);
    assert.ok(draft.quoted.includes("> Hello\n> there"));
    // Changing the address on the account does not open another mailbox
    await q("UPDATE users SET email = 'boss@example.com' WHERE id = $1", [U.lawyer.id]);
    assert.equal((await law.get("/inbox")).body.connected, false);
    for (let i = 0; i < 5; i++) await law.post("/inbox/connect", { password: "guess" });
    const before = asked.length;
    assert.match((await law.post("/inbox/connect", { password: "mail-boss@example.com" })).body.errors.password, /Too many/);
    assert.equal(asked.length, before);
  } finally { setMailbox(null); }
});

test("partners and IT create company email addresses, and nobody else", async () => {
  const { setCpanel } = await import("../cpanel.js");
  const { config } = await import("../config.js");
  const D = config.COMPANY_EMAIL_DOMAIN;
  const boxes = [`info@${D}`, "x@other.mw"], made = [];
  setCpanel(async (fn, args) => {
    if (fn === "list_pops") return { status: 1, data: boxes.map(email => ({ email })) };
    if (fn === "delete_pop") { boxes.splice(boxes.indexOf(`${args.email}@${args.domain}`), 1); return { status: 1, data: "" }; }
    made.push(args); boxes.push(`${args.email}@${args.domain}`); return { status: 1, data: "" };
  });
  try {
    const partner = await as("partner");
    for (const role of ["lawyer", "secretary", "accounts"]) assert.equal((await (await as(role)).get("/mailboxes")).status, 403, role);
    assert.deepEqual((await partner.get("/mailboxes")).body.rows, [`info@${D}`]);
    const good = { name: "Mary.Banda", password: "river-stone-lantern-7", again: "river-stone-lantern-7" };
    for (const bad of [{ ...good, name: "../x" }, { ...good, name: "a@gmail.com" }, { ...good, password: "short", again: "short" }, { ...good, again: "other" }, { ...good, name: "info" }])
      assert.equal((await partner.post("/mailboxes", bad)).status, 400);
    assert.equal(made.length, 0);
    assert.equal((await partner.post("/mailboxes", good)).body.address, `mary.banda@${D}`);
    assert.equal(made[0].email, "mary.banda");
    const seen = JSON.stringify((await q("SELECT * FROM audit_log")).rows);
    assert.ok(seen.includes("mary.banda@") && !seen.includes(good.password));

    const address = `mary.banda@${D}`, del = (who, a, typed = a) => who.post("/mailboxes/delete", { address: a, typed });
    for (const role of ["lawyer", "secretary"]) assert.equal((await del(await as(role), address)).status, 403, role);
    assert.equal((await del(partner, `info@${D}`)).status, 409, "the firm's address stays");
    assert.equal((await del(partner, "x@other.mw")).status, 404);
    assert.equal((await del(partner, address, "mary")).status, 400, "the whole address must be typed");
    await q("UPDATE users SET email = $1 WHERE id = $2", [address, U.other.id]);
    assert.equal((await del(partner, address)).status, 409, "a working staff account keeps its address");
    await q("UPDATE users SET email = '' WHERE id = $1", [U.other.id]);
    assert.equal((await del(partner, address)).status, 200);
    assert.deepEqual((await partner.get("/mailboxes")).body.rows, [`info@${D}`]);
  } finally { setCpanel(null); }
});

test("the greeting changes each day, and words are added only by those in charge", async () => {
  const { greeting } = await import("../../shared/languages.js");
  const day = d => greeting({}, new Date(`2027-01-${d}T08:00:00+02:00`)); // 4 January 2027 is a Monday
  assert.deepEqual(["04", "05", "06", "07", "08", "09", "10"].map(d => day(d).code), ["en", "ny", "lom", "yao", "tum", "seh", "en"]);
  assert.equal(day("05").words, "Mwadzuka bwanji");
  assert.equal(day("07").words, "Adzimwiche uli");
  assert.equal(greeting({}, new Date("2027-01-07T15:00:00+02:00")).words, "Aswelele uli");
  assert.equal(greeting({ lom: {} }, new Date("2027-01-06T22:00:00+02:00")).words, "Moseliwa");
  const at = t => greeting({}, new Date(`2027-01-04T${t}:00+02:00`)).words;
  assert.deepEqual(["04:59", "05:00", "12:00", "14:00", "17:00", "21:00"].map(at), ["Good night", "Good morning", "Good day", "Good afternoon", "Good evening", "Good night"]);
  assert.deepEqual([day("05").welcome, day("06").welcome, day("07").welcome], ["Takulandirani", "Welcome", "Kalibu"]);
  const boss = await as("secretary"), law = await as("lawyer");
  for (const url of ["/firm", "/website"]) assert.equal((await (await as("partner")).get(url)).status, 403, url);
  assert.equal((await (await as("partner")).put("/languages/yao", { morning: "x" })).status, 403);
  assert.equal((await law.put("/languages/yao", { morning: "x" })).status, 403);
  assert.equal((await boss.put("/languages/zz", {})).status, 404);
  assert.equal((await boss.put("/languages/yao", { morning: "Typed words", other: "ignored" })).status, 200);
  const words = (await law.get("/me")).body.firm.words;
  assert.deepEqual(words.yao, { morning: "Typed words" });
  assert.equal(greeting(words, new Date("2027-01-07T08:00:00+02:00")).words, "Typed words");
  assert.equal((await law.get("/me")).body.user.prefs.language, "en");
  await q("UPDATE firm_settings SET words = '{}'");
});

test("leave and loan requests are answered by a partner or administrator, never your own", async () => {
  const law = await as("lawyer"), other = await as("other"), pat = await as("partner"), adm = await as("secretary");
  assert.ok((await law.post("/requests", { kind: "sick" })).body.errors.start_date);
  assert.ok((await law.post("/requests", { kind: "annual", start_date: "2030-02-02", end_date: "2030-02-01" })).body.errors.end_date);
  const bad = (await law.post("/requests", { kind: "loan" })).body.errors;
  assert.ok(bad.amount && bad.months && bad.reason);
  const { id } = (await law.post("/requests", { kind: "sick", start_date: "2030-02-01", end_date: "2030-02-03", reason: "Malaria", status: "approved" })).body;
  const loan = (await law.post("/requests", { kind: "loan", amount: "250000", months: 5, reason: "School fees" })).body.id;
  assert.equal((await other.get("/requests")).body.mine.length, 0);
  assert.equal((await other.get("/requests")).body.waiting, undefined);
  assert.equal((await other.post(`/requests/${id}/decide`, { status: "approved" })).status, 403);
  assert.equal((await other.post(`/requests/${id}/cancel`)).status, 404);
  assert.equal((await adm.get("/requests")).body.waiting.length, 2);
  assert.equal((await adm.get("/dashboard")).body.staff_waiting, 2);
  const notes = await all("SELECT title, body FROM notices WHERE key = $1", [`request:${id}`]);
  assert.equal(notes.length, 2);
  for (const n of notes) assert.ok(!/sick|Malaria/i.test(n.title + n.body), "the reason stays inside the system");
  assert.equal((await adm.post(`/requests/${id}/decide`, { status: "cancelled" })).status, 400);
  assert.equal((await adm.post(`/requests/${id}/decide`, { status: "approved", answer: "Get well" })).status, 200);
  assert.equal((await pat.post(`/requests/${id}/decide`, { status: "declined" })).status, 409);
  assert.equal((await law.post(`/requests/${id}/cancel`)).status, 404);
  assert.equal((await law.post(`/requests/${loan}/cancel`)).status, 200);
  const mine = (await law.get("/requests")).body.mine;
  assert.deepEqual(mine.map(x => x.status), ["cancelled", "approved"]);
  assert.equal((await pat.get("/requests")).body.away.length, 1);
  const own = (await adm.post("/requests", { kind: "other", reason: "A new chair" })).body.id;
  assert.equal((await adm.post(`/requests/${own}/decide`, { status: "approved" })).status, 403);
  assert.equal((await pat.post(`/requests/${own}/decide`, { status: "approved" })).status, 200);
});

test("reports are for the whole office; only partners and administrators answer them", async () => {
  const law = await as("lawyer"), other = await as("other"), pat = await as("partner");
  const send = { period: "week", date: "2026-01-08", done: "Filed two applications" };
  const { id } = (await law.post("/reports", send)).body;
  assert.equal((await law.post("/reports", { ...send, date: "2026-01-09", done: "Filed three" })).body.id, id, "the same week is replaced");
  assert.equal((await law.post("/reports", { ...send, period: "month" })).status, 201);
  assert.ok((await law.post("/reports", { ...send, date: "2999-01-01" })).body.errors.date);
  assert.ok((await law.post("/reports", { period: "week", date: "2026-01-08" })).body.errors.done);
  const mine = (await law.get("/reports")).body.mine;
  assert.deepEqual(mine.map(x => [x.period, x.start_date]), [["week", "2026-01-05"], ["month", "2026-01-01"]]);
  assert.equal((await other.get("/reports")).body.team.length, 2);
  assert.equal((await other.get("/dashboard")).body.reports.length, 2);
  assert.equal((await other.post(`/reports/${id}/reply`, {})).status, 403);
  assert.equal((await pat.get("/reports")).body.team.length, 2);
  const told = (await all("SELECT user_id FROM notices WHERE key = $1", [`report:${id}`])).map(n => n.user_id);
  const colleagues = (await all("SELECT id FROM users WHERE is_active AND id <> $1", [U.lawyer.id])).map(p => p.id);
  assert.deepEqual(told.sort(), colleagues.sort(), "every colleague is told, not the writer");
  assert.equal((await pat.post(`/reports/${id}/reply`, { reply: "Good" })).status, 200);
  assert.equal((await (await as("secretary")).post(`/reports/${id}/reply`, { reply: "Again" })).status, 409, "one answer only");
  assert.equal((await law.post("/reports", send)).status, 409);
  const seen = async c => (await c.get("/reports")).body.team.find(x => x.id === id).reply;
  assert.deepEqual([await seen(other), await seen(pat)], ["", "Good"], "a reply is not for the whole office");
  assert.equal((await law.get("/reports")).body.mine.find(x => x.id === id).reply, "Good");
  await q("UPDATE staff_reports SET shared = false");
  assert.equal((await other.get("/reports")).body.team.length, 0, "reports sent before sharing stay private");
  assert.equal((await pat.get("/reports")).body.team.length, 2);
});

test("a report is emailed to colleagues without its text", async () => {
  const { setSenders } = await import("../notify.js");
  const mails = [];
  setSenders({ email: { sendMail: async m => mails.push(m) } });
  try {
    await q("UPDATE users SET personal_email = 'home@example.net' WHERE id = $1", [U.other.id]);
    assert.equal((await (await as("lawyer")).post("/reports", { period: "case", date: "2026-05-14", done: "Banda appeal heard" })).status, 201);
    const people = (await one("SELECT COUNT(*) AS n FROM users WHERE is_active AND id <> $1", [U.lawyer.id])).n;
    for (let i = 0; i < 100 && mails.length <= Number(people); i++) await new Promise(done => setTimeout(done, 20));
    assert.equal(mails.length, Number(people) + 1, "each colleague, and the personal address too");
    assert.ok(mails.some(m => m.to === "home@example.net"));
    for (const m of mails) assert.ok(!/Banda/.test(m.subject + m.text));
  } finally { setSenders(); }
});

test("other kinds of report", async () => {
  const law = await as("lawyer");
  const send = (period, date, done = "Work") => law.post("/reports", { period, date, done });
  for (const p of ["day", "quarter", "year", "case", "court", "meeting", "incident", "other"]) assert.equal((await send(p, "2026-05-14")).status, 201, p);
  await send("quarter", "2026-06-30", "More"); // the same quarter is replaced
  await send("incident", "2026-05-14", "A second one"); // two incidents in a day are both kept
  const mine = (await law.get("/reports")).body.mine;
  assert.equal(mine.length, 9);
  assert.deepEqual(mine.filter(x => ["quarter", "year"].includes(x.period)).map(x => [x.period, x.start_date]).sort(), [["quarter", "2026-04-01"], ["year", "2026-01-01"]]);
  assert.ok((await send("nonsense", "2026-05-14")).body.errors.period);
});

test("an old Accounts sign-in is suspended, not made an administrator with access", async () => {
  await q("ALTER TABLE users DROP CONSTRAINT users_role_check");
  await q("UPDATE users SET role = 'accounts' WHERE username = 'acc'");
  await migrate({ url: testUrl, quiet: true });
  assert.deepEqual(await one("SELECT role, is_active FROM users WHERE username = 'acc'"), { role: "admin", is_active: false });
  assert.equal((await one("SELECT COUNT(*) AS n FROM users WHERE is_active")).n, 4);
});

test("colour and gender are each person's own, and name the parental leave", async () => {
  const law = await as("lawyer"), pat = await as("partner");
  assert.equal((await law.put("/my-settings", { accent: "pink" })).status, 400);
  assert.equal((await law.put("/my-settings", { gender: "male", accent: "green" })).status, 200);
  await law.post("/requests", { kind: "maternity", start_date: "2030-01-01", end_date: "2030-01-05" });
  assert.equal((await pat.get("/requests")).body.waiting[0].kind_label, "Paternity leave");
});

test("only partners, administrators and IT delete clients and cases, and money records stay", async () => {
  const law = await as("lawyer"), pat = await as("partner"), adm = await as("secretary");
  const client = (await adm.post("/clients", { name: "Delete Me Ltd", kind: "org" })).body.id;
  const matter = await one("INSERT INTO matters (number, title, client_id, lead_id) VALUES ('CA/DEL/1', 'Short case', $1, $2) RETURNING id, number", [client, U.lawyer.id]);
  await q("INSERT INTO notes (matter_id, text, author_id) VALUES ($1, 'n', $2)", [matter.id, U.lawyer.id]);
  await q("INSERT INTO events (matter_id, title, start, assigned_to) VALUES ($1, 'e', now(), $2)", [matter.id, U.lawyer.id]);
  const inv = (await one("INSERT INTO invoices (number, matter_id, due, status, created_by) VALUES ('DEL-1', $1, now(), 'issued', $2) RETURNING id", [matter.id, U.partner.id])).id;
  const del = (who, url, typed) => who.post(`${url}/delete`, { typed });
  assert.equal((await del(law, `/matters/${matter.id}`, matter.number)).status, 403);
  assert.equal((await del(law, `/clients/${client}`, "Delete Me Ltd")).status, 403);
  assert.equal((await del(pat, `/clients/${client}`, "Delete Me Ltd")).status, 409, "cases go first");
  assert.equal((await del(pat, `/matters/${matter.id}`, "wrong")).status, 400);
  assert.equal((await del(pat, `/matters/${matter.id}`, matter.number)).status, 409, "a sent invoice is kept");
  await q("UPDATE invoices SET status = 'draft' WHERE id = $1", [inv]);
  assert.equal((await del(adm, `/matters/${matter.id}`, matter.number)).status, 200);
  assert.equal(await one("SELECT 1 FROM notes WHERE matter_id = $1", [matter.id]) ?? null, null);
  assert.equal((await del(adm, `/clients/${client}`, "delete me ltd")).status, 200);
  assert.equal((await pat.get(`/clients/${client}`)).status, 404);
});

test("each person adds only their own photo, and only staff see it", async () => {
  const law = await as("lawyer"), other = await as("other");
  assert.equal((await law.put("/my-settings/photo", { image: "data:image/jpeg;base64," + Buffer.from("<script>").toString("base64") })).status, 400);
  const image = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64");
  assert.equal((await law.put("/my-settings/photo", { image, id: U.other.id })).status, 200);
  const got = await other.get(`/photos/${U.lawyer.id}`);
  assert.equal(got.status, 200);
  assert.equal(got.headers["content-type"], "image/jpeg");
  assert.equal((await other.get(`/photos/${U.other.id}`)).status, 404);
  assert.equal((await anon().get(`/photos/${U.lawyer.id}`)).status, 401);
  assert.equal((await law.raw("delete", "/my-settings/photo")).status, 200);
  assert.equal((await other.get(`/photos/${U.lawyer.id}`)).status, 404);
});
