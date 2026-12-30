#!/bin/bash
# Installs the office system and the website on a NEW Ubuntu 24.04 server that holds nothing else.
# Safe to run again: it updates the code and keeps the database, documents and passwords.
#
#   bash install.sh SYSTEM_ADDRESS WEBSITE_ADDRESS
#   bash install.sh system.clarkesattorneys.mw clarkesattorneys.mw
#
# Both addresses must already point to this server, or the https certificates cannot be made.
set -euo pipefail

SYSTEM="${1:-}"; SITE="${2:-}"
BRANCH="${BRANCH:-connect-website-and-system}"   # use BRANCH=main once the changes are merged on GitHub
REPO_SYSTEM="${REPO_SYSTEM:-https://github.com/gmt667/clarkes-attorney-s-system}"
REPO_SITE="${REPO_SITE:-https://github.com/gmt667/clarkes-attoney-s}"
APP=/opt/clarkes; DATA=/var/lib/clarkes; WEB=/var/www/clarkes; PORT=3010

say() { printf '\n== %s\n' "$*"; }
stop() { echo "STOPPED: $*" >&2; exit 1; }
as() { runuser -u office -- env HOME="$DATA" PATH="$PATH" "$@"; }

[ "$(id -u)" = 0 ] || stop "run this as root."
for d in "$SYSTEM" "$SITE"; do [[ "$d" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || stop "give both addresses, for example: bash install.sh system.clarkesattorneys.mw clarkesattorneys.mw"; done
. /etc/os-release; [ "${ID:-}" = ubuntu ] && [ "${VERSION_ID%%.*}" -ge 24 ] || stop "this needs Ubuntu 24.04 or newer."
[ ! -d /usr/local/cpanel ] || stop "this server has cPanel. Use a new, empty server."

say "Updates and programs"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq
apt-get install -y -qq ca-certificates curl gnupg git openssl postgresql caddy ufw fail2ban unattended-upgrades >/dev/null
good_node() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)'; }
if ! good_node; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
  echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq; apt-get install -y -qq nodejs >/dev/null
fi
good_node || stop "Node.js 22.12 or newer could not be installed."
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
if [ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 3500 ] && [ -z "$(swapon --noheadings 2>/dev/null)" ]; then
  say "Extra memory on disk, for building the pages"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "A user without a password or login, for the system to run as"
id office >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin office
install -d -m 755 "$APP" "$WEB"
install -d -o office -g office -m 700 "$DATA" "$DATA/documents" "$DATA/backups" "$DATA/build"

say "Code from GitHub ($BRANCH)"
fetch() { # address, folder
  if [ -d "$2/.git" ]; then as git -C "$2" fetch -q --depth 1 origin "$BRANCH"; as git -C "$2" checkout -q -f -B "$BRANCH" FETCH_HEAD
  else install -d -o office -g office -m 755 "$2"; as git clone -q --depth 1 -b "$BRANCH" "$1" "$2"; fi
}
fetch "$REPO_SYSTEM" "$APP/system"
fetch "$REPO_SITE" "$APP/website"

say "Database and settings"
ENV="$APP/system/.env"
if [ ! -f "$ENV" ]; then
  PW=$(openssl rand -hex 24)
  cd /tmp
  if [ "$(runuser -u postgres -- psql -Atc "SELECT 1 FROM pg_roles WHERE rolname = 'office'")" = 1 ]; then
    runuser -u postgres -- psql -q <<<"ALTER ROLE office PASSWORD '$PW';"
  else runuser -u postgres -- psql -q <<<"CREATE ROLE office LOGIN PASSWORD '$PW';"; fi
  [ "$(runuser -u postgres -- psql -Atc "SELECT 1 FROM pg_database WHERE datname = 'clarkes_office'")" = 1 ] || runuser -u postgres -- createdb -O office clarkes_office
  ( umask 077; cat > "$ENV" <<EOF
SECRET_KEY=$(openssl rand -hex 32)
DATABASE_URL=postgres://office:$PW@127.0.0.1:5432/clarkes_office
DEBUG=0
HTTPS=1
HOST=127.0.0.1
PORT=$PORT
DOCS_DIR=$DATA/documents
COMPANY_EMAIL_DOMAIN=clarkesattorneys.mw
# Email account for reminders, reset links and copies of enquiries. Nothing is emailed while EMAIL_HOST is empty.
EMAIL_HOST=
EMAIL_PORT=587
EMAIL_HOST_USER=
EMAIL_HOST_PASSWORD=
DEFAULT_FROM_EMAIL=
EOF
  )
fi
sed -i '/^ALLOWED_HOSTS=/d; /^WEBSITE_ORIGINS=/d' "$ENV"
echo "ALLOWED_HOSTS=$SYSTEM,127.0.0.1" >> "$ENV"
echo "WEBSITE_ORIGINS=https://$SITE,https://www.$SITE" >> "$ENV"
chown office:office "$ENV"; chmod 600 "$ENV"

say "Building the office system"
cd "$APP/system"; as npm ci --no-audit --no-fund --silent; as npm run build --silent
as npm run migrate --silent
say "Building the website"
cd "$APP/website"; as npm ci --no-audit --no-fund --silent
as env NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_OFFICE_SYSTEM_URL="https://$SYSTEM" npm run build --silent >"$DATA/build/website.log" 2>&1 || { tail -20 "$DATA/build/website.log"; stop "the website could not be built."; }
rm -rf "$WEB.new"; cp -R out "$WEB.new"; rm -rf "$WEB.new/studio"; chown -R root:root "$WEB.new"; chmod -R a+rX "$WEB.new"
rm -rf "$WEB"; mv "$WEB.new" "$WEB"

say "Services"
cat > /etc/systemd/system/clarkes.service <<EOF
[Unit]
Description=Clarkes office system
After=network-online.target postgresql.service
Wants=network-online.target
[Service]
User=office
WorkingDirectory=$APP/system
Environment=NODE_ENV=production HOME=$DATA
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3
# It can write only to its own data, so a fault in it cannot change the code or the server.
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
ReadWritePaths=$DATA
[Install]
WantedBy=multi-user.target
EOF
job() { # name, time, command
  printf '[Unit]\nDescription=Clarkes %s\nAfter=postgresql.service\n[Service]\nType=oneshot\nUser=office\nWorkingDirectory=%s\nEnvironment=HOME=%s\nExecStart=%s\n' "$1" "$APP/system" "$DATA" "$3" > "/etc/systemd/system/clarkes-$1.service"
  printf '[Unit]\nDescription=Clarkes %s\n[Timer]\nOnCalendar=%s Africa/Blantyre\nPersistent=true\n[Install]\nWantedBy=timers.target\n' "$1" "$2" > "/etc/systemd/system/clarkes-$1.timer"
}
cat > "$APP/backup.sh" <<EOF
#!/bin/bash
# The database and all documents, every night, kept for 14 days. Copy them to another place as well.
set -euo pipefail; umask 077
. <(grep '^DATABASE_URL=' "$ENV"); D=\$(date +%Y%m%d-%H%M)
pg_dump --format custom --file "$DATA/backups/db-\$D.dump" "\$DATABASE_URL"
tar -czf "$DATA/backups/documents-\$D.tar.gz" -C "$DATA" documents
find "$DATA/backups" -type f -mtime +14 -delete
EOF
chmod 755 "$APP/backup.sh"
job backup "*-*-* 02:30:00" "$APP/backup.sh"
job reminders "*-*-* 06:30:00" "$(command -v node) server/scripts/send-reminders.js"

cat > /etc/caddy/Caddyfile <<EOF
$SYSTEM {
	encode gzip
	request_body {
		max_size 30MB
	}
	reverse_proxy 127.0.0.1:$PORT
}
$SITE {
	encode gzip
	root * $WEB
	header {
		Strict-Transport-Security "max-age=2592000"
		X-Content-Type-Options nosniff
		X-Frame-Options SAMEORIGIN
		Referrer-Policy strict-origin-when-cross-origin
	}
	@built path /_next/static/*
	header @built Cache-Control "public, max-age=31536000, immutable"
	file_server
	handle_errors {
		rewrite * /404.html
		file_server
	}
}
www.$SITE {
	redir https://$SITE{uri} permanent
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || stop "the web server settings are not valid."
systemctl daemon-reload
systemctl enable -q --now clarkes-backup.timer clarkes-reminders.timer fail2ban
systemctl enable -q clarkes caddy
systemctl restart clarkes
systemctl reload-or-restart caddy

say "Firewall: only SSH and the websites"
SSHPORTS=$(ss -tlnpH 2>/dev/null | awk '/sshd|systemd/{n=split($4,a,":"); print a[n]}' | sort -un | grep -vx "$PORT" || true)
ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null
for p in ${SSHPORTS:-22}; do ufw limit "$p/tcp" >/dev/null; done
ufw allow 80/tcp >/dev/null; ufw allow 443 >/dev/null
ufw --force enable >/dev/null

say "Check"
for _ in $(seq 30); do curl -fs -o /dev/null -H "Host: $SYSTEM" -H 'X-Forwarded-Proto: https' "http://127.0.0.1:$PORT/login" && UP=1 && break; sleep 1; done
[ "${UP:-}" = 1 ] || { journalctl -u clarkes -n 30 --no-pager; stop "the office system did not start."; }
cat <<EOF

Installed.
  Office system:  https://$SYSTEM
  Website:        https://$SITE

First administrator, only if the old records will NOT be moved here (the password shows once):
  cd $APP/system && runuser -u office -- npm run create-admin

Backups: $DATA/backups (nightly). Copy them off this server too.
EOF
