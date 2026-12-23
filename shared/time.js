// Dates and times in the firm's time zone, and the display formats the pages use.
export const TIME_ZONE = "Africa/Blantyre";

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
function parts(d) {
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(d)) p[type] = value;
  return p;
}

/** Today's (or a moment's) date in the firm's time zone, as YYYY-MM-DD. */
export function localDate(d = new Date()) {
  const p = parts(new Date(d));
  return `${p.year}-${p.month}-${p.day}`;
}

/** A moment as the value of an <input type="datetime-local">. */
export function toLocalInput(d) {
  if (!d) return "";
  const p = parts(new Date(d));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "YYYY-MM-DDTHH:MM" on the office clock -> Date. Null if it is not a real date and time. */
export function fromLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(s || "").trim());
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi, se || 0);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  const p = parts(check);
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(guess - (shown - guess));
}

export function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Formats a date ("YYYY-MM-DD") or a moment (Date or ISO string) with Django-style letters:
 * D Mon, l Monday, j 5, M Jan, F January, Y 2026, H 09, i 05.
 */
export function fmt(v, pattern) {
  if (!v) return "";
  let y, mo, d, h = "00", mi = "00", wd;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    [y, mo, d] = v.split("-").map(Number);
    wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  } else {
    const p = parts(new Date(v));
    y = +p.year; mo = +p.month; d = +p.day; h = p.hour; mi = p.minute;
    wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  }
  const map = { D: DAYS[wd].slice(0, 3), l: DAYS[wd], j: d, M: MONTHS[mo - 1].slice(0, 3), F: MONTHS[mo - 1], Y: y, H: h, i: mi };
  return pattern.replace(/[DljMFYHi]/g, c => map[c]);
}

/** Money as 1,234.50 */
export function mwk(v) {
  return Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Money string -> whole cents, so sums and comparisons are exact. */
export function cents(v) {
  const s = String(v ?? "0").trim();
  const m = /^(-?)(\d*)(?:\.(\d{0,2})\d*)?$/.exec(s);
  if (!m) return 0;
  return (m[1] ? -1 : 1) * (Number(m[2] || 0) * 100 + Number((m[3] || "").padEnd(2, "0")));
}

/** 2.50 -> "2.5", 2.00 -> "2" */
export const trimNum = v => String(Number(v));
