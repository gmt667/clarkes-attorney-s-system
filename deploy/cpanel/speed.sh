#!/bin/bash
# Asks the web server to send the website's pages, styles and scripts compressed, so they load faster on a slow connection.
# Safe to run again. The old .htaccess is kept in ~/quarantine, and is put back if the website stops opening.
set -euo pipefail
WEB="${WEB:-$HOME/public_html}"; SITE="${SITE:-https://clarkesattorneys.mw/}"
F="$WEB/.htaccess"; KEEP="$HOME/quarantine/htaccess-before-speed-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$HOME/quarantine"; touch "$F"
if ! grep -q "Clarkes compression" "$F"; then
  cp -p "$F" "$KEEP"
  printf '\n# Clarkes compression\n<IfModule mod_deflate.c>\n  AddOutputFilterByType DEFLATE text/html text/css text/plain application/javascript text/javascript application/json image/svg+xml\n</IfModule>\n' >> "$F"
  CODE=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$SITE" || true)
  if [ "$CODE" != 200 ]; then cp -p "$KEEP" "$F"; echo "STOPPED: the website answered $CODE, so the old .htaccess is back."; exit 1; fi
fi
command -v uapi >/dev/null && uapi NginxCaching clear_cache >/dev/null 2>&1 || true
curl -s -o /dev/null -m 20 --compressed -w 'Website page now sends %{size_download} bytes (%{http_code})\n' "$SITE"
