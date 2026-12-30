// The bell: new enquiries and reminders, with a tone, while the system is open in a tab, a window or the app.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { post } from "./api.js";
import { fmt, useUser } from "./ui.jsx";
import { isQuiet } from "../../shared/choices.js";

const EVERY = 45000;
const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const save = (key, v) => { try { localStorage.setItem(key, v); } catch { /* storage is blocked: the default is used */ } };

// ---- Tones, made here so there are no sound files to load: [note in Hz, start in seconds]
const TONES = {
  chime: ["Chime", [[880, 0], [1174.7, 0.16]]],
  bell: ["Bell", [[1318.5, 0], [1046.5, 0.2], [1568, 0.4]]],
  soft: ["Soft", [[523.3, 0], [659.3, 0.22]]],
  off: ["No sound", []],
};
/** The tone is chosen on each device: a phone in court and a desk computer need different ones. */
export const TONE_NAMES = Object.entries(TONES).map(([v, [l]]) => [v, l]);
export const getTone = () => read("office-tone", "chime");
export function setTone(v) { save("office-tone", v); play(v); window.dispatchEvent(new Event("office-tone")); }
let audio = null;
function play(name) {
  const notes = (TONES[name] || TONES.chime)[1];
  // Browsers allow sound only after the person has clicked or typed something.
  if (!notes.length || !window.AudioContext || navigator.userActivation?.hasBeenActive === false) return;
  audio ??= new AudioContext();
  audio.resume().then(() => {
    for (const [hz, wait] of notes) {
      const t = audio.currentTime + 0.02 + wait, osc = audio.createOscillator(), vol = audio.createGain();
      osc.frequency.value = hz;
      vol.gain.setValueAtTime(0.0001, t);
      vol.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      osc.connect(vol).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.75);
    }
  }).catch(() => {});
}

export const canPopUp = () => "Notification" in window;

export function Bell() {
  const u = useUser();
  const navigate = useNavigate();
  const [data, setData] = useState({ rows: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [tone, showTone] = useState(getTone);
  const [permission, setPermission] = useState(() => (canPopUp() ? Notification.permission : "none"));
  const box = useRef(null), prefs = useRef(u.prefs), check = useRef(() => {});
  prefs.current = u.prefs;
  useEffect(() => { const f = () => showTone(getTone()); window.addEventListener("office-tone", f); return () => window.removeEventListener("office-tone", f); }, []);

  useEffect(() => {
    let live = true, timer;
    const KEY = `office-notice-last-${u.id}`; // shared by this person's tabs, so only one of them sounds
    function announce(rows) {
      const last = Number(read(KEY, 0)), fresh = rows.filter(n => !n.read && n.id > last);
      if (!fresh.length) return;
      save(KEY, fresh[0].id);
      const quiet = isQuiet(prefs.current, fmt(new Date(), "H:i")); // still listed and shown here, but no sound or pop-up
      if (!quiet) play(getTone());
      setToast({ ...fresh[0], more: fresh.length - 1 });
      window.dispatchEvent(new Event("office-news"));
      if (!quiet && canPopUp() && Notification.permission === "granted" && !document.hasFocus()) {
        try {
          const n = new Notification(fresh[0].title, { body: fresh.length > 1 ? `and ${fresh.length - 1} more` : "Clarkes Office", icon: "/icon-192.png", tag: "office", silent: true });
          n.onclick = () => { window.focus(); n.close(); go(fresh[0]); };
        } catch { /* phones do not allow this kind; the message in the page is shown */ }
      }
    }
    async function look() {
      clearTimeout(timer);
      try {
        const r = await fetch("/api/notifications", { headers: { Accept: "application/json" }, credentials: "same-origin" });
        if (r.status === 401) return; // signed out: the next thing the person does goes to the sign-in page
        if (r.ok && live) { const d = await r.json(); setData(d); announce(d.rows); }
      } catch { /* offline: try again next time */ }
      if (live) timer = setTimeout(look, EVERY);
    }
    check.current = look;
    const back = () => { if (!document.hidden) look(); };
    look();
    document.addEventListener("visibilitychange", back);
    return () => { live = false; clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [u.id]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 15000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!open) return;
    const away = e => { if (e.type === "keydown" ? e.key === "Escape" : !box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", away); };
  }, [open]);

  async function mark(body) { await post("/notifications/read", body).catch(() => {}); check.current(); }
  function go(n) { setOpen(false); setToast(null); mark({ id: n.id }); navigate(n.url); }

  return (
    <div className="bell" ref={box}>
      <button className="btn quiet" type="button" aria-expanded={open} aria-controls="notices" onClick={() => setOpen(!open)}
        aria-label={data.unread ? `Notifications, ${data.unread} new` : "Notifications"}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20.5a2.2 2.2 0 0 0 4 0" /></svg>
        {data.unread > 0 && <span className="count">{data.unread > 99 ? "99+" : data.unread}</span>}
      </button>
      {open && (
        <section id="notices" className="notices" aria-label="Notifications">
          <div className="top"><h2>Notifications</h2>
            {data.unread > 0 && <button className="link" type="button" onClick={() => mark({ up_to: data.rows[0].id })}>Mark all as read</button>}</div>
          {data.rows.length ? <ul>{data.rows.map(n => (
            <li key={n.id}><button type="button" className={n.read ? "" : "new"} onClick={() => go(n)}>
              <strong>{n.title}</strong>{n.body && <span>{n.body}</span>}<small>{fmt(n.created_at, "j M, H:i")}</small></button></li>
          ))}</ul> : <p className="dim">Nothing yet. New work and reminders show here.</p>}
          <div className="set">
            <label htmlFor="tone">Tone on this device</label>
            <select id="tone" value={tone} onChange={e => setTone(e.target.value)}>{TONE_NAMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            {permission === "default" && <button className="btn quiet" type="button"
              onClick={async () => setPermission(await Notification.requestPermission())}>Also show pop-ups when I am in another window</button>}
          </div>
        </section>
      )}
      <div className="toasts" role="status">
        {toast && <div className="toast"><button type="button" onClick={() => go(toast)}><strong>{toast.title}</strong>
          {toast.body && <span>{toast.body}</span>}{toast.more > 0 && <small>and {toast.more} more</small>}</button>
          <button type="button" className="shut" aria-label="Close" onClick={() => setToast(null)}>×</button></div>}
      </div>
    </div>
  );
}
