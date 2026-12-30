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
  const legal = ["partner", "lawyer", "secretary"].includes(role);
  return {
    isPartner: role === "partner",
    administers: ["partner", "admin"].includes(role), // staff accounts, settings and the activity log
    seesAllMatters: ["partner", "secretary", "accounts"].includes(role),
    noCases: ["admin", "process", "logistics"].includes(role), // never opens a case or a client's record
    tasksOnly: ["process", "logistics"].includes(role), // sees only the tasks given to them: no cases, clients or documents
    seesCaseWork: legal || role === "intern", // notes, documents, dates; an intern only on cases they are added to
    editsCases: legal,
    managesClients: legal || role === "accounts",
    seesDates: !["accounts", "admin"].includes(role),
    managesDates: legal, // others can only record the outcome of what is assigned to them
    usesDocuments: !["process", "logistics"].includes(role),
    seesInvoices: ["partner", "lawyer", "accounts"].includes(role),
    managesInvoices: ["partner", "accounts"].includes(role),
    seesAppointments: legal || role === "admin",
    postsToWebsite: ["partner", "admin", "secretary"].includes(role),
  };
}

/** Groups in the website's gallery. */
export const PICTURE_KINDS = [["event", "Firm Event"], ["greeting", "Season's Greetings"], ["commemoration", "Firm Commemoration"], ["notice", "Firm Notice"], ["public", "Public Notice"],
  ["practice", "Practice"], ["careers", "Careers"], ["community", "Professional Community"], ["profile", "Attorney Profile"]];

export const ALLOWED_FILES = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".rtf", ".txt", ".csv",
  ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".heic", ".eml", ".msg", ".mp3", ".m4a", ".mp4", ".zip"];
export const MAX_FILE_MB = 25;
export const DOC_KINDS = [["letter", "Letter / document"], ["sheet", "Spreadsheet"], ["file", "Uploaded file"]];
