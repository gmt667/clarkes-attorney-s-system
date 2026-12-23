#!/bin/sh
# Starts the office system if it is not answering. For shared hosting with no Node app manager:
# run it from cron every 5 minutes, for example
#   */5 * * * * /bin/sh /home/USER/clarkes-system/deploy/cpanel/keepalive.sh
# NODE can point at a Node.js 20+ binary that is not on cron's PATH (for example one installed with nvm).
cd "$(dirname "$0")/../.." || exit 1
mkdir -p data
NODE="${NODE:-$(command -v node)}"
PORT="$(sed -n 's/^PORT=//p' .env | tr -d '\r')"
PORT="${PORT:-8000}"
# Any answer at all (even an error page) means it is running.
if curl -s -o /dev/null --max-time 10 "http://127.0.0.1:${PORT}/"; then exit 0; fi
echo "$(date '+%Y-%m-%d %H:%M:%S') not answering on port ${PORT}, starting" >> data/keepalive.log
nohup "$NODE" server/index.js >> data/office.log 2>&1 &
