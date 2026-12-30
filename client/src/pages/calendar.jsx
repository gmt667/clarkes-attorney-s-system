import { Link, useParams, useSearchParams } from "react-router";
import { post, put } from "../api.js";
import { Fields, Head, Loaded, fmt, lines, opts, useForm, useGo, useLoad, useUser } from "../ui.jsx";
import { EVENT_KINDS } from "../../../shared/choices.js";
import { toLocalInput } from "../../../shared/time.js";

export function Calendar() {
  const u = useUser();
  const [params] = useSearchParams();
  const state = useLoad(`/calendar?month=${params.get("month") || ""}`);
  return (
    <Loaded state={state}>{d => (
      <>
        <Head title={fmt(d.first, "F Y")}>
          {u.can.managesDates && <Link className="btn" to="/dates/new">Add a date</Link>}
          <Link className="btn quiet" to={`?month=${d.prev}`}>Previous</Link>
          <Link className="btn quiet" to="/calendar">This month</Link>
          <Link className="btn quiet" to={`?month=${d.next}`}>Next</Link>
        </Head>
        <ul className="key"><li className="k-court">Court date</li><li className="k-deadline">Deadline</li><li className="k-meeting">Meeting or task</li><li className="k-service">Serving papers or delivery</li>{u.can.seesAppointments && <li className="k-appointment">Appointment</li>}</ul>
        <table className="month">
          <thead><tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => <th key={x}>{x}</th>)}</tr></thead>
          <tbody>{d.weeks.map((w, i) => (
            <tr key={i}>{w.map(c => (
              <td key={c.date} className={[!c.inside && "out", c.date === d.today && "now", !c.items.length && "none"].filter(Boolean).join(" ")}>
                <span className="d"><i>{fmt(c.date, "D")} </i>{Number(c.date.slice(8))}</span>
                {c.items.map((it, j) => <Link key={j} className={`k-${it.kind}${it.done ? " done" : ""}`} to={it.url}><b>{fmt(it.start, "H:i")}</b> {it.text}</Link>)}
              </td>
            ))}</tr>
          ))}</tbody>
        </table>
      </>
    )}</Loaded>
  );
}

export function EventDetail() {
  const { id } = useParams();
  const u = useUser();
  const state = useLoad(`/dates/${id}`);
  return (
    <Loaded state={state}>{({ event: e }) => (
      <>
        <Head title={e.title}>{!e.done && u.can.managesDates && <Link className="btn quiet" to={`/dates/${e.id}/edit`}>Edit</Link>}</Head>
        <section className="card"><dl>
          <div><dt>When</dt><dd>{fmt(e.start, "l j F Y, H:i")}</dd></div>
          <div><dt>Type</dt><dd>{e.kind_label}</dd></div>
          <div><dt>Case</dt><dd>{u.can.seesCaseWork ? <Link to={`/cases/${e.matter_id}`}>{e.matter_number} {e.matter_title}</Link> : `${e.matter_number} ${e.matter_title}`}</dd></div>
          <div><dt>Place</dt><dd>{e.place || "Not given"}</dd></div>
          <div><dt>Person responsible</dt><dd>{e.assigned_name}</dd></div>
          <div><dt>Email reminder</dt><dd>{e.reminded_at ? `Sent ${fmt(e.reminded_at, "j M Y")}` : `${e.remind_days} day${e.remind_days === 1 ? "" : "s"} before`}</dd></div>
        </dl></section>
        {e.done ? <section className="card"><h2>Outcome</h2><p>{lines(e.outcome)}</p></section> : (u.can.managesDates || e.assigned_to === u.id) && <Outcome event={e} />}
      </>
    )}</Loaded>
  );
}

function Outcome({ event }) {
  const go = useGo();
  const u = useUser();
  const again = ["service", "errand"].includes(event.kind);
  const form = useForm({ outcome: "", next_start: "" });
  const submit = e => form.submit(e, async v => {
    const r = await post(`/dates/${event.id}/outcome`, v);
    if (r.next) go(`/dates/${r.next}`, "Outcome recorded. The next date is in the calendar.");
    else go(u.can.seesCaseWork ? `/cases/${r.matter}` : "/", "Outcome recorded.");
  });
  return (
    <form className="card" onSubmit={submit} noValidate><h2>Record the outcome</h2>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[
        { name: "outcome", label: "What happened?", type: "textarea", required: true,
          help: event.kind === "service" ? "Who received the papers, where, and at what time. If nobody took them, say why." : event.kind === "errand" ? "Who received it, and at what time." : undefined },
        { name: "next_start", label: again ? "Next date, if you must try again" : "Next date, if adjourned", type: "datetime" },
      ]} />
      <div className="acts"><button className="btn" disabled={form.busy}>Save outcome</button></div>
    </form>
  );
}

export function EventForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const u = useUser();
  const state = useLoad(id ? `/dates/${id}?form=1` : "/dates/options");
  return (
    <Loaded state={state}>{d => {
      if (id && d.event.done) return <><Head title="Edit date" /><p className="msg info">This date already has an outcome, so it can no longer be changed. <Link to={`/dates/${id}`}>Back to the date</Link></p></>;
      const initial = id
        ? { ...d.event, matter_id: String(d.event.matter_id), assigned_to: String(d.event.assigned_to), start: toLocalInput(d.event.start), remind_days: String(d.event.remind_days) }
        : { kind: "court", title: "", matter_id: params.get("case") || "", start: "", place: "", assigned_to: u.role === "accounts" ? "" : String(u.id), remind_days: "3" };
      return <EventFormBody id={id} initial={initial} options={id ? d.options : d} />;
    }}</Loaded>
  );
}

function EventFormBody({ id, initial, options }) {
  const go = useGo();
  const form = useForm(initial);
  const submit = e => form.submit(e, async v => {
    const r = id ? await put(`/dates/${id}`, v) : await post("/dates", v);
    go(`/dates/${r.id}`, "Date saved.");
  });
  return (
    <>
      <Head title={id ? "Edit date" : "New court date or deadline"} />
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "kind", label: "Type", type: "select", options: opts(EVENT_KINDS), required: true, noBlank: true },
          { name: "title", label: "What is happening", required: true, wide: true },
          { name: "matter_id", label: "Case", type: "select", options: options.matters, required: true },
          { name: "start", label: "Date and time", type: "datetime", required: true },
          { name: "place", label: "Court or place" },
          { name: "assigned_to", label: "Person responsible", type: "select", options: options.people, required: true },
          { name: "remind_days", label: "Email reminder, days before", type: "number", step: "1", required: true },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>Save</button><Link className="btn quiet" to={id ? `/dates/${id}` : "/calendar"}>Cancel</Link></div>
      </form>
    </>
  );
}
