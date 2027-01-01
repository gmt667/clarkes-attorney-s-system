import fs from "node:fs";
import path from "node:path";
import express from "express";
import compression from "compression";
import { config, ROOT } from "./config.js";
import { sessions, loadUser, guard, websiteCors, background, authRoutes } from "./auth.js";
import { HttpError } from "./check.js";
import home from "./routes/home.js";
import clients from "./routes/clients.js";
import matters from "./routes/matters.js";
import docs from "./routes/docs.js";
import events from "./routes/events.js";
import appointments, { publicRoutes } from "./routes/appointments.js";
import invoices from "./routes/invoices.js";
import admin from "./routes/admin.js";
import reset from "./routes/reset.js";
import parts from "./parts.js";
import inbox from "./routes/inbox.js";
import mailboxes from "./routes/mailboxes.js";
import email from "./routes/email.js";
import website, { publicGallery } from "./routes/website.js";
import notices from "./notices.js";
import visits from "./visits.js";
import twoFactor from "./twofactor.js";
import settings from "./settings.js";
import systemRoutes from "./routes/system.js";
import staffDesk from "./routes/staff-desk.js";
import { noteError } from "./system.js";

// Inline style attributes are allowed for text alignment in letters (the editor sets them); scripts stay locked to this site.
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  // Behind a web server (Apache on cPanel, Nginx, Caddy) the real address comes in X-Forwarded-Host and -Proto.
  // Only a web server on this same machine is believed, unless HTTPS=1 says there is one in front.
  app.set("trust proxy", config.HTTPS ? 1 : "loopback");
  app.use(compression()); // text travels much smaller, which matters on a slow connection

  app.use((req, res, next) => {
    const host = (req.hostname || "").toLowerCase();
    if (!config.ALLOWED_HOSTS.includes(host) && !config.ALLOWED_HOSTS.includes("*")) return res.status(400).send("Bad request");
    if (config.HTTPS && !req.secure) return res.redirect(301, `https://${req.host}${req.originalUrl}`);
    res.set({ "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" });
    if (config.HTTPS) res.set("Strict-Transport-Security", "max-age=2592000");
    next();
  });

  const api = express.Router();
  api.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  api.use(["/public/enquiry", "/public/gallery"], websiteCors);
  api.use(express.json({ limit: "6mb" })); // spreadsheets and long letters
  api.use(sessions());
  api.get("/notifications", background);
  api.use(loadUser, guard);
  api.use(parts); // large uploads arrive in pieces
  api.use(authRoutes);
  api.use("/public", publicRoutes, publicGallery, reset);
  api.use(home);
  api.use(notices, visits, twoFactor, settings, email, inbox, mailboxes);
  api.use("/website", website);
  api.use("/clients", clients);
  api.use("/matters", matters);
  api.use("/documents", docs);
  api.use(events);
  api.use(appointments);
  api.use("/invoices", invoices);
  api.use("/system", systemRoutes);
  api.use(staffDesk);
  api.use(admin);
  api.use((req, res, next) => next(new HttpError(404, "Not found.")));
  api.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Bad request." });
    noteError(err);
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Try again, and if it keeps happening tell a partner." });
  });
  app.use("/api", api);

  // The React pages, built by `npm run build`.
  const dist = path.join(ROOT, "client", "dist");
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get("/{*page}", (req, res) => {
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) return res.status(503).send("The pages are not built yet. Run: npm run build");
    res.set("Cache-Control", "no-cache").sendFile(index);
  });
  return app;
}
