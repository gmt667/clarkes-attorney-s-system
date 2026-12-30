#!/bin/bash
# 1. Moves PHP hidden in the web folders, and the rule files left with it, to ~/quarantine. Deletes nothing.
# 2. Tells browsers to check for a newer page each time, so visitors do not keep an old copy of the website.
# Safe to run again.
set -euo pipefail
WEB="${WEB:-$HOME/public_html}"; SUB="${SUB:-$HOME/system.clarkesattorneys.mw}"; Q="${Q:-$HOME/quarantine}"; SITE="${SITE:-https://clarkesattorneys.mw}"
S=$(date +%Y%m%d-%H%M%S); mkdir -p "$Q"; chmod 700 "$Q"

echo "== Hidden PHP"
N=0
take() { # file: moved with its path kept
  local to="$Q/f-$S/${1#"$HOME"/}"
  mkdir -p "$(dirname "$to")"; sha256sum -- "$1" >> "$Q/moved-$S.txt"
  if mv -n -- "$1" "$to"; then chmod 400 "$to" 2>/dev/null || true; N=$((N + 1)); echo "Moved: ${1#"$HOME"/}"; else echo "COULD NOT MOVE: $1"; fi
}
while IFS= read -r -d '' f; do take "$f"; done < <(grep -rlZIE '<\?(php|=)' "$WEB" "$SUB" 2>/dev/null || true)
while IFS= read -r -d '' f; do
  case "$f" in "$WEB/.htaccess"|"$SUB/.htaccess") echo "LOOK AT: $f";; *) take "$f";; esac
done < <(find "$WEB" "$SUB" -name .htaccess -exec grep -lZ 'suspected' {} + 2>/dev/null || true)
echo "$N moved."

echo "== Fresh pages"
H="$WEB/.htaccess"; touch "$H"
if grep -q 'BEGIN Clarkes fresh pages' "$H"; then echo "Already set."; else
  cp -p "$H" "$Q/htaccess-before-$S.txt"
  cat >> "$H" <<'R'

# BEGIN Clarkes fresh pages
<IfModule mod_headers.c>
  # Browsers keep a page but ask each time if there is a newer one
  <FilesMatch "\.(html|txt)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  # Old saved copies of the contact form still send here: tell that browser to drop its old pages
  <If "%{REQUEST_URI} =~ m#^/api/#">
    Header always set Clear-Site-Data "\"cache\""
  </If>
</IfModule>
# END Clarkes fresh pages
R
  OK=1
  for p in / /contact/ /gallery/ /about/; do C=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$SITE$p" || true); echo "$p $C"; [ "$C" = 200 ] || OK=0; done
  [ $OK = 1 ] || { cp -p "$Q/htaccess-before-$S.txt" "$H"; echo "STOPPED: a page did not open, so the old rules are back."; exit 1; }
fi
curl -sI -m 20 "$SITE/contact/" | grep -i '^cache-control' || echo "NOTE: the server does not send the new rule."
curl -sI -m 20 "$SITE/api/contact" | grep -i '^clear-site' || echo "NOTE: the clean-up rule for old forms is not sent."
echo "FINISHED"
