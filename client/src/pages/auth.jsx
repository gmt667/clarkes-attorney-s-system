import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { api, post } from "../api.js";
import { InstallOffer } from "../install.jsx";
import { Fields, Head, Loaded, fmt, useForm, useGo, useLoad, useSession } from "../ui.jsx";

export function Public({ title, watermark, below, children }) {
  const { firm } = useSession();
  useEffect(() => { document.title = `${title} | ${firm?.name || "Clarkes Attorneys"}`; }, [title, firm]);
  return <div className="public"><main><p className="brand"><img src="/logo-full-dark.svg" alt={firm?.name || "Clarkes Attorneys"} width="300" height="80" /></p><div className={`card${watermark ? " watermark" : ""}`}>{children}</div>{below}</main></div>;
}

/** Only sends people back to a page of this site. */
const safeNext = (n, user) => (n && n !== "/" && n.startsWith("/") && !n.startsWith("//") ? n : user.prefs.start);

export function Login() {
  const { user, reload } = useSession();
  const [params] = useSearchParams();
  const form = useForm({ username: "", password: "" });
  const arrival = useRef(undefined); // the message for the first page
  const second = useForm({ code: "" });
  const [half, setHalf] = useState(false); // the password was right, and a code from their phone is still needed
  if (user) return <Navigate to={safeNext(params.get("next"), user)} replace state={arrival.current} />; // someone new is sent on to choose a password
  const submit = e => form.submit(e, async v => {
    const r = await post("/login", v);
    if (r.need_code) { second.setValues({ code: "" }); second.setErrors(null); return setHalf(true); }
    return enter(r);
  });
  async function enter(r) {
    if (r.last_login) arrival.current = { kind: "info", flash: `Your account was last used on ${fmt(r.last_login, "j M Y")} at ${fmt(r.last_login, "H:i")}. If that was not you, change your password and tell the administrator.` };
    await reload();
  }
  if (half) return (
    <Public title="Code from your phone" watermark>
      <h1>Code from your phone</h1>
      <p>Open your authenticator app and type the 6-digit code for Clarkes Office.</p>
      <form className="stack" onSubmit={e => second.submit(e, async v => enter(await post("/login/code", v)))} noValidate>
        <Fields values={second.values} set={second.set} errors={second.errors} spec={[
          { name: "code", label: "Code", required: true, wide: true, autoComplete: "one-time-code", help: "No phone with you? Type one of your backup codes instead." },
        ]} />
        <button className="btn" disabled={second.busy}>Sign in</button>
      </form>
      <p><button className="link" type="button" onClick={() => { form.set("password", ""); setHalf(false); }}>Start again</button></p>
      <p className="dim">Lost your phone and your codes? Ask the administrator to turn this off for you.</p>
    </Public>
  );
  return (
    <Public title="Sign in" watermark below={<InstallOffer />}>
      <h1>Sign in</h1>
      <form className="stack" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "username", label: "Username", required: true, autoComplete: "username", wide: true },
          { name: "password", label: "Password", type: "password", required: true, autoComplete: "current-password", wide: true },
        ]} />
        <button className="btn" disabled={form.busy}>Sign in</button>
      </form>
      <p><Link to="/forgot">Forgot your password?</Link></p>
    </Public>
  );
}

export function Password() {
  const { user, reload } = useSession();
  const go = useGo();
  const first = user.must_change_password;
  const form = useForm({ ...(first ? { username: user.username } : {}), old_password: "", new_password1: "", new_password2: "" });
  const submit = e => form.submit(e, async v => {
    await post("/password", v);
    await reload();
    go("/", first ? `Welcome. From now on, sign in as ${(v.username || user.username).toLowerCase()} with your new password.` : "Your password is changed.");
  });
  return (
    <>
      <Head title={first ? "Choose your username and password" : "Change password"} />
      {first && <p className="msg info">Welcome. The username and password you were given are temporary. Keep the username or choose your own,
        then choose your own password. Your menu and Dashboard open as soon as you save.</p>}
      <form className="card narrow" onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          first && { name: "username", label: "Your username", required: true, autoComplete: "username", wide: true,
            help: "What you will type to sign in from now on. Letters, numbers and . - _ only." },
          { name: "old_password", label: first ? "Temporary password" : "Old password", type: "password", required: true, autoComplete: "current-password", wide: true },
          { name: "new_password1", label: "New password", type: "password", required: true, autoComplete: "new-password", wide: true,
            help: "At least 10 characters. Not only numbers, not a common password, and not like your name." },
          { name: "new_password2", label: "New password again", type: "password", required: true, autoComplete: "new-password", wide: true },
        ]} />
        <div className="acts"><button className="btn" disabled={form.busy}>{first ? "Save and continue" : "Change password"}</button></div>
      </form>
    </>
  );
}

/** Optional: each person turns it on or off for their own account. */
export function TwoFactor() {
  const { reload } = useSession();
  const state = useLoad("/two-factor");
  const form = useForm({ password: "", code: "" });
  const [setup, setSetup] = useState(null), [codes, setCodes] = useState(null), [note, setNote] = useState(null);
  const clear = () => form.setValues({ password: "", code: "" });
  const start = e => form.submit(e, async v => { setNote(null); setSetup(await post("/two-factor/start", v)); clear(); });
  const confirmCode = e => form.submit(e, async v => { setCodes((await post("/two-factor/confirm", v)).codes); setSetup(null); clear(); await reload(); state.reload(); });
  const off = e => form.submit(e, async v => { await post("/two-factor/off", v); clear(); setNote("Two-factor sign-in is off."); await reload(); state.reload(); });
  const password = { name: "password", label: "Your password", type: "password", required: true, wide: true, autoComplete: "current-password" };
  if (codes) return (
    <><Head title="Two-factor sign-in is on" />
      <section className="card narrow"><h2>Write down your backup codes</h2>
        <p>If you lose your phone, one of these signs you in. Each works once. Keep them somewhere safe, not on the same phone. <b>They are not shown again.</b></p>
        <ul className="codes">{codes.map(c => <li key={c}><code>{c}</code></li>)}</ul>
        <div className="acts"><button className="btn" type="button" onClick={() => setCodes(null)}>I have written them down</button><button className="btn quiet" type="button" onClick={() => print()}>Print</button></div>
      </section></>
  );
  return (
    <>
      <Head title="Two-factor sign-in" sub="Optional. It protects your account even if someone learns your password." />
      {note && <p className="msg success" role="status">{note}</p>}
      <Loaded state={state}>{d => d.on ? (
        <form className="card narrow" onSubmit={off} noValidate>
          <p>It is <b>on</b>. When you sign in, you type your password and then a code from your phone. You have {d.backup_codes} backup code{d.backup_codes === 1 ? "" : "s"} left.</p>
          <p className="dim">New phone, or no backup codes left? Turn it off, then on again.</p>
          <Fields values={form.values} set={form.set} errors={form.errors} spec={[password]} />
          <button className="btn quiet danger" disabled={form.busy}>Turn off</button>
        </form>
      ) : setup ? (
        <form className="card narrow" onSubmit={confirmCode} noValidate>
          <h2>1. Scan this with your authenticator app</h2>
          <img className="qr" src={setup.qr} alt="Code to scan with your authenticator app" width="240" height="240" />
          <p className="dim">On this phone, or cannot scan? In the app choose to enter a setup key, and type:<br /><code>{setup.secret}</code></p>
          <h2>2. Type the 6-digit code the app shows</h2>
          <Fields values={form.values} set={form.set} errors={form.errors} spec={[{ name: "code", label: "Code", required: true, wide: true, autoComplete: "one-time-code" }]} />
          <div className="acts"><button className="btn" disabled={form.busy}>Turn on</button><button className="btn quiet" type="button" onClick={() => { setSetup(null); clear(); form.setErrors(null); }}>Cancel</button></div>
        </form>
      ) : (
        <form className="card narrow" onSubmit={start} noValidate>
          <p>It is <b>off</b>. If you turn it on, you will type a 6-digit code from your phone each time you sign in, after your password.</p>
          <p>First install a free app on your phone: <b>Google Authenticator</b> or <b>Microsoft Authenticator</b>. It works without internet.</p>
          <Fields values={form.values} set={form.set} errors={form.errors} spec={[password]} />
          <button className="btn" disabled={form.busy}>Turn on</button>
        </form>
      )}</Loaded>
    </>
  );
}

// ---- Forgot password: a link to the company email and a code to the phone.

export function Forgot() {
  const [sent, setSent] = useState(null);
  const form = useForm({ who: "" });
  const submit = e => form.submit(e, async v => setSent(await post("/public/forgot", v)));
  if (sent) return (
    <Public title="Check your email and phone">
      <h1>Check your email and phone</h1>
      <p>If <b>{form.values.who}</b> matches a staff account, we have sent{" "}
        {sent.email && sent.sms ? "a reset link to the company email and a 6-digit code by text message to the phone number on your account"
          : sent.email ? "a reset link to the company email on your account"
          : sent.sms ? "a 6-digit code by text message to the phone number on your account"
          : "your request to the administrator"}.</p>
      {sent.sms && <p><Link className="btn" to={`/reset?who=${encodeURIComponent(form.values.who)}`}>I have a code</Link></p>}
      <p className="dim">{sent.email || sent.sms
        ? "The link and the code work for 30 minutes. Nothing arrived? The administrator can set a temporary password for you."
        : "The system cannot send email or text messages yet, so the administrator will phone you on the number on your account and give you a temporary password."}</p>
      <p><Link to="/login">Back to sign in</Link></p>
    </Public>
  );
  return (
    <Public title="Forgot your password?">
      <h1>Forgot your password?</h1>
      <p>Type your username, your company email, or the phone number on your account. We will send you a way to choose a new password.</p>
      <form onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          { name: "who", label: "Username, company email or phone number", required: true, wide: true, autoComplete: "username" },
        ]} />
        <button className="btn" disabled={form.busy}>Send</button>
      </form>
      <p><Link to="/login">Back to sign in</Link></p>
    </Public>
  );
}

export function Reset() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [link, setLink] = useState(token ? null : { ok: true });
  const [done, setDone] = useState(null);
  const form = useForm({ who: params.get("who") || "", code: "", new_password1: "", new_password2: "" });
  useEffect(() => { if (token) api(`/public/reset/${encodeURIComponent(token)}`).then(setLink, () => setLink({ ok: false })); }, [token]);
  const submit = e => form.submit(e, async v => setDone(await post("/public/reset", token ? { token, ...v } : v)));
  if (!link) return null;
  if (done) return (
    <Public title="Password changed">
      <h1>Your password is changed</h1>
      <p>Sign in as <b>{done.username}</b> with your new password. Anywhere else you were signed in has been signed out.</p>
      <p><Link className="btn" to="/login">Sign in</Link></p>
    </Public>
  );
  if (!link.ok) return (
    <Public title="Link expired">
      <h1>This link no longer works</h1>
      <p>Reset links work once, for 30 minutes. <Link to="/forgot">Ask for a new one</Link>.</p>
    </Public>
  );
  return (
    <Public title="Choose a new password">
      <h1>Choose a new password</h1>
      {token ? <p>For the account <b>{link.username}</b>.</p> : <p>Type the 6-digit code from the text message we sent you.</p>}
      <form onSubmit={submit} noValidate>
        <Fields values={form.values} set={form.set} errors={form.errors} spec={[
          !token && { name: "who", label: "Username, company email or phone number", required: true, wide: true, autoComplete: "username" },
          !token && { name: "code", label: "Code from the text message", required: true, wide: true, autoComplete: "one-time-code" },
          { name: "new_password1", label: "New password", type: "password", required: true, wide: true, autoComplete: "new-password",
            help: "At least 10 characters. Not only numbers, not a common password, and not like your name." },
          { name: "new_password2", label: "New password again", type: "password", required: true, wide: true, autoComplete: "new-password" },
        ]} />
        <button className="btn" disabled={form.busy}>Save new password</button>
      </form>
      <p><Link to="/forgot">Ask for a new link or code</Link></p>
    </Public>
  );
}
