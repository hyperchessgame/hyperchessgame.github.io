#!/bin/sh
# Sets up the Hyper Chess server to start by itself on this Raspberry Pi.
# Run from this folder:  sh install.sh
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is missing. Run: sudo apt install -y nodejs npm"; exit 1; }
npm install --omit=dev
sudo tee /etc/systemd/system/hyperchess.service >/dev/null <<UNIT
[Unit]
Description=Hyper Chess game server
After=network-online.target
Wants=network-online.target

[Service]
User=$(id -un)
WorkingDirectory=$(pwd)
ExecStart=$(command -v node) $(pwd)/hyperchess-server.js
Restart=always
RestartSec=3
Environment=PORT=8787

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now hyperchess
sleep 1
curl -s http://localhost:8787/health && echo "  <- the Hyper Chess server is running"
