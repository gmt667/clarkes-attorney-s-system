// Dashboards (one for each role), search and conflict check.
import { Link, useSearchParams, useNavigate } from "react-router";
import { useEffect, useState } from "react";
import { post } from "../api.js";
import { ROLES } from "../../../shared/choices.js";
import { localDate } from "../../../shared/time.js";
import { PostPicture } from "./website.jsx";
import { Tag, Agenda, Head, InvoicesTable, Loaded, MattersTable, fmt, mwk, useLoad, useUser } from "../ui.jsx";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Dashboard() {
  const u = useUser();
  const state = useLoad("/dashboard");
  const { reload } = state;
  useEffect(() => { window.addEventListener("office-news", reload); return () => window.removeEventListener("office-news", reload); }, [reload]);
  const Page = { partner: PartnerToday, admin: AdminToday, lawyer: LawyerToday, secretary: SecretaryToday, accounts: AccountsToday, intern: InternToday, process: ProcessToday, logistics: LogisticsToday, it: ITToday }[u.role];
  return <Loaded state={state}>{d => <Page d={d} />}</Loaded>;
}

const Overdue = ({ d }) => d.overdue.length > 0 && (
  <section className="card alert"><h2>Past dates with no outcome recorded</h2><Agenda rows={d.overdue} showCase /></section>
);
const Coming = ({ d, title = "Next 14 days" }) => (
  <section className="card"><h2>{title}</h2>
    {d.coming.length ? <Agenda rows={d.coming} showCase /> : <p className="dim">No court dates or deadlines in the next 14 days.</p>}</section>
);
const Requests = ({ d, always }) => (always || d.requests?.length > 0) && (
  <section className="card"><h2>Enquiries and requests waiting</h2>{!d.requests.length && <p className="dim">None waiting.</p>}<ul className="plain">{d.requests.map(a => (
    <li key={a.id}><Link to={`/appointments/${a.id}`}>{a.name}</Link><span className="dim">{a.area_label}, sent {fmt(a.created_at, "j M, H:i")}</span></li>
  ))}</ul></section>
);
const TodayAppointments = ({ d, mine }) => (
  <section className="card"><h2>{mine ? "My appointments today" : "Appointments today"}</h2>
    {d.appointments?.length ? <ul className="plain">{d.appointments.map(a => (
      <li key={a.id}><Link to={`/appointments/${a.id}`}>{fmt(a.start, "H:i")} {a.name}</Link>{!mine && <span className="dim">with {a.lawyer_name}</span>}</li>
    ))}</ul> : <p className="dim">None today.</p>}</section>
);
const LateInvoices = ({ d }) => d.late?.length > 0 && (
  <section className="card"><h2>Overdue invoices</h2><InvoicesTable rows={d.late} /></section>
);
const Fig = ({ to, value, text }) => <p><Link to={to}><b>{value}</b> {text}</Link></p>;

const FirmFigures = ({ d, d: { figures: f } }) => (
  <section className="card figures grid">
        <Fig to="/cases" value={d.open_matters} text={`open case${d.open_matters === 1 ? "" : "s"}`} />
        <Fig to="/invoices" value={`MWK ${mwk(d.owed)}`} text={`owed on ${plural(d.unpaid_count, "invoice")}`} />
        <Fig to="/invoices?show=all" value={`MWK ${mwk(f.paid_month)}`} text="received this month" />
        <Fig to="/invoices?show=draft" value={f.drafts} text={`draft invoice${f.drafts === 1 ? "" : "s"}`} />
        <Fig to="/cases?status=all" value={f.new_cases} text="cases opened this month" />
        <Fig to="/clients" value={f.new_clients} text="new clients this month" />
      </section>
);
const ForgottenPasswords = ({ d }) => d.reset_requests.length > 0 && <section className="card alert"><h2>Forgotten passwords to sort out</h2>
        <p className="dim">These people asked for a new password, but no email or text message could be sent. Phone them to check it was them,
          then open their name and set a temporary password.</p>
        <ul className="plain">{d.reset_requests.map(r => (
          <li key={r.id}><Link to={`/staff/${r.id}`}>{r.name}</Link><span className="dim">{r.phone || "No phone on file"}, {r.email}, asked {fmt(r.created_at, "j M, H:i")}</span></li>
        ))}</ul></section>;
const Workload = ({ d }) => (
  <section className="card workload"><h2>Lawyers' workload</h2><div className="scroll"><table>
        <thead><tr><th>Lawyer</th><th className="n">Open cases led</th><th className="n">Dates in next 14 days</th><th className="n">Past dates, no outcome</th></tr></thead>
        <tbody>{d.workload.map(w => (
          <tr key={w.id}><td>{w.name}</td><td className="n">{w.open_cases}</td><td className="n">{w.coming}</td><td className={`n${w.overdue ? " warn" : ""}`}>{w.overdue}</td></tr>
        ))}</tbody></table></div></section>
);
const RecentActivity = ({ d }) => (
  <section className="card"><h2>Recent activity</h2><ul className="plain">{d.activity.map((a, i) => (
            <li key={i}>{a.action}<span className="dim">{a.who || "System"}, {fmt(a.at, "j M, H:i")}</span></li>
          ))}</ul><p><Link to="/activity">Full activity log</Link></p></section>
);

// Partner: the whole firm at a glance, who is carrying what, and recent activity.
function PartnerToday({ d }) {
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/cases/new">Open a case</Link><Link className="btn quiet" to="/staff">Staff</Link><Link className="btn quiet" to="/activity">Activity log</Link><PostPicture />
      </Head>
      <FirmFigures d={d} />
      <ForgottenPasswords d={d} />
      <Overdue d={d} />
      <Workload d={d} />
      <div className="cols">
        <div><Coming d={d} /><LateInvoices d={d} /></div>
        <div><Requests d={d} /><TodayAppointments d={d} />
          <RecentActivity d={d} /></div>
      </div>
    </>
  );
}

// Lawyer: my dates, my cases, my appointments.
function LawyerToday({ d }) {
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/dates/new">Add a date</Link><Link className="btn quiet" to="/cases/new">Open a case</Link>
      </Head>
      <Overdue d={d} />
      <div className="cols">
        <div><Coming d={d} title="My next 14 days" />
          <section className="card"><h2>My open cases</h2>
            {d.my_matters.length ? <MattersTable rows={d.my_matters} /> : <p className="dim">You do not lead or work on any open cases.</p>}
            <p><Link to="/cases">All my cases</Link></p></section></div>
        <div>
          <section className="card figures">
            <Fig to="/cases" value={d.open_matters} text={`open case${d.open_matters === 1 ? "" : "s"}`} />
            <Fig to="/invoices" value={`MWK ${mwk(d.owed)}`} text={`owed on my cases (${plural(d.unpaid_count, "invoice")})`} />
          </section>
          <TodayAppointments d={d} mine />
        </div>
      </div>
      <LateInvoices d={d} />
    </>
  );
}

// Administrator: as much as a partner sees, with the office first: enquiries, staff accounts, then the firm's work and money.
function AdminToday({ d }) {
  const total = d.staff.reduce((n, s) => n + Number(s.n), 0);
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/staff/new">New staff account</Link><Link className="btn quiet" to="/appointments/new">New appointment</Link>
        <Link className="btn quiet" to="/cases/new">Open a case</Link><PostPicture />
      </Head>
      <ForgottenPasswords d={d} />
      <div className="cols even"><Requests d={d} always /><TodayAppointments d={d} /></div>
      <FirmFigures d={d} />
      <Overdue d={d} />
      <Workload d={d} />
      <div className="cols">
        <div><Coming d={d} /><LateInvoices d={d} /></div>
        <div>
          <section className="card"><h2>{plural(total, "staff account")}</h2>
            <ul className="plain">{ROLES.map(([role, name]) => [role, name, d.staff.find(s => s.role === role)?.n]).filter(x => x[2]).map(([role, name, n]) => (
              <li key={role}>{name}: <b>{n}</b></li>))}</ul>
            {d.not_signed_in.length > 0 && <><h3>Have never signed in</h3><ul className="plain">{d.not_signed_in.map(s => <li key={s.id}><Link to={`/staff/${s.id}`}>{s.name}</Link></li>)}</ul></>}
            <p><Link to="/staff">All staff</Link></p></section>
          <RecentActivity d={d} />
        </div>
      </div>
    </>
  );
}

const size = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
/** [good, name, what it is now] */
function checks(s) {
  const old = s.backup && Date.now() - new Date(s.backup) > 26 * 3600000, full = s.disk && s.disk.free < Math.min(5e9, s.disk.total * 0.1);
  return [
    [s.backup && !old, "Last nightly backup", s.backup ? fmt(s.backup, "j M Y, H:i") : "None found"],
    [s.disk && !full, "Free space on the server", s.disk ? `${size(s.disk.free)} of ${size(s.disk.total)}` : "Not known"],
    [s.staff_email, "Staff can send email", s.staff_email ? "Yes" : "Not set up"],
    [s.system_email, "Reminders and password links by email", s.system_email ? "Yes" : "Not set up"],
  ];
}
function SystemActions() {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null);
  const run = (what, msg, confirmText) => async () => {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(what); setNote(null);
    try { await post(`/system/${what}`); setNote(msg); } catch (e) { setNote(e.message); } finally { setBusy(""); }
  };
  return (
    <section className="card"><h2>System actions</h2>
      {note && <p className="msg success" role="status">{note}</p>}
      <div className="acts">
        <button className="btn quiet" type="button" disabled={busy} onClick={run("backup", "Backup started. It appears under “last backup” when it finishes.")}>{busy === "backup" ? "Starting…" : "Run a backup now"}</button>
        <button className="btn quiet danger" type="button" disabled={busy} onClick={run("restart", "The system is restarting. Give it a few seconds, then reload.", "Restart the system now? People using it may see it pause for a few seconds.")}>Restart the system</button>
      </div>
      <p className="dim after">A backup saves the database and documents to the server. Copy the backups off the server as well.</p>
    </section>
  );
}
const ErrorLog = ({ errors }) => (
  <section className="card"><h2>Recent errors</h2>
    {errors?.length ? <ul className="plain errlog">{errors.map((e, i) => <li key={i}><span className="dim">{fmt(e.at, "j M, H:i")}</span><span>{e.message}</span></li>)}</ul>
      : <p className="dim">No errors since the system last started. Good.</p>}
  </section>
);

// IT support: full control of the firm and the system. The dashboard opens on the system; everything else is in the menu.
function ITToday({ d }) {
  const s = d.system, no2 = s.staff.filter(x => !x.two_factor).length;
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}><Link className="btn" to="/staff/new">New staff account</Link><Link className="btn quiet" to="/staff">Staff</Link><PostPicture /></Head>
      <section className="card figures grid">
        <Fig to="/staff" value={s.staff.length} text={`active account${s.staff.length === 1 ? "" : "s"}`} /><Fig to="/staff" value={s.online} text="signed in now" />
        <Fig to="/staff" value={s.failures} text="wrong sign-ins, last 24 hours" /><Fig to="/staff" value={no2} text="without two-factor sign-in" />
      </section>
      <ForgottenPasswords d={d} />
      {s.locked.length > 0 && <section className="card alert"><h2>Locked out</h2><p className="dim">Too many wrong passwords. It opens again after 15 minutes, or when you reset their password.</p>
        <ul className="plain">{s.locked.map(x => <li key={x.id}><Link to={`/staff/${x.id}`}>{x.name}</Link><span className="dim">Last try {fmt(x.at, "H:i")}</span></li>)}</ul></section>}
      <div className="cols even">
        <section className="card"><h2>System check</h2><ul className="plain checks">{checks(s).map(([ok, name, now]) => <li key={name}><Tag cls={ok ? "open" : "overdue"}>{ok ? "Good" : "Look at this"}</Tag><span><b>{name}</b><span className="dim">{now}</span></span></li>)}</ul></section>
        <section className="card"><h2>About the system</h2><dl><div><dt>Version</dt><dd>{s.version || "Not known"}</dd></div><div><dt>Running since</dt><dd>{fmt(s.started, "j M Y, H:i")}</dd></div>
          <div><dt>Database</dt><dd>{size(s.database)}</dd></div><div><dt>Node.js</dt><dd>{s.node}</dd></div></dl></section>
      </div>
      <div className="cols even"><SystemActions /><ErrorLog errors={s.errors} /></div>
      <div className="cols">
        <section className="card"><h2>Who has signed in</h2><div className="scroll"><table><thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th>Two-factor</th></tr></thead>
          <tbody>{s.staff.map(x => <tr key={x.id}><td><Link to={`/staff/${x.id}`}>{x.name}</Link></td><td>{ROLES.find(r => r[0] === x.role)?.[1]}</td><td>{x.last_login ? fmt(x.last_login, "j M Y, H:i") : "Never"}</td><td>{x.two_factor ? "On" : "Off"}</td></tr>)}</tbody></table></div></section>
        <RecentActivity d={d} />
      </div>
    </>
  );
}

// Intern: what is assigned to them first, then the cases they are added to.
function InternToday({ d }) {
  const u = useUser();
  const mine = rows => rows.filter(e => e.assigned_to === u.id);
  const late = mine(d.overdue), work = mine(d.coming), others = d.coming.filter(e => e.assigned_to !== u.id);
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/documents/upload">Upload a document</Link><Link className="btn quiet" to="/calendar">My calendar</Link>
      </Head>
      <section className="card figures grid">
        <Fig to="/cases" value={d.open_matters} text={`case${d.open_matters === 1 ? "" : "s"} I am helping on`} />
        <Fig to="/calendar" value={work.length} text="given to me, next 14 days" />
        <Fig to="/calendar" value={others.length} text="other dates on my cases" />
      </section>
      {late.length > 0 && <section className="card alert"><h2>Record what happened</h2><Agenda rows={late} showCase /></section>}
      <div className="cols">
        <div>
          <section className="card"><h2>Given to me</h2>{work.length ? <Agenda rows={work} showCase /> : <p className="dim">Nothing is assigned to you in the next 14 days.</p>}</section>
          <section className="card"><h2>My cases</h2>
            {d.my_matters.length ? <MattersTable rows={d.my_matters} /> : <p className="dim">You are not on any case yet. A lawyer adds you on the case's Edit page.</p>}</section>
        </div>
        <div>
          <section className="card"><h2>Other dates on my cases</h2>{others.length ? <Agenda rows={others} showCase /> : <p className="dim">None in the next 14 days.</p>}</section>
          <section className="card"><h2>Latest documents</h2>{d.documents.length ? <ul className="plain">{d.documents.map(x => (
            <li key={x.id}><Link to={`/documents/${x.id}`}>{x.title}</Link><span className="dim">{x.number}, {fmt(x.changed_at, "j M, H:i")}</span></li>
          ))}</ul> : <p className="dim">No documents on your cases yet.</p>}</section>
        </div>
      </div>
    </>
  );
}

// Process server and logistics: out of the office on a phone, so one large card for each job. They see only their own.
const Job = ({ e, action }) => (
  <li className={`card job${e.overdue ? " alert" : ""}`}>
    <p className="job-when">{fmt(e.start, "H:i")} <span className="dim">{fmt(e.start, "D j M")}</span></p>
    <h3>{e.title}</h3>
    <dl className="long">
      {e.place && <div><dt>Place</dt><dd>{e.place}</dd></div>}
      <div><dt>File</dt><dd>{[e.matter_number, e.matter_title].filter(Boolean).join(", ")}</dd></div>
    </dl>
    <Link className="btn" to={`/dates/${e.id}`}>{action}</Link>
  </li>
);
function Jobs({ d, title, today, action, late, nothing, done }) {
  const now = d.coming.filter(e => localDate(e.start) === d.today), next = d.coming.filter(e => localDate(e.start) !== d.today);
  const list = rows => <ul className="jobs">{rows.map(e => <Job key={e.id} e={e} action={action} />)}</ul>;
  return (
    <>
      <Head title={title} sub={fmt(d.today, "l j F Y")}><Link className="btn quiet" to="/calendar">Calendar</Link></Head>
      <section className="card figures jobs-count">
        <p><b>{now.length}</b> today</p><p><b>{next.length}</b> coming up</p><p><b>{d.overdue.length}</b> to record</p><p><b>{d.done_month}</b> done this month</p>
      </section>
      {d.overdue.length > 0 && <><h2>{late}</h2>{list(d.overdue)}</>}
      <h2>{today}</h2>{now.length ? list(now) : <p className="card dim">{nothing}</p>}
      {next.length > 0 && <><h2>Next 14 days</h2>{list(next)}</>}
      {d.done.length > 0 && <section className="card"><h2>{done}</h2><Agenda rows={d.done} showCase /></section>}
    </>
  );
}
const ProcessToday = ({ d }) => <Jobs d={d} title="Papers to serve" today="To serve today" action="Record who received them" late="Were these served?"
  nothing="No papers to serve today." done="Served in the last 30 days" />;
const LogisticsToday = ({ d }) => <Jobs d={d} title="Deliveries and errands" today="To do today" action="Record the delivery" late="Were these done?"
  nothing="No deliveries or errands today." done="Done in the last 30 days" />;

// Secretary / reception: the front desk. Requests to answer, who is coming in, and the firm's dates.
function SecretaryToday({ d }) {
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/appointments/new">New appointment</Link><Link className="btn quiet" to="/dates/new">Add a date</Link>
        <Link className="btn quiet" to="/clients/new">New client</Link><PostPicture />
      </Head>
      {d.requests.length > 0 && <section className="card alert"><h2>Requests waiting for a reply</h2><div className="scroll"><table>
        <thead><tr><th>Name</th><th>Phone</th><th>About</th><th>Sent</th></tr></thead>
        <tbody>{d.requests.map(a => <tr key={a.id}><td><Link to={`/appointments/${a.id}`}>{a.name}</Link></td><td className="nowrap">{a.phone}</td>
          <td>{a.area_label}</td><td>{fmt(a.created_at, "j M, H:i")}</td></tr>)}</tbody></table></div></section>}
      <div className="cols">
        <div><TodayAppointments d={d} />
          <section className="card"><h2>Appointments in the next 7 days</h2>
            {d.week.length ? <ul className="plain">{d.week.map(a => (
              <li key={a.id}><Link to={`/appointments/${a.id}`}>{fmt(a.start, "D j M, H:i")} {a.name}</Link><span className="dim">with {a.lawyer_name}</span></li>
            ))}</ul> : <p className="dim">None booked.</p>}</section></div>
        <div><Overdue d={d} /><Coming d={d} title="Court dates and deadlines, next 14 days" /></div>
      </div>
    </>
  );
}

// Accounts: money owed, drafts to issue, payments coming in.
function AccountsToday({ d }) {
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/invoices/new">New invoice</Link><Link className="btn quiet" to="/invoices?show=overdue">Overdue invoices</Link>
      </Head>
      <section className="card figures grid">
        <Fig to="/invoices" value={`MWK ${mwk(d.owed)}`} text={`owed on ${plural(d.unpaid_count, "invoice")}`} />
        <Fig to="/invoices?show=overdue" value={d.late.length} text={`overdue invoice${d.late.length === 1 ? "" : "s"}`} />
        <Fig to="/invoices?show=all" value={`MWK ${mwk(d.paid_month)}`} text="received this month" />
        <Fig to="/invoices?show=draft" value={d.drafts.length} text={`draft${d.drafts.length === 1 ? "" : "s"} to issue`} />
      </section>
      <LateInvoices d={d} />
      <div className="cols even">
        <section className="card"><h2>Drafts waiting to be issued</h2>
          {d.drafts.length ? <ul className="plain">{d.drafts.map(i => (
            <li key={i.id}><Link to={`/invoices/${i.id}`}>{i.number}</Link><span className="dim">{i.client_name}, MWK {mwk(i.total)}</span></li>
          ))}</ul> : <p className="dim">No drafts.</p>}</section>
        <section className="card"><h2>Latest payments</h2>
          {d.payments.length ? <ul className="plain">{d.payments.map(p => (
            <li key={p.id}><Link to={`/invoices/${p.invoice_id}`}>MWK {mwk(p.amount)} on {p.number}</Link><span className="dim">{p.client_name}, {fmt(p.date, "j M Y")}</span></li>
          ))}</ul> : <p className="dim">No payments yet.</p>}</section>
      </div>
    </>
  );
}

export function Search() {
  const [params] = useSearchParams();
  const q = params.get("q") || "";
  const state = useLoad(`/search?q=${encodeURIComponent(q)}`);
  return (
    <Loaded state={state}>{d => (
      <>
        <Head title={`Results for “${q}”`} />
        {d.matters.length > 0 && <section className="card"><h2>Cases</h2><MattersTable rows={d.matters} /></section>}
        {d.clients.length > 0 && <section className="card"><h2>Clients</h2><ul className="plain">{d.clients.map(c => (
          <li key={c.id}><Link to={`/clients/${c.id}`}>{c.name}</Link><span className="dim">{c.phone}</span></li>))}</ul></section>}
        {d.invoices.length > 0 && <section className="card"><h2>Invoices</h2><InvoicesTable rows={d.invoices} /></section>}
        {!d.matters.length && !d.clients.length && !d.invoices.length && <p>Nothing found. Try part of a name, a file number or a phone number.</p>}
      </>
    )}</Loaded>
  );
}

export function Conflicts() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const q = params.get("q") || "";
  const state = useLoad(`/conflicts?q=${encodeURIComponent(q)}`);
  return (
    <>
      <Head title="Conflict check" />
      <p>Check a name against every client, case title and opposing party in the firm before taking on new work.</p>
      <form className="card bar" onSubmit={e => { e.preventDefault(); navigate(`?q=${encodeURIComponent(e.target.q.value.trim())}`); }}>
        <div className="field"><label htmlFor="q">Name of person or company</label><input id="q" name="q" defaultValue={q} minLength={3} required key={q} /></div>
        <button className="btn">Check</button>
      </form>
      <Loaded state={state}>{d => !d.searched ? null : d.clients.length || d.against.length ? (
        <>
          <p className="msg error">Possible matches. Speak to the lead lawyer before going ahead.</p>
          {d.clients.length > 0 && <section className="card"><h2>Already a client</h2><ul className="plain">{d.clients.map((c, i) => <li key={i}>{c.name}</li>)}</ul></section>}
          {d.against.length > 0 && <section className="card"><h2>Named in a case</h2><div className="scroll"><table>
            <thead><tr><th>File no.</th><th>Case</th><th>Opposing party</th><th>Lead lawyer</th></tr></thead>
            <tbody>{d.against.map(m => <tr key={m.number}><td>{m.number}</td><td>{m.title}</td><td>{m.opposing_party}</td><td>{m.lead_name}</td></tr>)}</tbody>
          </table></div></section>}
        </>
      ) : <p className="msg success">No match found for “{d.q}”. Check other spellings and related companies too.</p>}</Loaded>
    </>
  );
}
