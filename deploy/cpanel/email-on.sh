#!/bin/bash
# Turns on the system's own emails (notifications, reminders, password links) and the morning reminders.
# Safe to run again. Usage: bash email-on.sh [from-address]
set -euo pipefail
umask 077
cd "${APP:-$HOME/clarkes-system}"
FROM="${1:-info@clarkesattorneys.mw}"
grep -q '^SENDMAIL=.' .env || { echo "STOPPED: SENDMAIL is not set in .env"; exit 1; }
if ! grep -q '^DEFAULT_FROM_EMAIL=.*@clarkesattorneys\.mw' .env; then
  cp .env "$HOME/env-before-email.txt"
  sed -i '/^DEFAULT_FROM_EMAIL=/d' .env
  printf '\nDEFAULT_FROM_EMAIL=%s\n' "$FROM" >> .env
fi
# 06:30 in Malawi, written in the server's own time
AT=$(date -d 'TZ="Africa/Blantyre" 06:30' '+%M %H')
NODE=$(command -v node)
crontab -l > "$HOME/crontab-before-email.txt" 2>/dev/null || true
{ grep -v 'send-reminders\.js' "$HOME/crontab-before-email.txt" || true
  echo "$AT * * * cd $PWD && $NODE server/scripts/send-reminders.js >> $HOME/reminders.log 2>&1"; } | crontab -
mkdir -p tmp; touch tmp/restart.txt
grep '^DEFAULT_FROM_EMAIL=' .env
crontab -l | grep send-reminders
echo "EMAIL IS ON"
