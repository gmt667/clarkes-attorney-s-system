// Letters: the text people write in the editor is HTML. Only a small set of tags is kept, so nothing
// pasted or imported can run in someone else's browser. Also turns a letter into a Word file.
import fs from "node:fs";
import path from "node:path";
import sanitizeHtml from "sanitize-html";
import { parseDocument } from "htmlparser2";
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph,
  Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import { ROOT } from "./config.js";

export const MAX_BODY = 2 * 1024 * 1024;

const ALIGN = /^(left|right|center|justify)$/;
export function cleanHtml(html) {
  return sanitizeHtml(String(html || "").slice(0, MAX_BODY), {
    allowedTags: ["p", "br", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "strike", "sub", "sup",
      "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "div", "span", "hr"],
    allowedAttributes: { "*": ["style"], td: ["style", "colspan", "rowspan"], th: ["style", "colspan", "rowspan"] },
    allowedStyles: { "*": { "text-align": [ALIGN] } },
    exclusiveFilter: f => f.tag === "span" && !f.text.trim() && !f.mediaChildren?.length,
  }).trim();
}

// ---- Letterhead pictures, read once.
const asset = name => fs.readFileSync(path.join(ROOT, "server", "assets", name));
let LOGOS;
export const logos = () => (LOGOS ||= { clarkes: asset("clarkes-logo.png"), mls: asset("mls-emblem.png") });

export const MEMBER_LINE = "Member of the Malawi Law Society";
/** The lines of text between the two logos. */
export const letterheadLines = firm => [
  firm.address.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join(", "),
  [firm.phone, firm.email].filter(Boolean).join("  |  "),
];

const NAVY = "1F3458", GOLD = "E0A35E", GREY = "5B6472";
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };

function letterheadTable(firm) {
  const { clarkes, mls } = logos();
  const cell = (children, width, align) => new TableCell({
    children, width: { size: width, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, borders: noBorders,
  });
  const centre = (text, opts = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 },
    children: [new TextRun({ text, font: "Calibri", size: 17, color: GREY, ...opts })] });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: noBorders,
    rows: [new TableRow({ children: [
      cell([new Paragraph({ children: [new ImageRun({ type: "png", data: clarkes, transformation: { width: 165, height: 52 } })] })], 28),
      cell([
        centre(firm.name.toUpperCase(), { bold: true, size: 22, color: NAVY }),
        ...letterheadLines(firm).map(l => centre(l)),
        centre(MEMBER_LINE, { italics: true, color: NAVY }),
      ], 54),
      cell([new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: "png", data: mls, transformation: { width: 62, height: 62 } })] })], 18),
    ] })],
  });
}

// ---- HTML to Word

const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "blockquote", "li", "ul", "ol", "table", "hr"]);
const HEADINGS = { h1: HeadingLevel.HEADING_1, h2: HeadingLevel.HEADING_2, h3: HeadingLevel.HEADING_3, h4: HeadingLevel.HEADING_4 };
const ALIGNS = { left: AlignmentType.LEFT, right: AlignmentType.RIGHT, center: AlignmentType.CENTER, justify: AlignmentType.JUSTIFIED };
const alignOf = el => ALIGNS[(el.attribs?.style || "").match(/text-align:\s*(\w+)/)?.[1]];

function runs(nodes, fmt = {}) {
  const out = [];
  for (const n of nodes) {
    if (n.type === "text") {
      const text = n.data.replace(/\s+/g, " ").replace(/&nbsp;/g, " ");
      if (text) out.push(new TextRun({ text, ...fmt }));
    } else if (n.type === "tag") {
      if (n.name === "br") { out.push(new TextRun({ text: "", break: 1, ...fmt })); continue; }
      if (BLOCKS.has(n.name)) continue;
      const f = { ...fmt };
      if (["b", "strong"].includes(n.name)) f.bold = true;
      if (["i", "em"].includes(n.name)) f.italics = true;
      if (n.name === "u") f.underline = {};
      if (["s", "strike"].includes(n.name)) f.strike = true;
      if (n.name === "sub") f.subScript = true;
      if (n.name === "sup") f.superScript = true;
      out.push(...runs(n.children || [], f));
    }
  }
  return out;
}

/** Turns a list of HTML nodes into Word paragraphs and tables. */
function blocks(nodes, ctx = {}) {
  const out = [];
  let loose = [];
  const flush = () => {
    if (loose.every(n => n.type === "text" && !n.data.trim())) loose = []; // spaces and line breaks between paragraphs
    if (loose.length) { const r = runs(loose, ctx.fmt); if (r.length) out.push(new Paragraph({ children: r, ...ctx.para })); loose = []; }
  };
  for (const n of nodes) {
    if (n.type !== "tag" || !BLOCKS.has(n.name)) { loose.push(n); continue; }
    flush();
    const align = alignOf(n);
    const para = { ...(ctx.para || {}), ...(align ? { alignment: align } : {}) };
    switch (n.name) {
      case "p": case "div": {
        const inner = n.children || [];
        if (inner.some(c => c.type === "tag" && BLOCKS.has(c.name))) out.push(...blocks(inner, { ...ctx, para }));
        else out.push(new Paragraph({ children: runs(inner, ctx.fmt), ...para }));
        break;
      }
      case "h1": case "h2": case "h3": case "h4":
        out.push(new Paragraph({ heading: HEADINGS[n.name], children: runs(n.children || [], { ...ctx.fmt, color: NAVY }), ...para }));
        break;
      case "blockquote":
        out.push(...blocks(n.children || [], { ...ctx, para: { ...para, indent: { left: 720 } } }));
        break;
      case "hr":
        out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } }, children: [] }));
        break;
      case "ul": case "ol": {
        const level = Math.min(ctx.level ?? 0, 5);
        const instance = n.name === "ol" ? ++ctx.counter.n : 0;
        for (const li of (n.children || []).filter(c => c.type === "tag" && c.name === "li")) {
          const inner = li.children || [];
          const nested = inner.filter(c => c.type === "tag" && (c.name === "ul" || c.name === "ol"));
          const text = inner.filter(c => !nested.includes(c));
          out.push(new Paragraph({
            children: runs(text.flatMap(c => (c.type === "tag" && BLOCKS.has(c.name) ? c.children || [] : [c])), ctx.fmt),
            ...(n.name === "ul" ? { bullet: { level } } : { numbering: { reference: "numbers", level, instance } }),
            ...para,
          }));
          for (const sub of nested) out.push(...blocks([sub], { ...ctx, level: level + 1 }));
        }
        break;
      }
      case "table": {
        const rows = [];
        const walk = el => (el.children || []).forEach(c => {
          if (c.type !== "tag") return;
          if (c.name === "tr") rows.push(c);
          else if (["thead", "tbody"].includes(c.name)) walk(c);
        });
        walk(n);
        if (!rows.length) break;
        const cols = Math.max(...rows.map(r => (r.children || []).filter(c => c.type === "tag").length));
        out.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: rows.map(r => new TableRow({ children: (() => {
            const cells = (r.children || []).filter(c => c.type === "tag" && ["td", "th"].includes(c.name));
            while (cells.length < cols) cells.push({ type: "tag", name: "td", children: [] });
            return cells.map(c => {
              const content = blocks(c.children || [], { counter: ctx.counter, fmt: c.name === "th" ? { bold: true } : undefined });
              const kids = content.length ? content : [new Paragraph({ children: [] })];
              return new TableCell({ children: kids, width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE } });
            });
          })() })),
        }));
        out.push(new Paragraph({ children: [] }));
        break;
      }
      default: break;
    }
  }
  flush();
  return out;
}

/** A letter as a Word file (a Buffer), with the letterhead at the top of every page. */
export async function letterToDocx({ title, body }, firm) {
  const dom = parseDocument(cleanHtml(body));
  const content = blocks(dom.children, { counter: { n: 0 } });
  const doc = new Document({
    creator: firm.name,
    title,
    description: "clarkes-office",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering: { config: [{ reference: "numbers", levels: [0, 1, 2, 3, 4, 5].map(level => ({
      level, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
      text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    })) }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 2300, bottom: 1300, left: 1300, right: 1300, header: 500 } } },
      headers: { default: new Header({ children: [
        letterheadTable(firm),
        new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: GOLD, space: 1 } }, children: [] }),
      ] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
        new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], size: 16, color: GREY }),
      ] })] }) },
      children: content.length ? content : [new Paragraph({ children: [] })],
    }],
  });
  return Packer.toBuffer(doc);
}
