#!/bin/bash
# Removes test cases, with their dates, notes, documents, invoices and payments.
# Shows everything first, makes a backup, and deletes only after you type DELETE.
set -euo pipefail
umask 077
APP="${APP:-$HOME/clarkes-system}"; cd "$APP"
URL=$(sed -n 's/^DATABASE_URL=//p' .env | tail -1 | tr -d "\"'\r")
DOCS=$(sed -n 's/^DOCS_DIR=//p' .env | tail -1 | tr -d "\"'\r"); DOCS="${DOCS:-$APP/data/documents}"
export PAGER=''
db() { psql "$URL" -X -q -v ON_ERROR_STOP=1 -P footer=off "$@"; }
stop() { echo "$*"; echo "Nothing was deleted."; exit 1; }

echo "CASES"
db -c "SELECT m.id AS no, m.number, left(m.title, 28) AS title, left(c.name, 20) AS client, m.opened,
  (SELECT COUNT(*) FROM invoices i WHERE i.matter_id = m.id) AS invoices,
  (SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.matter_id = m.id) AS paid
  FROM matters m JOIN clients c ON c.id = m.client_id ORDER BY m.id"
echo "Which cases should go? Type their 'no', with spaces between (example: 1 3), or ALL. Press Enter alone to stop."
read -r PICK
[ -n "$PICK" ] || stop "Stopped."
if [ "$PICK" = ALL ]; then IDS=$(db -Atc "SELECT COALESCE(string_agg(id::text, ','), '') FROM matters")
else [[ "$PICK" =~ ^[0-9]+(\ +[0-9]+)*\ *$ ]] || stop "That is not a list of numbers."
  IDS=$(db -Atc "SELECT COALESCE(string_agg(id::text, ','), '') FROM matters WHERE id IN ($(tr -s ' ' ',' <<<"$PICK" | sed 's/,$//'))"); fi
[ -n "$IDS" ] || stop "No such case."

CLIENTS="SELECT c.id FROM clients c WHERE EXISTS (SELECT 1 FROM matters m WHERE m.client_id = c.id AND m.id IN ($IDS))
  AND NOT EXISTS (SELECT 1 FROM matters m WHERE m.client_id = c.id AND m.id NOT IN ($IDS)) AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id)"
echo; echo "THIS WILL BE DELETED"
db -c "SELECT number, title FROM matters WHERE id IN ($IDS) ORDER BY id"
db -x -c "SELECT (SELECT COUNT(*) FROM events WHERE matter_id IN ($IDS)) AS \"dates and tasks\", (SELECT COUNT(*) FROM notes WHERE matter_id IN ($IDS)) AS notes,
  (SELECT COUNT(*) FROM documents WHERE matter_id IN ($IDS)) AS documents, (SELECT COUNT(*) FROM invoices WHERE matter_id IN ($IDS)) AS invoices,
  (SELECT COUNT(*) FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.matter_id IN ($IDS)) AS payments,
  (SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.matter_id IN ($IDS)) AS \"money paid\""
CL=$(db -Atc "SELECT COALESCE(string_agg(id::text, ','), '') FROM ($CLIENTS) x")
if [ -n "$CL" ]; then
  echo "These clients would have no case left:"; db -c "SELECT name FROM clients WHERE id IN ($CL) ORDER BY name"
  echo "Delete these clients too? Type YES, or press Enter to keep them."; read -r A; [ "$A" = YES ] || CL=""
fi
echo "Staff accounts, appointments and website pictures stay. To go ahead, type DELETE"
read -r A; [ "$A" = DELETE ] || stop "Stopped."

bash deploy/cpanel/update.sh backup || stop "The backup failed."
FILES=$(mktemp); db -Atc "SELECT file_path FROM documents WHERE matter_id IN ($IDS)" > "$FILES"
db --single-transaction <<S
DELETE FROM notices n WHERE n.url IN (SELECT '/cases/' || id FROM matters WHERE id IN ($IDS) UNION SELECT '/dates/' || id FROM events WHERE matter_id IN ($IDS) UNION SELECT '/invoices/' || id FROM invoices WHERE matter_id IN ($IDS));
DELETE FROM payments WHERE invoice_id IN (SELECT id FROM invoices WHERE matter_id IN ($IDS));
DELETE FROM invoices WHERE matter_id IN ($IDS);
DELETE FROM events WHERE matter_id IN ($IDS);
DELETE FROM notes WHERE matter_id IN ($IDS);
DELETE FROM documents WHERE matter_id IN ($IDS);
DELETE FROM matter_team WHERE matter_id IN ($IDS);
DELETE FROM matters WHERE id IN ($IDS);
DELETE FROM clients WHERE id IN (${CL:-0});
-- With nothing left, numbering starts again from 1
DELETE FROM counters WHERE key LIKE 'CA%' AND NOT EXISTS (SELECT 1 FROM matters);
DELETE FROM counters WHERE key LIKE 'INV%' AND NOT EXISTS (SELECT 1 FROM invoices);
INSERT INTO audit_log (action) VALUES ('Removed test cases from the server, with their invoices and payments');
S
while IFS= read -r f; do case "$f" in ''|/*|*..*) ;; *) rm -f -- "$DOCS/$f";; esac; done < "$FILES"; rm -f "$FILES"
echo; echo "DONE. Left in the system:"
db -c "SELECT (SELECT COUNT(*) FROM matters) AS cases, (SELECT COUNT(*) FROM invoices) AS invoices, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM clients) AS clients, (SELECT COUNT(*) FROM users) AS staff"
