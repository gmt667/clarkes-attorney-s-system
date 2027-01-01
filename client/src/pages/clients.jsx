import { Link, useParams, useSearchParams } from "react-router";
import { post, put } from "../api.js";
import { DeleteForGood, Fields, Head, InvoicesTable, Loaded, MattersTable, Pages, lines, opts, useForm, useGo, useLoad, useUser } from "../ui.jsx";
import { CLIENT_KINDS } from "../../../shared/choices.js";

export function ClientList() {
  const u = useUser();
  const [params] = useSearchParams();
  const state = useLoad(`/clients?${params}`);
  return (
    <>
      <Head title="Clients">{u.can.managesClients && <Link className="btn" to="/clients/new">New client</Link>}</Head>
      <Loaded state={state}>{d => d.rows.length ? (
        <div className="card"><div className="scroll"><table>
          <thead><tr><th>Name</th><th>Type</th><th>Contact person</th><th>Phone</th><th className="n">Cases</th></tr></thead>
          <tbody>{d.rows.map(c => <tr key={c.id}><td><Link to={`/clients/${c.id}`}>{c.name}</Link></td><td>{c.kind_label}</td>
            <td>{c.contact_person}</td><td className="nowrap">{c.phone}</td><td className="n">{c.n}</td></tr>)}</tbody>
        </table></div><Pages data={d} /></div>
      ) : <p>No clients yet. Add the first one to start opening cases.</p>}</Loaded>
    </>
  );
}

export function ClientDetail() {
  const { id } = useParams();
  const u = useUser();
  const state = useLoad(`/clients/${id}`);
  const go = useGo();
  return (
    <Loaded state={state}>{({ client: c, matters, invoices }) => (
      <>
        <Head title={c.name}>
          {u.can.editsCases && <Link className="btn" to={`/cases/new?client=${c.id}`}>Open a case</Link>}
          {c.email && <Link className="btn quiet" to={`/email?client=${c.id}`}>Email</Link>}
          {u.can.managesClients && <Link className="btn quiet" to={`/clients/${c.id}/edit`}>Edit</Link>}
        </Head>
        <section className="card"><dl>
          <div><dt>Type</dt><dd>{c.kind_label}</dd></div>
          {c.contact_person && <div><dt>Contact person</dt><dd>{c.contact_person}</dd></div>}
          <div><dt>Phone</dt><dd>{c.phone || "Not given"}</dd></div>
          <div><dt>Email</dt><dd>{c.email || "Not given"}</dd></div>
          <div><dt>ID or registration no.</dt><dd>{c.id_number || "Not given"}</dd></div>
          <div><dt>Address</dt><dd>{c.address ? lines(c.address) : "Not given"}</dd></div>
        </dl>{c.notes && <p>{lines(c.notes)}</p>}</section>
        <section className="card"><h2>Cases</h2>{matters.length ? <MattersTable rows={matters} /> : <p className="dim">No cases yet.</p>}</section>
        {u.can.seesInvoices && <section className="card"><h2>Invoices</h2>{invoices.length ? <InvoicesTable rows={invoices} /> : <p className="dim">No invoices yet.</p>}</section>}
        {u.can.deletesRecords && <DeleteForGood key={c.id} url={`/clients/${c.id}/delete`} what="client" type={c.name}
          warning={`This deletes ${c.name}. A client with cases cannot be deleted until the cases are.`} done={() => go("/clients", "Client deleted.")} />}
      </>
    )}</Loaded>
  );
}

const EMPTY = { kind: "person", name: "", contact_person: "", phone: "", email: "", id_number: "", address: "", notes: "" };

export function ClientForm() {
  const { id } = useParams();
  const state = useLoad(id ? `/clients/${id}` : "/me");
  return <Loaded state={state}>{d => <ClientFormBody id={id} initial={id ? { ...EMPTY, ...d.client } : EMPTY} />}</Loaded>;
}

function ClientFormBody({ id, initial }) {
  const go = useGo();
  const form = useForm(initial);
  const submit = e => form.submit(e, async v => {
    const r = id ? await put(`/clients/${id}`, v) : await post("/clients", v);
    go(`/clients/${r.id}`, "Client saved.");
  });
  return (
    <>
      <Head title={id ? "Edit client" : "New client"} />
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "kind", label: "Type", type: "select", options: opts(CLIENT_KINDS), required: true, noBlank: true },
          { name: "name", label: "Full name", required: true, wide: true },
          { name: "contact_person", label: "Contact person", help: "For companies and organisations." },
          { name: "phone", label: "Phone" },
          { name: "email", label: "Email", type: "email" },
          { name: "id_number", label: "National ID or registration no." },
          { name: "address", label: "Address", type: "textarea" },
          { name: "notes", label: "Notes", type: "textarea" },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>Save</button><Link className="btn quiet" to={id ? `/clients/${id}` : "/clients"}>Cancel</Link></div>
      </form>
    </>
  );
}
