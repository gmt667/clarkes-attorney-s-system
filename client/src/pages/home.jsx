// Dashboards (one for each role), search and conflict check.
import { Link, useSearchParams, useNavigate } from "react-router";
import { useEffect } from "react";
import { PostPicture } from "./website.jsx";
import { Agenda, Head, InvoicesTable, Loaded, MattersTable, fmt, mwk, useLoad, useUser } from "../ui.jsx";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Dashboard() {
  const u = useUser();
  const state = useLoad("/dashboard");
  const { reload } = state;
  useEffect(() => { window.addEventListener("office-news", reload); return () => window.removeEventListener("office-news", reload); }, [reload]);
  const Page = { partner: PartnerToday, admin: AdminToday, lawyer: LawyerToday, secretary: SecretaryToday, accounts: AccountsToday, intern: InternToday, process: TasksToday, logistics: TasksToday }[u.role];
  return <Loaded state={state}>{d => <Page d={d} />}</Loaded>;
}

const Overdue = ({ d }) => d.overdue.length > 0 && (
  <section className="card alert"><h2>Past dates with no outcome recorded</h2><Agenda rows={d.overdue} showCase /></section>
);
const Coming = ({ d, title = "Next 14 days" }) => (
  <section className="card"><h2>{title}</h2>
    {d.coming.length ? <Agenda rows={d.coming} showCase /> : <p className="dim">No court dates or deadlines in the next 14 days.</p>}</section>
);
const Requests = ({ d }) => d.requests?.length > 0 && (
  <section className="card"><h2>Appointment requests waiting</h2><ul className="plain">{d.requests.map(a => (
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

const ForgottenPasswords = ({ d }) => d.reset_requests.length > 0 && <section className="card alert"><h2>Forgotten passwords to sort out</h2>
  <p className="dim">These people asked for a new password, but no email or text message could be sent. Phone them to check it was them,
    then open their name and set a temporary password.</p>
  <ul className="plain">{d.reset_requests.map(r => (
    <li key={r.id}><Link to={`/staff/${r.id}`}>{r.name}</Link><span className="dim">{r.phone || "No phone on file"}, {r.email}, asked {fmt(r.created_at, "j M, H:i")}</span></li>
  ))}</ul></section>;
const RecentActivity = ({ d }) => (
  <section className="card"><h2>Recent activity</h2><ul className="plain">{d.activity.map((a, i) => (
            <li key={i}>{a.action}<span className="dim">{a.who || "System"}, {fmt(a.at, "j M, H:i")}</span></li>
          ))}</ul><p><Link to="/activity">Full activity log</Link></p></section>
);

// Partner: the whole firm at a glance, who is carrying what, and recent activity.
function PartnerToday({ d }) {
  const f = d.figures;
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/cases/new">Open a case</Link><Link className="btn quiet" to="/staff">Staff</Link><Link className="btn quiet" to="/activity">Activity log</Link><PostPicture />
      </Head>
      <section className="card figures grid">
        <Fig to="/cases" value={d.open_matters} text={`open case${d.open_matters === 1 ? "" : "s"}`} />
        <Fig to="/invoices" value={`MWK ${mwk(d.owed)}`} text={`owed on ${plural(d.unpaid_count, "invoice")}`} />
        <Fig to="/invoices?show=all" value={`MWK ${mwk(f.paid_month)}`} text="received this month" />
        <Fig to="/invoices?show=draft" value={f.drafts} text={`draft invoice${f.drafts === 1 ? "" : "s"}`} />
        <Fig to="/cases?status=all" value={f.new_cases} text="cases opened this month" />
        <Fig to="/clients" value={f.new_clients} text="new clients this month" />
      </section>
      <ForgottenPasswords d={d} />
      <Overdue d={d} />
      <section className="card workload"><h2>Lawyers' workload</h2><div className="scroll"><table>
        <thead><tr><th>Lawyer</th><th className="n">Open cases led</th><th className="n">Dates in next 14 days</th><th className="n">Past dates, no outcome</th></tr></thead>
        <tbody>{d.workload.map(w => (
          <tr key={w.id}><td>{w.name}</td><td className="n">{w.open_cases}</td><td className="n">{w.coming}</td><td className={`n${w.overdue ? " warn" : ""}`}>{w.overdue}</td></tr>
        ))}</tbody></table></div></section>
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

// Intern: the cases they are added to, and what is assigned on them.
function InternToday({ d }) {
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}><Link className="btn quiet" to="/documents">Documents</Link></Head>
      <Overdue d={d} />
      <Coming d={d} title="Next 14 days on my cases" />
      <section className="card"><h2>My open cases</h2>
        {d.my_matters.length ? <MattersTable rows={d.my_matters} /> : <p className="dim">You are not on any case yet. A lawyer adds you on the case's Edit page.</p>}</section>
    </>
  );
}

// Process server and logistics: only the tasks given to them.
function TasksToday({ d }) {
  return (
    <>
      <Head title="My tasks" sub={fmt(d.today, "l j F Y")} />
      {d.overdue.length > 0 && <section className="card alert"><h2>Tell us what happened</h2><p>Open each one and record the outcome.</p><Agenda rows={d.overdue} showCase /></section>}
      <section className="card"><h2>Next 14 days</h2>{d.coming.length ? <Agenda rows={d.coming} showCase /> : <p className="dim">Nothing is waiting for you.</p>}</section>
      {d.done.length > 0 && <section className="card"><h2>Done in the last 30 days</h2><Agenda rows={d.done} showCase /></section>}
    </>
  );
}

const Week = ({ d }) => (
  <section className="card"><h2>Appointments in the next 7 days</h2>
            {d.week.length ? <ul className="plain">{d.week.map(a => (
              <li key={a.id}><Link to={`/appointments/${a.id}`}>{fmt(a.start, "D j M, H:i")} {a.name}</Link><span className="dim">with {a.lawyer_name}</span></li>
            ))}</ul> : <p className="dim">None booked.</p>}</section>
);

// Administrator: runs the office, not a lawyer. Staff accounts, enquiries and the website; no cases or invoices.
function AdminToday({ d }) {
  const count = role => Number(d.staff.find(s => s.role === role)?.n || 0);
  const total = d.staff.reduce((n, s) => n + Number(s.n), 0);
  return (
    <>
      <Head title="Dashboard" sub={fmt(d.today, "l j F Y")}>
        <Link className="btn" to="/staff/new">New staff account</Link><Link className="btn quiet" to="/staff">Staff</Link><PostPicture />
      </Head>
      <section className="card figures grid">
        <Fig to="/staff" value={total} text={`staff account${total === 1 ? "" : "s"}`} />
        <Fig to="/staff" value={count("lawyer") + count("partner")} text="lawyers and partners" />
        <Fig to="/appointments" value={d.requests.length} text="enquiries waiting" />
        <Fig to="/appointments" value={d.appointments.length} text="appointments today" />
      </section>
      <ForgottenPasswords d={d} />
      <div className="cols">
        <div><Requests d={d} /><TodayAppointments d={d} /><Week d={d} /></div>
        <div>
          {d.never.length > 0 && <section className="card"><h2>Have not signed in yet</h2><ul className="plain">{d.never.map(s => <li key={s.id}><Link to={`/staff/${s.id}`}>{s.name}</Link></li>)}</ul></section>}
          <RecentActivity d={d} />
        </div>
      </div>
    </>
  );
}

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
          <Week d={d} /></div>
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
