// Company email addresses, for partners and IT support.
import { useState } from "react";
import { api } from "../api.js";
import { Fields, Head, Loaded, useForm, useLoad } from "../ui.jsx";

export default function Mailboxes() {
  const state = useLoad("/mailboxes");
  const [made, setMade] = useState(null);
  return <Loaded state={state}>{d => (
    <><Head title="Company email" sub={`Addresses ending in @${d.domain}`} />
      {!d.available ? <p className="msg info">Creating email addresses is not set up on this server.</p> : <>
        {made && <p className="msg success" role="status">{made} was created. Give the person the password privately, and ask them to change it in Webmail.</p>}
        <New domain={d.domain} done={address => { setMade(address); state.reload(); }} />
        <section className="card"><h2>Addresses ({d.rows.length})</h2><ul>{d.rows.map(a => <li key={a}>{a}</li>)}</ul></section>
      </>}
    </>
  )}</Loaded>;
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
