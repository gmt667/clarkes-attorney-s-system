// Spreadsheets to and from Excel, CSV import, and Word import.
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { compute, asNumber, cleanSheet, MAX_ROWS, MAX_COLS, MAX_CELL } from "../shared/sheet.js";
import { cleanHtml, logos, letterheadLines, MEMBER_LINE } from "./richtext.js";

// Our Excel exports put the letterhead in the first rows; this note says where the data starts,
// so importing one of our own files again skips the letterhead.
const MARK = "clarkes-office:data-row=";
const HEAD_ROWS = 5;

/** A spreadsheet as an Excel file (a Buffer), with the letterhead above the cells. */
export async function sheetToXlsx({ title, sheet }, firm) {
  const { cells, header } = cleanSheet(sheet) || cleanSheet({ cells: [[]] });
  const values = compute(cells);
  const wb = new ExcelJS.Workbook();
  wb.creator = firm.name;
  wb.title = title;
  wb.description = `${MARK}${HEAD_ROWS + 2}`;
  const ws = wb.addWorksheet(title.replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim() || "Sheet1", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: "&C&8Page &P of &N" },
    views: [{ state: "frozen", ySplit: HEAD_ROWS + 1 + (header ? 1 : 0) }],
  });
  const cols = Math.max(cells[0].length, 6);

  // Column widths from the longest entry, within reason.
  for (let c = 0; c < cols; c++) {
    const longest = Math.max(8, ...cells.map((r, i) => String(r[c]?.startsWith?.("=") ? values[i][c] ?? "" : r[c] ?? "").length));
    ws.getColumn(c + 1).width = Math.min(45, longest + 3);
  }

  // Letterhead: Clarkes logo on the left, the firm's details in the middle, the Society's emblem on the right.
  const { clarkes, mls } = logos();
  const navy = { argb: "FF1F3458" }, grey = { argb: "FF5B6472" };
  const lines = [[firm.name.toUpperCase(), { bold: true, size: 13, color: navy }], ...letterheadLines(firm).map(l => [l, { size: 9, color: grey }]),
    [MEMBER_LINE, { italic: true, size: 9, color: navy }]];
  for (let i = 0; i < HEAD_ROWS; i++) ws.getRow(i + 1).height = 17;
  lines.forEach(([text, font], i) => {
    ws.mergeCells(i + 1, 3, i + 1, cols - 1);
    const cell = ws.getCell(i + 1, 3);
    cell.value = text;
    cell.font = { name: "Calibri", ...font };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });
  ws.addImage(wb.addImage({ buffer: clarkes, extension: "png" }), { tl: { col: 0.1, row: 0.4 }, ext: { width: 175, height: 55 }, editAs: "oneCell" });
  ws.addImage(wb.addImage({ buffer: mls, extension: "png" }), { tl: { col: cols - 1 + 0.2, row: 0.15 }, ext: { width: 72, height: 72 }, editAs: "oneCell" });
  for (let c = 1; c <= cols; c++) ws.getCell(HEAD_ROWS + 1, c).border = { top: { style: "medium", color: { argb: "FFE0A35E" } } };
  ws.getRow(HEAD_ROWS + 1).height = 6;

  // The cells. Formulas go to Excel as formulas, with their worked-out value, so Excel can keep working them out.
  const start = HEAD_ROWS + 2;
  cells.forEach((row, r) => {
    const xr = ws.getRow(start + r);
    row.forEach((raw, c) => {
      if (raw === "") return;
      const cell = xr.getCell(c + 1);
      const v = values[r][c];
      if (raw.startsWith("=")) {
        const result = v?.error ? { error: v.error } : v;
        cell.value = { formula: shiftRefs(raw.slice(1), start - 1), result };
      } else {
        const n = asNumber(raw);
        cell.value = n === null ? raw : n;
        if (n !== null && /,/.test(raw)) cell.numFmt = /\./.test(raw) ? "#,##0.00" : "#,##0";
        if (n !== null && raw.trim().endsWith("%")) cell.numFmt = "0.##%";
      }
      if (header && r === 0) cell.font = { bold: true };
    });
    if (header && r === 0) row.forEach((_, c) => { xr.getCell(c + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } }; });
  });
  ws.pageSetup.printArea = `A1:${ws.getColumn(cols).letter}${start + cells.length - 1}`;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** In the export the cells sit lower than in the system, so every A1-style reference moves down by `by` rows. */
export function shiftRefs(formula, by) {
  return formula.replace(/("(?:[^"]|"")*")|(?<![A-Za-z0-9_.])(\$?)([A-Za-z]{1,2})(\$?)(\d{1,5})(?![A-Za-z0-9_(])/g,
    (m, str, d1, col, d2, row) => (str ? str : `${d1}${col}${d2}${Number(row) + by}`));
}

const tooBig = () => Object.assign(new Error("too big"), { tooBig: true });

/** The first worksheet of an Excel file as a sheet. Returns { sheet, note }. */
export async function xlsxToSheet(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets.find(w => w.state !== "hidden") || wb.worksheets[0];
  if (!ws) return { sheet: cleanSheet({ cells: [[]] }), note: "" };
  const ours = String(wb.description || "").startsWith(MARK);
  const first = ours ? Number(String(wb.description).slice(MARK.length)) || 1 : 1;
  const cells = [];
  let unknownFns = 0;
  ws.eachRow({ includeEmpty: true }, (row, rn) => {
    if (rn < first) return;
    if (rn - first >= MAX_ROWS) throw tooBig();
    const out = [];
    row.eachCell({ includeEmpty: true }, (cell, cn) => {
      if (cn > MAX_COLS) return;
      out[cn - 1] = cellText(cell, ours ? first - 1 : 0, () => unknownFns++);
    });
    cells[rn - first] = out;
  });
  for (let i = 0; i < cells.length; i++) cells[i] ||= [];
  const notes = [];
  if (wb.worksheets.length > 1) notes.push(`Only the first sheet, "${ws.name}", was brought in.`);
  if (unknownFns) notes.push("Some formulas use functions this system does not have; their cells show an error here but still work in the original file.");
  return { sheet: cleanSheet({ header: true, cells }), note: notes.join(" ") };
}

function cellText(cell, up, unknown) {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  const formula = cell.formula || v.formula || v.sharedFormula;
  if (formula) {
    if (/\b(VLOOKUP|HLOOKUP|INDEX|MATCH|SUMIF|COUNTIF|TODAY|NOW|DATE|TEXT|IFERROR|XLOOKUP)\s*\(/i.test(formula)) unknown();
    return `=${up ? shiftRefs(formula, -up) : formula}`.slice(0, MAX_CELL);
  }
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (v.richText) return v.richText.map(t => t.text).join("").slice(0, MAX_CELL);
    if (v.text !== undefined) return String(v.text).slice(0, MAX_CELL);
    if (v.error) return v.error;
    if (v.result !== undefined) return String(v.result);
    return "";
  }
  return String(v).slice(0, MAX_CELL);
}

/** A CSV file as a sheet. */
export function csvToSheet(text) {
  const rows = [[]];
  let cell = "", quoted = false;
  const src = String(text).replace(/^\uFEFF/, "");
  const sep = (src.split("\n")[0].match(/;/g)?.length || 0) > (src.split("\n")[0].match(/,/g)?.length || 0) ? ";" : ",";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      rows.at(-1).push(cell); cell = "";
      if (rows.length >= MAX_ROWS) throw tooBig();
      rows.push([]);
    } else cell += ch;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell);
  if (!rows.at(-1).length) rows.pop();
  return { sheet: cleanSheet({ header: true, cells: rows }), note: "" };
}

/** A Word file as letter text. Returns { body, note }. */
export async function docxToHtml(buffer) {
  const r = await mammoth.convertToHtml({ buffer }, { ignoreEmptyParagraphs: false });
  const lost = /<img/i.test(r.value) ? "Pictures in the Word file were not brought in; the original file is kept with the document." : "";
  return { body: cleanHtml(r.value), note: lost };
}

/** A sheet as CSV text. */
export function sheetToCsv({ sheet }) {
  const { cells } = cleanSheet(sheet) || { cells: [] };
  const values = compute(cells);
  const esc = s => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return "\uFEFF" + cells.map((row, r) => row.map((raw, c) => {
    const v = values[r][c];
    return esc(raw.startsWith("=") ? (v?.error ? v.error : String(v ?? "")) : raw);
  }).join(",")).join("\r\n") + "\r\n";
}
