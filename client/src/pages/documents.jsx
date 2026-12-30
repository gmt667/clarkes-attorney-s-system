// The document library: write letters and spreadsheets on the firm's letterhead, upload or import files,
// and print, export, edit or open anything saved.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, post, put } from "../api.js";
import { Fields, Head, Loaded, Pages, fmt, useFirm, useForm, useGo, useLoad } from "../ui.jsx";
import { blankSheet, colName, compute, show, MAX_COLS, MAX_ROWS } from "../../../shared/sheet.js";
import { localDate } from "../../../shared/time.js";

const del = path => api(path, { method: "DELETE" });

/** Clarkes logo on the left, the firm's details in the middle, the Malawi Law Society emblem on the right. */
export function Letterhead() {
  const firm = useFirm();
  const address = firm.address.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join(", ");
  return (
    <header className="letterhead">
      <img className="lh-logo" src="/clarkes-logo.png" alt={firm.name} width="170" height="54" />
      <div className="lh-text">
        <strong>{firm.name.toUpperCase()}</strong>
        <span>{address}</span>
        <span>{[firm.phone, firm.email].filter(Boolean).join("  |  ")}</span>
        <em>Member of the Malawi Law Society</em>
      </div>
      <img className="lh-mls" src="/mls-emblem.png" alt="Malawi Law Society" width="74" height="74" />
    </header>
  );
}

const caseText = d => (d.matter_id ? `${d.matter_number} ${d.matter_title}` : "Firm document");

// ---- The list

export function DocList() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const state = useLoad(`/documents?${params}`);
  const options = useLoad("/documents/options");
  const kind = params.get("kind") || "";
  const filter = e => {
    e.preventDefault();
    const p = new URLSearchParams();
    for (const k of ["q", "case"]) if (e.target[k].value) p.set(k, e.target[k].value);
    if (kind) p.set("kind", kind);
    navigate(`?${p}`);
  };
  const tabs = [["", "All"], ["letter", "Letters"], ["sheet", "Spreadsheets"], ["file", "Uploaded files"]].map(([v, l]) => {
    const p = new URLSearchParams(params); p.delete("page"); v ? p.set("kind", v) : p.delete("kind");
    return [v, l, `?${p}`];
  });
  return (
    <>
      <Head title="Documents">
        <Link className="btn" to="/documents/new?kind=letter">New letter</Link>
        <Link className="btn quiet" to="/documents/new?kind=sheet">New spreadsheet</Link>
        <Link className="btn quiet" to="/documents/upload">Upload or import</Link>
      </Head>
      <nav className="tabs" aria-label="Show">
        {tabs.map(([v, l, to]) => <Link key={v || "all"} to={to} className={kind === v ? "current" : ""}>{l}</Link>)}
      </nav>
      <form className="card bar" onSubmit={filter} key={params.toString()}>
        <div className="field"><label htmlFor="d-q">Search</label><input id="d-q" name="q" type="search" defaultValue={params.get("q") || ""} placeholder="Title, file name or case" /></div>
        <div className="field"><label htmlFor="d-case">Case</label>
          <select id="d-case" name="case" defaultValue={params.get("case") || ""}>
            <option value="">All documents</option><option value="firm">Firm documents (no case)</option>
            {(options.data?.matters || []).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select></div>
        <button className="btn quiet">Show</button>
      </form>
      <Loaded state={state}>{d => (
        <section className="card">
          {d.rows.length ? <div className="scroll"><table>
            <thead><tr><th>Title</th><th>Type</th><th>Case</th><th>Last changed</th></tr></thead>
            <tbody>{d.rows.map(r => (
              <tr key={r.id}>
                <td><Link to={`/documents/${r.id}`}>{r.title}</Link>{r.original_name && <span className="dim block">{r.original_name}</span>}</td>
                <td className="nowrap"><span className={`kind ${r.kind}`}>{r.kind_label}</span></td>
                <td>{r.matter_id ? <Link to={`/cases/${r.matter_id}`}>{r.matter_number}</Link> : <span className="dim">Firm document</span>}</td>
                <td className="nowrap">{fmt(r.changed_at, "j M Y H:i")}<span className="dim block">{r.changed_by_name}</span></td>
              </tr>
            ))}</tbody>
          </table></div> : <p className="dim">No documents found.</p>}
          <Pages data={d} />
        </section>
      )}</Loaded>
    </>
  );
}

// ---- Starting a new letter or spreadsheet

function letterTemplate(firm, matter) {
  const today = fmt(localDate(), "j F Y");
  return `<p style="text-align:right">${today}</p>
<p>Our ref: ${matter ? escapeHtml(matter.name.split(" ")[0]) : ""}<br>Your ref: </p>
<p>[Name of addressee]<br>[Address]</p>
<p>Dear Sir/Madam,</p>
<p><b>RE: ${matter ? escapeHtml(matter.name.split(" ").slice(1).join(" ").toUpperCase()) : "[SUBJECT]"}</b></p>
<p>[Write the letter here.]</p>
<p>Yours faithfully,</p><p><br></p><p><br></p>
<p><b>${escapeHtml(firm.name.toUpperCase())}</b></p>`;
}
const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function DocNew() {
  const [params] = useSearchParams();
  const firm = useFirm();
  const go = useGo();
  const kind = params.get("kind") === "sheet" ? "sheet" : "letter";
  const options = useLoad("/documents/options");
  const form = useForm({ title: "", matter_id: params.get("case") || "", template: "letter" });
  const submit = e => form.submit(e, async v => {
    const matter = options.data?.matters.find(m => String(m.id) === String(v.matter_id));
    const body = kind === "letter" ? (v.template === "letter" ? letterTemplate(firm, matter) : "<p><br></p>") : undefined;
    const r = await post("/documents", { kind, title: v.title, matter_id: v.matter_id || null, body, sheet: kind === "sheet" ? blankSheet() : undefined });
    go(`/documents/${r.id}`, kind === "letter" ? "Letter created. Write it below; it saves as you type." : "Spreadsheet created. Fill it in below; it saves as you type.");
  });
  return (
    <>
      <Head title={kind === "letter" ? "New letter" : "New spreadsheet"} />
      <Loaded state={options}>{o => (
        <form className="card narrow-form" onSubmit={submit} noValidate>
          <Fields values={form.values} set={form.set} errors={form.errors} spec={[
            { name: "title", label: "Title", required: true, wide: true, help: kind === "letter" ? "For example: Letter of demand to ABC Ltd" : "For example: Fee schedule 2026" },
            o.matters.length ? { name: "matter_id", label: "Case", type: "select", options: o.matters, wide: true,
              help: "Leave empty for a firm document that all staff can open. A document on a case is only open to people who can open that case." } : null,
            kind === "letter" ? { name: "template", label: "Start from", type: "select", noBlank: true, wide: true,
              options: [["letter", "A letter on the letterhead (date, references, greeting and sign-off)"], ["blank", "A blank page on the letterhead"]] } : null,
          ]} />
          <div className="acts"><button className="btn" disabled={form.busy}>Create</button><Link className="btn quiet" to="/documents">Cancel</Link></div>
        </form>
      )}</Loaded>
    </>
  );
}

// ---- Uploading or importing

export function DocUpload() {
  const [params] = useSearchParams();
  const go = useGo();
  const options = useLoad("/documents/options");
  const form = useForm({ title: "", matter_id: params.get("case") || "", convert: true });
  const [file, setFile] = useState(null);
  const editable = file && /\.(docx|xlsx|csv)$/i.test(file.name);
  const submit = e => form.submit(e, async v => {
    const data = new FormData();
    data.append("title", v.title);
    data.append("matter_id", v.matter_id || "");
    data.append("convert", v.convert ? "1" : "");
    if (file) data.append("file", file);
    const r = await api("/documents/upload", { method: "POST", form: data });
    go(`/documents/${r.id}`, ["Saved.", r.note].filter(Boolean).join(" "), r.note ? "info" : "success");
  });
  return (
    <>
      <Head title="Upload or import a document" />
      <Loaded state={options}>{o => (
        <form className="card narrow-form" onSubmit={submit} noValidate>
          <div className={`field${form.errors?.file ? " bad" : ""}`} style={{ marginBottom: 16 }}>
            <label htmlFor="f-file">File</label>
            <input id="f-file" type="file" onChange={e => setFile(e.target.files[0] || null)} aria-invalid={form.errors?.file ? true : undefined} />
            <small>Up to {o.max_mb} MB: PDF, Word, Excel, PowerPoint, pictures, email, audio, video or zip.</small>
            {form.errors?.file && <div className="err">{form.errors.file}</div>}
          </div>
          <Fields values={form.values} set={form.set} errors={{ ...form.errors, file: undefined }} spec={[
            { name: "title", label: "Title", wide: true, help: "Leave empty to use the file's name." },
            o.matters.length ? { name: "matter_id", label: "Case", type: "select", options: o.matters, wide: true, help: "Leave empty for a firm document that all staff can open." } : null,
            { name: "convert", label: "Make Word (.docx), Excel (.xlsx) and CSV files editable in the system", type: "checkbox",
              help: editable ? "This file will open on the letterhead, ready to edit, print and export. The original file is kept too." :
                "PDFs, pictures and other files are kept as they are, ready to open or download." },
          ]} />
          <div className="acts"><button className="btn" disabled={form.busy}>{form.busy ? "Uploading…" : "Upload"}</button><Link className="btn quiet" to="/documents">Cancel</Link></div>
        </form>
      )}</Loaded>
    </>
  );
}

// ---- One document

export function DocView() {
  const { id } = useParams();
  const state = useLoad(`/documents/${id}`);
  return <Loaded state={state}>{d => <Doc key={`${d.id}`} doc={d} reload={state.reload} />}</Loaded>;
}

function Doc({ doc, reload }) {
  const navigate = useNavigate();
  const go = useGo();
  const options = useLoad("/documents/options");
  const [meta, setMeta] = useState({ title: doc.title, matter_id: doc.matter_id ? String(doc.matter_id) : "" });
  const [error, setError] = useState("");
  const saver = useSaver(doc, meta, setError);

  async function remove() {
    if (!confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    try { await del(`/documents/${doc.id}`); go("/documents", "Document deleted."); }
    catch (e) { setError(e.message); }
  }
  async function makeEditable() {
    try { const r = await post(`/documents/${doc.id}/convert`, {}); go(`/documents/${r.id}`, ["Editable copy made.", r.note].filter(Boolean).join(" ")); }
    catch (e) { setError(e.errors?._ || e.errors?.file || e.message); }
  }
  const printIt = () => { saver.flush().then(() => window.print()); };
  const sub = `${doc.kind_label} · ${caseText(doc)} · last changed ${fmt(doc.changed_at, "j M Y H:i")} by ${doc.changed_by_name}`;

  return (
    <>
      <Head title={doc.title} sub={sub}>
        {doc.kind !== "file" && <span className="save-state" role="status">{saver.label}</span>}
        {doc.kind !== "file" && <button className="btn quiet" type="button" onClick={printIt}>Print or save as PDF</button>}
        {doc.kind === "letter" && <a className="btn quiet" href={`/api/documents/${doc.id}/export/docx`} onClick={e => saver.dirty && (e.preventDefault(), saver.flush().then(() => location.assign(e.currentTarget.href)))}>Download Word</a>}
        {doc.kind === "sheet" && <>
          <a className="btn quiet" href={`/api/documents/${doc.id}/export/xlsx`}>Download Excel</a>
          <a className="btn quiet" href={`/api/documents/${doc.id}/export/csv`}>CSV</a>
        </>}
        <button className="btn quiet" type="button" onClick={() => saver.flush().then(() => navigate(`/email?document=${doc.id}`))}>Email it</button>
        {doc.can_delete && <button className="btn quiet danger" type="button" onClick={remove}>Delete</button>}
      </Head>
      {error && <p className="msg error" role="alert">{error}</p>}
      {saver.conflict && <p className="msg error" role="alert">{saver.conflict} <button className="link" type="button" onClick={() => reload()}>Reload</button></p>}

      <section className="card noprint doc-meta">
        <div className="fields">
          <div className="field"><label htmlFor="m-title">Title</label>
            <input id="m-title" value={meta.title} maxLength={160}
              onChange={e => { setMeta(m => ({ ...m, title: e.target.value })); saver.touch(); }} /></div>
          {options.data?.matters.length > 0 && <div className="field"><label htmlFor="m-case">Case <span className="opt">optional</span></label>
            <select id="m-case" value={meta.matter_id} onChange={e => { setMeta(m => ({ ...m, matter_id: e.target.value })); saver.touch(true); }}>
              <option value="">Firm document (no case)</option>
              {options.data.matters.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></div>}
        </div>
        {saver.fieldError && <p className="err">{saver.fieldError}</p>}
        {doc.has_file && doc.kind !== "file" && <p className="dim">Brought in from <b>{doc.original_name}</b>. <a href={`/api/documents/${doc.id}/file`}>Download the original file</a></p>}
        {doc.matter_id && <p className="dim">On case <Link to={`/cases/${doc.matter_id}`}>{doc.matter_number} {doc.matter_title}</Link>. Only people who can open that case can open this document.</p>}
      </section>

      {doc.kind === "letter" && <LetterEditor doc={doc} saver={saver} />}
      {doc.kind === "sheet" && <SheetEditor doc={doc} saver={saver} />}
      {doc.kind === "file" && (
        <section className="card">
          <h2>{doc.original_name}</h2>
          <p className="dim">Uploaded {fmt(doc.created_at, "j F Y H:i")} by {doc.created_by_name}.</p>
          <div className="acts">
            {doc.opens_inline && <a className="btn" href={`/api/documents/${doc.id}/file?inline=1`} target="_blank" rel="noopener">Open</a>}
            <a className={`btn${doc.opens_inline ? " quiet" : ""}`} href={`/api/documents/${doc.id}/file`}>Download</a>
            {doc.can_convert && <button className="btn quiet" type="button" onClick={makeEditable}>Make an editable copy</button>}
            {saver.dirty && <button className="btn quiet" type="button" onClick={() => saver.flush()}>Save title and case</button>}
          </div>
          {doc.can_convert && <p className="dim" style={{ marginTop: 12 }}>An editable copy opens on the letterhead, ready to edit, print and export. This file stays as it is.</p>}
          {doc.opens_inline && <p className="dim" style={{ marginTop: 12 }}>Open shows it in a new tab, where you can also print it.</p>}
        </section>
      )}
      <p className="noprint"><button className="link" type="button" onClick={() => saver.flush().then(() => navigate("/documents"))}>Back to all documents</button></p>
    </>
  );
}

/**
 * Saves the document a moment after the last change, and when asked (Save, Ctrl+S, print, export).
 * content() is set by the editor and returns { body } or { sheet }.
 */
function useSaver(doc, meta, setError) {
  const rev = useRef(doc.revision);
  const content = useRef(() => ({}));
  const timer = useRef(null);
  const running = useRef(Promise.resolve());
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const [state, setState] = useState({ dirty: false, saving: false, saved: false, conflict: "", fieldError: "" });
  const dirtyRef = useRef(false);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirtyRef.current) return running.current;
    dirtyRef.current = false;
    setState(s => ({ ...s, dirty: false, saving: true }));
    const m = metaRef.current;
    running.current = running.current.then(async () => {
      try {
        const r = await put(`/documents/${doc.id}`, { revision: rev.current, title: m.title, matter_id: m.matter_id || null, ...content.current() });
        rev.current = r.revision;
        setState(s => ({ ...s, saving: false, saved: true, fieldError: "" }));
        setError("");
      } catch (e) {
        dirtyRef.current = true;
        if (e.status === 409) setState(s => ({ ...s, saving: false, dirty: true, conflict: e.message }));
        else if (e.errors) setState(s => ({ ...s, saving: false, dirty: true, fieldError: Object.values(e.errors)[0] }));
        else { setState(s => ({ ...s, saving: false, dirty: true })); setError(e.message || "Could not save. Check the connection; your work is still on this page."); }
      }
    });
    return running.current;
  }, [doc.id, setError]);

  const touch = useCallback((now = false) => {
    dirtyRef.current = true;
    setState(s => ({ ...s, dirty: true, saved: false }));
    clearTimeout(timer.current);
    if (doc.kind !== "file") timer.current = setTimeout(save, now ? 50 : 1500);
  }, [save, doc.kind]);

  useEffect(() => {
    const warn = e => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ""; } };
    const keys = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("keydown", keys);
    return () => { window.removeEventListener("beforeunload", warn); window.removeEventListener("keydown", keys); save(); };
  }, [save]);

  const label = state.conflict ? "Not saved" : state.saving ? "Saving…" : state.dirty ? "Unsaved changes" : state.saved ? "All changes saved" : "Saved";
  return { ...state, label, touch, flush: save, setContent: fn => { content.current = fn; } };
}

// ---- Letter editor

const TOOLS = [
  ["B", "Bold (Ctrl+B)", "bold"], ["I", "Italic (Ctrl+I)", "italic"], ["U", "Underline (Ctrl+U)", "underline"], "|",
  ["Heading", "Heading", "formatBlock", "h2"], ["Sub-heading", "Smaller heading", "formatBlock", "h3"], ["Text", "Normal text", "formatBlock", "p"], "|",
  ["• List", "Bulleted list", "insertUnorderedList"], ["1. List", "Numbered list", "insertOrderedList"], ["Indent", "Quote / indent", "formatBlock", "blockquote"], "|",
  ["Left", "Align left", "justifyLeft"], ["Centre", "Centre", "justifyCenter"], ["Right", "Align right", "justifyRight"], ["Justify", "Justify", "justifyFull"], "|",
  ["Table", "Insert a table", "table"], ["Line", "Insert a line", "insertHorizontalRule"], "|",
  ["Undo", "Undo (Ctrl+Z)", "undo"], ["Redo", "Redo (Ctrl+Y)", "redo"],
];
const TABLE = "<table><tbody>" + "<tr><td><br></td><td><br></td><td><br></td></tr>".repeat(3) + "</tbody></table><p><br></p>";

function LetterEditor({ doc, saver }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.innerHTML = doc.body || "<p><br></p>";
    document.execCommand("defaultParagraphSeparator", false, "p");
    saver.setContent(() => ({ body: ref.current?.innerHTML ?? doc.body }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);
  const run = (cmd, arg) => {
    ref.current.focus();
    if (cmd === "table") document.execCommand("insertHTML", false, TABLE);
    else document.execCommand(cmd, false, arg);
    saver.touch();
  };
  return (
    <>
      <div className="toolbar noprint" role="toolbar" aria-label="Formatting">
        {TOOLS.map((t, i) => (t === "|" ? <span key={i} className="sep" aria-hidden="true" /> : (
          <button key={t[0]} type="button" title={t[1]} aria-label={t[1]} onMouseDown={e => e.preventDefault()} onClick={() => run(t[2], t[3])}
            className={`tool-${t[2]}`}>{t[0]}</button>
        )))}
        <button type="button" className="tool-save" onClick={() => saver.flush()}>Save</button>
      </div>
      <article className="paper">
        <Letterhead />
        <div ref={ref} className="editor" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Letter text"
          spellCheck onInput={() => saver.touch()} />
      </article>
    </>
  );
}

// ---- Spreadsheet editor

const PAGE_ROWS = 200;

function SheetEditor({ doc, saver }) {
  const [sheet, setSheet] = useState(() => doc.sheet || blankSheet());
  const [at, setAt] = useState([0, 0]);
  const [focused, setFocused] = useState(null);
  const [shown, setShown] = useState(PAGE_ROWS);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  useEffect(() => { saver.setContent(() => ({ sheet: sheetRef.current })); }, [saver]);
  useEffect(() => {
    const all = () => setShown(Infinity);
    window.addEventListener("beforeprint", all);
    return () => window.removeEventListener("beforeprint", all);
  }, []);
  const values = useMemo(() => compute(sheet.cells), [sheet.cells]);
  const rows = sheet.cells.length, cols = sheet.cells[0]?.length || 0;
  // The part of the sheet in use; empty rows and columns after it are left off the printout.
  const used = useMemo(() => {
    let lr = 0, lc = 0;
    sheet.cells.forEach((row, r) => row.forEach((v, c) => { if (v !== "") { lr = Math.max(lr, r); lc = Math.max(lc, c); } }));
    return [lr, lc];
  }, [sheet.cells]);

  const change = next => { setSheet(next); sheetRef.current = next; saver.touch(); };
  const setCell = (r, c, v) => change({ ...sheet, cells: sheet.cells.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });
  const addRow = () => rows < MAX_ROWS && change({ ...sheet, cells: [...sheet.cells, Array(cols).fill("")] });
  const addCol = () => cols < MAX_COLS && change({ ...sheet, cells: sheet.cells.map(r => [...r, ""]) });
  const dropRow = () => rows > 1 && change({ ...sheet, cells: sheet.cells.slice(0, -1) });
  const dropCol = () => cols > 1 && change({ ...sheet, cells: sheet.cells.map(r => r.slice(0, -1)) });
  const moveTo = (r, c) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return;
    if (r >= shown) setShown(s => s + PAGE_ROWS);
    setTimeout(() => document.getElementById(`cell-${r}-${c}`)?.focus(), 0);
  };
  const keys = (e, r, c) => {
    if (e.key === "Enter" || (e.key === "ArrowDown")) { e.preventDefault(); if (r === rows - 1 && e.key === "Enter") addRow(); moveTo(r + 1, c); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveTo(r - 1, c); }
    else if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0) moveTo(r, c - 1);
    else if (e.key === "ArrowRight" && e.currentTarget.selectionEnd === e.currentTarget.value.length) moveTo(r, c + 1);
  };
  const [ar, ac] = at;
  const raw = sheet.cells[ar]?.[ac] ?? "";

  return (
    <>
      <div className="sheet-tools noprint">
        <div className="formula">
          <b>{colName(ac)}{ar + 1}</b>
          <input aria-label={`Contents of ${colName(ac)}${ar + 1}`} value={raw} onChange={e => setCell(ar, ac, e.target.value)}
            placeholder="Type a value, or a formula such as =SUM(B2:B10)" />
        </div>
        <div className="acts">
          <button className="btn quiet" type="button" onClick={addRow}>Add row</button>
          <button className="btn quiet" type="button" onClick={addCol}>Add column</button>
          <button className="btn quiet" type="button" onClick={dropRow} disabled={rows <= 1}>Remove last row</button>
          <button className="btn quiet" type="button" onClick={dropCol} disabled={cols <= 1}>Remove last column</button>
          <label className="check"><input type="checkbox" checked={sheet.header} onChange={e => change({ ...sheet, header: e.target.checked })} /> First row is headings</label>
          <button className="btn" type="button" onClick={() => saver.flush()}>Save</button>
        </div>
        <p className="dim">Formulas start with =. You can use + − * / ^, ranges like A1:A10, and SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ABS, IF, AND, OR, NOT, CONCAT, UPPER and LOWER.</p>
      </div>
      <article className="paper wide-paper">
        <Letterhead />
        <h2 className="print-title">{doc.title}</h2>
        <div className="scroll">
          <table className="grid">
            <thead><tr><th className="rc" aria-hidden="true" />{Array.from({ length: cols }, (_, c) => <th key={c} className={`rc${c > used[1] ? " spare" : ""}`} scope="col">{colName(c)}</th>)}</tr></thead>
            <tbody>{sheet.cells.slice(0, shown).map((row, r) => (
              <tr key={r} className={[sheet.header && r === 0 && "hdr", r > used[0] && "spare"].filter(Boolean).join(" ")}>
                <th className="rc" scope="row">{r + 1}</th>
                {row.map((v, c) => {
                  const val = values[r]?.[c];
                  const isFocused = focused && focused[0] === r && focused[1] === c;
                  const cls = [typeof val === "number" && "num", val?.error && "bad-cell", v.startsWith("=") && "calc", c > used[1] && "spare"].filter(Boolean).join(" ");
                  return (
                    <td key={c} className={cls}>
                      <input id={`cell-${r}-${c}`} aria-label={`${colName(c)}${r + 1}`} value={isFocused ? v : show(val, v)}
                        onFocus={() => { setFocused([r, c]); setAt([r, c]); }} onBlur={() => setFocused(null)}
                        onChange={e => setCell(r, c, e.target.value)} onKeyDown={e => keys(e, r, c)} />
                    </td>
                  );
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
        {rows > shown && <p className="noprint"><button className="btn quiet" type="button" onClick={() => setShown(s => s + PAGE_ROWS)}>Show {Math.min(PAGE_ROWS, rows - shown)} more rows (of {rows})</button></p>}
      </article>
    </>
  );
}
