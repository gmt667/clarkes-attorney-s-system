-- Database tables. Safe to run again: it only adds what is missing.

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username varchar(150) NOT NULL UNIQUE,
  password text NOT NULL,
  first_name varchar(150) NOT NULL DEFAULT '',
  last_name varchar(150) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  phone varchar(30) NOT NULL DEFAULT '',
  role varchar(12) NOT NULL DEFAULT 'lawyer' CHECK (role IN ('partner', 'admin', 'lawyer', 'consultant', 'intern', 'process', 'logistics', 'it')),
  is_active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  last_login timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A person's name as shown on pages: full name, or username if there is none.
CREATE OR REPLACE FUNCTION uname(u users) RETURNS text LANGUAGE sql STABLE AS
$$ SELECT COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.username) $$;

CREATE TABLE IF NOT EXISTS firm_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name varchar(120) NOT NULL DEFAULT 'Clarkes Attorneys',
  address text NOT NULL DEFAULT E'Kamuzu Processing Road, SS Rent a Car Building\nSecond Floor, Office 15\nP.O. Box X273, Lilongwe',
  phone varchar(80) NOT NULL DEFAULT '+265 881 618 041 / +265 999 515 212',
  email varchar(254) NOT NULL DEFAULT 'info@clarkesattorneys.mw',
  tax_number varchar(40) NOT NULL DEFAULT '',
  vat_rate numeric(5, 2) NOT NULL DEFAULT 0 CHECK (vat_rate BETWEEN 0 AND 100),
  payment_details text NOT NULL DEFAULT '',
  invoice_days smallint NOT NULL DEFAULT 30 CHECK (invoice_days >= 0),
  booking_open boolean NOT NULL DEFAULT true
);
INSERT INTO firm_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
-- Greetings and menu words the firm has typed in, by language
ALTER TABLE firm_settings ADD COLUMN IF NOT EXISTS words jsonb NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS clients (
  id serial PRIMARY KEY,
  kind varchar(8) NOT NULL DEFAULT 'person',
  name varchar(160) NOT NULL,
  contact_person varchar(120) NOT NULL DEFAULT '',
  phone varchar(40) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  id_number varchar(60) NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by int NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matters (
  id serial PRIMARY KEY,
  number varchar(20) NOT NULL UNIQUE,
  title varchar(200) NOT NULL,
  client_id int NOT NULL REFERENCES clients,
  area varchar(12) NOT NULL DEFAULT 'litigation',
  status varchar(8) NOT NULL DEFAULT 'open',
  lead_id int NOT NULL REFERENCES users,
  opposing_party varchar(200) NOT NULL DEFAULT '',
  opposing_counsel varchar(200) NOT NULL DEFAULT '',
  court varchar(160) NOT NULL DEFAULT '',
  court_number varchar(80) NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  opened date NOT NULL DEFAULT CURRENT_DATE,
  closed date
);
CREATE INDEX IF NOT EXISTS matters_client ON matters (client_id);
CREATE INDEX IF NOT EXISTS matters_lead ON matters (lead_id);

CREATE TABLE IF NOT EXISTS matter_team (
  matter_id int NOT NULL REFERENCES matters,
  user_id int NOT NULL REFERENCES users,
  PRIMARY KEY (matter_id, user_id)
);
CREATE INDEX IF NOT EXISTS matter_team_user ON matter_team (user_id);

CREATE TABLE IF NOT EXISTS notes (
  id serial PRIMARY KEY,
  matter_id int NOT NULL REFERENCES matters,
  text text NOT NULL,
  author_id int NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notes_matter ON notes (matter_id);

CREATE TABLE IF NOT EXISTS documents (
  id serial PRIMARY KEY,
  matter_id int NOT NULL REFERENCES matters,
  title varchar(160) NOT NULL,
  file_path varchar(255) NOT NULL,
  original_name varchar(255) NOT NULL,
  uploaded_by int NOT NULL REFERENCES users,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_matter ON documents (matter_id);

CREATE TABLE IF NOT EXISTS events (
  id serial PRIMARY KEY,
  matter_id int NOT NULL REFERENCES matters,
  kind varchar(8) NOT NULL DEFAULT 'court',
  title varchar(160) NOT NULL,
  start timestamptz NOT NULL,
  place varchar(160) NOT NULL DEFAULT '',
  assigned_to int NOT NULL REFERENCES users,
  remind_days smallint NOT NULL DEFAULT 3 CHECK (remind_days BETWEEN 0 AND 60),
  reminded_at timestamptz,
  done boolean NOT NULL DEFAULT false,
  outcome text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS events_start ON events (start);
CREATE INDEX IF NOT EXISTS events_matter ON events (matter_id);

CREATE TABLE IF NOT EXISTS appointments (
  id serial PRIMARY KEY,
  name varchar(160) NOT NULL,
  phone varchar(40) NOT NULL,
  email varchar(254) NOT NULL DEFAULT '',
  area varchar(12) NOT NULL DEFAULT 'other',
  message varchar(4200) NOT NULL DEFAULT '',
  preferred date,
  client_id int REFERENCES clients,
  start timestamptz,
  minutes smallint NOT NULL DEFAULT 30 CHECK (minutes BETWEEN 10 AND 480),
  status varchar(10) NOT NULL DEFAULT 'confirmed',
  from_website boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointments_start ON appointments (start);

-- The lawyers taking each appointment: one or more. Each has their own morning reminder.
CREATE TABLE IF NOT EXISTS appointment_lawyers (
  appointment_id int NOT NULL REFERENCES appointments ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users,
  reminded_at timestamptz,
  PRIMARY KEY (appointment_id, user_id)
);
CREATE INDEX IF NOT EXISTS appointment_lawyers_user ON appointment_lawyers (user_id);

CREATE TABLE IF NOT EXISTS invoices (
  id serial PRIMARY KEY,
  number varchar(20) NOT NULL UNIQUE,
  matter_id int NOT NULL REFERENCES matters,
  date date NOT NULL DEFAULT CURRENT_DATE,
  due date NOT NULL,
  vat_rate numeric(5, 2) NOT NULL DEFAULT 0 CHECK (vat_rate BETWEEN 0 AND 100),
  notes text NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'draft',
  created_by int NOT NULL REFERENCES users
);
CREATE INDEX IF NOT EXISTS invoices_matter ON invoices (matter_id);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id serial PRIMARY KEY,
  invoice_id int NOT NULL REFERENCES invoices ON DELETE CASCADE,
  description varchar(240) NOT NULL,
  quantity numeric(8, 2) NOT NULL DEFAULT 1 CHECK (quantity >= 0.01),
  rate numeric(14, 2) NOT NULL CHECK (rate >= 0)
);
CREATE INDEX IF NOT EXISTS invoice_lines_invoice ON invoice_lines (invoice_id);

CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY,
  invoice_id int NOT NULL REFERENCES invoices,
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0.01),
  date date NOT NULL DEFAULT CURRENT_DATE,
  method varchar(8) NOT NULL DEFAULT 'bank',
  reference varchar(80) NOT NULL DEFAULT '',
  received_by int NOT NULL REFERENCES users
);
CREATE INDEX IF NOT EXISTS payments_invoice ON payments (invoice_id);

-- Totals worked out by the database. Each line is rounded to the cent, then VAT on the subtotal.
CREATE OR REPLACE VIEW invoice_view AS
SELECT i.*, t.subtotal, t.vat, t.subtotal + t.vat AS total, t.paid,
  CASE WHEN i.status = 'issued' THEN t.subtotal + t.vat - t.paid ELSE 0 END AS balance
FROM invoices i
CROSS JOIN LATERAL (
  SELECT s.subtotal, ROUND(s.subtotal * i.vat_rate / 100, 2) AS vat,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0) AS paid
  FROM (SELECT COALESCE((SELECT SUM(ROUND(l.quantity * l.rate, 2)) FROM invoice_lines l WHERE l.invoice_id = i.id), 0) AS subtotal) s
) t;

CREATE TABLE IF NOT EXISTS counters (
  key varchar(20) PRIMARY KEY,
  value int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  user_id int REFERENCES users,
  action varchar(240) NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_failures (
  id bigserial PRIMARY KEY,
  username varchar(150) NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_failures_username ON login_failures (username, at);

CREATE TABLE IF NOT EXISTS session (
  sid varchar NOT NULL PRIMARY KEY,
  sess json NOT NULL,
  expire timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expire ON session (expire);

-- Forgotten passwords. Only hashes of the link token and the SMS code are kept.
CREATE TABLE IF NOT EXISTS password_resets (
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  code_hash char(64),
  attempts smallint NOT NULL DEFAULT 0,
  sent_by varchar(20) NOT NULL DEFAULT '',  -- 'email', 'sms', 'email,sms', or '' when a partner must call
  asked_for varchar(160) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets (user_id, created_at);

-- Documents written in the system (letters and spreadsheets) share the documents table with uploaded files.
-- kind: file (an upload kept as it is), letter (rich text in body), sheet (cells in sheet).
-- A document on no case (matter_id NULL) is a firm document that all staff can open.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS kind varchar(8) NOT NULL DEFAULT 'file';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS body text NOT NULL DEFAULT '';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS sheet jsonb;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS revision int NOT NULL DEFAULT 1;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS updated_by int REFERENCES users;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE documents ALTER COLUMN matter_id DROP NOT NULL;
ALTER TABLE documents ALTER COLUMN file_path DROP NOT NULL;
ALTER TABLE documents ALTER COLUMN original_name DROP NOT NULL;
CREATE INDEX IF NOT EXISTS documents_changed ON documents ((COALESCE(updated_at, uploaded_at)) DESC);

-- Room for a whole enquiry from the website's contact form.
ALTER TABLE appointments ALTER COLUMN message TYPE varchar(4200);

-- What each person is told about in the system (the bell). key stops the same thing being told twice.
CREATE TABLE IF NOT EXISTS notices (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  key varchar(80) NOT NULL,
  title varchar(200) NOT NULL,
  body varchar(400) NOT NULL DEFAULT '',
  url varchar(200) NOT NULL DEFAULT '/',
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (user_id, key)
);

-- Pictures staff post to the gallery on the firm's public website.
CREATE TABLE IF NOT EXISTS site_pictures (
  id serial PRIMARY KEY,
  title varchar(120) NOT NULL,
  category varchar(40) NOT NULL,
  orientation varchar(9) NOT NULL,
  file_path varchar(200) NOT NULL,
  posted_by int REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE site_pictures ADD COLUMN IF NOT EXISTS description varchar(500) NOT NULL DEFAULT '';

-- Roles added later: intern, process server and logistics.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
-- There is no Accounts role any more: the administrator does that work. An old Accounts sign-in is suspended, not
-- given the administrator's wider access. Its records stay, and an administrator can reactivate it.
UPDATE users SET role = 'admin', is_active = false WHERE role = 'accounts';
-- There is no receptionist role any more: the administrator does that work.
UPDATE users SET role = 'admin' WHERE role = 'secretary';
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('partner', 'admin', 'lawyer', 'consultant', 'intern', 'process', 'logistics', 'it'));

-- Two-factor sign-in, for staff who turn it on. The secret is encrypted; only hashes of the backup codes are kept.
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_step bigint NOT NULL DEFAULT 0; -- the last code used, so none works twice
CREATE TABLE IF NOT EXISTS backup_codes (
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  code_hash char(64) NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);

-- Each person's own settings: look, text size, first page, quiet hours. See PREFS in shared/choices.js.
ALTER TABLE users ADD COLUMN IF NOT EXISTS prefs jsonb NOT NULL DEFAULT '{}';

-- What staff email from the system. Each person sees only their own.
CREATE TABLE IF NOT EXISTS sent_emails (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  recipients text NOT NULL,
  people int NOT NULL,
  subject varchar(200) NOT NULL,
  body text NOT NULL,
  attachments text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sent_emails_user ON sent_emails (user_id, at);

-- When each person last opened each page, for the "used before you" line.
CREATE TABLE IF NOT EXISTS page_visits (
  page varchar(60) NOT NULL,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page, user_id)
);

-- Appointments used to have one lawyer, kept on the appointment itself. Moves them across once.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'appointments' AND column_name = 'lawyer_id') THEN
    INSERT INTO appointment_lawyers (appointment_id, user_id, reminded_at)
      SELECT id, lawyer_id, reminded_at FROM appointments WHERE lawyer_id IS NOT NULL ON CONFLICT DO NOTHING;
    ALTER TABLE appointments DROP COLUMN lawyer_id, DROP COLUMN reminded_at;
  END IF;
END $$;

-- A person's own address that gets a copy of their notifications and reminders. Empty for none.
ALTER TABLE users ADD COLUMN IF NOT EXISTS personal_email varchar(254) NOT NULL DEFAULT '';

-- Leave, loan and other requests from staff.
CREATE TABLE IF NOT EXISTS staff_requests (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  kind varchar(16) NOT NULL,
  start_date date,
  end_date date,
  amount numeric(14, 2),
  months int,
  reason text NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'declined', 'cancelled')),
  decided_by int REFERENCES users,
  decided_at timestamptz,
  answer text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Work reports. start_date is the first day of the period (the Monday of a week), or the day itself for the other kinds.
CREATE TABLE IF NOT EXISTS staff_reports (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  period varchar(10) NOT NULL,
  start_date date NOT NULL,
  done text NOT NULL,
  problems text NOT NULL DEFAULT '',
  plans text NOT NULL DEFAULT '',
  reply text NOT NULL DEFAULT '',
  reviewed_by int REFERENCES users,
  reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- More kinds than weekly and monthly. Only a report for a period replaces an earlier one; there can be two incidents in a day.
ALTER TABLE staff_reports DROP CONSTRAINT IF EXISTS staff_reports_period_check;
ALTER TABLE staff_reports DROP CONSTRAINT IF EXISTS staff_reports_user_id_period_start_date_key;
ALTER TABLE staff_reports ALTER COLUMN period TYPE varchar(10);
CREATE UNIQUE INDEX IF NOT EXISTS staff_reports_one_per_period ON staff_reports (user_id, period, start_date)
  WHERE period IN ('day', 'week', 'month', 'quarter', 'year');

-- A shared report is read by everyone in the office. Reports sent before this stay with partners and administrators.
ALTER TABLE staff_reports ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;

-- Each person's profile photo, a small JPEG. Seen only by signed-in staff.
CREATE TABLE IF NOT EXISTS user_photos (
  user_id int PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  image bytea NOT NULL
);
