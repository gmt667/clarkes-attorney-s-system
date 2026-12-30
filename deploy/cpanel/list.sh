#!/bin/bash
# Shows the cases, invoices, payments, clients and appointments in the system. Reads only; changes nothing.
set -euo pipefail
cd "${APP:-$HOME/clarkes-system}"
URL=$(sed -n 's/^DATABASE_URL=//p' .env | tail -1 | tr -d "\"'\r")
PGOPTIONS='-c default_transaction_read_only=on' PAGER='' psql "$URL" -q -v ON_ERROR_STOP=1 -P footer=off <<'S'
\echo CASES (dates, notes, documents, invoices of each)
SELECT m.id, m.number, left(m.title, 26) AS title, left(c.name, 18) AS client,
  (SELECT COUNT(*) FROM events e WHERE e.matter_id = m.id) AS dates, (SELECT COUNT(*) FROM notes n WHERE n.matter_id = m.id) AS notes,
  (SELECT COUNT(*) FROM documents d WHERE d.matter_id = m.id) AS docs, (SELECT COUNT(*) FROM invoices i WHERE i.matter_id = m.id) AS inv
FROM matters m JOIN clients c ON c.id = m.client_id ORDER BY m.id;
\echo INVOICES
SELECT i.id, i.number, i.status, i.matter_id AS "case" FROM invoices i ORDER BY i.id;
\echo PAYMENTS
SELECT p.* FROM payments p ORDER BY p.id;
\echo CLIENTS
SELECT id, left(name, 30) AS name, created_at::date AS added FROM clients ORDER BY id;
\echo APPOINTMENTS
SELECT id, left(name, 24) AS name, status, from_website AS web, created_at::date AS added FROM appointments ORDER BY id;
\echo COUNTS
SELECT (SELECT COUNT(*) FROM site_pictures) AS pictures, (SELECT COUNT(*) FROM users) AS staff;
S
