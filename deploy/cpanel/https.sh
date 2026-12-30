#!/bin/bash
# Sends every visitor of the website to its secure https address. The contact form works only there.
# Puts the old rules back by itself if a page stops opening. Safe to run again.
set -euo pipefail
WEB="${WEB:-$HOME/public_html}"; Q="${Q:-$HOME/quarantine}"; HOST="${SITE_HOST:-clarkesattorneys.mw}"
H="$WEB/.htaccess"; S=$(date +%Y%m%d-%H%M%S); mkdir -p "$Q"; chmod 700 "$Q"; touch "$H"
clear_cache() { if command -v uapi >/dev/null; then uapi NginxCaching clear_cache >/dev/null 2>&1 || true; fi; }
code() { curl -s -o /dev/null -m 20 -w '%{http_code} %{redirect_url}' "$1" || true; }
if grep -q 'BEGIN Clarkes https' "$H"; then echo "Already set."; else
  cp -p "$H" "$Q/htaccess-before-$S.txt"
  { cat <<'R'
# BEGIN Clarkes https
<IfModule mod_rewrite.c>
  RewriteEngine On
  # .well-known stays open: the security certificate is renewed through it
  RewriteCond %{HTTPS} !=on
  RewriteCond %{HTTP:X-Forwarded-Proto} !=https
  RewriteCond %{REQUEST_URI} !^/\.well-known/
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
</IfModule>
# END Clarkes https

R
  cat "$Q/htaccess-before-$S.txt"; } > "$H"
fi
clear_cache; OK=1
for p in / /contact/ /gallery/; do
  for n in 1 2; do # twice: the second answer may come from the server's cache
    A=$(code "https://$HOST$p"); B=$(code "http://$HOST$p")
    echo "$p  https: $A  http: $B"
    [ "$A" = "200 " ] && [ "$B" = "301 https://$HOST$p" ] || OK=0
  done
done
if [ $OK = 0 ]; then
  if [ -f "$Q/htaccess-before-$S.txt" ]; then cp -p "$Q/htaccess-before-$S.txt" "$H"; clear_cache; echo "STOPPED: the old rules are back."; else echo "PROBLEM: look at the lines above."; fi
  exit 1
fi
echo "FINISHED"
