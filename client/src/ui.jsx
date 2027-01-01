// Building blocks shared by the pages.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { api, ApiError, post } from "./api.js";
import { fmt, mwk, trimNum } from "../../shared/time.js";

export const Session = createContext(null);
export const useSession = () => useContext(Session);
export const useUser = () => useContext(Session).user;
export const useFirm = () => useContext(Session).firm;
export { fmt, mwk, trimNum };

/** Loads JSON from the API; reload() fetches again. */
export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => {
    let live = true;
    api(path).then(data => live && setState({ data, error: null }), error => live && setState({ data: null, error }));
    return () => { live = false; };
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/** Shows the page once its data is here, or the right message if it cannot be shown. */
export function Loaded({ state, children }) {
  if (state.error) {
    if (state.error.status === 403) return <Denied />;
    if (state.error.status === 404) return <NotFound />;
    return <p className="msg error" role="alert">{state.error.message}</p>;
  }
  if (!state.data) return <p className="loading">Loading…</p>;
  return children(state.data);
}

export function Denied() {
  const u = useUser();
  return <><Head title="You do not have access to this page" /><p>Your role is {u?.role_label}. Ask the administrator or a partner if you need this page for your work.</p></>;
}
export function NotFound() {
  return <><Head title="Not found" /><p>This page does not exist, or you do not have access to it.</p></>;
}

export function Head({ title, sub, children }) {
  useEffect(() => { document.title = `${title} | ${document.title.split(" | ").pop()}`; }, [title]);
  return <div className="head"><div><h1>{title}</h1>{sub && <p className="dim sub-title">{sub}</p>}</div><div className="acts">{children}</div></div>;
}

/** Navigates and shows a short message on the next page. */
export function useGo() {
  const navigate = useNavigate();
  return (to, flash, kind = "success") => navigate(to, { state: flash ? { flash, kind } : undefined });
}

export function Flash() {
  const { state, key } = useLocation();
  const [shown, setShown] = useState(null);
  useEffect(() => { setShown(state?.flash ? state : null); }, [key, state]);
  if (!shown) return null;
  return <p className={`msg ${shown.kind}`} role="status">{shown.flash}</p>;
}

export const Tag = ({ cls, children }) => <span className={`tag ${cls}`}>{children}</span>;
export const lines = text => String(text || "").split("\n").map((l, i, a) => <span key={i}>{l}{i < a.length - 1 && <br />}</span>);

export function Pages({ data }) {
  const [params] = useSearchParams();
  if (!data || data.pages <= 1) return null;
  const at = n => { const p = new URLSearchParams(params); p.set("page", n); return `?${p}`; };
  return (
    <nav className="pages" aria-label="Pages">
      {data.page > 1 && <Link to={at(data.page - 1)}>Previous</Link>}
      <span>Page {data.page} of {data.pages}</span>
      {data.page < data.pages && <Link to={at(data.page + 1)}>Next</Link>}
    </nav>
  );
}

export function Tabs({ name, current, items }) {
  return (
    <nav className="tabs" aria-label="Show">
      {items.map(([v, l]) => <Link key={v} to={`?${name}=${v}`} className={current === v ? "current" : ""}>{l}</Link>)}
    </nav>
  );
}

// ---- Tables used on several pages

export function MattersTable({ rows }) {
  return (
    <div className="scroll"><table>
      <thead><tr><th>File no.</th><th>Case</th><th>Client</th><th>Practice area</th><th>Lead lawyer</th><th>Status</th></tr></thead>
      <tbody>{rows.map(m => (
        <tr key={m.id}><td className="nowrap">{m.number}</td><td><Link to={`/cases/${m.id}`}>{m.title}</Link></td><td>{m.client_name}</td>
          <td>{m.area_label}</td><td>{m.lead_name}</td><td><Tag cls={m.status}>{m.status_label}</Tag></td></tr>
      ))}</tbody>
    </table></div>
  );
}

export function InvoicesTable({ rows }) {
  return (
    <div className="scroll"><table>
      <thead><tr><th>Invoice</th><th>Client</th><th>Case</th><th>Due</th><th className="n">Total (MWK)</th><th className="n">Balance (MWK)</th><th>Status</th></tr></thead>
      <tbody>{rows.map(i => (
        <tr key={i.id}><td><Link to={`/invoices/${i.id}`}>{i.number}</Link></td><td>{i.client_name}</td><td>{i.matter_title}</td>
          <td>{fmt(i.due, "j M Y")}</td><td className="n">{mwk(i.total)}</td><td className="n">{mwk(i.balance)}</td>
          <td><Tag cls={i.state}>{i.state_label}</Tag></td></tr>
      ))}</tbody>
    </table></div>
  );
}

export function Agenda({ rows, showCase }) {
  return (
    <ul className="agenda">{rows.map(e => (
      <li key={e.id} className={e.done ? "done" : e.overdue ? "late" : ""}>
        <time dateTime={e.start}><b>{fmt(e.start, "D j M")}</b> {fmt(e.start, "H:i")}</time>
        <div><Link to={`/dates/${e.id}`}>{e.title}</Link>
          <span className="dim">{e.kind_label}{showCase && `, ${[e.matter_number, e.matter_title].filter(Boolean).join(" ")}`}{e.place && `, ${e.place}`}. {e.assigned_name}</span>
          {e.outcome && <span>{lines(e.outcome)}</span>}</div>
      </li>
    ))}</ul>
  );
}

// ---- Forms

/**
 * Renders form fields from a list of specs and keeps their values in one object.
 * spec: { name, label, type, options: [[value, label]] or [{id, name}], required, help, wide }
 */
const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z";

/** A password box with an eye button that shows or hides what was typed. */
function PasswordInput(props) {
  const [shown, setShown] = useState(false);
  const label = shown ? "Hide password" : "Show password";
  return (
    <div className="pw">
      <input {...props} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" aria-label={label} title={label} aria-pressed={shown} onClick={() => setShown(!shown)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={EYE} />{shown && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  );
}

export function Fields({ spec, values, set, errors }) {
  const e = errors || {};
  return (
    <>
      {e._ && <div className="msg error" role="alert">{e._}</div>}
      <div className="fields">
        {spec.filter(Boolean).map(f => {
          const id = `f-${f.name}`, err = e[f.name], v = values[f.name] ?? "";
          const type = f.type || "text";
          const cls = ["field", type === "checkbox" && "tick", (type === "textarea" || f.wide || type === "checks") && "wide", err && "bad"].filter(Boolean).join(" ");
          const opts = (f.options || []).map(o => (Array.isArray(o) ? o : [String(o.id), o.name]));
          const aria = { "aria-invalid": err ? true : undefined, "aria-describedby": err ? `${id}-err` : f.help ? `${id}-help` : undefined };
          let input;
          if (type === "textarea") input = <textarea id={id} rows={3} value={v} onChange={ev => set(f.name, ev.target.value)} {...aria} />;
          else if (type === "select") input = (
            <select id={id} value={String(v)} onChange={ev => set(f.name, ev.target.value)} {...aria}>
              {!f.noBlank && <option value="">---------</option>}
              {opts.map(([ov, ol]) => <option key={ov} value={ov}>{ol}</option>)}
            </select>
          );
          else if (type === "checkbox") input = <input id={id} type="checkbox" checked={Boolean(v)} onChange={ev => set(f.name, ev.target.checked)} {...aria} />;
          else if (type === "checks") input = (
            <fieldset><legend>{f.label}</legend>{opts.map(([ov, ol]) => {
              const list = (values[f.name] || []).map(String);
              return <div key={ov}><label><input type="checkbox" checked={list.includes(ov)}
                onChange={ev => set(f.name, ev.target.checked ? [...list, ov] : list.filter(x => x !== ov))} /> {ol}</label></div>;
            })}</fieldset>
          );
          else if (type === "password") input = <PasswordInput id={id} value={v} onChange={ev => set(f.name, ev.target.value)} autoComplete={f.autoComplete} {...aria} />;
          else input = <input id={id} type={type === "datetime" ? "datetime-local" : type} step={f.step || (type === "number" ? "0.01" : undefined)}
            value={v} onChange={ev => set(f.name, ev.target.value)} autoComplete={f.autoComplete} {...aria} />;
          return (
            <div key={f.name} className={cls}>
              {type !== "checks" && <label htmlFor={id}>{f.label}{!f.required && type !== "checkbox" && <> <span className="opt">optional</span></>}</label>}
              {input}
              {f.help && <small id={`${id}-help`}>{f.help}</small>}
              {err && <div className="err" id={`${id}-err`}>{err}</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Form state plus a submit that shows the server's error messages next to the fields. */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setValues(s => ({ ...s, [k]: v }));
  async function submit(ev, action) {
    ev?.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors(null);
    try { return await action(values); }
    catch (err) {
      if (err instanceof ApiError) setErrors(err.errors || { _: err.message });
      else setErrors({ _: "The office system could not be reached. Check the connection and try again." });
      return undefined;
    } finally { setBusy(false); }
  }
  return { values, setValues, set, errors, setErrors, submit, busy };
}

/** Choices from shared/choices.js as select options. */
export const opts = choices => choices.map(([v, l]) => [v, l]);

/** A phone number as WhatsApp wants it: country code and digits only. Local Malawi numbers (0999 123 456) get 265. */
export function intlPhone(phone) {
  const raw = String(phone || "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return d;
  if (d.startsWith("00")) return d.slice(2);
  if (d.startsWith("0") && d.length === 10) return `265${d.slice(1)}`;
  if (d.length === 9) return `265${d}`;
  return d;
}

/**
 * Opens the person's own email, WhatsApp or SMS app with the message filled in, ready to send.
 * The system itself sends nothing. "Facebook and more" opens the phone's Share menu (Facebook, Messenger,
 * Telegram...), with the file attached when one is given; where a computer has no Share menu, it copies the
 * message and opens Messenger to paste it in.
 */
export function Share({ subject, text, email = "", phone = "", title = "Send", file, note }) {
  const [copied, setCopied] = useState(false);
  // Phones open the Share menu only straight after a tap, so a file is fetched before the tap.
  const [ready, setReady] = useState(null);
  useEffect(() => {
    if (!file || !navigator.canShare) return;
    let live = true;
    file().then(f => { if (live && navigator.canShare({ files: [f] })) setReady(f); }).catch(() => {});
    return () => { live = false; };
  }, [file]);
  const num = intlPhone(phone);
  const enc = encodeURIComponent;
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 3000); });
  async function more() {
    if (navigator.share) {
      try { await navigator.share(ready ? { title: subject, text, files: [ready] } : { title: subject, text }); } catch { /* closed without sharing */ }
    } else {
      await copy();
      window.open("https://www.messenger.com/", "_blank", "noopener");
    }
  }
  return (
    <section className="card share noprint">
      <h2>{title}</h2>
      <div className="acts">
        <a className="btn quiet" href={`mailto:${email}?subject=${enc(subject)}&body=${enc(text)}`}>Email</a>
        <a className="btn quiet" href={`https://wa.me/${num}?text=${enc(text)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        <a className="btn quiet" href={`sms:${num ? `+${num}` : ""}?&body=${enc(text)}`}>SMS</a>
        <button className="btn quiet" type="button" onClick={more}>Facebook and more</button>
        <button className="btn quiet" type="button" onClick={copy}>{copied ? "Copied" : "Copy the message"}</button>
      </div>
      <p className="dim">{[email && `Email goes to ${email}.`, num ? `WhatsApp and SMS go to +${num}.` : "No phone number on file: choose the person in WhatsApp or SMS."].filter(Boolean).join(" ")}
        {" "}Each button opens the app with the message written; check it and press send there.{note && <> {note}</>}</p>
    </section>
  );
}

/** A Delete button that asks for the name or number to be typed before anything goes. */
export function DeleteForGood({ url, what, type, warning, done }) {
  const [open, setOpen] = useState(false);
  const form = useForm({ typed: "" });
  if (!open) return <div className="acts"><button type="button" className="btn quiet danger" onClick={() => setOpen(true)}>Delete this {what}</button></div>;
  return (
    <form className="card" noValidate onSubmit={e => form.submit(e, async v => { await post(url, v); done(); })}>
      <p className="msg error">{warning} It cannot be undone.</p>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[{ name: "typed", label: `Type ${type} to confirm`, required: true, wide: true, autoComplete: "off" }]} />
      <div className="acts">
        <button className="btn quiet danger" disabled={form.busy}>{form.busy ? "Deleting…" : "Delete for good"}</button>
        <button type="button" className="btn quiet" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}
