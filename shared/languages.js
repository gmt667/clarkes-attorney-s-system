// The daily greeting and the menu in Malawi's languages. Only words with a source are built in;
// the firm adds or corrects any word on the Languages page, so nothing is guessed.
export const LANGUAGES = [["en", "English"], ["ny", "Chichewa"], ["lom", "Lomwe"], ["yao", "Yao"], ["tum", "Tumbuka"], ["seh", "Sena"]];
export const PARTS = [["morning", "Good morning"], ["afternoon", "Good afternoon"], ["evening", "Good evening"]];
export const WORDS = ["Dashboard", "Email", "Cases", "Clients", "Calendar", "Appointments", "Invoices", "Documents", "Staff", "Posters", "Firm", "Administration",
  "My settings", "Sign out", "Search"];

const BUILT_IN = {
  en: { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" },
  ny: { morning: "Mwadzuka bwanji", afternoon: "Mwaswera bwanji", evening: "Madzulo abwino", Dashboard: "Tsamba lalikulu", Email: "Imelo", Cases: "Milandu",
    Clients: "Makasitomala", Calendar: "Kalendala", Documents: "Zikalata", Staff: "Ogwira ntchito", "Sign out": "Tulukani", Search: "Sakani" },
  lom: { morning: "Moseriwa", afternoon: "Moseriwa", evening: "Moseriwa" },
  tum: { morning: "Mwawuka uli", afternoon: "Mwatandala uli", evening: "Mise iwemi" },
  yao: {}, seh: {},
};

/** The word in a language, or "" if there is none yet. saved: what the firm has typed in. */
export const wordIn = (saved, code, key) => String(saved?.[code]?.[key] || BUILT_IN[code]?.[key] || "");
/** A menu word, falling back to English. */
export const say = (saved, code, text) => wordIn(saved, code, text) || text;

// Monday is English and the list goes on in order; Sunday is English again.
const DAYS = { Monday: "en", Tuesday: "ny", Wednesday: "lom", Thursday: "yao", Friday: "tum", Saturday: "seh", Sunday: "en" };
/** Today's greeting, by the office's own clock. */
export function greeting(saved, now = new Date()) {
  const [day, hour] = [{ weekday: "long" }, { hour: "2-digit", hourCycle: "h23" }].map(o => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Blantyre", ...o }).format(now));
  const part = Number(hour) < 12 ? "morning" : Number(hour) < 17 ? "afternoon" : "evening";
  const code = DAYS[day], words = wordIn(saved, code, part);
  return { code, language: LANGUAGES.find(l => l[0] === code)[1], words: words || wordIn(saved, "en", part), missing: !words };
}
