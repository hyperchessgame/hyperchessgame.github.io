#!/bin/sh
# Installs (or updates) the Hyper Chess server on a Raspberry Pi and locks it down.
# Run from this folder as your normal user:  sh install.sh
#  - the server runs as its own user "hyperchess", which can't log in and can't read the rest of the Pi
#  - the program lives in /opt/hyperchess (read-only to the server), profiles in /var/lib/hyperchess
#  - it only listens on this Pi (127.0.0.1); Tailscale Funnel carries phones' traffic to it
#  - security updates for the Pi install themselves every day
set -e
cd "$(dirname "$0")"
SRC=$(pwd)

echo "== Packages"
sudo apt-get update
sudo apt-get install -y nodejs npm curl unattended-upgrades
node -e 'process.exit(+process.versions.node.split(".")[0]>=18?0:1)' || { echo "Node.js 18 or newer is needed"; exit 1; }

echo "== Automatic security updates"
sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
CONF
sudo systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true

echo "== Server user and files"
id hyperchess >/dev/null 2>&1 || sudo useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin hyperchess
sudo install -d -o root -g root -m 755 /opt/hyperchess
sudo install -o root -g root -m 644 hyperchess-server.js glicko2.js bots.js admin.js stats.js themes.js chesscom.js package.json package-lock.json /opt/hyperchess/
( cd /opt/hyperchess && sudo npm ci --omit=dev --ignore-scripts --no-audit --no-fund )
sudo chown -R root:root /opt/hyperchess && sudo chmod -R go-w /opt/hyperchess
# older installs (before the profiles) ran from this folder as the normal user
sudo systemctl stop hyperchess 2>/dev/null || true

echo "== Service"
sudo tee /etc/systemd/system/hyperchess.service >/dev/null <<UNIT
[Unit]
Description=Hyper Chess game server
After=network-online.target
Wants=network-online.target

[Service]
User=hyperchess
Group=hyperchess
WorkingDirectory=/opt/hyperchess
ExecStart=$(command -v node) /opt/hyperchess/hyperchess-server.js
Environment=PORT=8787 HOST=127.0.0.1 NODE_ENV=production
# profiles that may open the stats dashboard, comma separated
Environment=ADMINS=cool212dad
StateDirectory=hyperchess
StateDirectoryMode=0700
Restart=always
RestartSec=3
# lock it down
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
PrivateUsers=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
CapabilityBoundingSet=
AmbientCapabilities=
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged
UMask=0077
# the server reaches out only to api.chess.com (for linked chess.com games), so outside network access stays on
MemoryMax=200M
TasksMax=64
LimitNOFILE=1024

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable hyperchess >/dev/null
sudo systemctl restart hyperchess
sleep 2
if curl -fs http://127.0.0.1:8787/health >/dev/null; then echo "ok  <- the Hyper Chess server is running"; else echo "The server did not start. See: sudo journalctl -u hyperchess -n 50"; exit 1; fi
