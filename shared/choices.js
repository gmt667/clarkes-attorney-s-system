// Choices and role rules used by both the server and the React pages.

export const ROLES = [
  ["partner", "Partner"],
  ["admin", "Administrator"],
  ["lawyer", "Lawyer"],
  ["consultant", "Legal Consultant"],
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

// A legal consultant works like a lawyer: the same access, and can lead a case or take an appointment.
export const LAWYER_ROLES = ["lawyer", "consultant"];
export const isLawyer = role => LAWYER_ROLES.includes(role);

// What each role may do. Routes and pages ask these, never the role itself.
export function abilities(role) {
  const legal = ["partner", "admin"].includes(role) || isLawyer(role);
  // Full access to the firm: partners, administrators and IT support. A partner is a lawyer; the administrator and IT are not,
  // so they are not offered as a case's lead lawyer (see lawyerOptions in server/access.js). IT also runs the system itself.
  const full = ["partner", "admin", "it"].includes(role);
  return {
    administers: full, // staff accounts and the activity log
    managesStaff: full,
    runsSystem: role === "it", // the system dashboard and system actions (backup, restart)
    noCases: ["process", "logistics"].includes(role), // no case files, clients or documents
    seesAllMatters: full,
    tasksOnly: ["process", "logistics"].includes(role),
    seesCaseWork: full || legal || role === "intern",
    editsCases: full || legal,
    managesClients: full || legal,
    seesDates: true,
    managesDates: full || legal,
    usesDocuments: !["process", "logistics"].includes(role),
    seesInvoices: full || isLawyer(role),
    managesInvoices: ["partner", "admin"].includes(role), // IT support sees invoices but does not make them
    seesAppointments: full || legal,
    // The firm's upkeep belongs to the administrator and IT support, not to partners.
    managesSettings: ["admin", "it"].includes(role), // firm settings and the greeting in each language
    postsToWebsite: ["admin", "it"].includes(role), // website pictures and posters
    decidesRequests: ["partner", "admin"].includes(role), // answers leave and loan requests, and reads staff reports
    createsMailboxes: ["partner", "it"].includes(role), // new company email addresses
    deletesRecords: full, // removes a client or a case for good
  };
}

export const REQUEST_KINDS = [["annual", "Annual leave"], ["sick", "Sick leave"], ["study", "School or study leave"], ["maternity", "Maternity or paternity leave"],
  ["compassionate", "Compassionate leave"], ["leave", "Other leave"], ["loan", "Loan"], ["advance", "Salary advance"], ["other", "Other request"]];
export const LEAVE_KINDS = ["annual", "sick", "study", "maternity", "compassionate", "leave"];
/** The parental leave is named for the person asking, if they have said in My settings. */
export const requestLabel = (kind, gender) => (kind === "maternity" && { female: "Maternity leave", male: "Paternity leave" }[gender]) || label(REQUEST_KINDS, kind);
export const MONEY_KINDS = ["loan", "advance"];
export const REQUEST_STATUS = [["waiting", "Waiting"], ["approved", "Approved"], ["declined", "Declined"], ["cancelled", "Cancelled"]];
export const REPORT_PERIODS = [["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"], ["quarter", "Quarterly"], ["year", "Yearly"],
  ["case", "Case progress"], ["court", "Court attendance"], ["meeting", "Client meeting"], ["incident", "Incident"], ["other", "Other"]];
/** Reports on a stretch of time, sent once for each. The rest are about one thing, on one day. */
export const TIMED_REPORTS = ["day", "week", "month", "quarter", "year"];

/** Groups in the website's gallery. */
export const PICTURE_KINDS = [["event", "Firm Event"], ["greeting", "Season's Greetings"], ["commemoration", "Firm Commemoration"], ["notice", "Firm Notice"], ["public", "Public Notice"],
  ["practice", "Practice"], ["careers", "Careers"], ["community", "Professional Community"], ["profile", "Attorney Profile"]];

export const ALLOWED_FILES = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".rtf", ".txt", ".csv",
  ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".heic", ".eml", ".msg", ".mp3", ".m4a", ".mp4", ".zip"];
export const MAX_FILE_MB = 25;
export const DOC_KINDS = [["letter", "Letter / document"], ["sheet", "Spreadsheet"], ["file", "Uploaded file"]];

/** Settings each person chooses for themselves. The first choice is what everyone starts with. */
export const PREFS = {
  language: [["en", "English"], ["ny", "Chichewa"], ["lom", "Lomwe"], ["yao", "Yao"], ["tum", "Tumbuka"], ["seh", "Sena"]],
  theme: [["light", "Light"], ["dark", "Dark"], ["auto", "Same as my device"]],
  accent: [["navy", "Navy (firm colour)"], ["green", "Green"], ["maroon", "Maroon"], ["purple", "Purple"], ["teal", "Teal"]],
  gender: [["none", "Not said"], ["female", "Woman"], ["male", "Man"]],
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
