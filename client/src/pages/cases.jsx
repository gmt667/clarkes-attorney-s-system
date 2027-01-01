import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { post, put } from "../api.js";
import { Agenda, DeleteForGood, Fields, Head, InvoicesTable, Loaded, MattersTable, Pages, Tag, fmt, lines, opts, useForm, useGo, useLoad, useUser } from "../ui.jsx";
import { AREAS, MATTER_STATUS, isLawyer } from "../../../shared/choices.js";

export function MatterList() {
  const u = useUser();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const state = useLoad(`/matters?${params}`);
  const filter = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    navigate(`?${new URLSearchParams([...f.entries()].filter(([, v]) => v !== ""))}`);
  };
  return (
    <>
      <Head title={(isLawyer(u.role) || u.role === "intern") ? "My cases" : "Cases"}>{u.can.editsCases && <Link className="btn" to="/cases/new">Open a case</Link>}</Head>
      <Loaded state={state}>{d => (
        <>
          <form className="card bar" onSubmit={filter} key={params.toString()}>
            <div className="field"><label htmlFor="fq">Name or number</label><input id="fq" name="q" defaultValue={d.q} /></div>
            <div className="field"><label htmlFor="fs">Status</label><select id="fs" name="status" defaultValue={d.status}>
              <option value="all">All</option>{MATTER_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div className="field"><label htmlFor="fa">Practice area</label><select id="fa" name="area" defaultValue={d.area}>
              <option value="">All</option>{AREAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <button className="btn quiet">Filter</button>
          </form>
          {d.rows.length ? <div className="card"><MattersTable rows={d.rows} /><Pages data={d} /></div>
            : <p>No cases match.{(isLawyer(u.role) || u.role === "intern") && " You see the cases you lead or are on the team for."}</p>}
        </>
      )}</Loaded>
    </>
  );
}

export function MatterDetail() {
  const { id } = useParams();
  const u = useUser();
  const state = useLoad(`/matters/${id}`);
  const go = useGo();
  return (
    <Loaded state={state}>{d => {
      const m = d.matter;
      return (
        <>
          <Head title={m.title}>
            {u.can.editsCases && <><Link className="btn" to={`/dates/new?case=${m.id}`}>Add a date</Link><Link className="btn quiet" to={`/cases/${m.id}/edit`}>Edit</Link></>}
            {u.can.managesInvoices && <Link className="btn quiet" to={`/invoices/new?case=${m.id}`}>New invoice</Link>}
            <Link className="btn quiet" to={`/email?case=${m.id}`}>Email the client</Link>
          </Head>
          <section className="card"><dl>
            <div><dt>File no.</dt><dd>{m.number} <Tag cls={m.status}>{m.status_label}</Tag></dd></div>
            <div><dt>Client</dt><dd><Link to={`/clients/${m.client_id}`}>{m.client_name}</Link></dd></div>
            <div><dt>Practice area</dt><dd>{m.area_label}</dd></div>
            <div><dt>Lead lawyer</dt><dd>{m.lead_name}</dd></div>
            {m.team.length > 0 && <div><dt>Team</dt><dd>{m.team.map(t => t.name).join(", ")}</dd></div>}
            <div><dt>Opened</dt><dd>{fmt(m.opened, "j F Y")}</dd></div>
            {m.closed && <div><dt>Closed</dt><dd>{fmt(m.closed, "j F Y")}</dd></div>}
            {m.opposing_party && <div><dt>Opposing party</dt><dd>{m.opposing_party}</dd></div>}
            {m.opposing_counsel && <div><dt>Opposing counsel</dt><dd>{m.opposing_counsel}</dd></div>}
            {m.court && <div><dt>Court</dt><dd>{m.court}</dd></div>}
            {m.court_number && <div><dt>Court cause no.</dt><dd>{m.court_number}</dd></div>}
          </dl>{m.description && <p>{lines(m.description)}</p>}</section>
          {u.can.seesCaseWork && <div className="cols even">
            <div>
              <section className="card"><h2>Dates</h2>{d.events.length ? <Agenda rows={d.events} /> : <p className="dim">No dates yet.</p>}</section>
              <Documents matter={m} docs={d.documents} />
            </div>
            <div><Notes matter={m} notes={d.notes} reload={state.reload} /></div>
          </div>}
          {u.can.seesInvoices && <section className="card"><h2>Invoices</h2>{d.invoices.length ? <InvoicesTable rows={d.invoices} /> : <p className="dim">No invoices yet.</p>}</section>}
          {u.can.deletesRecords && <DeleteForGood key={m.id} url={`/matters/${m.id}/delete`} what="case" type={m.number}
            warning={`This deletes case ${m.number} with its documents, notes, dates and draft invoices.`} done={() => go("/cases", "Case deleted.")} />}
        </>
      );
    }}</Loaded>
  );
}

function Documents({ matter, docs }) {
  return (
    <section className="card" id="documents"><h2>Documents</h2>
      <ul className="plain">{docs.length ? docs.map(d => (
        <li key={d.id}><Link to={`/documents/${d.id}`}>{d.title}</Link>
          <span className="dim">{d.kind_label}{d.original_name ? `, ${d.original_name}` : ""}, {fmt(d.changed_at, "j M Y")}, {d.changed_by_name}</span></li>
      )) : <li className="dim">No documents yet.</li>}</ul>
      <div className="acts sub">
        <Link className="btn quiet" to={`/documents/new?kind=letter&case=${matter.id}`}>New letter</Link>
        <Link className="btn quiet" to={`/documents/new?kind=sheet&case=${matter.id}`}>New spreadsheet</Link>
        <Link className="btn quiet" to={`/documents/upload?case=${matter.id}`}>Upload or import</Link>
      </div>
    </section>
  );
}

function Notes({ matter, notes, reload }) {
  const form = useForm({ text: "" });
  const submit = e => form.submit(e, async v => { await post(`/matters/${matter.id}/notes`, v); form.setValues({ text: "" }); reload(); });
  return (
    <section className="card" id="notes"><h2>Notes</h2>
      <form onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[{ name: "text", label: "New note", type: "textarea", required: true }]} />
        <button className="btn quiet" disabled={form.busy}>Add note</button>
      </form>
      <ul className="plain notes">{notes.map(n => <li key={n.id}><p>{lines(n.text)}</p><span className="dim">{n.author_name}, {fmt(n.created_at, "j M Y, H:i")}</span></li>)}</ul>
    </section>
  );
}

export function MatterForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const u = useUser();
  const state = useLoad(id ? `/matters/${id}?form=1` : "/matters/options");
  return (
    <Loaded state={state}>{d => {
      const initial = id
        ? { ...d.matter, client_id: String(d.matter.client_id), lead_id: String(d.matter.lead_id), team: d.matter.team.map(t => String(t.id)) }
        : { title: "", client_id: params.get("client") || "", area: "litigation", lead_id: !["admin"].includes(u.role) ? String(u.id) : "",
            opposing_party: "", opposing_counsel: "", court: "", court_number: "", opened: d.today, description: "", team: [] };
      return <MatterFormBody id={id} initial={initial} options={id ? d.options : d} />;
    }}</Loaded>
  );
}

function MatterFormBody({ id, initial, options }) {
  const go = useGo();
  const form = useForm(initial);
  const submit = e => form.submit(e, async v => {
    if (id) { await put(`/matters/${id}`, v); go(`/cases/${id}`, "Case saved."); }
    else { const r = await post("/matters", v); go(`/cases/${r.id}`, `Case opened. The file number is ${r.number}.`); }
  });
  return (
    <>
      <Head title={id ? "Edit case" : "Open a new case"} />
      {!id && <p className="msg info">Before opening a case, run a <Link to="/conflict-check">conflict check</Link> on the client and the other side.
        A new client must be <Link to="/clients/new">added first</Link>.</p>}
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "title", label: "Case title", required: true, wide: true, help: "For example: Banda v Phiri, or Lease review" },
          { name: "client_id", label: "Client", type: "select", options: options.clients, required: true },
          { name: "area", label: "Practice area", type: "select", options: opts(AREAS), required: true, noBlank: true },
          id && { name: "status", label: "Status", type: "select", options: opts(MATTER_STATUS), required: true, noBlank: true },
          { name: "lead_id", label: "Lead lawyer", type: "select", options: options.lawyers, required: true },
          { name: "opposing_party", label: "Opposing party" },
          { name: "opposing_counsel", label: "Opposing counsel" },
          { name: "court", label: "Court" },
          { name: "court_number", label: "Court cause no." },
          { name: "opened", label: "Opened", type: "date", required: true },
          { name: "description", label: "Summary", type: "textarea" },
          { name: "team", label: "Other lawyers and interns with access", type: "checks", options: options.team },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>Save</button><Link className="btn quiet" to={id ? `/cases/${id}` : "/cases"}>Cancel</Link></div>
      </form>
    </>
  );
}
