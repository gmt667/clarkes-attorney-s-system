// The greeting and menu words in each language. Someone who speaks it types or corrects them.
import { useState } from "react";
import { api } from "../api.js";
import { Fields, Head, useForm, useSession } from "../ui.jsx";
import { LANGUAGES, PARTS, WORDS, wordIn } from "../../../shared/languages.js";

export default function Languages() {
  const [code, setCode] = useState("yao");
  return (
    <><Head title="Languages" sub="The greeting changes each day: Monday English, then Chichewa, Lomwe, Yao, Tumbuka and Sena. Sunday is English." />
      <p className="msg info">Ask someone who speaks the language to check the words. A box left empty shows English.</p>
      <div className="acts quick">{LANGUAGES.map(([k, l]) => <button key={k} type="button" className={`btn${k === code ? "" : " quiet"}`} aria-pressed={k === code} onClick={() => setCode(k)}>{l}</button>)}</div>
      <Words key={code} code={code} />
    </>
  );
}

function Words({ code }) {
  const { firm, reload } = useSession();
  const [done, setDone] = useState(false);
  const form = useForm(Object.fromEntries([...PARTS.map(p => p[0]), ...WORDS].map(k => [k, wordIn(firm.words, code, k)])));
  const set = (k, v) => { setDone(false); form.set(k, v); };
  return (
    <form className="card" noValidate onSubmit={e => form.submit(e, async v => { await api(`/languages/${code}`, { method: "PUT", body: v }); await reload(); setDone(true); })}>
      <h2>{LANGUAGES.find(l => l[0] === code)[1]}</h2>
      <Fields values={form.values} set={set} errors={form.errors} spec={[...PARTS.map(([k, l]) => ({ name: k, label: l })), ...WORDS.map(w => ({ name: w, label: w }))]} />
      <div className="acts"><button className="btn" disabled={form.busy}>Save</button></div>
      {done && <p className="msg success after" role="status">Saved.</p>}
    </form>
  );
}
