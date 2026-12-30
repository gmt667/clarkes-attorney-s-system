# Clarkes Attorneys office system

A private system for clients, cases, court dates, documents, appointments and invoices.
Built with Node.js (Express) and React, with the data kept in PostgreSQL. All amounts are in Malawi kwacha (MWK).

| Part | Where | What |
|---|---|---|
| Database | [database/](database/) | PostgreSQL tables, created and updated on every start |
| API | [server/](server/) | Node.js and Express: sign-in, roles, cases, invoices, documents |
| Web pages | [client/](client/) | React: each role's dashboard and pages |

## Run everything with Docker (easiest)

Docker runs the database, the API and the pages together. Install Docker Desktop, then in this folder:

```
npm run setup              # once: makes .env with a secret key and a database password (needs Node.js)
docker compose up -d --build
```

No Node.js? Copy `.env.example` to `.env` and fill in `SECRET_KEY` and `DB_PASSWORD` with two long random values.

Open http://localhost:8000 and sign in as the administrator (below). The database and uploaded files are kept in Docker volumes, so they survive restarts and updates.
Stop with `docker compose down` (add `-v` only if you mean to delete all data). Back up with `docker compose exec db pg_dump -U office -Fc clarkes_office > office.dump`.

## Or start it on a Windows laptop without Docker

1. Install Node.js 20 or newer (LTS) from nodejs.org, and PostgreSQL from postgresql.org.
2. Put this folder somewhere outside OneDrive, for example `C:\clarkes-office`. OneDrive can damage files that are in use.
3. Double-click `start.bat`. The first time it installs what it needs and creates `.env`.
4. Open `.env` and replace `CHANGE_ME` in `DATABASE_URL` with your PostgreSQL password. Run `start.bat` again.
   The database `clarkes_office` is created for you.
5. Sign in at http://localhost:8000. Close the black window to stop the system.

## Staff accounts

`start.bat` (or `npm run create-admin`) creates only the administrator:

| Username | Name | Role |
|---|---|---|
| geoffrey | Geoffrey Mustafa Taumbe (Managing Partner) | Partner |

It prints a random starting password once: write it down. The administrator must choose their own password at first sign-in.
If it is lost before then, another partner can use **Reset password** on the Staff page; with no other partner, delete the account in the database and run `npm run create-admin` again. Then they add everyone else:

1. **Staff > New staff account.** Enter the name, role, company email (must end in `@clarkesattorneys.mw`) and mobile phone.
   The temporary username fills in from the email. Type a temporary password or press **Make a temporary password for me**.
2. **Create account** shows a hand-over sheet with the sign-in address, temporary username and temporary password. Print it or copy it,
   and give it to the person. The temporary password is not shown again.
3. The person signs in, keeps the username or chooses their own, chooses their own password, and their Dashboard opens.

### Partner and administrator

Both see and do everything, including staff accounts, settings and the activity log. A **Partner** is a lawyer. An **Administrator** is not: they are left out of the lawyers' list, case teams and lawyers' workload, and cannot be chosen to lead a case or take an appointment.

### Interns, process servers and logistics

- **Intern**: add them on a case's **Edit** page. They see only those cases.
- **Process server** and **Logistics**: add a date on the case, choose **Serving papers** or **Delivery or errand**, and pick them as the person responsible. They see only their own tasks, record what happened, and the lead lawyer is told. Logistics do not see whose case it is, so do not put a client's name in the title of an errand.

### Two-factor sign-in (optional)

Each person can turn it on for themselves with **Two-factor sign-in** in the menu. After the password they type a 6-digit code from an authenticator app on their phone. They also get 8 backup codes, each of which works once. If someone loses both, the administrator opens their account under **Staff** and presses **Turn off two-factor**. Changing `SECRET_KEY` in `.env` stops the app codes working, though backup codes still do.

After signing in, everyone is told when their account was last used, so they notice if it was not them.

### Email

Everyone has **Email** in the menu and at the top of each page. Each person writes from their own company address, the one on their staff account, and replies go to their own mailbox (**Open my inbox** opens webmail). They can attach files, and **Email** on a client, case, appointment, invoice or document starts one with the address, subject or attachment filled in. The system keeps what each person sent, for that person only; the activity log says who was emailed, not what was written.

It needs `SENDMAIL=/usr/sbin/sendmail` in `.env`, on a server that hosts the company's mailboxes. No email passwords are stored. Limits: 25 people an email, 100 an hour for each person, 15 MB of files. The system's own emails (reminders, password links) are separate: set `EMAIL_HOST`, or, with `SENDMAIL`, set `DEFAULT_FROM_EMAIL` to a company address.

### My settings

Everyone has **My settings** in the menu and beside the bell: colours (light, dark or same as the device), size of words, closer rows, the first page after signing in, quiet hours, notification tone, pop-ups, phone number, two-factor sign-in, password, and signing out other devices. They change only that person's account. The firm's own details are under **Firm settings**, for the administrator and partners.

### Who used a page before

Lists and records (a case, a client, an invoice and so on) say who used that page last and when. Each page keeps its own record, and only people who may open a page can see it. **Hide** hides the line on that device only; the visit is still recorded.

### IT support

**IT support** has full control of the firm and the system. It can do everything a partner can (cases, clients, invoices, documents, appointments), plus look after every staff account, make a backup, restart the system and read the error log from its Dashboard. The firm's own people cannot create, change or disable the IT account — it is set up only on the server — and it is kept off the firm's Staff list, but all of its actions appear in the activity log so a powerful account is always auditable.

An account can also be added on the server: `npm run add-staff -- username role email "First" "Last"`. The temporary password goes into a private file in the home folder.

The IT support account is kept separate from the firm: it is created and changed only on the server (never from the Staff page), and it does not appear in the firm's Staff list, dashboard counts or activity log. This fits an outside hosting provider who looks after the system but is not a member of the firm.

### Forgot password

The sign-in page has **Forgot your password?** The person types their username, company email or phone number.

- With an email account set in `.env` (`EMAIL_HOST` and the rest), they get a reset link at their company email. It works once, for 30 minutes.
- With an SMS account set in `.env` (`SMS_USERNAME`, `SMS_API_KEY`, `SMS_SENDER` from africastalking.com), they also get a 6-digit code by text message.
- With neither, the request shows on the administrator's and partners' Dashboards under **Forgotten passwords to sort out**. One of them phones the person,
  then opens their name on the Staff page and sets a temporary password.

The page gives the same answer whether or not the account exists. Three requests an hour per name, five tries per code.

## What each role sees

Each role has its own **Dashboard** and its own menu.

- **Partner**: the whole firm. Figures for the month, each lawyer's workload, overdue dates and invoices, appointment requests and recent activity. Also Staff, Activity log and Settings.
- **Administrator**: everything the partner sees, with enquiries, today's appointments and staff accounts first.
- **Lawyer**: their own dates, open cases and appointments, and what is owed on their cases. They see only the cases they lead or are on the team for.
- **Intern**: what is assigned to them, the cases they help on, and the latest documents on those cases.
- **Process server**: a card for each set of papers to serve, today's first, with a button to record who received them. Made for a phone.
- **Logistics**: the same for deliveries and errands, without the case name.
- **Secretary / reception**: the front desk. Appointment requests to answer, today's and this week's appointments, and the firm's court dates and deadlines. No invoices.
- **Accounts**: money owed, overdue invoices, drafts to issue and the latest payments. Firm documents, but no notes, case documents or dates.

To look around with invented sample data (it adds sample staff who cannot sign in), **before adding any real clients**, run: `npm run seed:demo`

## Documents

Everyone has **Documents** in their menu. Everything saved, uploaded or imported is listed there, and on the case it belongs to.

- **New letter** opens a page on the letterhead: the Clarkes logo on the left, the firm's address, phones and email in the middle, and the Malawi Law Society emblem on the right. Start from the letter layout (date, references, greeting, sign-off) or a blank page. Bold, headings, lists, alignment, tables and lines are on the toolbar.
- **New spreadsheet** gives a grid with formulas: + - * / ^, ranges like A1:A10, and SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ABS, IF, AND, OR, NOT, CONCAT, UPPER, LOWER.
- **Upload or import**: Word (.docx), Excel (.xlsx) and CSV files can be made editable on the letterhead; the original file is kept too. PDFs, pictures and other files are kept as they are: PDFs and pictures open in the browser, everything else downloads. An uploaded Word or Excel file can be made editable later with **Make an editable copy**.
- Letters and spreadsheets **save as you type** (or press Ctrl+S). If two people save the same document at once, the second is told and nothing is overwritten.
- **Print or save as PDF** prints on the letterhead. **Download Word** and **Download Excel** give files with the letterhead at the top (Excel keeps formulas). **CSV** gives the plain figures.
- A document on a case can be opened only by people who can open that case. A document on no case is a **firm document** that all staff can open. Only the person who added a document, or a partner, can delete it.
- Old Word and Excel files (.doc, .xls) cannot be edited here. Save them as .docx or .xlsx in Word or Excel first, or upload them to keep as files.

## Set it up for the firm

1. **Settings**: check the address, add the TPIN, VAT rate, payment details and days allowed for payment. VAT is 0% until you set it.
2. **Staff**: check everyone's role and email. Reminders go to that email.
3. **Clients**, then **Cases**.

## Put it online

Do not enter real client information until all of these are done:

- [ ] The partners have agreed where client data will be stored and who can reach the server.
- [ ] The administrator has changed the starting password above.
- [ ] Email (and if wanted SMS) is set in `.env`, so Forgot password and reminders work.
- [ ] A server with Node.js 20+ and PostgreSQL, with an address such as `office.clarkesattorneys.mw`.
- [ ] An SSL certificate, so the address starts with `https://`.
- [ ] In `.env`: `DEBUG=0`, `HTTPS=1`, and the address in `ALLOWED_HOSTS`.
- [ ] A web server such as Nginx or Caddy in front of `npm start`. It must set the `X-Forwarded-Proto` header and pass on the `Host` header. It should allow uploads of 25 MB.
- [ ] `npm run build` and `npm run migrate` have been run.
- [ ] The daily jobs below are scheduled, and a backup has been restored once as a test.

### On a cPanel host (shared hosting)

For hosting with cPanel, such as `system.clarkesattorneys.mw`:

1. **Node.js 20 or newer** in the account (`node -v`). If there is none, ask the host, or install it in the home folder with nvm.
2. **Database**: in cPanel → PostgreSQL Databases, make a database and a user, and give the user all rights on it. cPanel adds the account name in front and will not let the database share the user's name, for example database `clarkesa_officedb` and user `clarkesa_office`.
3. **Code**: clone the repository **outside** `public_html` and the subdomain's folder, then `npm ci && npm run build`.
4. **`.env`** (`npm run setup` makes it with a secret key), then set:
   ```
   DATABASE_URL=postgres://clarkesa_office:PASSWORD@localhost:5432/clarkesa_officedb
   ALLOWED_HOSTS=system.clarkesattorneys.mw
   HOST=127.0.0.1
   PORT=3010
   HTTPS=1
   DEBUG=0
   ```
   Pick any free port above 1024 for `PORT`. Uploaded files go to `data/documents` in the app's folder, which is not reachable from the web; set `DOCS_DIR` to keep them somewhere else.
5. `npm run migrate && npm run create-admin`: makes all the tables (from `database/schema.sql`) and the administrator. Do not run `seed:demo` on the real system.
6. **Web address**: if cPanel has **Application Manager** (Software section), use it, and skip step 7: see below. Otherwise copy [deploy/cpanel/htaccess.example](deploy/cpanel/htaccess.example) to the subdomain's folder as `.htaccess`, with your port. Turn on AutoSSL for the subdomain in cPanel → SSL/TLS Status.
7. **Keep it running**: in cPanel → Cron Jobs, run [deploy/cpanel/keepalive.sh](deploy/cpanel/keepalive.sh) every 5 minutes. It starts the system whenever it is not answering, including after the server restarts. Its log is `data/office.log`.

**With Application Manager** (Phusion Passenger). It starts the system, restarts it after a crash or a server restart, and needs no proxy rule or cron job:

- Register the application: name `office`, path the app's folder (for example `clarkes-system`), domain `system.clarkesattorneys.mw`, base URL `/`, environment Production. Passenger starts [app.js](app.js) in that folder. `HOST` and `PORT` in `.env` are then ignored; keep `HTTPS=1`.
- It needs Node.js 20.19 or newer (22.12 or newer on 22), because Passenger loads `app.js` with `require()`. Application Manager uses cPanel's own Node.js, which can differ from `node -v` in the terminal; check with `ls /opt/cpanel/ | grep nodejs` and `/opt/cpanel/ea-nodejsNN/bin/node -v`. If the app fails with `ERR_REQUIRE_ESM`, that Node.js is too old: ask the host for a newer one.
- If you set up the `.htaccess` proxy or the cron keep-alive before, remove the cron job and stop the old copy (`pkill -f server/index.js`) first.
- To restart after changing `.env` or updating: `touch tmp/restart.txt` in the app's folder (make the `tmp` folder once). Errors appear in the Apache error log and on the page itself while the environment is not Production.

If the `.htaccess` from step 6 gives "403 Forbidden" or "500 Internal Server Error" and the host will not allow proxy rules, use the PHP bridge instead: copy the three files in [deploy/cpanel/php-bridge](deploy/cpanel/php-bridge) (`index.php`, `.htaccess`, `.user.ini`) into the subdomain's folder (keep any lines cPanel had put in the old `.htaccess`, such as the PHP version handler, at the end of the new one), and set `$PORT` at the top of `index.php` to your `PORT`. It needs PHP 7.4 or newer with the curl extension (on by default in cPanel). It passes every visit, upload and download to the system; uploads up to 25 MB work with the limits in `.user.ini`.

If the page loads but signing in redirects in a loop, the host is not passing the https header: set `HTTPS=0` (the address still uses https through Apache) and ask the host to allow `RequestHeader` in .htaccess.

### Updating on cPanel

In cPanel → Terminal. Staff keep their usernames and passwords, and all records stay:

```
curl -fsSL https://raw.githubusercontent.com/gmt667/clarkes-attorney-s-system/connect-website-and-system/deploy/cpanel/update.sh -o ~/update.sh
bash ~/update.sh backup   # only a backup, to download
bash ~/update.sh          # backup, checks, then the new system and website
```

It stops before changing anything if it finds PHP files in the web folders, which should have none. The website comes from the `built-site` branch of its repository.

### Daily jobs

| Job | Command | When |
|---|---|---|
| Email reminders | `npm run reminders` | Every morning, for example 06:30 |
| Backup | `npm run backup` | Every evening |

Use Task Scheduler on Windows or cron on Linux. Reminders need the email account in `.env`. They contain the file number and not the client's name.
Backups contain confidential files. Copy them off the server and keep them encrypted.

### Restore a backup

Stop the system. Run `pg_restore --clean --dbname <DATABASE_URL> office.dump` from the backup folder, and copy its `documents` folder to `data/documents`. Start again.

## Notifications

The bell at the top of every page shows new work and reminders, with a tone. It checks every 45 seconds while the system is open in a tab or in the app, and never when it is closed (`npm run reminders` emails court dates and appointments each morning).

| Who | Told about |
|---|---|
| Reception, administrator and partners | New website enquiries and appointment requests, and any left more than a day |
| The person a date is assigned to | Court dates, deadlines, meetings and tasks: when given one, from its reminder day, an hour before, and past dates with no outcome |
| Lawyers | Appointments booked for them (one appointment can have several lawyers, and each is told), the day before and half an hour before. Reception is told half an hour before |
| Accounts, administrator and partners | Each day, invoices overdue or due within 3 days |

Each person picks the tone on their own device, or no sound, and can turn on pop-ups for when they are in another window. Pop-ups never show a client's name. Checking for notifications does not count as activity, so people are still signed out after 4 idle hours.

## Pictures on the website

Reception, the administrator and partners have **Website pictures** in the menu and on the Dashboard. A picture posted there shows at once at the top of the website's gallery, and can be changed or removed later. Photos are made smaller and lose hidden details, such as where they were taken. The files are kept in the documents folder, so backups include them. Pictures built into the website itself are changed in its own code.

## Posters

Reception, the administrator and partners have **Posters** in the menu: designs for Malawi's public days (Chilembwe, Martyrs', Labour, Kamuzu, Africa, Independence, Mother's Day), seasons and faiths, people (birthday, wedding, graduation, condolence...) and the office (closed, vacancy, welcome...). They change the words, shape and each colour (background, words, decorations), add a background image and a photo in a circle, then download, share or post it to the website. Posters are made in the browser and are not kept in the system. The designs are in `client/src/posters.js`. The fonts (Great Vibes, Playfair Display, Montserrat) are free to use under the SIL Open Font License.

## Install it as an app

The sign-in page and the top of the system offer **Install** or **Not now**. It works on Windows, Mac, Linux, Chromebook, Android, iPhone and iPad. Chrome and Edge open their own install window; Safari and Firefox show the steps to follow. After "Not now", **Install the app** stays in the menu under the person's name. The app is this website in its own window, so it needs internet and is always up to date. The offer needs the https address.

## Link it to the website

The website's code is in the `clarkes-attoney-s` repository. Its consultation buttons open `https://<office address>/book`, and its contact form sends each enquiry here from the visitor's browser. Both appear on the Appointments page for the office to answer.

- The contact form uses `POST /api/public/enquiry`. It can only add an enquiry, and is accepted only from the addresses in `WEBSITE_ORIGINS` in `.env` (already set to the firm's website). It stays open when online booking is turned off.
- If `.env` has an email account, each enquiry is also emailed to the firm's address in Settings.

## Not included

- Client trust money. The invoices do not track money held for clients, so keep the firm's present trust account records.
- Online payment, and a login for clients. The system sends no SMS, WhatsApp or Facebook messages itself: the Send buttons on invoices and new accounts open the person's own app with the message written, and they press send.
- Automatic links to the courts. Dates are entered by staff.

## For developers

- `server/`: the API. `server/access.js` decides who sees what; `database/schema.sql` holds the tables (see [database/README.md](database/README.md)); `server/routes/` holds one file per area.
- `client/`: the React pages. `client/src/App.jsx` holds the routes and each role's menu; `client/src/pages/home.jsx` holds the four dashboards.
- `shared/`: choices, role rules and date formats used by both.
- `npm run dev` runs the API and the pages with live reload at http://localhost:5173.
- `npm test` runs the tests against a separate database (`clarkes_office_test`), which it wipes.
