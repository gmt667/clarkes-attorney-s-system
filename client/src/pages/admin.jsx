// The administrator and partners only: staff accounts, firm settings and the activity log.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { del, post, put } from "../api.js";
import { Fields, Head, Loaded, Pages, Share, fmt, opts, useForm, useGo, useLoad, useSession, useUser } from "../ui.jsx";
import { ROLES } from "../../../shared/choices.js";

export function StaffList() {
  const user = useUser();
  const state = useLoad("/staff");
  return (
    <>
      <Head title="Staff"><Link className="btn" to="/staff/new">New staff account</Link></Head>
      <Loaded state={state}>{d => (
        <div className="card"><div className="scroll"><table>
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Email</th><th>Last sign-in</th><th>Two-factor</th><th>Can sign in</th></tr></thead>
          <tbody>{d.staff.map(s => <tr key={s.id}><td><Link to={`/staff/${s.id}`}>{s.name}</Link></td><td>{s.username}</td><td>{s.role_label}</td>
            <td>{s.email || "None, so no reminders"}</td><td>{s.last_login ? fmt(s.last_login, "j M Y, H:i") : "Never"}{s.must_change_password && <span className="dim"> (must choose a password)</span>}</td>
            <td>{s.two_factor ? "On" : "Off"}</td><td>{s.is_active ? "Yes" : <b>Suspended</b>}</td></tr>)}</tbody>
        </table></div></div>
      )}</Loaded>
      <section className="card"><h2>What each role can do</h2><dl className="long">
        <div><dt>Partner</dt><dd>A lawyer who sees and does everything, including staff accounts, settings and the activity log.</dd></div>
        <div><dt>Administrator</dt><dd>Sees and does everything a partner does, but is not a lawyer: not in the lawyers' list, so cannot be chosen to lead a case or take an appointment.</dd></div>
        <div><dt>Lawyer</dt><dd>Only the cases they lead or are on the team for, and their own appointments. Can see the invoices for those cases.</dd></div>
        <div><dt>Legal Consultant</dt><dd>The same as a lawyer: only the cases they lead or are on the team for, their own appointments, and the invoices for those cases.</dd></div>
        <div><dt>Accounts</dt><dd>Clients, basic case details, invoices and payments. No notes, documents or dates.</dd></div>
        <div><dt>Intern</dt><dd>Only the cases a lawyer adds them to, on the case's Edit page. Reads those cases, adds notes and documents, and records the outcome of dates assigned to them. Cannot open or edit cases, or see invoices or appointments.</dd></div>
        <div><dt>Process server</dt><dd>Only the tasks given to them, with the case name, place and time. Records who received the papers. No case files, clients or documents.</dd></div>
        {user.can.runsSystem && <div><dt>IT support (you)</dt><dd>Runs the system: staff accounts, firm settings, website pictures, backups, restart and the error log. No access to cases, clients, dates, appointments, invoices or documents. Set up on the server, not from these pages, and the firm cannot change or disable it.</dd></div>}
        <div><dt>Logistics</dt><dd>Only the deliveries and errands given to them. Sees the file number, not whose case it is. No case files, clients or documents.</dd></div>
      </dl></section>
    </>
  );
}

export function StaffForm() {
  const { id } = useParams();
  const state = useLoad(id ? `/staff/${id}` : "/me");
  const blank = { first_name: "", last_name: "", username: "", role: "lawyer", email: "", phone: "", is_active: true, new_password: "" };
  return <Loaded state={state}>{d => <StaffFormBody id={id} initial={id ? { ...blank, ...d.staff, new_password: "" } : blank} />}</Loaded>;
}

/** A temporary password that is easy to read out: three groups of four, no look-alike letters. */
function makePassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const n = crypto.getRandomValues(new Uint32Array(12));
  const s = [...n].map(x => chars[x % chars.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

function StaffFormBody({ id, initial }) {
  const go = useGo(), navigate = useNavigate();
  const { user, reload, company_domain: domain = "clarkesattorneys.mw" } = useSession();
  const form = useForm(initial);
  const [handover, setHandover] = useState(null);
  const [userTouched, setUserTouched] = useState(Boolean(id));
  const set = (k, v) => {
    form.set(k, v);
    if (k === "username") setUserTouched(true);
    // The username follows the email (alice@... -> alice) until it is typed in by hand.
    if (k === "email" && !userTouched) form.set("username", v.split("@")[0].toLowerCase().replace(/[^\w.+-]/g, ""));
  };
  const submit = e => form.submit(e, async v => {
    const r = id ? await put(`/staff/${id}`, v) : await post("/staff", v);
    if (r.relogin) { await reload(); navigate("/login"); }
    else if (!id || v.new_password) setHandover({ ...v, role_label: ROLES.find(x => x[0] === v.role)[1], isNew: !id });
    else go("/staff", "Staff account saved.");
  });
  if (handover) return <Handover h={handover} />;
  if (initial.locked) return (
    <><Head title={initial.name}><Link className="btn quiet" to="/staff">Back to staff</Link></Head>
      <p className="msg info">Only an administrator or partner can change this account.</p></>
  );
  return (
    <>
      <Head title={id ? "Edit staff account" : "New staff account"} />
      {!id && <p className="msg info">Fill this in for the new person. When you save, you get a sheet with their temporary username and password to give them.
        They sign in, choose their own username and password, and can then start work.</p>}
      <form className="card" onSubmit={submit} noValidate autoComplete="off">
        <Fields values={form.values} set={set} errors={form.errors} spec={[
          { name: "first_name", label: "First name", required: true },
          { name: "last_name", label: "Last name" },
          { name: "role", label: "Role", type: "select", options: opts(ROLES.filter(([r]) => r !== "it" && (user.can.administers || !["partner", "admin"].includes(r)))), required: true, noBlank: true,
            help: "Decides what they can see and do. See \"What each role can do\" on the Staff page." },
          { name: "email", label: "Company email", type: "email", required: true, autoComplete: "off",
            help: `Must end in @${domain}. Court date and appointment reminders go here.` },
          { name: "username", label: id ? "Username" : "Temporary username", required: true, autoComplete: "off",
            help: id ? "What they type to sign in." : "Filled in from the email. They can keep it or choose their own at first sign-in." },
          { name: "phone", label: "Mobile phone", help: "Forgot-password codes are texted here, for example +265 999 123 456." },
          { name: "new_password", label: id ? "New temporary password" : "Temporary password", required: !id, autoComplete: "new-password",
            help: id ? "Only fill this in to reset their password. They must choose their own at next sign-in."
              : "At least 10 characters, or use the button below. They must choose their own at first sign-in." },
          { name: "is_active", label: "Can sign in", type: "checkbox", help: "Untick when someone leaves. Their past work stays on file." },
        ]} />
        <button type="button" className="btn quiet" onClick={() => form.set("new_password", makePassword())}>Make a temporary password for me</button>
        <div className="acts"><button className="btn" disabled={form.busy}>{id ? "Save" : "Create account"}</button><Link className="btn quiet" to="/staff">Cancel</Link></div>
      </form>
      {id && <AccountActions s={initial} onPassword={setHandover} />}
    </>
  );
}

/** Reset password, suspend or reactivate, delete. Not shown for your own account. */
function AccountActions({ s, onPassword }) {
  const go = useGo();
  const { user } = useSession();
  const [busy, setBusy] = useState(false);
  if (s.id === user.id) return null;
  const name = `${s.first_name} ${s.last_name}`.trim();
  async function act(question, run) {
    if (!confirm(question)) return;
    setBusy(true);
    try { await run(); } catch (e) { go(`/staff/${s.id}`, e.message, "error"); } finally { setBusy(false); }
  }
  const reset = () => act(`Give ${name} a new temporary password? Their present password stops working and they are signed out.`, async () => {
    const r = await post(`/staff/${s.id}/password`);
    onPassword({ ...r.staff, new_password: r.password, isNew: false });
  });
  const suspend = on => act(on ? `Let ${name} sign in again?` : `Suspend ${name}? They are signed out at once and cannot sign in until reactivated. Their work stays on file.`,
    async () => go("/staff", (await post(`/staff/${s.id}/${on ? "reactivate" : "suspend"}`)).message));
  const noPhone = () => act(`Turn off two-factor sign-in for ${name}? Do this only if you are sure it is really them asking.`,
    async () => go("/staff", (await post(`/staff/${s.id}/two-factor-off`)).message));
  const remove = () => act(`Delete the account of ${name} for good? This cannot be undone.`,
    async () => go("/staff", (await del(`/staff/${s.id}`)).message));
  return (
    <section className="card">
      <h2>Account</h2>
      <div className="acts">
        <button className="btn quiet" type="button" disabled={busy} onClick={reset}>Reset password</button>
        {s.is_active
          ? <button className="btn quiet danger" type="button" disabled={busy} onClick={() => suspend(false)}>Suspend</button>
          : <button className="btn quiet" type="button" disabled={busy} onClick={() => suspend(true)}>Reactivate</button>}
        {s.two_factor && <button className="btn quiet" type="button" disabled={busy} onClick={noPhone}>Turn off two-factor</button>}
        {s.can_delete && <button className="btn quiet danger" type="button" disabled={busy} onClick={remove}>Delete account</button>}
      </div>
      <p className="dim">Reset password makes a new temporary password to send them; they choose their own when they sign in.
        {s.can_delete ? " Delete is only for an account with no work on file, such as one made by mistake."
          : " This account has work on file, so it cannot be deleted: suspend it when someone leaves."}</p>
    </section>
  );
}

/** What the administrator gives the new person. The password is shown once and never stored in readable form. */
function Handover({ h }) {
  const { firm } = useSession();
  const address = `${location.origin}/login`;
  const text = `${firm.name}: your office system account\n\nSign in at: ${address}\nTemporary username: ${h.username}\nTemporary password: ${h.new_password}\nRole: ${h.role_label}\n\n`
    + "When you sign in, you will be asked to choose your own username and password.";
  return (
    <>
      <Head title={h.isNew ? "Account created" : "Password reset"}>
        <button className="btn" type="button" onClick={() => window.print()}>Print</button>
        {h.isNew && <Link className="btn quiet" to="/staff/new" reloadDocument>Add another person</Link>}
        <Link className="btn quiet" to="/staff">Back to staff</Link>
      </Head>
      <p className="msg success noprint">Send these details to {h.first_name} with the buttons below, or print them and hand them over.
        The temporary password is not shown again, and works only until they choose their own.</p>
      <Share title={`Send to ${h.first_name}`} subject={`${firm.name}: your office system account`} text={text} email={h.email} phone={h.phone} />
      <article className="card narrow handover">
        <h2>{firm.name}: office system account</h2>
        <dl className="long">
          <div><dt>Name</dt><dd>{`${h.first_name} ${h.last_name}`.trim()}</dd></div>
          <div><dt>Role</dt><dd>{h.role_label}</dd></div>
          <div><dt>Sign in at</dt><dd>{address}</dd></div>
          <div><dt>{h.isNew ? "Temporary username" : "Username"}</dt><dd><code>{h.username}</code></dd></div>
          <div><dt>Temporary password</dt><dd><code>{h.new_password}</code></dd></div>
        </dl>
        <h3>What to do</h3>
        <ol>
          <li>Open the address above and sign in with the {h.isNew ? "temporary username" : "username"} and temporary password.</li>
          <li>You will be asked to choose your own password{h.isNew && ", and you can choose your own username"}. Type the temporary password, then your new one twice.</li>
          <li>Your menu and Dashboard open. Keep your password to yourself; nobody at the firm will ask for it.</li>
        </ol>
      </article>
    </>
  );
}

export function FirmForm() {
  const state = useLoad("/firm");
  return <Loaded state={state}>{d => <FirmFormBody initial={d.firm} />}</Loaded>;
}

function FirmFormBody({ initial }) {
  const { reload } = useSession();
  const go = useGo();
  const form = useForm({ ...initial, invoice_days: String(initial.invoice_days) });
  const submit = e => form.submit(e, async v => { await put("/firm", v); await reload(); go("/settings", "Settings saved."); });
  return (
    <>
      <Head title="Firm settings" />
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "name", label: "Name", required: true },
          { name: "phone", label: "Phone" },
          { name: "email", label: "Email", type: "email" },
          { name: "tax_number", label: "Tax number (TPIN)" },
          { name: "vat_rate", label: "VAT rate for new invoices (%)", type: "number", required: true, help: "Confirm the current rate with the firm's accountant." },
          { name: "invoice_days", label: "Days allowed for payment", type: "number", step: "1", required: true },
          { name: "address", label: "Address", type: "textarea" },
          { name: "payment_details", label: "Payment details printed on invoices", type: "textarea" },
          { name: "booking_open", label: "Accept appointment requests from the public page", type: "checkbox" },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>Save</button><Link className="btn quiet" to="/">Cancel</Link></div>
      </form>
    </>
  );
}

export function Activity() {
  const [params] = useSearchParams();
  const state = useLoad(`/activity?${params}`);
  return (
    <>
      <Head title="Activity log" />
      <Loaded state={state}>{d => (
        <div className="card"><div className="scroll"><table>
          <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>{d.rows.map(a => <tr key={a.id}><td className="nowrap">{fmt(a.at, "j M Y, H:i")}</td><td>{a.who}</td><td>{a.action}</td></tr>)}</tbody>
        </table></div><Pages data={d} /></div>
      )}</Loaded>
    </>
  );
}

