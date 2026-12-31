import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, post, put } from "../api.js";
import { Fields, Head, Loaded, Pages, Tabs, Tag, fmt, opts, useForm, useGo, useLoad, useUser } from "../ui.jsx";
import { Public } from "./auth.jsx";
import { AREAS, APPT_STATUS, isLawyer } from "../../../shared/choices.js";
import { localDate, toLocalInput } from "../../../shared/time.js";

export function AppointmentList() {
  const u = useUser();
  const [params] = useSearchParams();
  const state = useLoad(`/appointments?${params}`);
  return (
    <>
      <Head title={isLawyer(u.role) ? "My appointments" : "Appointments"}><Link className="btn" to="/appointments/new">New appointment</Link></Head>
      <Loaded state={state}>{d => (
        <>
          {d.requests.length > 0 && <section className="card alert"><h2>Requests waiting for a reply</h2><div className="scroll"><table>
            <thead><tr><th>Name</th><th>Phone</th><th>About</th><th>Preferred date</th><th>Message</th></tr></thead>
            <tbody>{d.requests.map(a => <tr key={a.id}><td><Link to={`/appointments/${a.id}`}>{a.name}</Link></td><td className="nowrap">{a.phone}</td>
              <td>{a.area_label}</td><td>{a.preferred ? fmt(a.preferred, "j M Y") : "Any"}</td>
              <td>{a.message.length > 90 ? a.message.slice(0, 89) + "…" : a.message}</td></tr>)}</tbody>
          </table></div></section>}
          <Tabs name="show" current={d.show} items={[["coming", "Coming up"], ["all", "All"]]} />
          {d.rows.length ? <div className="card"><div className="scroll"><table>
            <thead><tr><th>When</th><th>Name</th><th>Phone</th><th>About</th><th>Lawyers</th><th>Status</th></tr></thead>
            <tbody>{d.rows.map(a => <tr key={a.id}><td className="nowrap">{fmt(a.start, "D j M Y, H:i")}</td><td><Link to={`/appointments/${a.id}`}>{a.name}</Link></td>
              <td className="nowrap">{a.phone}</td><td>{a.area_label}</td><td>{a.lawyer_name}</td><td><Tag cls={a.status}>{a.status_label}</Tag></td></tr>)}</tbody>
          </table></div><Pages data={d} /></div> : <p>No appointments to show.</p>}
        </>
      )}</Loaded>
    </>
  );
}

export function AppointmentForm() {
  const { id } = useParams();
  const u = useUser();
  const state = useLoad(id ? `/appointments/${id}` : "/appointments/options");
  return (
    <Loaded state={state}>{d => {
      const a = d.appointment;
      const initial = a
        ? { ...a, client_id: a.client_id ? String(a.client_id) : "", lawyers: a.lawyers.map(String), start: toLocalInput(a.start), minutes: String(a.minutes) }
        : { name: "", phone: "", email: "", client_id: "", area: "other", lawyers: isLawyer(u.role) ? [String(u.id)] : [], start: "", minutes: "30", status: "confirmed", message: "" };
      return <AppointmentFormBody id={id} appt={a} initial={initial} options={a ? d.options : d} />;
    }}</Loaded>
  );
}

function AppointmentFormBody({ id, appt, initial, options }) {
  const go = useGo();
  const form = useForm(initial);
  const submit = e => form.submit(e, async v => {
    if (id) await put(`/appointments/${id}`, v); else await post("/appointments", v);
    go("/appointments", "Appointment saved.");
  });
  return (
    <>
      <Head title={id ? "Appointment" : "New appointment"}>{appt?.email && <Link className="btn quiet" to={`/email?appointment=${id}`}>Email</Link>}</Head>
      {appt?.from_website && <p className="msg info">Requested online on {fmt(appt.created_at, "j F Y, H:i")}.
        {appt.preferred && ` Preferred date: ${fmt(appt.preferred, "l j F Y")}.`} Choose one or more lawyers and a time and set the status to Confirmed, then phone the person to tell them.</p>}
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "name", label: "Full name", required: true },
          { name: "phone", label: "Phone", required: true },
          { name: "email", label: "Email", type: "email" },
          { name: "client_id", label: "Existing client, if any", type: "select", options: options.clients },
          { name: "area", label: "What is it about?", type: "select", options: opts(AREAS), required: true, noBlank: true },
          { name: "lawyers", label: "Lawyers (tick one or more)", type: "checks", options: options.lawyers },
          { name: "start", label: "Date and time", type: "datetime" },
          { name: "minutes", label: "Length in minutes", type: "number", step: "1", required: true },
          { name: "status", label: "Status", type: "select", options: opts(APPT_STATUS), required: true, noBlank: true },
          { name: "message", label: "Short message", type: "textarea" },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>Save</button><Link className="btn quiet" to="/appointments">Cancel</Link></div>
      </form>
    </>
  );
}

// ---- Public page. Linked from the website's "Schedule a Consultation" button.

export function Book() {
  const navigate = useNavigate();
  const [firm, setFirm] = useState(null);
  const form = useForm({ name: "", phone: "", email: "", area: "other", preferred: "", message: "", website: "" });
  useEffect(() => { api("/public/firm").then(setFirm, () => setFirm({})); }, []);
  if (!firm) return null;
  if (firm.booking_open === false) return (
    <Public title="Appointments"><h1>Please call to book</h1><p>Online requests are closed at the moment. Call {firm.phone} or email {firm.email}.</p></Public>
  );
  const submit = e => form.submit(e, async v => { await post("/public/book", v); navigate("/book/thank-you"); });
  return (
    <Public title="Request an appointment">
      <h1>Request an appointment</h1>
      <p>Send us your details and the office will phone you to agree a time. Please do not include private case details here.</p>
      <form onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "name", label: "Full name", required: true, wide: true },
          { name: "phone", label: "Phone", required: true },
          { name: "email", label: "Email", type: "email" },
          { name: "area", label: "What is it about?", type: "select", options: opts(AREAS), required: true, noBlank: true },
          { name: "preferred", label: "Preferred date", type: "date" },
          { name: "message", label: "Short message", type: "textarea" },
        ]} />
        <div className="trap" aria-hidden="true"><label>Leave empty <input name="website" tabIndex={-1} autoComplete="off"
          value={form.values.website} onChange={e => form.set("website", e.target.value)} /></label></div>
        <button className="btn" disabled={form.busy}>Send request</button>
      </form>
      <p className="dim">Urgent? Call {firm.phone}.</p>
    </Public>
  );
}

export function BookDone() {
  const [firm, setFirm] = useState({});
  useEffect(() => { api("/public/firm").then(setFirm, () => {}); }, []);
  return (
    <Public title="Request sent">
      <h1>We have your request</h1>
      <p>This is not yet a confirmed appointment. The office will phone you to agree a time.</p>
      <p className="dim">Need to change something? Call {firm.phone}.</p>
    </Public>
  );
}

export const today = localDate;
