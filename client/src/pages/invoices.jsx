import { useCallback } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { post, put } from "../api.js";
import { Fields, Head, InvoicesTable, Loaded, Pages, Share, Tabs, fmt, lines, mwk, opts, trimNum, useFirm, useForm, useGo, useLoad, useUser } from "../ui.jsx";
import { PAY_METHODS } from "../../../shared/choices.js";
import { localDate } from "../../../shared/time.js";

export function InvoiceList() {
  const u = useUser();
  const [params] = useSearchParams();
  const state = useLoad(`/invoices?${params}`);
  return (
    <>
      <Head title="Invoices">{u.can.managesInvoices && <Link className="btn" to="/invoices/new">New invoice</Link>}</Head>
      <Loaded state={state}>{d => (
        <>
          <Tabs name="show" current={d.show} items={[["all", "All"], ["paid", "Paid"], ["unpaid", "Unpaid"], ["overdue", "Overdue"], ["draft", "Draft"]]} />
          {d.rows.length ? <div className="card"><InvoicesTable rows={d.rows} />
            {Number(d.owed) > 0 && <p className="sum">Balance of these invoices: <b>MWK {mwk(d.owed)}</b></p>}<Pages data={d} /></div>
            : <p>No invoices to show.</p>}
        </>
      )}</Loaded>
    </>
  );
}

export function InvoiceDetail() {
  const { id } = useParams();
  const state = useLoad(`/invoices/${id}`);
  return <Loaded state={state}>{d => <InvoiceView inv={d.invoice} reload={state.reload} />}</Loaded>;
}

function InvoiceView({ inv, reload }) {
  const u = useUser(), firm = useFirm(), go = useGo();
  const pdfFile = useCallback(() => invoiceFile(inv), [inv.id, inv.status, inv.paid]); // a new PDF when a payment is added
  async function act(action, question) {
    if (!confirm(question)) return;
    try { const r = await post(`/invoices/${inv.id}/${action}`); go(`/invoices/${inv.id}`, r.message || undefined); reload(); }
    catch (e) { go(`/invoices/${inv.id}`, e.message, "error"); }
  }
  return (
    <>
      <Head title={inv.number}>
        {u.can.managesInvoices && inv.status === "draft" && <>
          <button className="btn" type="button" onClick={() => act("issue", "Issue this invoice? It cannot be edited afterwards.")}>Issue invoice</button>
          <Link className="btn quiet" to={`/invoices/${inv.id}/edit`}>Edit</Link></>}
        {inv.status === "issued" && <Link className="btn quiet" to={`/email?invoice=${inv.id}`}>Email it</Link>}
        <a className="btn quiet" href={`/api/invoices/${inv.id}/pdf`} download>Download PDF</a>
        <button className="btn quiet" type="button" onClick={() => window.print()}>Print</button>
        {u.can.managesInvoices && inv.status !== "void" && !inv.payments.length &&
          <button className="btn quiet danger" type="button" onClick={() => act("void", "Cancel this invoice? This cannot be undone.")}>Cancel invoice</button>}
      </Head>
      <article className="card invoice">
        {inv.status !== "issued" && <p className="stamp">{inv.state_label}</p>}
        <div className="top">
          <div><img className="invoice-logo" src="/logo-full.svg" alt={firm.name} width="300" height="80" /><strong className="firm">{firm.name}</strong>
            <p>{lines(firm.address)}<br />{firm.phone}<br />{firm.email}{firm.tax_number && <><br />TPIN {firm.tax_number}</>}</p></div>
          <dl>
            <div><dt>Invoice</dt><dd>{inv.number}</dd></div>
            <div><dt>Date</dt><dd>{fmt(inv.date, "j F Y")}</dd></div>
            <div><dt>Payment due</dt><dd>{fmt(inv.due, "j F Y")}</dd></div>
            <div><dt>File no.</dt><dd>{inv.matter_number}</dd></div>
          </dl>
        </div>
        <p><span className="dim">To</span><br /><strong>{inv.client_name}</strong>{inv.client_address && <><br />{lines(inv.client_address)}</>}</p>
        <p><span className="dim">For</span><br />{inv.matter_title}</p>
        <div className="scroll"><table>
          <thead><tr><th>Description</th><th className="n">Quantity</th><th className="n">Rate (MWK)</th><th className="n">Amount (MWK)</th></tr></thead>
          <tbody>{inv.lines.map(l => <tr key={l.id}><td>{l.description}</td><td className="n">{trimNum(l.quantity)}</td><td className="n">{mwk(l.rate)}</td><td className="n">{mwk(l.total)}</td></tr>)}</tbody>
          <tfoot>
            {Number(inv.vat_rate) > 0 && <><tr><td colSpan={3} className="n">Subtotal</td><td className="n">{mwk(inv.subtotal)}</td></tr>
              <tr><td colSpan={3} className="n">VAT {trimNum(inv.vat_rate)}%</td><td className="n">{mwk(inv.vat)}</td></tr></>}
            <tr className="tot"><td colSpan={3} className="n">Total</td><td className="n">{mwk(inv.total)}</td></tr>
            {Number(inv.paid) > 0 && <><tr><td colSpan={3} className="n">Paid</td><td className="n">{mwk(inv.paid)}</td></tr>
              <tr className="tot"><td colSpan={3} className="n">Balance</td><td className="n">{mwk(inv.balance)}</td></tr></>}
          </tfoot>
        </table></div>
        {inv.notes && <p>{lines(inv.notes)}</p>}
        {firm.payment_details && <p><span className="dim">How to pay</span><br />{lines(firm.payment_details)}</p>}
      </article>
      {inv.status === "issued" && <Share title="Send to the client" subject={`${firm.name}: invoice ${inv.number}`} text={invoiceMessage(inv, firm)}
        email={inv.client_email} phone={inv.client_phone} file={pdfFile}
        note="On a phone, Facebook and more sends the PDF itself. Elsewhere, use Download PDF and attach the file to the email or chat." />}
      {inv.status === "issued" && <section className="card noprint"><h2>Payments</h2>
        {inv.payments.length ? <div className="scroll"><table>
          <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="n">Amount (MWK)</th></tr></thead>
          <tbody>{inv.payments.map(p => <tr key={p.id}><td>{fmt(p.date, "j M Y")}</td><td>{p.method_label}</td><td>{p.reference}</td><td className="n">{mwk(p.amount)}</td></tr>)}</tbody>
        </table></div> : <p className="dim">No payments yet.</p>}
        {u.can.managesInvoices && Number(inv.balance) > 0 && <PaymentForm inv={inv} reload={reload} />}
      </section>}
    </>
  );
}

function PaymentForm({ inv, reload }) {
  const go = useGo();
  const form = useForm({ amount: inv.balance, date: localDate(), method: "bank", reference: "" });
  const submit = e => form.submit(e, async v => { await post(`/invoices/${inv.id}/payments`, v); go(`/invoices/${inv.id}`, "Payment recorded."); reload(); });
  return (
    <form className="sub" onSubmit={submit} noValidate><h3>Record a payment</h3>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[
        { name: "amount", label: "Amount (MWK)", type: "number", required: true },
        { name: "date", label: "Date", type: "date", required: true },
        { name: "method", label: "Method", type: "select", options: opts(PAY_METHODS), required: true, noBlank: true },
        { name: "reference", label: "Reference" },
      ]} />
      <button className="btn" disabled={form.busy}>Record payment</button>
    </form>
  );
}

export function InvoiceForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const state = useLoad(id ? `/invoices/${id}?form=1` : "/invoices/options");
  return (
    <Loaded state={state}>{d => {
      if (id && d.invoice.status !== "draft") return <><Head title={`Edit ${d.invoice.number}`} />
        <p className="msg error">An issued invoice cannot be changed. Cancel it and make a new one. <Link to={`/invoices/${id}`}>Back to the invoice</Link></p></>;
      if (id && !d.options) return <Head title="You do not have access to this page" />;
      const blank = { id: "", description: "", quantity: "1", rate: "" };
      const initial = id
        ? { matter_id: String(d.invoice.matter_id), date: d.invoice.date, due: d.invoice.due, vat_rate: trimNum(d.invoice.vat_rate), notes: d.invoice.notes,
            lines: [...d.invoice.lines.map(l => ({ id: l.id, description: l.description, quantity: trimNum(l.quantity), rate: l.rate })), blank] }
        : { matter_id: params.get("case") || "", ...d.defaults, vat_rate: trimNum(d.defaults.vat_rate), notes: "", lines: [blank] };
      return <InvoiceFormBody id={id} number={d.invoice?.number} initial={initial} matters={id ? d.options.matters : d.matters} />;
    }}</Loaded>
  );
}

function InvoiceFormBody({ id, number, initial, matters }) {
  const navigate = useNavigate();
  const form = useForm(initial);
  const { values, set, errors } = form;
  const setLine = (i, k, v) => set("lines", values.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const lineErr = (i, k) => errors?.line_errors?.[values.lines.filter(l => !l.delete && [l.description, l.rate].some(x => String(x ?? "").trim())).indexOf(values.lines[i])]?.[k];
  const submit = e => form.submit(e, async v => {
    const r = id ? await put(`/invoices/${id}`, v) : await post("/invoices", v);
    navigate(`/invoices/${r.id}`);
  });
  return (
    <>
      <Head title={id ? `Edit ${number}` : "New invoice"} />
      <form className="card" onSubmit={submit} noValidate>
        <Fields values={values} set={set} errors={errors} spec={[
          { name: "matter_id", label: "Case", type: "select", options: matters, required: true },
          { name: "date", label: "Date", type: "date", required: true },
          { name: "due", label: "Payment due", type: "date", required: true },
          { name: "vat_rate", label: "VAT (%)", type: "number", required: true },
          { name: "notes", label: "Note to client", type: "textarea" },
        ]} />
        <h2>Work and charges</h2>
        {errors?.lines && <div className="msg error" role="alert">{errors.lines}</div>}
        <div id="lines">{values.lines.map((l, i) => (
          <div className="line" key={i} style={l.delete ? { opacity: 0.5 } : undefined}>
            {[["description", "Description", "text"], ["quantity", "Quantity", "number"], ["rate", "Rate (MWK)", "number"]].map(([k, lbl, type]) => (
              <div className={`field${lineErr(i, k) ? " bad" : ""}`} key={k}>
                <label htmlFor={`line-${i}-${k}`}>{lbl}</label>
                <input id={`line-${i}-${k}`} type={type} step={type === "number" ? "0.01" : undefined} value={l[k]} disabled={l.delete}
                  onChange={e => setLine(i, k, e.target.value)} />
                {lineErr(i, k) && <div className="err">{lineErr(i, k)}</div>}
              </div>
            ))}
            {l.id ? <label className="rm"><input type="checkbox" checked={Boolean(l.delete)} onChange={e => setLine(i, "delete", e.target.checked)} /> Remove</label> : <span />}
          </div>
        ))}</div>
        <button type="button" className="btn quiet" onClick={() => set("lines", [...values.lines, { id: "", description: "", quantity: "1", rate: "" }])}>Add another line</button>
        <div className="acts"><button className="btn" disabled={form.busy}>Save draft</button><Link className="btn quiet" to={id ? `/invoices/${id}` : "/invoices"}>Cancel</Link></div>
      </form>
    </>
  );
}

/** The PDF as a file the phone's Share menu can attach. */
async function invoiceFile(inv) {
  const res = await fetch(`/api/invoices/${inv.id}/pdf`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("PDF not available");
  return new File([await res.blob()], `Invoice ${inv.number.replace(/[^\w.-]+/g, "-")}.pdf`, { type: "application/pdf" });
}

/** The invoice as a message for email, WhatsApp or SMS. To send the invoice itself, use Print or save as PDF and attach the file. */
function invoiceMessage(inv, firm) {
  const paid = Number(inv.paid) > 0;
  return [
    `Dear ${inv.client_name},`,
    "",
    `Please find our invoice ${inv.number} dated ${fmt(inv.date, "j F Y")} for ${inv.matter_title} (our file ${inv.matter_number}).`,
    "",
    `Total: MWK ${mwk(inv.total)}`,
    ...(paid ? [`Paid: MWK ${mwk(inv.paid)}`, `Balance: MWK ${mwk(inv.balance)}`] : []),
    `Payment due by: ${fmt(inv.due, "j F Y")}`,
    ...(firm.payment_details ? ["", "How to pay:", firm.payment_details] : []),
    "",
    `For any questions, contact ${[firm.phone, firm.email].filter(Boolean).join(" or ") || "us"}.`,
    "",
    firm.name,
  ].join("\n");
}
