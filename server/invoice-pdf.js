// An invoice as a PDF file, laid out like the printed invoice page.
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { ROOT } from "./config.js";
import { fmt, mwk, trimNum } from "../shared/time.js";

const LOGO = path.join(ROOT, "client", "public", "clarkes-logo.png");
const NAVY = "#1d3557", GOLD = "#e0a35e", GREY = "#5b6672", LINE = "#d5dbe1", AMBER = "#a15c00";

/** Returns the PDF as a Buffer. inv carries lines and payments, as GET /invoices/:id gives them. */
export function invoicePdf(inv, firm) {
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `Invoice ${inv.number}`, Author: firm.name } });
  const chunks = [];
  doc.on("data", c => chunks.push(c));
  const done = new Promise(resolve => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const L = doc.page.margins.left, R = doc.page.width - doc.page.margins.right, W = R - L;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  // Top: logo and firm on the left, invoice details on the right.
  let y = 50;
  if (fs.existsSync(LOGO)) doc.image(LOGO, L, y, { width: 190 });
  else doc.font("Helvetica-Bold").fontSize(16).fillColor(NAVY).text(firm.name, L, y);
  const firmLines = [...String(firm.address || "").split("\n"), firm.phone, firm.email, firm.tax_number && `TPIN ${firm.tax_number}`]
    .map(s => (s || "").trim()).filter(Boolean);
  doc.font("Helvetica").fontSize(9).fillColor(GREY).text(firmLines.join("\n"), L, y + 66, { width: 250 });
  const firmBottom = doc.y;

  doc.font("Helvetica-Bold").fontSize(22).fillColor(NAVY).text("INVOICE", L + W / 2, y, { width: W / 2, align: "right" });
  let ry = y + 34;
  for (const [k, v] of [["Invoice", inv.number], ["Date", fmt(inv.date, "j F Y")], ["Payment due", fmt(inv.due, "j F Y")], ["File no.", inv.matter_number]]) {
    doc.font("Helvetica").fontSize(9.5).fillColor(GREY).text(k, R - 230, ry, { width: 85 });
    doc.font("Helvetica-Bold").fillColor("#111").text(v || "", R - 145, ry, { width: 145, align: "right" });
    ry += 16;
  }
  y = Math.max(firmBottom, ry) + 12;
  doc.moveTo(L, y).lineTo(R, y).lineWidth(2.5).strokeColor(GOLD).stroke();
  y += 16;

  if (inv.status !== "issued") {
    doc.font("Helvetica-Bold").fontSize(11).fillColor(AMBER).text(String(inv.state_label || inv.status).toUpperCase(), L, y);
    y = doc.y + 8;
  }

  // Who it is for.
  const block = (label, text, bold) => {
    doc.font("Helvetica").fontSize(9).fillColor(GREY).text(label, L, y);
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10.5).fillColor("#111").text(text, L, doc.y + 1, { width: W * 0.65 });
    y = doc.y + 10;
  };
  block("To", inv.client_name, true);
  if (inv.client_address) { y -= 8; doc.font("Helvetica").fontSize(10).fillColor("#111").text(inv.client_address, L, y, { width: W * 0.65 }); y = doc.y + 10; }
  block("For", inv.matter_title);

  // Lines of work and charges.
  const cols = [{ t: "Description", w: W - 255, a: "left" }, { t: "Quantity", w: 65, a: "right" }, { t: "Rate (MWK)", w: 90, a: "right" }, { t: "Amount (MWK)", w: 100, a: "right" }];
  const row = (cells, { bold = false, color = "#111", size = 10 } = {}) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(String(c ?? ""), { width: cols[i].w - 8 })));
    if (y + h + 10 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
    let x = L;
    cells.forEach((c, i) => { doc.fillColor(color).text(String(c ?? ""), x + 4, y + 5, { width: cols[i].w - 8, align: cols[i].a }); x += cols[i].w; });
    y += h + 10;
  };
  const rule = (color = LINE, width = 0.75) => { doc.moveTo(L, y).lineTo(R, y).lineWidth(width).strokeColor(color).stroke(); };
  row(cols.map(c => c.t), { bold: true, color: NAVY, size: 9.5 });
  rule(NAVY, 1);
  for (const l of inv.lines) { row([l.description, trimNum(l.quantity), mwk(l.rate), mwk(l.total)]); rule(); }

  // Totals, right-aligned under the amounts.
  y += 6;
  const total = (label, value, bold) => {
    if (y + 20 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 10).fillColor("#111");
    doc.text(label, R - 290, y, { width: 180, align: "right" });
    doc.text(value, R - 104, y, { width: 100, align: "right" });
    y += bold ? 19 : 16;
  };
  if (Number(inv.vat_rate) > 0) { total("Subtotal", mwk(inv.subtotal)); total(`VAT ${trimNum(inv.vat_rate)}%`, mwk(inv.vat)); }
  total("Total (MWK)", mwk(inv.total), true);
  if (Number(inv.paid) > 0) { total("Paid", mwk(inv.paid)); total("Balance (MWK)", mwk(inv.balance), true); }

  // Notes and how to pay.
  const para = (label, text) => {
    if (!text) return;
    y += 12;
    if (y + 40 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
    if (label) { doc.font("Helvetica").fontSize(9).fillColor(GREY).text(label, L, y); y = doc.y + 2; }
    doc.font("Helvetica").fontSize(10).fillColor("#111").text(text, L, y, { width: W });
    y = doc.y;
  };
  para("", inv.notes);
  para("How to pay", firm.payment_details);

  doc.end();
  return done;
}
