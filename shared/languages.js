// The daily greeting and the menu in Malawi’s languages. The built-in words still need a speaker to check them;
// the firm adds or corrects any word on the Languages page.
export const LANGUAGES = [["en", "English"], ["ny", "Chichewa"], ["lom", "Lomwe"], ["yao", "Yao"], ["tum", "Tumbuka"], ["seh", "Sena"]];
export const PARTS = [["morning", "Good morning"], ["noon", "Good day"], ["afternoon", "Good afternoon"], ["evening", "Good evening"], ["night", "Good night"], ["welcome", "Welcome"]];
export const WORDS = ["Dashboard", "Email", "Cases", "Clients", "Calendar", "Appointments", "Invoices", "Documents", "Staff", "Posters", "Firm", "Administration",
  "My settings", "Sign out", "Search"];

// Sources: omniglot.com (Chichewa, Tumbuka), epmangani.wordpress.com (Lomwe), ciyawo.org and Hetherwick’s Handbook of the Yao Language, 1902, and Sanderson’s A Yao Grammar, 1922 (Yao),
// chitumbukalanguage.blogspot.com (Tumbuka night) and the Sena course "Manual para Aprender a Língua Sena" (Mozambique).
// Yao times of day are from the list the firm supplied on 31 December 2026.
const BUILT_IN = {
  en: Object.fromEntries(PARTS),
  ny: { welcome: "Takulandirani", morning: "Mwadzuka bwanji", noon: "Masana abwino", afternoon: "Mwaswera bwanji", evening: "Madzulo abwino", night: "Usiku wabwino", Dashboard: "Tsamba lalikulu", Email: "Imelo", Cases: "Milandu",
    Clients: "Makasitomala", Calendar: "Kalendala", Documents: "Zikalata", Staff: "Ogwira ntchito", "Sign out": "Tulukani", Search: "Sakani" },
  lom: { morning: "Ohinasi ophama", noon: "Othana", afternoon: "Othana", evening: "Musekuwa", night: "Moseliwa" },
  tum: { welcome: "Tempokani", morning: "Mwawuka uli", noon: "Mwatandala uli", afternoon: "Mwatandala uli", evening: "Mise iwemi", night: "Usiku uwemi" },
  yao: { welcome: "Kalibu", morning: "Adzimwiche uli", noon: "Aswelele uli", afternoon: "Aswelele uli", evening: "Aswelele uli", night: "Ana mkwimukaga" }, seh: { morning: "Mwacerwa", noon: "Masikati adidi", afternoon: "Mwadokerwa", evening: "Maulo adidi", night: "Masiku adidi" },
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
  const h = Number(hour);
  const part = h < 5 || h >= 21 ? "night" : h < 12 ? "morning" : h < 14 ? "noon" : h < 17 ? "afternoon" : "evening";
  const code = DAYS[day], words = wordIn(saved, code, part);
  return { code, language: LANGUAGES.find(l => l[0] === code)[1], words: words || wordIn(saved, "en", part), welcome: wordIn(saved, code, "welcome") || wordIn(saved, "en", "welcome"), missing: !words };
}
