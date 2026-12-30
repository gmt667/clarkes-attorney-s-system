# Database

PostgreSQL 15 or newer. Everything the system stores is in one database, `clarkes_office`, plus uploaded
files in `data/documents/`.

## How it is created

You do not need to create anything by hand. On every start the system runs [schema.sql](schema.sql):

1. If the database in `DATABASE_URL` does not exist, it is created (the PostgreSQL user must be allowed to create databases).
2. Missing tables, columns and indexes are added. Existing data is never removed, so running it again is safe.

To do only this step: `npm run migrate`. Then `npm run create-admin` adds the first administrator.

With Docker (`docker compose up`), a PostgreSQL server comes with the system and all of this happens on its own.

## Tables

| Table | Holds |
|---|---|
| `users` | Staff accounts: username, name, role (partner, admin, lawyer, secretary, accounts, intern, process, logistics), company email, phone, password hash |
| `firm_settings` | One row: the firm's name, address, phones, email, TPIN, VAT rate, payment details |
| `clients` | People and companies the firm acts for |
| `matters` | Cases: file number, client, lead lawyer, practice area, status, court details |
| `matter_team` | Other lawyers working on a case |
| `notes` | Notes on a case |
| `documents` | Letters and spreadsheets written in the system, and uploaded files (the files themselves are in `data/documents/`) |
| `events` | Court dates, deadlines and meetings, with outcomes |
| `appointments` | Appointments, including requests from the public booking page |
| `appointment_lawyers` | The lawyers taking each appointment, one or more |
| `invoices`, `invoice_lines`, `payments` | Invoices, their lines, and money received |
| `invoice_view` | A view: each invoice with its total, amount paid and balance worked out |
| `counters` | The last file and invoice number used each year, so numbers are never reused |
| `audit_log` | The activity log: who did what, and when |
| `login_failures` | Failed sign-ins, for locking an account after 5 wrong passwords |
| `session` | Who is signed in |
| `password_resets` | "Forgot password" links and codes (only their hashes) |

## Backups

`npm run backup` saves the database (with `pg_dump`) and a copy of `data/documents/` to `backups/backup-<date>/`.
Restore with `pg_restore --clean --dbname <DATABASE_URL> office.dump`, then copy the documents back.

The firm's real data and backups are never put in git: `data/` and `backups/` are in `.gitignore`.
