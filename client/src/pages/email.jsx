// Email, for every role: each person writes from their own company address.
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../api.js";
import { SIGNATURE } from "../../../shared/signature.js";
import { Fields, Head, Loaded, fmt, lines, useForm, useGo, useLoad } from "../ui.jsx";

const ABOUT = ["client", "case", "appointment", "invoice", "document", "reply"];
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
  const first = { to: start.to || "", cc: "", subject: start.subject || "", body: `${[start.dear && `Dear ${start.dear},`, start.text].filter(Boolean).join("\n\n")}${start.dear && !start.text ? "\n" : ""}${d.signature}${start.quoted ? `\n\n${start.quoted}` : ""}`, copy: true };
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
      <Head title="Email" sub={`From ${d.from}`}><Link className="btn quiet" to="/email/inbox">Inbox</Link></Head>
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
          <details className="signature" open><summary>The firm's logo and signature are added under your message</summary>
            <div><img src="/signature-logo.png" width="180" alt="Clarkes Attorneys" /><p>{SIGNATURE}</p></div></details>
          {attached && <p className="attached">Attached: <b>{attached}</b> <button className="link" type="button" onClick={() => setAttached(null)}>Remove</button></p>}
          <div className={`field${form.errors?.files ? " bad" : ""}`}><label htmlFor="e-files">Attach files <span className="opt">optional</span></label>
            <input id="e-files" key={round} type="file" multiple onChange={e => setFiles([...e.target.files])} aria-describedby="e-files-help" />
            <small id="e-files-help">Up to 5 files, 15 MB together.</small>
            {form.errors?.files && <div className="err" role="alert">{form.errors.files}</div>}</div>
          <Fields values={form.values} set={form.set} spec={[{ name: "copy", label: "Send me a copy", type: "checkbox" }]} />
          <button className="btn" disabled={form.busy}>{form.busy ? "Sending…" : "Send"}</button>
          <p className="dim after">Replies go to {d.from}. Read them in your Inbox.</p>
        </form>
        <section className="card"><h2>Sent from here</h2>
          {d.sent.length ? <ul className="plain">{d.sent.map(e => <li key={e.id}><Link to={`/email/sent/${e.id}`}>{e.subject}</Link><span className="dim">{e.recipients}</span><span className="dim">{fmt(e.at, "j M Y, H:i")}</span></li>)}</ul>
            : <p className="dim">Nothing yet. Only you can see what you send.</p>}
        </section>
      </div>
    </>
  );
}

const Logo = () => <img className="firm-logo" src="/signature-logo.png" width="180" alt="Clarkes Attorneys" />;

export function SentEmail() {
  const { id } = useParams();
  const state = useLoad(`/email/sent/${id}`);
  return <Loaded state={state}>{e => (
    <><Head title={e.subject} sub={`Sent ${fmt(e.at, "j F Y, H:i")}`}><Link className="btn quiet" to="/email">Back to email</Link></Head>
      <section className="card"><dl className="long"><div><dt>To</dt><dd>{e.recipients}</dd></div>{e.attachments && <div><dt>Attached</dt><dd>{lines(e.attachments)}</dd></div>}</dl>
        <p className="email-text">{e.body}</p><Logo /><p className="email-text dim">{SIGNATURE}</p></section></>
  )}</Loaded>;
}

// The person's own inbox. The email password is typed by them, once in each sign-in.
export function Inbox() {
  const state = useLoad("/inbox");
  return <Loaded state={state}>{d => {
    const webmail = <a className="btn quiet" href={WEBMAIL(d.domain)} target="_blank" rel="noopener noreferrer">Webmail</a>;
    const head = <Head title="Inbox" sub={d.address}><Link className="btn" to="/email">Write an email</Link>
      {d.connected && <button type="button" className="btn quiet" onClick={state.reload}>Check for new mail</button>}{webmail}</Head>;
    if (!d.address || !d.ready) return <>{head}<p className="msg info">{d.ready ? `Your account has no company email address ending in @${d.domain}. Ask the administrator to add it.` : "The inbox is not set up on the server."}</p></>;
    if (!d.connected) return <>{head}<Connect address={d.address} done={state.reload} /></>;
    return (
      <>{head}
        <section className="card">
          {d.rows.length ? <ul className="plain inbox">{d.rows.map(m => (
            <li key={m.uid} className={m.read ? "" : "unread"}><Link to={`/email/inbox/${m.uid}`}>{m.subject}</Link>
              <span className="dim">{m.from}</span><span className="dim">{m.at && fmt(m.at, "j M Y, H:i")}{!m.read && " · New"}</span></li>))}</ul>
            : <p className="dim">Your inbox is empty.</p>}
          {d.total > d.rows.length && <p className="dim">The newest {d.rows.length} of {d.total}. Older ones are in Webmail.</p>}
          <p><button type="button" className="link" onClick={async () => { await api("/inbox/disconnect", { method: "POST" }); state.reload(); }}>Disconnect my inbox</button></p>
        </section>
      </>
    );
  }}</Loaded>;
}

function Connect({ address, done }) {
  const form = useForm({ password: "" });
  return (
    <form className="card" onSubmit={e => form.submit(e, async v => { await api("/inbox/connect", { method: "POST", body: v }); done(); })} noValidate>
      <h2>Connect your inbox</h2>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[{ name: "password", label: `Email password for ${address}`, type: "password", required: true, wide: true, autoComplete: "off",
        help: "The one for your mailbox, which may not be the one for this system. It is forgotten when you sign out." }]} />
      <button className="btn" disabled={form.busy}>{form.busy ? "Connecting…" : "Show my inbox"}</button>
    </form>
  );
}

export function InboxMessage() {
  const { uid } = useParams();
  const state = useLoad(`/inbox/${uid}`);
  return <Loaded state={state}>{m => (
    <><Head title={m.subject} sub={m.at && fmt(m.at, "j F Y, H:i")}><Link className="btn" to={`/email?reply=${uid}`}>Reply</Link><Link className="btn quiet" to="/email/inbox">Back to inbox</Link></Head>
      <section className="card"><dl className="long"><div><dt>From</dt><dd>{m.from}</dd></div><div><dt>To</dt><dd>{m.to}</dd></div>{m.cc && <div><dt>Cc</dt><dd>{m.cc}</dd></div>}
        {m.files.length > 0 && <div><dt>Attached</dt><dd>{m.files.map((f, i) => <div key={i}><a href={`/api/inbox/${uid}/files/${i}`} download>{f.name}</a> <span className="dim">{Math.max(1, Math.round(f.size / 1024))} KB</span></div>)}</dd></div>}</dl>
        {m.files.length > 0 && <p className="dim">Open an attachment only if you expected it.</p>}
        <p className="email-text">{m.text || "This message has no words in it."}</p>{m.logo && <Logo />}</section></>
  )}</Loaded>;
}
