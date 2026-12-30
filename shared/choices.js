// Choices and role rules used by both the server and the React pages.

export const ROLES = [
  ["partner", "Partner"],
  ["admin", "Administrator"],
  ["lawyer", "Lawyer"],
  ["secretary", "Secretary / reception"],
  ["accounts", "Accounts"],
  ["intern", "Intern"],
  ["process", "Process server"],
  ["logistics", "Logistics"],
  ["it", "IT support"],
];
export const CLIENT_KINDS = [["person", "Individual"], ["org", "Company or organisation"]];
export const AREAS = [
  ["litigation", "Litigation & advocacy"],
  ["corporate", "Corporate & commercial"],
  ["ip", "Intellectual property"],
  ["property", "Property & real estate"],
  ["public", "Public law & regulation"],
  ["dispute", "Dispute resolution"],
  ["other", "Other"],
];
export const MATTER_STATUS = [["open", "Open"], ["hold", "On hold"], ["closed", "Closed"]];
export const EVENT_KINDS = [["court", "Court date"], ["deadline", "Filing deadline"], ["meeting", "Meeting"], ["task", "Task"], ["service", "Serving papers"], ["errand", "Delivery or errand"]];
export const APPT_STATUS = [["requested", "Requested"], ["confirmed", "Confirmed"], ["done", "Completed"], ["cancelled", "Cancelled"]];
export const INVOICE_STATUS = [["draft", "Draft"], ["issued", "Issued"], ["void", "Cancelled"]];
export const PAY_METHODS = [["bank", "Bank transfer"], ["mobile", "Mobile money"], ["cash", "Cash"], ["cheque", "Cheque"]];

export const label = (choices, v) => (choices.find(c => c[0] === v) || [v, v ?? ""])[1];
export const values = choices => choices.map(c => c[0]);

// What each role may do. Routes and pages ask these, never the role itself.
export function abilities(role) {
  // The administrator does everything a partner does, but is not a lawyer: see lawyerOptions in server/access.js.
  const legal = ["partner", "admin", "lawyer", "secretary"].includes(role);
  return {
    administers: ["partner", "admin"].includes(role),
    managesStaff: ["partner", "admin", "it"].includes(role), // IT not for partners and administrators: see mayManage in server/routes/admin.js
    runsSystem: role === "it",
    noCases: ["process", "logistics", "it"].includes(role), // no case files, clients or documents
    seesAllMatters: ["partner", "admin", "secretary", "accounts"].includes(role),
    tasksOnly: ["process", "logistics"].includes(role), // sees only the tasks given to them: no cases, clients or documents
    seesCaseWork: legal || role === "intern", // notes, documents, dates; an intern only on cases they are added to
    editsCases: legal,
    managesClients: legal || role === "accounts",
    seesDates: !["accounts", "it"].includes(role),
    managesDates: legal, // others can only record the outcome of what is assigned to them
    usesDocuments: !["process", "logistics", "it"].includes(role),
    seesInvoices: ["partner", "admin", "lawyer", "accounts"].includes(role),
    managesInvoices: ["partner", "admin", "accounts"].includes(role),
    seesAppointments: legal,
    postsToWebsite: ["partner", "admin", "secretary", "it"].includes(role),
  };
}

/** Groups in the website's gallery. */
export const PICTURE_KINDS = [["event", "Firm Event"], ["greeting", "Season's Greetings"], ["commemoration", "Firm Commemoration"], ["notice", "Firm Notice"], ["public", "Public Notice"],
  ["practice", "Practice"], ["careers", "Careers"], ["community", "Professional Community"], ["profile", "Attorney Profile"]];

export const ALLOWED_FILES = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".rtf", ".txt", ".csv",
  ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".heic", ".eml", ".msg", ".mp3", ".m4a", ".mp4", ".zip"];
export const MAX_FILE_MB = 25;
export const DOC_KINDS = [["letter", "Letter / document"], ["sheet", "Spreadsheet"], ["file", "Uploaded file"]];

/** Settings each person chooses for themselves. The first choice is what everyone starts with. */
export const PREFS = {
  theme: [["light", "Light"], ["dark", "Dark"], ["auto", "Same as my device"]],
  text: [["normal", "Normal"], ["large", "Large"], ["larger", "Larger"]],
  rows: [["normal", "Normal"], ["compact", "Close together, to fit more"]],
  start: [["/", "Dashboard"], ["/cases", "Cases"], ["/clients", "Clients"], ["/calendar", "Calendar"], ["/appointments", "Appointments"], ["/invoices", "Invoices"], ["/documents", "Documents"]],
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** What is saved, with anything missing or not valid put back to the usual. */
export function prefsOf(saved) {
  const p = saved && typeof saved === "object" ? saved : {}, out = {};
  for (const k in PREFS) out[k] = values(PREFS[k]).includes(p[k]) ? p[k] : PREFS[k][0][0];
  out.quiet = p.quiet === true;
  out.quiet_from = TIME.test(p.quiet_from) ? p.quiet_from : "20:00";
  out.quiet_to = TIME.test(p.quiet_to) ? p.quiet_to : "07:00";
  return out;
}
/** Is this time ("21:30") inside the person's quiet hours? They may run past midnight. */
export function isQuiet(prefs, time) {
  if (!prefs?.quiet || prefs.quiet_from === prefs.quiet_to) return false;
  const { quiet_from: from, quiet_to: to } = prefs;
  return from < to ? time >= from && time < to : time >= from || time < to;
}
