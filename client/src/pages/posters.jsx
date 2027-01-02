// Ready-made poster designs for holidays, birthdays and notices.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api } from "../api.js";
import { Fields, Head, useFirm, useForm } from "../ui.jsx";
import { COLOURS, GROUPS, SIZES, STYLES, TEMPLATES, contrast, drawPoster, palette, fontsReady, loadLogos } from "../posters.js";

/** How strongly the colour covers a background image, until the person moves the slider. */
const coverFor = v => (v.cover === "" ? (palette(v).dark ? 60 : 72) : v.cover);
const start = template => ({ template, size: "post", style: "elegant", colours: "own", contact: true, art: true, cover: "", bg: "", ink: "", accent: "", ...TEMPLATES[template].words() });
const inPhoneApp = () => Boolean(window.OfficeApp); // the Android app shares files, but cannot download one made in the page

function Thumb({ id, logo, chosen, onPick }) {
  const ref = useRef(null);
  useEffect(() => { drawPoster(ref.current, start(id), { firm: null, logo, photo: null, back: null }, 0.2); }, [id, logo]);
  return <button type="button" className={`thumb${chosen ? " chosen" : ""}`} aria-pressed={chosen} onClick={onPick}><canvas ref={ref} aria-hidden="true" />{TEMPLATES[id].name}</button>;
}

function Picture({ id, label, help, image, onChoose, onClear, inputRef, error }) {
  return (
    <div className={`field pick${error ? " bad" : ""}`}><label htmlFor={`f-${id}`}>{label} <span className="opt">optional</span></label>
      <input id={`f-${id}`} ref={inputRef} type="file" accept="image/*" onChange={onChoose} />
      <small>{help}</small>
      {error && <div className="err">{error}</div>}
      {image && <button className="link" type="button" onClick={onClear}>Take it off</button>}</div>
  );
}

export default function Posters() {
  const firm = useFirm();
  const [logo, setLogo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [back, setBack] = useState(null);
  const [done, setDone] = useState(null);
  const form = useForm(start("newyear"));
  const canvas = useRef(null), input = useRef(null), backInput = useRef(null), file = useRef(null);
  const v = form.values;

  const [asking, setAsking] = useState(false); // asked on the page, because some apps block the browser's own question box
  useEffect(() => { Promise.all([loadLogos(), fontsReady()]).then(([l]) => setLogo(l), () => setFailed(true)); }, []);
  useEffect(() => {
    if (!logo) return;
    file.current = null;
    drawPoster(canvas.current, { ...v, cover: coverFor(v) }, { firm: v.contact ? firm : null, logo, photo, back });
    setDone(null); setAsking(false);
    // Kept ready, because a phone opens its Share menu only straight after a tap.
    const t = setTimeout(() => canvas.current?.toBlob(b => { if (b) file.current = new File([b], `${name()}.jpg`, { type: "image/jpeg" }); }, "image/jpeg", 0.85), 300);
    return () => clearTimeout(t);
  }, [v, logo, photo, back, firm]);

  const name = () => [v.heading, v.name].filter(Boolean).join(" ").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "Poster";
  const make = () => (file.current ? Promise.resolve(file.current) : new Promise((ok, no) => canvas.current.toBlob(b => (b ? ok(new File([b], `${name()}.jpg`, { type: "image/jpeg" })) : no(new Error("empty"))), "image/jpeg", 0.85)));
  const unfinished = /(name|title) here|write the (dates|requirements)/i.test(`${v.name} ${v.message}`);

  function pick(id) {
    form.setValues(s => ({ ...start(id), size: s.size, style: s.style, contact: s.contact, cover: s.cover }));
    form.setErrors(null);
  }
  async function choose(e, set, field) {
    const f = e.target.files[0];
    form.setErrors(null);
    if (!f) return set(null);
    try { set(await createImageBitmap(f, { imageOrientation: "from-image" })); }
    catch { set(null); form.setErrors({ [field]: "This picture could not be opened. Choose a JPG, PNG or WebP picture." }); }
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
    setAsking(false);
    const f = await make(), data = new FormData();
    data.append("title", [v.heading, v.name].filter(Boolean).join(" ").trim().slice(0, 120) || "Poster");
    data.append("description", (v.description || "").trim());
    data.append("category", TEMPLATES[v.template].kind);
    data.append("width", canvas.current.width); data.append("height", canvas.current.height); data.append("file", f);
    await api("/website", { method: "POST", form: data });
    setDone("Posted. It is now on the home page and at the top of the gallery.");
  });

  const now = palette(v);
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
          <Fields values={v} set={form.set} errors={{ ...form.errors, photo: undefined, back: undefined, file: undefined }} spec={[
            { name: "top", label: "Small line at the top", wide: true },
            { name: "heading", label: "Heading", type: "textarea" },
            { name: "name", label: "Name or year", wide: true },
            { name: "message", label: "Message", type: "textarea" },
            { name: "size", label: "Shape", type: "select", options: Object.entries(SIZES).map(([k, [l]]) => [k, l]), required: true, noBlank: true },
            { name: "style", label: "Finish", type: "select", options: STYLES, required: true, noBlank: true },
            { name: "contact", label: "Show the firm's phone and website", type: "checkbox" },
          ]} />
          <h3>Colours</h3>
          <div className="swatches">{[["bg", "Background", now.bg[0]], ["ink", "Words", now.ink], ["accent", "Decorations", now.accent]].map(([k, l, c]) => (
            <label key={k}><input type="color" value={c} onChange={e => form.set(k, e.target.value)} /> {l}</label>))}</div>
          {contrast(now.ink, now.bg[0]) < 3 && <p className="msg error" role="status">These words are hard to read on this background. Choose a lighter or darker colour.</p>}
          <div className="acts quick">{COLOURS.map(([k, l]) => <button key={k} className="btn quiet" type="button" onClick={() => form.setValues(s => ({ ...s, colours: k, bg: "", ink: "", accent: "" }))}>{l}</button>)}</div>
          <h3>Images</h3>
          <Picture id="back" label="Background image" help="Fills the whole poster, behind the words." image={back} inputRef={backInput} error={form.errors?.back}
            onChoose={e => choose(e, setBack, "back")} onClear={() => { setBack(null); backInput.current.value = ""; }} />
          {back && <div className="field cover"><label htmlFor="f-cover">Colour over the image</label>
            <input id="f-cover" type="range" min="0" max="95" step="5" value={coverFor(v)} onChange={e => form.set("cover", Number(e.target.value))} />
            <small>Slide left to see more of the image, right to make the words clearer.</small></div>}
          <Picture id="photo" label="Photo in a circle" help="For a person, such as on a birthday." image={photo} inputRef={input} error={form.errors?.photo}
            onChoose={e => choose(e, setPhoto, "photo")} onClear={() => { setPhoto(null); input.current.value = ""; }} />
          <Fields values={v} set={form.set} spec={[{ name: "art", label: "Show the design's decorations", type: "checkbox" }]} />
          <p className="dim">Images stay on this device unless you post or share the poster.</p>
        </section>
        <section className="card"><h2>3. Save or post it</h2>
          <canvas ref={canvas} className="sheet-poster" role="img" aria-label={`Poster: ${[v.top, v.heading, v.name, v.message].filter(Boolean).join(". ")}`} />
          {(form.errors?.file || form.errors?._) && <p className="msg error" role="alert">{form.errors.file || form.errors._}</p>}
          {done && <p className="msg success" role="status">{done} <a href="https://clarkesattorneys.mw/gallery/" target="_blank" rel="noreferrer">See it on the website</a></p>}
          {unfinished && <p className="msg info">Replace the sample words first, such as “Name here”.</p>}
          <Fields values={v} set={form.set} errors={form.errors} spec={[{ name: "description", label: "Description", type: "textarea", required: true, wide: true, help: "Needed to post. It shows under the poster on the home page and in the gallery." }]} />
          {asking ? <div className="msg info" role="alert"><p>Everyone will see this poster on the public website. Post it now?</p>
            <div className="acts"><button className="btn" type="button" onClick={post} disabled={form.busy}>Yes, post it</button><button className="btn quiet" type="button" onClick={() => setAsking(false)}>Cancel</button></div></div>
            : <div className="acts">
              <button className="btn" type="button" disabled={!logo || unfinished || !v.description?.trim() || form.busy} onClick={() => { setDone(null); setAsking(true); }}>{form.busy ? "Posting…" : "Post to the website"}</button>
              {!inPhoneApp() && <button className="btn quiet" type="button" disabled={!logo || unfinished} onClick={download}>Download</button>}
              {canShare && <button className="btn quiet" type="button" disabled={!logo || unfinished} onClick={share}>Share</button>}
            </div>}
          <p className="dim after">Download only saves the poster on this device. To show it on the website, press Post to the website. Posters are not kept here, so download the ones you want to keep.</p>
        </section>
      </div>
    </>
  );
}
