// Leave, loan and other requests, and work reports.
import { useState } from "react";
import { post } from "../api.js";
import { Face } from "../face.jsx";
import { Fields, Head, Loaded, Tag, fmt, lines, mwk, opts, useForm, useLoad, useUser } from "../ui.jsx";
import { REQUEST_KINDS, LEAVE_KINDS, MONEY_KINDS, REPORT_PERIODS, TIMED_REPORTS, requestLabel } from "../../../shared/choices.js";

const STATE = { waiting: "issued", approved: "open", declined: "overdue", cancelled: "closed" };
const day = d => fmt(d, "j M Y");
const what = x => (x.start_date ? `${day(x.start_date)} to ${day(x.end_date)}` : x.amount ? `MWK ${mwk(x.amount)}, to repay over ${x.months} month${x.months === 1 ? "" : "s"}` : "");

/** An approve or decline box, or a reply box, under someone else's request or report. */
function Answer({ url, field, label, buttons, done }) {
  const [text, setText] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function send(extra) {
    setBusy(true); setError("");
    try { await post(url, { [field]: text, ...extra }); done(); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <div className="field wide">
      <label>{label} <span className="opt">optional</span><textarea rows={2} value={text} onChange={e => setText(e.target.value)} /></label>
      {error && <div className="err" role="alert">{error}</div>}
      <div className="acts">{buttons.map(([name, extra, cls]) => <button key={name} type="button" className={`btn ${cls || ""}`} disabled={busy} onClick={() => send(extra)}>{name}</button>)}</div>
    </div>
  );
}

const Request = ({ x, who, children }) => (
  <li>
    <span className="who">{who && <Face id={x.user_id} name={x.name} />}<b>{who ? `${x.name}: ` : ""}{x.kind_label}</b> <Tag cls={STATE[x.status]}>{x.status_label}</Tag></span>
    <span className="dim">{[what(x), `sent ${day(x.created_at)}`].filter(Boolean).join(", ")}</span>
    {x.reason && <span>{lines(x.reason)}</span>}
    {x.decided_name && <span className="dim">{x.status_label} by {x.decided_name}{x.answer && `: ${x.answer}`}</span>}
    {children}
  </li>
);

export function Requests() {
  const u = useUser();
  const state = useLoad("/requests");
  const empty = { kind: "annual", start_date: "", end_date: "", amount: "", months: "", reason: "" };
  const form = useForm(empty);
  const [sent, setSent] = useState("");
  const leave = LEAVE_KINDS.includes(form.values.kind), money = MONEY_KINDS.includes(form.values.kind);
  const submit = e => form.submit(e, async v => {
    await post("/requests", v);
    form.setValues(empty); setSent("Sent. You will be told when it is answered."); state.reload();
  });
  async function cancel(x) {
    if (!confirm("Cancel this request?")) return;
    try { await post(`/requests/${x.id}/cancel`); } finally { state.reload(); }
  }
  return (
    <>
      <Head title="Requests" />
      {sent && <p className="msg success" role="status">{sent}</p>}
      <Loaded state={state}>{d => (
        <>
          {d.waiting && <section className="card"><h2>Waiting for your answer</h2>{d.waiting.length ? <ul className="plain">{d.waiting.map(x => (
            <Request key={x.id} x={x} who><Answer url={`/requests/${x.id}/decide`} field="answer" label="Your answer" done={state.reload}
              buttons={[["Approve", { status: "approved" }], ["Decline", { status: "declined" }, "quiet danger"]]} /></Request>
          ))}</ul> : <p className="dim">Nothing is waiting.</p>}</section>}
          {d.away?.length > 0 && <section className="card"><h2>Approved leave, now and coming</h2><ul className="plain">{d.away.map(x => (
            <li key={x.id}><b>{x.name}</b><span className="dim">{x.kind_label}, {what(x)}</span></li>
          ))}</ul></section>}
        </>
      )}</Loaded>
      <form className="card narrow-form" onSubmit={submit} noValidate>
        <h2>New request</h2>
        <p className="who"><Face id={u.id} name={u.name} size={56} /><span><b>Name:</b> {u.name} <span className="dim">({u.role_label})</span></span></p>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "kind", label: "Purpose", type: "select", options: REQUEST_KINDS.map(([v]) => [v, requestLabel(v, u.prefs.gender)]), required: true, noBlank: true },
          leave && { name: "start_date", label: "First day", type: "date", required: true },
          leave && { name: "end_date", label: "Last day", type: "date", required: true },
          money && { name: "amount", label: "Amount (MWK)", type: "number", required: true },
          money && { name: "months", label: "Months to repay", type: "number", step: "1", required: true },
          { name: "reason", label: leave ? "Reason" : "What is it for?", type: "textarea", required: !leave },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>{form.busy ? "Sending…" : "Send request"}</button></div>
      </form>
      <Loaded state={state}>{d => (
        <>
          <section className="card"><h2>My requests</h2>{d.mine.length ? <ul className="plain">{d.mine.map(x => (
            <Request key={x.id} x={x}>{x.status === "waiting" && <span className="acts"><button className="btn quiet" type="button" onClick={() => cancel(x)}>Cancel request</button></span>}</Request>
          ))}</ul> : <p className="dim">You have not sent any.</p>}</section>
          {d.answered?.length > 0 && <section className="card"><h2>Answered</h2><ul className="plain">{d.answered.map(x => <Request key={x.id} x={x} who />)}</ul></section>}
        </>
      )}</Loaded>
    </>
  );
}

const covers = x => ({
  week: () => `Week of ${day(x.start_date)}`,
  month: () => fmt(x.start_date, "F Y"),
  quarter: () => `Quarter ${Math.ceil(Number(x.start_date.slice(5, 7)) / 3)}, ${x.start_date.slice(0, 4)}`,
  year: () => x.start_date.slice(0, 4),
}[x.period]?.() || day(x.start_date));
const Report = ({ x, who, children }) => (
  <li>
    <span className="who">{who && <Face id={x.user_id} name={x.name} />}<b>{who ? `${x.name}: ` : ""}{x.period_label} report</b> <Tag cls={x.reviewed_at ? "open" : "issued"}>{x.reviewed_at ? "Read" : "Sent"}</Tag></span>
    <span className="dim">{covers(x)}</span>
    <span><b>{TIMED_REPORTS.includes(x.period) ? "Work done" : "Details"}</b><br />{lines(x.done)}</span>
    {x.problems && <span><b>Problems</b><br />{lines(x.problems)}</span>}
    {x.plans && <span><b>Next plans</b><br />{lines(x.plans)}</span>}
    {x.reviewed_name && <span className="dim">Read by {x.reviewed_name}{x.reply && `: ${x.reply}`}</span>}
    {children}
  </li>
);

export function Reports() {
  const u = useUser();
  const state = useLoad("/reports");
  const empty = { period: "week", date: "", done: "", problems: "", plans: "" };
  const form = useForm(empty);
  const [sent, setSent] = useState("");
  const today = state.data?.today || "";
  const submit = e => form.submit(e, async v => {
    await post("/reports", { ...v, date: v.date || today });
    form.setValues(empty); setSent(u.role === "it" ? "Sent to the administrator and partners." : "Sent. Everyone in the office has been told."); state.reload();
  });
  return (
    <>
      <Head title="Reports" />
      {sent && <p className="msg success" role="status">{sent}</p>}
      <form className="card narrow-form" onSubmit={submit} noValidate>
        <h2>Send a report</h2>
        <p className="dim">{u.role === "it" ? "The administrator and partners can read this report."
          : "Everyone in the office can read this report, so leave out anything private about a client."}</p>
        <Fields values={{ ...form.values, date: form.values.date || today }} set={form.set} errors={form.errors} spec={[
          { name: "period", label: "Kind of report", type: "select", options: opts(REPORT_PERIODS), required: true, noBlank: true },
          { name: "date", label: ({ week: "Any day in that week", month: "Any day in that month", quarter: "Any day in that quarter", year: "Any day in that year" })[form.values.period] || "Date", type: "date", required: true },
          { name: "done", label: TIMED_REPORTS.includes(form.values.period) ? "Work done" : "Details", type: "textarea", required: true },
          { name: "problems", label: "Problems", type: "textarea" },
          { name: "plans", label: "Next plans", type: "textarea" },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>{form.busy ? "Sending…" : "Send report"}</button></div>
      </form>
      <Loaded state={state}>{d => (
        <>
          {d.team && <section className="card"><h2>Reports from staff</h2>{d.team.length ? <ul className="plain">{d.team.map(x => (
            <Report key={x.id} x={x} who>{u.can.decidesRequests && !x.reviewed_at && <Answer url={`/reports/${x.id}/reply`} field="reply" label="Your reply" done={state.reload} buttons={[["Mark as read", {}]]} />}</Report>
          ))}</ul> : <p className="dim">None yet.</p>}</section>}
          <section className="card"><h2>My reports</h2>{d.mine.length ? <ul className="plain">{d.mine.map(x => <Report key={x.id} x={x} />)}</ul> : <p className="dim">You have not sent any.</p>}</section>
        </>
      )}</Loaded>
    </>
  );
}
