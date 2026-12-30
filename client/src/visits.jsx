// The line at the top of each page that says who used it before. Each person can hide it for themselves.
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { post } from "./api.js";
import { fmt } from "./ui.jsx";
import { localDate } from "../../shared/time.js";

const PAGE = /^\/(cases|clients|calendar|dates|appointments|invoices|documents|conflict-check|website-pictures|posters|staff|settings|activity)(\/\d+(\/edit)?)?$/;
const KEY = "hide-used-before";
export const usedHidden = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
export function hideUsed(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* storage is blocked: kept until the page is closed */ } }
const when = at => (localDate(at) === localDate() ? `today at ${fmt(at, "H:i")}` : fmt(at, "j M Y, H:i"));

export function UsedBefore() {
  const { pathname } = useLocation();
  const page = PAGE.test(pathname) && pathname !== "/dates" ? pathname : null;
  const [seen, setSeen] = useState(null);
  const [hidden, setHidden] = useState(usedHidden);
  useEffect(() => {
    let live = true;
    setSeen(null);
    setHidden(usedHidden()); // it may have been changed in My settings
    // Told to the server even when the line is hidden, so the next person still sees who was here
    if (page) post("/visits", { page }).then(d => live && setSeen({ page, others: d.others }), () => {});
    return () => { live = false; };
  }, [page]);
  if (!page || seen?.page !== page) return null;
  const set = v => { setHidden(v); hideUsed(v); };
  if (hidden) return <p className="used noprint"><button className="link" type="button" onClick={() => set(false)}>Show who used this page</button></p>;
  const [last, ...more] = seen.others;
  return (
    <div className="used noprint">
      {last ? <span>Last used by <b>{last.name}</b>, {when(last.at)}</span> : <span>Nobody else has used this page yet</span>}
      {more.length > 0 && <details><summary>{more.length} more</summary><ul>{more.map(o => <li key={o.name + o.at}>{o.name}, {when(o.at)}</li>)}</ul></details>}
      <button className="link" type="button" onClick={() => set(true)}>Hide</button>
    </div>
  );
}
