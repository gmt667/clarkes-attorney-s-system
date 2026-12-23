// Errors the API sends back, and checks for what people type into forms.
import { fromLocal, isDate } from "../shared/time.js";
import { values } from "../shared/choices.js";

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const notFound = () => new HttpError(404, "Not found.");
export const denied = () => new HttpError(403, "You do not have access to this page.");

/** A form with mistakes. errors maps field name to message; "_" is for the whole form. */
export class Invalid extends HttpError {
  constructor(errors) { super(400, "Please correct the errors below.", { errors }); }
}

export const REQUIRED = "This field is required.";
const BAD_CHOICE = "Select a valid choice. That choice is not one of the available choices.";

export const toId = v => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
};

/** Reads one form's fields into .data and collects mistakes into .errors. */
export class Form {
  constructor(body) { this.b = body || {}; this.data = {}; this.errors = {}; }

  err(field, msg) { if (!this.errors[field]) this.errors[field] = msg; }
  raw(f) { const v = this.b[f]; return v === undefined || v === null ? "" : String(v).trim(); }

  str(f, { max, required = false } = {}) {
    const v = this.raw(f).replace(/\r\n/g, "\n");
    if (required && !v) this.err(f, REQUIRED);
    else if (max && v.length > max) this.err(f, `Ensure this value has at most ${max} characters (it has ${v.length}).`);
    return (this.data[f] = v);
  }

  email(f) {
    const v = this.str(f, { max: 254 });
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) this.err(f, "Enter a valid email address.");
    return v;
  }

  choice(f, choices, { def, required = true } = {}) {
    let v = this.raw(f) || def || "";
    if (!v) { if (required) this.err(f, REQUIRED); return (this.data[f] = ""); }
    if (!values(choices).includes(v)) this.err(f, BAD_CHOICE);
    return (this.data[f] = v);
  }

  int(f, { min, max, def, required = true } = {}) {
    const s = this.raw(f);
    if (!s) {
      if (def !== undefined) return (this.data[f] = def);
      if (required) this.err(f, REQUIRED);
      return (this.data[f] = null);
    }
    const n = Number(s);
    if (!Number.isInteger(n)) { this.err(f, "Enter a whole number."); return (this.data[f] = null); }
    if (min !== undefined && n < min) this.err(f, `Ensure this value is greater than or equal to ${min}.`);
    if (max !== undefined && n > max) this.err(f, `Ensure this value is less than or equal to ${max}.`);
    return (this.data[f] = n);
  }

  /** A decimal with two places, kept as a string for the database. */
  decimal(f, { min, max, digits = 14, def, required = true } = {}) {
    const s = this.raw(f).replace(/,/g, "");
    if (!s) {
      if (def !== undefined) return (this.data[f] = String(def));
      if (required) this.err(f, REQUIRED);
      return (this.data[f] = null);
    }
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s) || /^()\.(\d+)$/.exec(s);
    if (!m) { this.err(f, "Enter a number."); return (this.data[f] = null); }
    const whole = m[1].replace(/^0+(?=\d)/, "") || "0", frac = m[2] || "";
    if (frac.replace(/0+$/, "").length > 2) this.err(f, "Ensure that there are no more than 2 decimal places.");
    else if (whole.length > digits - 2) this.err(f, `Ensure that there are no more than ${digits} digits in total.`);
    const n = Number(s);
    if (min !== undefined && n < min) this.err(f, `Ensure this value is greater than or equal to ${min}.`);
    if (max !== undefined && n > max) this.err(f, `Ensure this value is less than or equal to ${max}.`);
    return (this.data[f] = `${whole}.${frac.slice(0, 2).padEnd(2, "0")}`);
  }

  date(f, { required = true } = {}) {
    const s = this.raw(f);
    if (!s) { if (required) this.err(f, REQUIRED); return (this.data[f] = null); }
    if (!isDate(s)) { this.err(f, "Enter a valid date."); return (this.data[f] = null); }
    return (this.data[f] = s);
  }

  datetime(f, { required = true } = {}) {
    const s = this.raw(f);
    if (!s) { if (required) this.err(f, REQUIRED); return (this.data[f] = null); }
    const d = fromLocal(s);
    if (!d) { this.err(f, "Enter a valid date/time."); return (this.data[f] = null); }
    return (this.data[f] = d);
  }

  bool(f) {
    const v = this.b[f];
    return (this.data[f] = v === true || ["1", "true", "on", "yes"].includes(String(v).toLowerCase()));
  }

  /** An id that must be one of the offered options. */
  pick(f, options, { required = true } = {}) {
    const s = this.raw(f);
    if (!s) { if (required) this.err(f, REQUIRED); return (this.data[f] = null); }
    const id = toId(s);
    if (!id || !options.some(o => o.id === id)) { this.err(f, BAD_CHOICE); return (this.data[f] = null); }
    return (this.data[f] = id);
  }

  pickMany(f, options) {
    const list = Array.isArray(this.b[f]) ? this.b[f] : this.b[f] ? [this.b[f]] : [];
    const ids = [...new Set(list.map(toId))];
    if (ids.some(id => !id || !options.some(o => o.id === id))) { this.err(f, BAD_CHOICE); return (this.data[f] = []); }
    return (this.data[f] = ids);
  }

  ok() { return Object.keys(this.errors).length === 0; }
  done() { if (!this.ok()) throw new Invalid(this.errors); return this.data; }
}
