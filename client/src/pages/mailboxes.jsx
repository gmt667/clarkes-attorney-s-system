// Company email addresses, for partners and IT support.
import { useState } from "react";
import { api } from "../api.js";
import { Fields, Head, Loaded, useForm, useLoad } from "../ui.jsx";

export default function Mailboxes() {
  const state = useLoad("/mailboxes");
  const [note, setNote] = useState("");
  const [removing, setRemoving] = useState("");
  return <Loaded state={state}>{d => (
    <><Head title="Company email" sub={`Addresses ending in @${d.domain}`} />
      {!d.available ? <p className="msg info">Creating email addresses is not set up on this server.</p> : <>
        {note && <p className="msg success" role="status">{note}</p>}
        <New domain={d.domain} done={address => { setNote(`${address} was created. Give the person the password privately, and ask them to change it in Webmail.`); state.reload(); }} />
        <section className="card"><h2>Addresses ({d.rows.length})</h2><ul className="plain">{d.rows.map(a => (
          <li key={a}>
            <span>{a}</span>
            {d.kept[a] ? <span className="dim">{d.kept[a]}</span>
              : removing === a ? <Remove address={a} cancel={() => setRemoving("")} done={() => { setRemoving(""); setNote(`${a} was deleted.`); state.reload(); }} />
              : <span className="acts"><button type="button" className="btn quiet danger" onClick={() => { setRemoving(a); setNote(""); }}>Delete</button></span>}
          </li>
        ))}</ul></section>
      </>}
    </>
  )}</Loaded>;
}

function Remove({ address, cancel, done }) {
  const form = useForm({ typed: "" });
  return (
    <form noValidate onSubmit={e => form.submit(e, async v => {
      await api("/mailboxes/delete", { method: "POST", body: { address, typed: v.typed } });
      done();
    })}>
      <p className="msg error">This deletes {address} and all its email for good. It cannot be undone.</p>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[
        { name: "typed", label: "Type the whole address to confirm", required: true, wide: true, autoComplete: "off" },
      ]} />
      <div className="acts">
        <button className="btn quiet danger" disabled={form.busy}>{form.busy ? "Deleting…" : "Delete for good"}</button>
        <button type="button" className="btn quiet" onClick={cancel}>Keep it</button>
      </div>
    </form>
  );
}

function New({ domain, done }) {
  const form = useForm({ name: "", password: "", again: "" });
  return (
    <form className="card" noValidate onSubmit={e => form.submit(e, async v => {
      const { address } = await api("/mailboxes", { method: "POST", body: v });
      form.setValues({ name: "", password: "", again: "" }); done(address);
    })}>
      <h2>New email address</h2>
      <Fields values={form.values} set={form.set} errors={form.errors} spec={[
        { name: "name", label: `Name before @${domain}`, required: true, wide: true, autoComplete: "off", help: "For example: mary or m.banda" },
        { name: "password", label: "Password for the new mailbox", type: "password", required: true, autoComplete: "new-password", help: "At least 12 characters." },
        { name: "again", label: "Type the password again", type: "password", required: true, autoComplete: "new-password" },
      ]} />
      <button className="btn" disabled={form.busy}>{form.busy ? "Creating…" : "Create address"}</button>
    </form>
  );
}
