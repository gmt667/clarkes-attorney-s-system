import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router";
import { api, post } from "./api.js";
import { Session, Denied, Flash, NotFound, useSession } from "./ui.jsx";
import { Bell } from "./notices.jsx";
import { Face } from "./face.jsx";
import { UsedBefore } from "./visits.jsx";
import { InstallLink, InstallOffer } from "./install.jsx";
import { Login, Password, Forgot, Reset, TwoFactor } from "./pages/auth.jsx";
import { Dashboard, Search, Conflicts } from "./pages/home.jsx";
import { ClientList, ClientDetail, ClientForm } from "./pages/clients.jsx";
import { MatterList, MatterDetail, MatterForm } from "./pages/cases.jsx";
import { Calendar, EventDetail, EventForm } from "./pages/calendar.jsx";
import { AppointmentList, AppointmentForm, Book, BookDone } from "./pages/appointments.jsx";
import { InvoiceList, InvoiceDetail, InvoiceForm } from "./pages/invoices.jsx";
import { DocList, DocNew, DocUpload, DocView } from "./pages/documents.jsx";
import Languages from "./pages/languages.jsx";
import { greeting, say } from "../../shared/languages.js";
import { Requests, Reports } from "./pages/staff-desk.jsx";
import Mailboxes from "./pages/mailboxes.jsx";
import { WebsitePictures } from "./pages/website.jsx";
import { MySettings } from "./pages/settings.jsx";
import { Email, Inbox, InboxMessage, SentEmail } from "./pages/email.jsx";
import { StaffList, StaffForm, FirmForm, Activity } from "./pages/admin.jsx";

const Posters = lazy(() => import("./pages/posters.jsx")); // its fonts load only when it is opened

export default function App() {
  const [session, setSession] = useState(null);
  const reload = useCallback(() => api("/me").then(setSession, () => setSession({ user: null, firm: null })), []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { if (session?.firm) document.title = `Office | ${session.firm.name}`; }, [session?.firm]);
  useLook(session?.user?.prefs);
  if (!session) return null;
  return (
    <Session.Provider value={{ ...session, reload }}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/book" element={<Book />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/reset" element={<Reset />} />
        <Route path="/book/thank-you" element={<BookDone />} />
        <Route element={<Shell />}>
          <Route index element={<Dashboard />} />
          <Route path="password" element={<Password />} />
          <Route path="requests" element={<Requests />} />
          <Route path="reports" element={<Reports />} />
          <Route path="email" element={<Email />} />
          <Route path="email/inbox" element={<Inbox />} />
          <Route path="email/inbox/:uid" element={<InboxMessage />} />
          <Route path="email/sent/:id" element={<SentEmail />} />
          <Route path="my-settings" element={<MySettingsPage />} />
          <Route path="two-factor" element={<TwoFactor />} />
          <Route path="search" element={<Search />} />
          <Route path="conflict-check" element={<Conflicts />} />
          <Route path="clients" element={<ClientList />} />
          <Route path="clients/new" element={<ClientForm />} />
          <Route path="clients/:id" element={<ClientDetail />} />
          <Route path="clients/:id/edit" element={<ClientForm />} />
          <Route path="cases" element={<MatterList />} />
          <Route path="cases/new" element={<MatterForm />} />
          <Route path="cases/:id" element={<MatterDetail />} />
          <Route path="cases/:id/edit" element={<MatterForm />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="dates/new" element={<EventForm />} />
          <Route path="dates/:id" element={<EventDetail />} />
          <Route path="dates/:id/edit" element={<EventForm />} />
          <Route path="appointments" element={<AppointmentList />} />
          <Route path="appointments/new" element={<AppointmentForm />} />
          <Route path="appointments/:id" element={<AppointmentForm />} />
          <Route path="invoices" element={<InvoiceList />} />
          <Route path="invoices/new" element={<InvoiceForm />} />
          <Route path="invoices/:id" element={<InvoiceDetail />} />
          <Route path="invoices/:id/edit" element={<InvoiceForm />} />
          <Route path="documents" element={<DocList />} />
          <Route path="documents/new" element={<DocNew />} />
          <Route path="documents/upload" element={<DocUpload />} />
          <Route path="documents/:id" element={<DocView />} />
          <Route path="website-pictures" element={<MayPost><WebsitePictures /></MayPost>} />
          <Route path="posters" element={<MayPost><Suspense fallback={<p className="loading">Loading…</p>}><Posters /></Suspense></MayPost>} />
          <Route path="staff" element={<StaffList />} />
          <Route path="staff/new" element={<StaffForm />} />
          <Route path="staff/:id" element={<StaffForm />} />
          <Route path="settings" element={<MaySettings><FirmForm /></MaySettings>} />
          <Route path="languages" element={<MaySettings><Languages /></MaySettings>} />
          <Route path="company-email" element={<MayEmail><Mailboxes /></MayEmail>} />
          <Route path="activity" element={<Activity />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Session.Provider>
  );
}

const Envelope = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18v12H3zM3 7l9 7 9-7" /></svg>;
const Gear = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
  <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></svg>;
const MaySettings = ({ children }) => (useSession().user.can.managesSettings ? children : <Denied />);
const MayEmail = ({ children }) => (useSession().user.can.createsMailboxes ? children : <Denied />);
const MayPost = ({ children }) => (useSession().user.can.postsToWebsite ? children : <Denied />);

// Each role has its own menu, grouped by the work that role does.
const OFFICE_MENU = [
  [null, [["/", "Dashboard"], ["/email", "Email"]]],
  ["Firm", [["/cases", "Cases"], ["/clients", "Clients"], ["/calendar", "Calendar"], ["/appointments", "Appointments"], ["/invoices", "Invoices"], ["/documents", "Documents"], ["/conflict-check", "Conflict check"]]],
  ["Administration", [["/staff", "Staff"], ["/company-email", "Company email"], ["/website-pictures", "Website pictures"], ["/posters", "Posters"], ["/activity", "Activity log"], ["/settings", "Firm settings"], ["/languages", "Languages"]]],
];
const STAFF_DESK = ["My office", [["/requests", "Requests"], ["/reports", "Reports"]]];
const MENUS = {
  partner: OFFICE_MENU,
  admin: OFFICE_MENU,
  lawyer: [
    [null, [["/", "Dashboard"], ["/email", "Email"]]],
    ["My work", [["/cases", "My cases"], ["/calendar", "My calendar"], ["/appointments", "My appointments"], ["/documents", "Documents"]]],
    ["Office", [["/clients", "Clients"], ["/invoices", "Invoices"], ["/conflict-check", "Conflict check"]]],
  ],
  intern: [
    [null, [["/", "Dashboard"], ["/email", "Email"]]],
    ["My work", [["/cases", "My cases"], ["/calendar", "My calendar"], ["/clients", "Clients"], ["/documents", "Documents"]]],
  ],
  process: [[null, [["/", "My tasks"], ["/email", "Email"], ["/calendar", "Calendar"]]]],
  logistics: [[null, [["/", "My tasks"], ["/email", "Email"], ["/calendar", "Calendar"]]]],
  it: [
    [null, [["/", "Dashboard"], ["/email", "Email"]]],
    ...OFFICE_MENU.slice(1),
  ],
};
// Everyone can ask for leave or a loan, and send reports.
for (const role of Object.keys(MENUS)) if (role !== "partner") MENUS[role] = [...MENUS[role], STAFF_DESK];
// Partners are not shown the firm's upkeep pages.
const NOT_FOR_PARTNERS = ["/website-pictures", "/posters", "/settings", "/languages"];
MENUS.partner = [...OFFICE_MENU.map(([group, items]) => [group, items.filter(([to]) => !NOT_FOR_PARTNERS.includes(to))]), STAFF_DESK];
const SECTIONS = { "/email": /^\/email/, "/cases": /^\/cases/, "/clients": /^\/clients/, "/calendar": /^\/(calendar|dates)/, "/appointments": /^\/appointments/,
  "/invoices": /^\/invoices(?!\/new)/, "/staff": /^\/staff/, "/documents": /^\/documents/ };

const pagesOf = role => MENUS[role].flatMap(([, items]) => items.map(i => i[0]));
MENUS.consultant = MENUS.lawyer;

const MySettingsPage = () => <MySettings pages={pagesOf(useSession().user.role)} />;

/** Puts the person's own look on the whole page. Signed out, and on paper, it is always the usual one. */
function useLook(prefs) {
  const { theme = "light", accent = "navy", text = "normal", rows = "normal" } = prefs || {};
  useEffect(() => {
    const root = document.documentElement, device = matchMedia("(prefers-color-scheme: dark)");
    const show = () => { root.dataset.theme = theme === "dark" || (theme === "auto" && device.matches) ? "dark" : "light"; };
    show();
    Object.assign(root.dataset, { accent, text, rows });
    device.addEventListener("change", show);
    return () => device.removeEventListener("change", show);
  }, [theme, accent, text, rows]);
}

function Shell() {
  const { user, firm, reload } = useSession();
  const loc = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (user.must_change_password && loc.pathname !== "/password") return <Navigate to="/password" replace />;
  const t = text => say(firm.words, user.prefs.language, text);
  const hello = greeting(firm.words);
  const current = to => (SECTIONS[to] ? SECTIONS[to].test(loc.pathname) : loc.pathname === to) ? "current" : "";
  async function signOut() { await post("/logout"); await reload(); navigate("/login"); }
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <div className="shell">
        <header className="side">
          <Link className="brand" to="/"><img src="/logo-full-dark.svg" alt={firm.name} width="200" height="53" /></Link>
          <button className="menu-btn" type="button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>Menu</button>
          <div id="menu" className={`menu${open ? " open" : ""}`}>
            <nav aria-label="Main">
              {user.must_change_password && <p className="role-note">The menu opens once you have chosen your own password.</p>}
              {!user.must_change_password && MENUS[user.role].map(([group, all]) => [group, all.filter(([to]) => to !== "/company-email" || user.can.createsMailboxes)]).map(([group, items]) => (
                <div key={group || "top"}>
                  {group && <div className="group">{t(group)}</div>}
                  {items.map(([to, text]) => <NavLink key={to} to={to} end className={() => current(to)}>{t(text)}</NavLink>)}
                </div>
              ))}
            </nav>
            <div className="me"><Face id={user.id} name={user.name} size={48} /><strong>{user.name}</strong><span>{user.role_label}</span>
              {user.must_change_password ? <Link to="/password">Change password</Link> : <>
                <Link to="/my-settings">{t("My settings")}</Link>
                <Link to="/two-factor">Two-factor sign-in: {user.two_factor ? "on" : "off"}</Link></>}
              <InstallLink />
              <button className="link" type="button" onClick={signOut}>{t("Sign out")}</button></div>
          </div>
        </header>
        <main id="main">
          {!user.must_change_password && <div className={`topbar${user.can.noCases ? " solo" : ""}`}>{!user.can.noCases && <form className="find" role="search" onSubmit={e => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(e.target.q.value)}`); }}>
            <input type="search" name="q" key={params.get("q")} defaultValue={loc.pathname === "/search" ? params.get("q") || "" : ""}
              aria-label="Search clients, cases and invoices" placeholder="Search clients, cases, invoices" />
            <button className="btn quiet">{t("Search")}</button>
          </form>}<div className="top-tools"><Link className="btn quiet gear" to="/email" aria-label="Email" title="Email"><Envelope /></Link><Link className="btn quiet gear" to="/my-settings" aria-label="My settings" title="My settings"><Gear /></Link><Bell /></div></div>}
          {!user.must_change_password && loc.pathname === "/" && <p className="greeting"><strong>{hello.welcome}, {user.name.split(" ")[0]}. {hello.words}.</strong>
            <span className="dim">Today’s language: {hello.language}{hello.missing && (user.can.managesSettings ? <> · <Link to="/languages">add the greeting</Link></> : " (greeting not added yet)")}</span></p>}
          <InstallOffer />
          <Flash />
          {!user.must_change_password && <UsedBefore />}
          <Outlet />
        </main>
      </div>
    </>
  );
}
