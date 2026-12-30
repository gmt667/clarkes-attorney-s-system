// Email, for every role: each person writes from their own company address.
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../api.js";
import { SIGNATURE } from "../../../shared/signature.js";
import { Fields, Head, Loaded, fmt, lines, useForm, useGo, useLoad } from "../ui.jsx";

const ABOUT = ["client", "case", "appointment", "invoice", "document"];
const WEBMAIL = domain => `https://${domain}/webmail`;

export function Email() {
  const [params] = useSearchParams();
  const about = ABOUT.find(k => params.get(k));
  const state = useLoad("/email");
  const draft = useLoad(about ? `/email/draft?${about}=${encodeURIComponent(params.get(about))}` : "/email/draft");
  return <Loaded state={state}>{d => <Loaded state={draft}>{start => <Compose key={params.toString()} d={d} start={start} about={about} id={about && params.get(about)} reload={state.reload} />}</Loaded>}</Loaded>;
}

function Compose({ d, start, about, id, reload }) {
  const go = useGo();
  const first = { to: start.to || "", cc: "", subject: start.subject || "", body: `${[start.dear && `Dear ${start.dear},`, start.text].filter(Boolean).join("\n\n")}${start.dear && !start.text ? "\n" : ""}${d.signature}`, copy: true };
  const form = useForm(first);
  const [files, setFiles] = useState([]), [attached, setAttached] = useState(start.attached);
  const [round, setRound] = useState(0);
  const submit = e => form.submit(e, async v => {
    const data = new FormData();
    for (const k of ["to", "cc", "subject", "body"]) data.append(k, v[k]);
    if (v.copy) data.append("copy", "1");
    if (attached) data.append(about, id);
    for (const f of files) data.append("files", f);
    await api("/email", { method: "POST", form: data });
    form.setValues({ ...first, to: "", subject: "", body: `\n${d.signature}` }); setFiles([]); setAttached(null); setRound(n => n + 1);
    reload();
    go("/email", `Sent to ${v.to}.`);
    window.scrollTo(0, 0);
  });
  const add = email => form.set("to", [form.values.to.trim().replace(/[,;]$/, ""), email].filter(Boolean).join(", "));
  if (!d.ready || !d.from) return (
    <><Head title="Email" /><p className="msg info">{d.from ? "Email is not set up on the server yet. Ask the administrator."
      : `Your account has no company email address ending in @${d.domain}. Ask the administrator to add it on the Staff page.`}</p></>
  );
  return (
    <>
      <Head title="Email" sub={`From ${d.from}`}><a className="btn quiet" href={WEBMAIL(d.domain)} target="_blank" rel="noopener noreferrer">Open my inbox</a></Head>
      <div className="cols">
        <form className="card email" onSubmit={submit} noValidate><h2>New email</h2>
          <Fields values={form.values} set={form.set} errors={{ ...form.errors, files: undefined }} spec={[
            { name: "to", label: "To", required: true, wide: true, autoComplete: "off", help: "More than one? Put a comma between them." },
            { name: "cc", label: "Copy to (Cc)", wide: true, autoComplete: "off" },
          ]} />
          {d.contacts.length > 0 && <div className="field add"><label htmlFor="e-client">Add a client</label>
            <select id="e-client" value="" onChange={e => add(e.target.value)}><option value="">Choose a client</option>{d.contacts.map(c => <option key={c.name + c.email} value={c.email}>{c.name}, {c.email}</option>)}</select></div>}
          <Fields values={form.values} set={form.set} errors={form.errors && { subject: form.errors.subject, body: form.errors.body }} spec={[
            { name: "subject", label: "Subject", required: true, wide: true },
            { name: "body", label: "Message", type: "textarea", required: true },
          ]} />
          <details className="signature"><summary>The firm's logo and signature are added under your message</summary>
            <div><img src="/signature-logo.png" width="180" alt="Clarkes Attorneys" /><p>{SIGNATURE}</p></div></details>
          {attached && <p className="attached">Attached: <b>{attached}</b> <button className="link" type="button" onClick={() => setAttached(null)}>Remove</button></p>}
          <div className={`field${form.errors?.files ? " bad" : ""}`}><label htmlFor="e-files">Attach files <span className="opt">optional</span></label>
            <input id="e-files" key={round} type="file" multiple onChange={e => setFiles([...e.target.files])} aria-describedby="e-files-help" />
            <small id="e-files-help">Up to 5 files, 15 MB together.</small>
            {form.errors?.files && <div className="err" role="alert">{form.errors.files}</div>}</div>
          <Fields values={form.values} set={form.set} spec={[{ name: "copy", label: "Send me a copy", type: "checkbox" }]} />
          <button className="btn" disabled={form.busy}>{form.busy ? "Sending…" : "Send"}</button>
          <p className="dim after">Replies go to {d.from}. Read them with Open my inbox, using your email password.</p>
        </form>
        <section className="card"><h2>Sent from here</h2>
          {d.sent.length ? <ul className="plain">{d.sent.map(e => <li key={e.id}><Link to={`/email/sent/${e.id}`}>{e.subject}</Link><span className="dim">{e.recipients}</span><span className="dim">{fmt(e.at, "j M Y, H:i")}</span></li>)}</ul>
            : <p className="dim">Nothing yet. Only you can see what you send.</p>}
        </section>
      </div>
    </>
  );
}

export function SentEmail() {
  const { id } = useParams();
  const state = useLoad(`/email/sent/${id}`);
  return <Loaded state={state}>{e => (
    <><Head title={e.subject} sub={`Sent ${fmt(e.at, "j F Y, H:i")}`}><Link className="btn quiet" to="/email">Back to email</Link></Head>
      <section className="card"><dl className="long"><div><dt>To</dt><dd>{e.recipients}</dd></div>{e.attachments && <div><dt>Attached</dt><dd>{lines(e.attachments)}</dd></div>}</dl>
        <p className="email-text">{e.body}</p></section></>
  )}</Loaded>;
}
