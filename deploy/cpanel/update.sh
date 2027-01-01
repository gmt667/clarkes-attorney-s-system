#!/bin/bash
# Updates the live office system and website on cPanel. Usernames, passwords, cases and documents stay as they are.
#
#   bash update.sh            check, back up, then update
#   bash update.sh backup     only make the backup
#
# Stops without changing anything if hidden PHP files are found in the web folders or the backup fails.
set -euo pipefail
umask 077
APP="${APP:-$HOME/clarkes-system}"; WEB="${WEB:-$HOME/public_html}"; SUB="${SUB:-$HOME/system.clarkesattorneys.mw}"
REPO="${REPO:-https://github.com/gmt667/clarkes-attorney-s-system}"; BRANCH="${BRANCH:-connect-website-and-system}"
SITE_REPO="${SITE_REPO:-https://github.com/gmt667/clarkes-attoney-s}"; SITE_BRANCH="${SITE_BRANCH:-built-site}"
CHECK="${CHECK:-https://system.clarkesattorneys.mw/login}"
say() { printf '\n== %s\n' "$*"; }
stop() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

cd "$APP" || stop "no $APP folder."
[ -f .env ] || stop "no .env file in $APP."
# The value only, never run as a command
URL=$(sed -n 's/^DATABASE_URL=//p' .env | tail -1 | tr -d "\"'\r")
[ -n "$URL" ] || stop "no DATABASE_URL in .env."
DOCS=$(sed -n 's/^DOCS_DIR=//p' .env | tail -1 | tr -d "\"'\r"); DOCS="${DOCS:-$APP/data/documents}"
accounts() { psql "$URL" -v ON_ERROR_STOP=1 -Atc "SELECT id, username, password, CASE WHEN role = 'accounts' THEN 'admin' ELSE role END, is_active AND role <> 'accounts' FROM users ORDER BY id"; }
counts() { psql "$URL" -v ON_ERROR_STOP=1 -Atc "SELECT (SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM clients), (SELECT COUNT(*) FROM matters), (SELECT COUNT(*) FROM documents), (SELECT COUNT(*) FROM invoices), (SELECT COUNT(*) FROM appointments)"; }

say "Backup"
B="$HOME/backups/before-update-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$B"
pg_dump --format custom --no-owner --exclude-table-data=session --file "$B/office.dump" "$URL" || stop "the database could not be saved."
LIST=$(pg_restore --list "$B/office.dump")
grep -q "TABLE DATA .* users" <<<"$LIST" || stop "the database copy is not complete."
if [ -d "$DOCS" ]; then tar -czf "$B/documents.tar.gz" -C "$DOCS" .; fi
cp .env "$B/env.txt"
if [ -d "$WEB" ]; then tar -czf "$B/website.tar.gz" -C "$WEB" .; fi
OLD=$(git rev-parse HEAD); echo "$OLD" > "$B/version.txt"
( cd "$B" && sha256sum -- * > SHA256SUMS )
tar -cf "$B.tar" -C "$(dirname "$B")" "$(basename "$B")"
ls -lh "$B.tar" | awk '{print "Saved: " $NF " (" $5 ")"}'
[ "${1:-}" != backup ] || { echo "Download that file to your own computer. It holds client files and passwords, so keep it private."; exit 0; }

say "Looking for hidden PHP files"
BAD=$(find "$WEB" "$SUB" -type f \( -iname '*.php' -o -iname '*.phtml' -o -iname '*.phar' \) 2>/dev/null || true)
# PHP can hide under any name, such as a picture. Nothing in these folders should contain it.
BAD="$BAD$(grep -rlIE '<\?(php|=)' "$WEB" "$SUB" 2>/dev/null || true)"
[ -z "$BAD" ] || { echo "$BAD"; stop "these should not be there. Nothing was changed. The server is not clean yet."; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { git status --short; stop "someone changed the system's code on the server. Nothing was changed."; }

say "New version"
accounts > "$B/accounts-before.txt"; BEFORE=$(counts)
undo() { trap - ERR; echo "Something failed, so the old version is being put back."; git checkout -q -f "$OLD"; npm ci --no-audit --no-fund --silent && npm run build --silent; mkdir -p tmp; touch tmp/restart.txt
  stop "the update did not finish. The old version is back. The backup is $B.tar"; }
trap undo ERR
git fetch -q "$REPO" "$BRANCH"
git checkout -q --detach FETCH_HEAD
rm -rf node_modules; npm ci --no-audit --no-fund --silent
npm run build --silent >/dev/null
npm run migrate --silent
trap - ERR
mkdir -p tmp; touch tmp/restart.txt

say "Are all accounts and records still here?"
accounts > "$B/accounts-after.txt"; AFTER=$(counts)
cmp -s "$B/accounts-before.txt" "$B/accounts-after.txt" || stop "the staff accounts are not the same as before. The backup is $B.tar"
[ "$BEFORE" = "$AFTER" ] || stop "the number of records changed: $BEFORE before, $AFTER after. The backup is $B.tar"
echo "Yes. $(wc -l < "$B/accounts-after.txt") staff accounts with the same usernames and passwords. Clients, cases, documents, invoices and appointments: same number as before."

say "Website"
T=$(mktemp -d); git clone -q --depth 1 -b "$SITE_BRANCH" "$SITE_REPO" "$T/site"
[ -f "$T/site/index.html" ] && [ -f "$T/site/contact/index.html" ] || stop "the website files are not complete. The old website is untouched."
[ -z "$(find "$T/site" -iname '*.php' -o -name .htaccess)" ] || stop "unexpected files in the website copy."
rm -rf "$T/site/.git"
( cd "$T/site" && find . -type d -exec chmod 755 {} + && find . -type f -exec chmod 644 {} + && tar -cf - . ) | tar -xpf - -C "$WEB" --no-overwrite-dir
rm -rf "$T"; echo "Website files copied. The .htaccess file was not changed."

# The web server in front (NGINX) keeps its own copies of pages for a while
if command -v uapi >/dev/null; then uapi NginxCaching clear_cache >/dev/null 2>&1 || echo "NOTE: clear the cache in cPanel, or old pages may show for an hour."; fi

say "Does the system open?"
for _ in 1 2 3 4 5 6; do CODE=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$CHECK" || true); [ "$CODE" = 200 ] && break; sleep 3; done
[ "$CODE" = 200 ] || stop "the sign-in page answers $CODE. The backup from before the update is $B.tar (old version $OLD)."
printf '\nDONE. System and website are updated: %s\nDownload the backup to your own computer: %s\n' "$(git log -1 --format=%h)" "$B.tar"
