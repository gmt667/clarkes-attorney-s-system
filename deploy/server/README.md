# Installing on a new server

For a NEW, empty Ubuntu 24.04 server (2 GB memory or more). Do not use it on a server with cPanel, and do not copy files over from the hacked one.

1. Point `system.clarkesattorneys.mw`, `clarkesattorneys.mw` and `www.clarkesattorneys.mw` to the new server (use test addresses first).
2. As root:

       apt update && apt install -y git
       git clone -b connect-website-and-system https://github.com/gmt667/clarkes-attorney-s-system /root/clarkes
       bash /root/clarkes/deploy/server/install.sh system.clarkesattorneys.mw clarkesattorneys.mw

3. Run the same command again to update to the newest code. The database, documents and passwords are kept.

It installs the database, the web server with https, the office system, the website, a firewall, automatic security updates, a nightly backup (kept 14 days) and the morning reminders.
