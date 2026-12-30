// Offers to install the office system as an app, on any phone or computer.
// Chrome, Edge and similar browsers have an install window we can open. Safari and Firefox do not, so there we show the steps.
import { useState, useSyncExternalStore } from "react";

let prompt = null, installed = false, version = 0;
const listeners = new Set();
const changed = () => { version++; listeners.forEach(f => f()); };
const useChanges = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f); }, () => version);

window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; changed(); });
window.addEventListener("appinstalled", () => { prompt = null; installed = true; changed(); });

const KEY = "office-install-declined";
let declined = false;
try { declined = localStorage.getItem(KEY) === "1"; } catch { /* storage is blocked: ask again next time */ }
function decline() {
  declined = true;
  try { localStorage.setItem(KEY, "1"); } catch { /* as above */ }
  changed();
}

const ua = navigator.userAgent;
/** Already in an app: installed from the browser, or the Android or Windows app. */
const inApp = () => installed || navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || /ClarkesOfficeApp|Electron/.test(ua);

/** The steps for browsers without an install window, or null where nothing should be offered. */
export function stepsFor(agent, touchPoints = 0) {
  const ios = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1); // an iPad says it is a Mac
  if (ios) return ["Tap the Share button (a square with an arrow pointing up).", "Choose “Add to Home Screen”. You may need to scroll down.", "Tap “Add”."];
  if (/Firefox/.test(agent)) return /Android/.test(agent)
    ? ["Tap the menu button (three dots).", "Tap “Install” or “Add app to Home screen”."]
    : ["Firefox may not be able to install apps on this computer.", "Open this page in Chrome or Edge, then choose “Install”."];
  if (/Macintosh/.test(agent) && /Safari/.test(agent) && !/Chrome|Chromium|Edg/.test(agent))
    return ["In the menu bar at the top of the screen, open “File”.", "Choose “Add to Dock”, then “Add”. This needs macOS Sonoma or newer."];
  return null; // Chrome and Edge say when they can install; if they do not, it is installed already
}

function useInstall() {
  useChanges();
  const steps = prompt ? null : stepsFor(ua, navigator.maxTouchPoints);
  return { available: !inApp() && Boolean(prompt || steps), steps, declined };
}

async function openPrompt() {
  const p = prompt;
  prompt = null; // a browser lets each one be used once
  await p.prompt();
  const { outcome } = await p.userChoice;
  if (outcome === "dismissed") decline(); else changed();
}

const Steps = ({ steps }) => <ol>{steps.map(s => <li key={s}>{s}</li>)}</ol>;

/** The offer on the sign-in page and at the top of the system, until the person answers. */
export function InstallOffer() {
  const { available, steps, declined: no } = useInstall();
  const [show, setShow] = useState(false);
  if (!available || no) return null;
  return (
    <section className="install noprint" aria-label="Install the app">
      <img src="/icon-192.png" alt="" width="44" height="44" />
      <div><strong>Install Clarkes Office?</strong><p>Open it from its own icon on this device, without the browser.</p>
        {show && <Steps steps={steps} />}</div>
      <div className="acts">
        {!show && <button className="btn" type="button" onClick={() => (steps ? setShow(true) : openPrompt())}>Install</button>}
        <button className="btn quiet" type="button" onClick={decline}>{show ? "Close" : "Not now"}</button>
      </div>
    </section>
  );
}

/** Stays in the menu for people who chose "Not now". */
export function InstallLink() {
  const { available, steps, declined: no } = useInstall();
  const [show, setShow] = useState(false);
  if (!available || !no) return null;
  return <><button className="link" type="button" aria-expanded={steps ? show : undefined} onClick={() => (steps ? setShow(!show) : openPrompt())}>Install the app</button>
    {show && steps && <Steps steps={steps} />}</>;
}
