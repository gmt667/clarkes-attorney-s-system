// Spreadsheet cells and formulas, used by the page (to show results) and the server (to export to Excel).
// A sheet is { cells: string[][], header: boolean }. A cell that starts with "=" is a formula.
// Formulas support + - * / ^ &, comparisons, ranges like A1:B5, and the functions in FUNCS below.

export const MAX_ROWS = 2000;
export const MAX_COLS = 52;
export const MAX_CELL = 2000;

export function colName(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** A blank sheet of the given size. */
export const blankSheet = (rows = 20, cols = 8) => ({ header: true, cells: Array.from({ length: rows }, () => Array(cols).fill("")) });

/** "1,250.50" → 1250.5; anything that is not a plain number → null. */
export function asNumber(raw) {
  const s = String(raw ?? "").trim();
  if (!/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?%?$/.test(s) || !/\d/.test(s)) return null;
  const n = Number(s.replace(/,/g, "").replace(/%$/, ""));
  return s.endsWith("%") ? n / 100 : n;
}

class FormulaError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new FormulaError(code); };

// ---- Reading a formula into tokens, then into a tree

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    let m;
    if ((m = rest.match(/^\$?([A-Za-z]{1,2})\$?(\d{1,5})(?::\$?([A-Za-z]{1,2})\$?(\d{1,5}))?(?![A-Za-z0-9_(])/))) {
      out.push(m[3] ? { t: "range", a: [colIndex(m[1]), +m[2] - 1], b: [colIndex(m[3]), +m[4] - 1] } : { t: "ref", c: colIndex(m[1]), r: +m[2] - 1 });
      i += m[0].length;
    } else if ((m = rest.match(/^\d+(\.\d+)?|^\.\d+/))) { out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; }
    else if ((m = rest.match(/^"((?:[^"]|"")*)"/))) { out.push({ t: "str", v: m[1].replace(/""/g, '"') }); i += m[0].length; }
    else if ((m = rest.match(/^(TRUE|FALSE)(?![A-Za-z0-9_(])/i))) { out.push({ t: "bool", v: m[1].toUpperCase() === "TRUE" }); i += m[0].length; }
    else if ((m = rest.match(/^[A-Za-z][A-Za-z0-9.]*(?=\s*\()/))) { out.push({ t: "fn", v: m[0].toUpperCase() }); i += m[0].length; }
    else if ((m = rest.match(/^(<>|<=|>=|[-+*/^&=<>(),:%])/))) { out.push({ t: "op", v: m[0] }); i += m[0].length; }
    else fail("#NAME?");
  }
  return out;
}

function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = v => peek()?.t === "op" && peek().v === v;
  const take = v => { if (!isOp(v)) fail("#ERROR!"); p++; };
  const LEVELS = [["=", "<>", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]];
  function binary(level) {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    while (peek()?.t === "op" && LEVELS[level].includes(peek().v)) {
      const op = toks[p++].v;
      left = { t: "bin", op, a: left, b: binary(level + 1) };
    }
    return left;
  }
  function unary() {
    if (isOp("-")) { p++; return { t: "neg", a: unary() }; }
    if (isOp("+")) { p++; return unary(); }
    let node = primary();
    while (isOp("%")) { p++; node = { t: "bin", op: "/", a: node, b: { t: "num", v: 100 } }; }
    return node;
  }
  function primary() {
    const tok = toks[p++];
    if (!tok) fail("#ERROR!");
    if (["num", "str", "bool", "ref", "range"].includes(tok.t)) return tok;
    if (tok.t === "fn") {
      take("(");
      const args = [];
      if (!isOp(")")) { do { args.push(binary(0)); } while (isOp(",") && ++p); }
      take(")");
      return { t: "call", fn: tok.v, args };
    }
    if (tok.t === "op" && tok.v === "(") { const e = binary(0); take(")"); return e; }
    return fail("#ERROR!");
  }
  const tree = binary(0);
  if (p !== toks.length) fail("#ERROR!");
  return tree;
}

// ---- Working out values

const flat = args => args.flatMap(a => (Array.isArray(a) ? a.flat() : [a]));
const nums = args => flat(args).filter(v => typeof v === "number");
const toNum = v => {
  if (typeof v === "number") return v;
  if (v === "" || v === null || v === undefined) return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = asNumber(v);
  return n === null ? fail("#VALUE!") : n;
};
const single = v => (Array.isArray(v) ? fail("#VALUE!") : v);

const FUNCS = {
  SUM: a => nums(a).reduce((s, n) => s + n, 0),
  AVERAGE: a => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : fail("#DIV/0!"); },
  MIN: a => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: a => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNT: a => nums(a).length,
  COUNTA: a => flat(a).filter(v => v !== "" && v !== null && v !== undefined).length,
  ROUND: ([v, d = 0]) => { const f = 10 ** toNum(single(d)); return Math.round(toNum(single(v)) * f) / f; },
  ABS: ([v]) => Math.abs(toNum(single(v))),
  IF: ([c, yes = true, no = false]) => (toNum(single(c)) ? single(yes) : single(no)),
  AND: a => flat(a).every(v => toNum(v)),
  OR: a => flat(a).some(v => toNum(v)),
  NOT: ([v]) => !toNum(single(v)),
  CONCAT: a => flat(a).map(v => (v ?? "")).join(""),
  UPPER: ([v]) => String(single(v) ?? "").toUpperCase(),
  LOWER: ([v]) => String(single(v) ?? "").toLowerCase(),
};
export const FUNCTION_NAMES = Object.keys(FUNCS);

/**
 * Works out every cell. Returns a grid of values: numbers, strings, booleans,
 * or { error: "#REF!" } style objects for cells whose formula cannot be worked out.
 */
export function compute(cells) {
  const rows = cells.length, cols = Math.max(0, ...cells.map(r => r.length));
  const memo = new Map(), busy = new Set(), trees = new Map();
  function cell(r, c) {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return "";
    const key = r * 100000 + c;
    if (memo.has(key)) { const v = memo.get(key); if (v?.error) throw new FormulaError(v.error); return v; }
    const raw = String(cells[r]?.[c] ?? "");
    if (!raw.startsWith("=")) {
      const n = asNumber(raw);
      const v = n === null ? raw : n;
      memo.set(key, v);
      return v;
    }
    if (busy.has(key)) fail("#CYCLE!");
    busy.add(key);
    let v;
    try {
      if (!trees.has(key)) trees.set(key, parse(raw.slice(1)));
      v = single(evalNode(trees.get(key)));
      if (typeof v === "number" && !Number.isFinite(v)) fail("#DIV/0!");
    } catch (e) {
      v = { error: e instanceof FormulaError ? e.code : "#ERROR!" };
    } finally { busy.delete(key); }
    memo.set(key, v);
    if (v?.error) throw new FormulaError(v.error);
    return v;
  }
  function evalNode(n) {
    switch (n.t) {
      case "num": case "str": case "bool": return n.v;
      case "ref": return n.r >= rows || n.c >= cols ? "" : cell(n.r, n.c);
      case "range": {
        const [r1, r2] = [Math.min(n.a[1], n.b[1]), Math.max(n.a[1], n.b[1])];
        const [c1, c2] = [Math.min(n.a[0], n.b[0]), Math.max(n.a[0], n.b[0])];
        if ((r2 - r1 + 1) * (c2 - c1 + 1) > 200000) fail("#REF!");
        const out = [];
        for (let r = r1; r <= Math.min(r2, rows - 1); r++) { const row = []; for (let c = c1; c <= Math.min(c2, cols - 1); c++) row.push(cell(r, c)); out.push(row); }
        return out;
      }
      case "neg": return -toNum(single(evalNode(n.a)));
      case "call": {
        const f = FUNCS[n.fn] || fail("#NAME?");
        return f(n.args.map(evalNode));
      }
      case "bin": {
        const a = single(evalNode(n.a)), b = single(evalNode(n.b));
        switch (n.op) {
          case "+": return toNum(a) + toNum(b);
          case "-": return toNum(a) - toNum(b);
          case "*": return toNum(a) * toNum(b);
          case "/": return toNum(b) === 0 ? fail("#DIV/0!") : toNum(a) / toNum(b);
          case "^": return toNum(a) ** toNum(b);
          case "&": return `${a ?? ""}${b ?? ""}`;
          default: {
            const both = typeof a === "number" || typeof b === "number" ? [toNum(a), toNum(b)] : [String(a).toLowerCase(), String(b).toLowerCase()];
            const [x, y] = both;
            return { "=": x === y, "<>": x !== y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y }[n.op];
          }
        }
      }
      default: return fail("#ERROR!");
    }
  }
  const out = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      try { row.push(cell(r, c)); } catch (e) { row.push({ error: e instanceof FormulaError ? e.code : "#ERROR!" }); }
    }
    out.push(row);
  }
  return out;
}

/** How a worked-out value is shown in a cell. Formula results are rounded to 2 decimals. */
export function show(v, raw) {
  if (v?.error) return v.error;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (!String(raw ?? "").startsWith("=")) return String(raw ?? "");
  return typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(v ?? "");
}

/** Checks and tidies a sheet sent by the page. Returns null when it is not a sheet. */
export function cleanSheet(s) {
  if (!s || !Array.isArray(s.cells)) return null;
  const rows = Array.from(s.cells.slice(0, MAX_ROWS), r => (Array.isArray(r) ? Array.from(r.slice(0, MAX_COLS), v => String(v ?? "").slice(0, MAX_CELL)) : []));
  const cols = Math.max(1, ...rows.map(r => r.length));
  if (!rows.length) rows.push([]);
  return { header: Boolean(s.header), cells: rows.map(r => [...r, ...Array(cols - r.length).fill("")]) };
}
