// Ready-made poster designs for holidays, birthdays and notices.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api } from "../api.js";
import { Fields, Head, opts, useFirm, useForm } from "../ui.jsx";
import { COLOURS, GROUPS, SIZES, TEMPLATES, drawPoster, fontsReady, loadLogos } from "../posters.js";

const start = template => ({ template, size: "post", colours: "own", contact: true, place: "circle", ...TEMPLATES[template].words() });
const inPhoneApp = () => Boolean(window.OfficeApp); // the Android app shares files, but cannot download one made in the page

function Thumb({ id, logo, chosen, onPick }) {
  const ref = useRef(null);
  useEffect(() => { drawPoster(ref.current, start(id), { firm: null, logo, photo: null }, 0.2); }, [id, logo]);
  return <button type="button" className={`thumb${chosen ? " chosen" : ""}`} aria-pressed={chosen} onClick={onPick}><canvas ref={ref} aria-hidden="true" />{TEMPLATES[id].name}</button>;
}

export default function Posters() {
  const firm = useFirm();
  const [logo, setLogo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [done, setDone] = useState(null);
  const form = useForm(start("newyear"));
  const canvas = useRef(null), input = useRef(null), file = useRef(null);
  const v = form.values;

  useEffect(() => { Promise.all([loadLogos(), fontsReady()]).then(([l]) => setLogo(l), () => setFailed(true)); }, []);
  useEffect(() => {
    if (!logo) return;
    file.current = null;
    drawPoster(canvas.current, v, { firm: v.contact ? firm : null, logo, photo });
    setDone(null);
    // Kept ready, because a phone opens its Share menu only straight after a tap.
    const t = setTimeout(() => canvas.current?.toBlob(b => { if (b) file.current = new File([b], `${name()}.jpg`, { type: "image/jpeg" }); }, "image/jpeg", 0.92), 300);
    return () => clearTimeout(t);
  }, [v, logo, photo, firm]);

  const name = () => [v.heading, v.name].filter(Boolean).join(" ").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "Poster";
  const make = () => (file.current ? Promise.resolve(file.current) : new Promise((ok, no) => canvas.current.toBlob(b => (b ? ok(new File([b], `${name()}.jpg`, { type: "image/jpeg" })) : no(new Error("empty"))), "image/jpeg", 0.92)));
  const unfinished = /(name|title) here|write the (dates|requirements)/i.test(`${v.name} ${v.message}`);

  function pick(id) {
    form.setValues(s => ({ ...start(id), size: s.size, colours: s.colours, contact: s.contact, place: s.place }));
    form.setErrors(null);
  }
  async function choosePhoto(e) {
    const f = e.target.files[0];
    form.setErrors(null);
    if (!f) return setPhoto(null);
    try { setPhoto(await createImageBitmap(f, { imageOrientation: "from-image" })); }
    catch { setPhoto(null); form.setErrors({ photo: "This picture could not be opened. Choose a JPG, PNG or WebP picture." }); }
  }
  async function download() {
    const f = await make(), a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function share() {
    const f = await make();
    try { await navigator.share({ title: name(), text: "", files: [f] }); } catch { /* closed without sharing */ }
  }
  const canShare = Boolean(navigator.canShare?.({ files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] }));
  const post = () => form.submit(null, async () => {
    if (!confirm("Post this poster to the public website?")) return;
    const f = await make(), data = new FormData();
    data.append("title", [v.heading, v.name].filter(Boolean).join(" ").trim().slice(0, 120) || "Poster");
    data.append("category", TEMPLATES[v.template].kind);
    data.append("width", canvas.current.width); data.append("height", canvas.current.height); data.append("file", f);
    await api("/website", { method: "POST", form: data });
    setDone("Posted. It is now in the gallery on the website.");
  });

  if (failed) return <p className="msg error" role="alert">The poster designs could not be loaded. Check the connection and open this page again.</p>;
  return (
    <>
      <Head title="Posters"><Link className="btn quiet" to="/website-pictures">Website pictures</Link></Head>
      <section className="card"><h2>1. Choose a design</h2>
        {logo ? GROUPS.map(([group, title]) => <div key={group} className="set-of"><h3>{title}</h3><div className="thumbs">{Object.keys(TEMPLATES).filter(id => TEMPLATES[id].group === group)
          .map(id => <Thumb key={id} id={id} logo={logo} chosen={id === v.template} onPick={() => pick(id)} />)}</div></div>) : <p className="loading">Loading…</p>}
      </section>
      <div className="poster">
        <section className="card"><h2>2. Make it yours</h2>
          <Fields values={v} set={form.set} errors={{ ...form.errors, photo: undefined, file: undefined }} spec={[
            { name: "top", label: "Small line at the top", wide: true },
            { name: "heading", label: "Heading", type: "textarea" },
            { name: "name", label: "Name or year", wide: true },
            { name: "message", label: "Message", type: "textarea" },
            { name: "size", label: "Shape", type: "select", options: Object.entries(SIZES).map(([k, [l]]) => [k, l]), required: true, noBlank: true },
            { name: "colours", label: "Colours", type: "select", options: opts(COLOURS), required: true, noBlank: true },
            { name: "contact", label: "Show the firm's phone and website", type: "checkbox" },
          ]} />
          <div className={`field${form.errors?.photo ? " bad" : ""}`}><label htmlFor="f-photo">Your own image <span className="opt">optional</span></label>
            <input id="f-photo" ref={input} type="file" accept="image/*" onChange={choosePhoto} />
            <small>It stays on this device unless you post or share the poster.</small>
            {form.errors?.photo && <div className="err">{form.errors.photo}</div>}
            {photo && <fieldset className="place"><legend>Where to put it</legend>{[["circle", "In a circle, for a person"], ["back", "Behind the whole poster"]].map(([k, l]) => (
              <label key={k}><input type="radio" name="place" checked={v.place === k} onChange={() => form.set("place", k)} /> {l}</label>))}</fieldset>}
            {photo && <button className="link" type="button" onClick={() => { setPhoto(null); input.current.value = ""; }}>Take the image off</button>}</div>
        </section>
        <section className="card"><h2>3. Save or post it</h2>
          <canvas ref={canvas} className="sheet-poster" role="img" aria-label={`Poster: ${[v.top, v.heading, v.name, v.message].filter(Boolean).join(". ")}`} />
          {form.errors?.file && <p className="msg error" role="alert">{form.errors.file}</p>}
          {done && <p className="msg success" role="status">{done}</p>}
          {unfinished && <p className="msg info">Replace the sample words first, such as “Name here”.</p>}
          <div className="acts">
            {!inPhoneApp() && <button className="btn" type="button" disabled={!logo || unfinished} onClick={download}>Download</button>}
            {canShare && <button className={inPhoneApp() ? "btn" : "btn quiet"} type="button" disabled={!logo || unfinished} onClick={share}>Share</button>}
            <button className="btn quiet" type="button" disabled={!logo || unfinished || form.busy} onClick={post}>{form.busy ? "Posting…" : "Post to the website"}</button>
          </div>
          <p className="dim after">Posters are not kept in the system. Download the ones you want to keep.</p>
        </section>
      </div>
    </>
  );
}
