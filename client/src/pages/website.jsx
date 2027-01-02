// Pictures for the gallery on the firm's public website.
import { useRef, useState } from "react";
import { Link } from "react-router";
import { api, del } from "../api.js";
import { Fields, Head, Loaded, fmt, opts, useForm, useLoad, useSession } from "../ui.jsx";
import { PICTURE_KINDS, label } from "../../../shared/choices.js";

const LONGEST = 2000; // pixels

/** Makes a photo small enough for the web. Drawing it again also drops hidden details, such as where it was taken. */
async function prepare(file) {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, LONGEST / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; // behind see-through pictures
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  const blob = await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error("empty"))), "image/jpeg", 0.85));
  return { blob, width: c.width, height: c.height, preview: c.toDataURL("image/jpeg", 0.6) };
}

export function WebsitePictures() {
  const state = useLoad("/website");
  const form = useForm({ title: "", description: "", category: "event" });
  const [pic, setPic] = useState(null);
  const [done, setDone] = useState("");
  const [editing, setEditing] = useState(null);
  const input = useRef(null), top = useRef(null);

  async function choose(e) {
    const file = e.target.files[0];
    setPic(null); setDone(""); form.setErrors(null);
    if (!file) return;
    try { setPic(await prepare(file)); }
    catch { form.setErrors({ file: "This picture could not be opened. Choose a JPG, PNG or WebP picture." }); }
  }
  const submit = e => form.submit(e, async v => {
    const data = new FormData();
    data.append("title", v.title);
    data.append("description", v.description);
    data.append("category", v.category);
    if (pic) { data.append("width", pic.width); data.append("height", pic.height); data.append("file", pic.blob, "picture.jpg"); }
    await api(editing ? `/website/${editing.id}` : "/website", { method: editing ? "PUT" : "POST", form: data });
    clear();
    setDone(editing ? "Changed. The website shows the new version." : "Posted. It is now on the home page and in the gallery.");
    state.reload();
  });
  function clear() { setEditing(null); setPic(null); form.setErrors(null); form.setValues({ title: "", description: "", category: "event" }); input.current.value = ""; }
  function edit(p) {
    clear(); setDone(""); setEditing(p); form.setValues({ title: p.title, description: p.description, category: p.category });
    top.current.scrollIntoView({ block: "start" });
  }
  async function remove(p) {
    if (!confirm(`Remove “${p.title}” from the website?`)) return;
    try { await del(`/website/${p.id}`); if (editing?.id === p.id) clear(); setDone("Removed from the website."); state.reload(); }
    catch (err) { setDone(""); form.setErrors({ _: err.message }); }
  }
  return (
    <>
      <Head title="Website pictures"><a className="btn quiet" href="https://clarkesattorneys.mw/gallery/" target="_blank" rel="noopener noreferrer">See the gallery</a></Head>
      {done && <p className="msg success" role="status">{done}</p>}
      <form ref={top} className="card narrow-form" onSubmit={submit} noValidate>
        <h2>{editing ? `Change “${editing.title}”` : "Post a picture"}</h2>
        <p>Anyone on the internet can see what you post. Check that the people in it agree, and that no client papers or screens are visible.</p>
        <div className={`field${form.errors?.file ? " bad" : ""}`} style={{ marginBottom: 16 }}>
          <label htmlFor="f-file">{editing ? "New picture" : "Picture"}{editing && <> <span className="opt">optional</span></>}</label>
          <input id="f-file" ref={input} type="file" accept="image/*" onChange={choose} />
          <small>{editing ? "Leave empty to keep the picture that is there now." : "Large photos are made smaller for you."}</small>
          {form.errors?.file && <div className="err">{form.errors.file}</div>}
          {pic ? <img className="preview" src={pic.preview} alt="The picture you chose" /> : editing && <img className="preview" src={editing.image} alt="The picture there now" />}
        </div>
        <Fields values={form.values} set={form.set} errors={{ ...form.errors, file: undefined }} spec={[
          { name: "title", label: "Title", required: true, wide: true, help: "Shown under the picture, for example “Law Week 2027”." },
          { name: "description", label: "Description", type: "textarea", required: true, wide: true, help: "A sentence or two about the picture. It shows on the home page and in the gallery." },
          { name: "category", label: "Group", type: "select", options: opts(PICTURE_KINDS), required: true, noBlank: true },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>{form.busy ? "Saving…" : editing ? "Save the change" : "Post to the website"}</button>
          {editing && <button className="btn quiet" type="button" onClick={clear}>Cancel</button>}</div>
      </form>
      <h2>Posted from here</h2>
      <Loaded state={state}>{d => (d.rows.length ? <div className="pics">{d.rows.map(p => (
        <figure key={p.id} className="card"><img src={p.image} alt={p.title} loading="lazy" />
          <figcaption><strong>{p.title}</strong>{p.description && <span>{p.description}</span>}<span className="dim">{label(PICTURE_KINDS, p.category)}. {p.posted_by_name}, {fmt(p.created_at, "j M Y")}</span>
            <span className="acts"><button className="btn quiet" type="button" onClick={() => edit(p)}>Change</button><button className="btn quiet danger" type="button" onClick={() => remove(p)}>Remove</button></span></figcaption></figure>
      ))}</div> : <p className="dim">None yet.</p>)}</Loaded>
    </>
  );
}

/** On the partner's and administrator's dashboards. */
export const PostPicture = () => (useSession().user.can.postsToWebsite ? <><Link className="btn quiet" to="/website-pictures">Post a website picture</Link><Link className="btn quiet" to="/posters">Make a poster</Link></> : null);
