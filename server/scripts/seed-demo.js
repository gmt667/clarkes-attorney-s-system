// Adds invented sample clients, cases, dates and invoices for trying the system out.
// Refuses to run once real clients exist. Run `npm run seed:staff` first. Usage: npm run seed:demo
import { pathToFileURL } from "node:url";
import { requireConfig } from "../config.js";

export async function seedDemo() {
  const { one, q, tx, nextNumber } = await import("../db.js");
  const { localDate, addDays, fromLocal } = await import("../../shared/time.js");
  await tx(async () => {
    if (await one("SELECT 1 FROM clients LIMIT 1")) throw new Error("There are already clients in the system. Sample data was not added.");
    // Sample staff who cannot sign in (their password is not a real hash). Delete them with the sample data.
    const staff = (username, first, last, role) => one(`INSERT INTO users (username, first_name, last_name, role, password, email)
      VALUES ($1, $2, $3, $4, '!unusable', '') ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username RETURNING id`,
      [username, first, last, role]).then(r => r.id);
    const a = await staff("sample.lawyer1", "Sample", "Lawyer One", "lawyer");
    const b = await staff("sample.lawyer2", "Sample", "Lawyer Two", "lawyer");
    await staff("sample.reception", "Sample", "Reception", "secretary");
    const acc = await staff("sample.accounts", "Sample", "Accounts", "accounts");
    const today = localDate(), year = today.slice(0, 4);
    const at = (d, h) => fromLocal(`${addDays(today, d)}T${String(h).padStart(2, "0")}:00`);
    const client = (name, kind, extra = {}) => one(`INSERT INTO clients (name, kind, contact_person, phone, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [name, kind, extra.contact || "", extra.phone || "", a]).then(r => r.id);
    const c1 = await client("Example Traders Ltd", "org", { contact: "A. Example", phone: "+265 000 000 001" });
    const c2 = await client("Test Client Banda", "person", { phone: "+265 000 000 002" });
    const c3 = await client("Demo Farmers Cooperative", "org", { phone: "+265 000 000 003" });
    const matter = async (title, c, area, lead, extra = {}) => (await one(`INSERT INTO matters (number, title, client_id, area, lead_id, status, opposing_party, court, description)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`, [await nextNumber("CA", year), title, c, area, lead, extra.status || "open",
      extra.opposing || "", extra.court || "", extra.description || ""])).id;
    const m1 = await matter("Example Traders v Sample Supplies", c1, "litigation", a, { opposing: "Sample Supplies Ltd", court: "High Court, Lilongwe", description: "Claim for goods paid for and not delivered." });
    const m2 = await matter("Transfer of house, Area 00", c2, "property", b);
    const m3 = await matter("Registration of cooperative", c3, "corporate", b, { status: "hold" });
    const m4 = await matter("Trademark application", c1, "ip", a);
    const ev = (m, kind, title, d, h, who, place = "") => q("INSERT INTO events (matter_id, kind, title, start, assigned_to, place) VALUES ($1, $2, $3, $4, $5, $6)", [m, kind, title, at(d, h), who, place]);
    await ev(m1, "court", "Hearing of application", 2, 9, a, "High Court, Lilongwe");
    await ev(m1, "deadline", "File witness statements", -1, 16, a);
    await ev(m2, "task", "Search at Lands Registry", 4, 10, b);
    await ev(m4, "deadline", "Reply to registrar", 9, 16, a);
    await ev(m3, "meeting", "Meet the committee", 6, 14, b);
    await q("INSERT INTO notes (matter_id, author_id, text) VALUES ($1, $2, $3)", [m1, a, "Client confirmed the delivery notes were never signed."]);
    await q(`INSERT INTO appointments (name, phone, area, message, preferred, status, from_website) VALUES ('Sample Visitor', '+265 000 000 004', 'property', 'I need help with a lease.', $1, 'requested', true)`, [addDays(today, 3)]);
    await q(`WITH n AS (INSERT INTO appointments (name, phone, client_id, start, area) VALUES ('Test Client Banda', '+265 000 000 002', $1, $3, 'property') RETURNING id)
      INSERT INTO appointment_lawyers (appointment_id, user_id) SELECT id, $2 FROM n`, [c2, b, at(1, 11)]);
    const inv = async (m, d, due, status, lines) => {
      const i = (await one("INSERT INTO invoices (number, matter_id, date, due, status, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        [await nextNumber("INV", year), m, addDays(today, d), addDays(today, due), status, acc])).id;
      for (const [t, qty, rate] of lines) await q("INSERT INTO invoice_lines (invoice_id, description, quantity, rate) VALUES ($1, $2, $3, $4)", [i, t, qty, rate]);
      return i;
    };
    const i1 = await inv(m1, -45, -15, "issued", [["Drafting and filing of claim", 1, 850000], ["Court attendance", 2, 150000]]);
    await q("INSERT INTO payments (invoice_id, amount, received_by, method, reference) VALUES ($1, 500000, $2, 'bank', 'SAMPLE-1')", [i1, acc]);
    await inv(m2, -5, 25, "issued", [["Conveyancing fees", 1, 600000]]);
    await inv(m4, 0, 30, "draft", [["Trademark search and application", 1, 400000]]);
  });
  console.log("Sample data added.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig();
  const { pool } = await import("../db.js");
  seedDemo().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
