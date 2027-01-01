// My settings: for every role. How the system looks and sounds for this person, and their own account.
import { useState } from "react";
import { Link } from "react-router";
import { del, post, put } from "../api.js";
import { Face, squarePhoto } from "../face.jsx";
import { Fields, Head, Loaded, fmt, opts, useForm, useLoad, useSession } from "../ui.jsx";
import { InstallLink } from "../install.jsx";
import { TONE_NAMES, canPopUp, getTone, setTone } from "../notices.jsx";
import { hideUsed, usedHidden } from "../visits.jsx";
import { PREFS } from "../../../shared/choices.js";

export function MySettings({ pages }) {
  const state = useLoad("/my-settings");
  return <><Head title="My settings" sub="These change only your own account and screen." />
    <div className="cols even"><div><Photo /><Screen pages={pages} /><Device /></div><Loaded state={state}>{d => <div><Account d={d} reload={state.reload} /></div>}</Loaded></div></>;
}

function Photo() {
  const { user } = useSession();
  const [version, setVersion] = useState(""), [note, setNote] = useState(""), [error, setError] = useState("");
  async function change(work, done) {
    setNote(""); setError("");
    try { await work(); setVersion(String(Date.now())); setNote(done); }
    catch (e) { setError(e.errors?.photo || e.message); }
  }
  function choose(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    change(async () => {
      let image;
      try { image = await squarePhoto(file); }
      catch { throw new Error("This picture could not be opened. Choose a JPG, PNG or WebP picture."); }
      await put("/my-settings/photo", { image });
    }, "Your photo is saved.");
  }
  return (
    <section className="card"><h2>My photo</h2>
      <div className="photo-row"><Face id={user.id} name={user.name} size={96} version={version} />
        <div className="field"><label htmlFor="f-photo">Choose a photo of your face</label><input id="f-photo" type="file" accept="image/*" onChange={choose} />
          <small>Staff see it beside your name. It is not put on the website.</small></div></div>
      {error && <p className="msg error after" role="alert">{error}</p>}
      {note && <p className="msg success after" role="status">{note}</p>}
      <p><button className="link" type="button" onClick={() => change(() => del("/my-settings/photo"), "Your photo is removed.")}>Remove my photo</button></p>
    </section>
  );
}

function Screen({ pages }) {
  const { user, reload } = useSession();
  const [done, setDone] = useState(false);
  const start = PREFS.start.filter(([p]) => pages.includes(p));
  const form = useForm({ ...user.prefs, start: pages.includes(user.prefs.start) ? user.prefs.start : "/" });
  const set = (k, v) => { setDone(false); form.set(k, v); };
  const submit = e => form.submit(e, async v => { await put("/my-settings", v); await reload(); setDone(true); });
  const v = form.values;
  return (
    <form className="card" onSubmit={submit} noValidate><h2>Look and work</h2>
      <Fields values={v} set={set} errors={form.errors} spec={[
        { name: "language", label: "Language of the menu", type: "select", options: opts(PREFS.language), required: true, noBlank: true, help: "Words not yet translated stay in English." },
        { name: "theme", label: "Light or dark", type: "select", options: opts(PREFS.theme), required: true, noBlank: true },
        { name: "accent", label: "Colour", type: "select", options: opts(PREFS.accent), required: true, noBlank: true },
        { name: "gender", label: "I am a", type: "select", options: opts(PREFS.gender), required: true, noBlank: true, help: "Used to name your maternity or paternity leave." },
        { name: "text", label: "Size of words", type: "select", options: opts(PREFS.text), required: true, noBlank: true },
        { name: "rows", label: "Rows in lists", type: "select", options: opts(PREFS.rows), required: true, noBlank: true },
        start.length > 1 && { name: "start", label: "First page after signing in", type: "select", options: opts(start), required: true, noBlank: true },
        { name: "quiet", label: "Quiet hours", type: "checkbox", help: "No sound or pop-up between these times. Notifications still wait for you in the bell." },
        v.quiet && { name: "quiet_from", label: "Quiet from", type: "time", required: true, step: "60" },
        v.quiet && { name: "quiet_to", label: "Until", type: "time", required: true, step: "60" },
      ]} />
      <div className="acts"><button className="btn" disabled={form.busy}>Save</button></div>
      {done && <p className="msg success after" role="status">Saved. It is the same on every device you sign in on.</p>}
    </form>
  );
}

function Device() {
  const [tone, showTone] = useState(getTone);
  const [used, setUsed] = useState(() => !usedHidden());
  const [permission, setPermission] = useState(() => (canPopUp() ? Notification.permission : "none"));
  return (
    <section className="card"><h2>On this device only</h2>
      <div className="fields">
        <div className="field"><label htmlFor="d-tone">Notification tone</label>
          <select id="d-tone" value={tone} onChange={e => { showTone(e.target.value); setTone(e.target.value); }}>{TONE_NAMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <small>It plays when you choose it.</small></div>
        <div className="field tick"><input id="d-used" type="checkbox" checked={used} onChange={e => { setUsed(e.target.checked); hideUsed(!e.target.checked); }} />
          <label htmlFor="d-used">Show who used each page before me</label></div>
      </div>
      {permission === "default" && <p><button className="btn quiet" type="button" onClick={async () => setPermission(await Notification.requestPermission())}>Show pop-ups when I am in another window</button></p>}
      {permission === "granted" && <p className="dim">Pop-ups are on. To stop them, use your browser's settings for this site.</p>}
      {permission === "denied" && <p className="dim">Pop-ups are blocked. To allow them, use your browser's settings for this site.</p>}
      <InstallLink />
    </section>
  );
}

function Account({ d, reload }) {
  const { user } = useSession();
  const form = useForm({ phone: d.me.phone, password: "" });
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const save = e => form.submit(e, async v => { await put("/my-settings/phone", v); form.set("password", ""); setNote("Your phone number is saved."); });
  async function others() {
    setBusy(true);
    try { await post("/my-settings/sign-out-others"); setNote("Every other device is signed out."); reload(); }
    catch (e) { setNote(e.message); } finally { setBusy(false); }
  }
  return (
    <>
      {note && <p className="msg success" role="status">{note}</p>}
      <section className="card"><h2>My account</h2>
        <dl><div><dt>Name</dt><dd>{d.me.name}</dd></div><div><dt>Role</dt><dd>{d.me.role_label}</dd></div>
          <div><dt>Username</dt><dd>{d.me.username}</dd></div><div><dt>Company email</dt><dd>{d.me.email || "None"}</dd></div></dl>
        {user.can.managesStaff ? <p><Link to={`/staff/${user.id}`}>Change these</Link></p> : <p className="dim">To change these, ask the administrator.</p>}
      </section>
      <PersonalEmail d={d} />
      <section className="card"><h2>Security</h2>
        <ul className="plain">
          <li><Link to="/two-factor">Two-factor sign-in: {user.two_factor ? "on" : "off"}</Link><span className="dim">A code from your phone when you sign in. Optional.</span></li>
          <li><Link to="/password">Change password</Link></li>
          <li>{d.elsewhere ? <><p>You are also signed in on {d.elsewhere} other device{d.elsewhere === 1 ? "" : "s"} or browser{d.elsewhere === 1 ? "" : "s"}.</p>
            <p className="after"><button className="btn quiet" type="button" disabled={busy} onClick={others}>Sign out everywhere else</button></p></> : <span>You are signed in only here.</span>}
            {d.me.last_login && <span className="dim">Last sign-in: {fmt(d.me.last_login, "j M Y, H:i")}</span>}</li>
        </ul>
      </section>
      <form className="card" onSubmit={save} noValidate><h2>My phone number</h2>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "phone", label: "Mobile phone", wide: true, autoComplete: "tel", help: "Used to help you if you forget your password." },
          { name: "password", label: "Your password, to confirm", type: "password", required: true, wide: true, autoComplete: "current-password" },
        ]} />
        <button className="btn" disabled={form.busy}>Save phone number</button>
      </form>
    </>
  );
}

function PersonalEmail({ d }) {
  const form = useForm({ personal_email: d.me.personal_email, password: "" });
  const [done, setDone] = useState(false);
  const set = (k, v) => { setDone(false); form.set(k, v); };
  const submit = e => form.submit(e, async v => { await put("/my-settings/personal-email", v); form.set("password", ""); setDone(true); });
  return (
    <form className="card" onSubmit={submit} noValidate><h2>My personal email</h2>
      <Fields values={form.values} set={set} errors={form.errors} spec={[
        { name: "personal_email", label: "Personal email (optional)", type: "email", wide: true, autoComplete: "email", help: "Gets a copy of your notifications and reminders, without client names. Password links still go to your company email only." },
        { name: "password", label: "Your password, to confirm", type: "password", required: true, wide: true, autoComplete: "current-password" },
      ]} />
      <button className="btn" disabled={form.busy}>Save personal email</button>
      {done && <p className="msg success after" role="status">Saved.</p>}
    </form>
  );
}
