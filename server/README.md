# Hyper Chess server (version 2)

Version 2 sends online games through this small server instead of linking the two phones directly.
It runs on a Raspberry Pi (a Pi 3 B with Raspberry Pi OS Lite is plenty). It keeps nothing on disk.

## 1. Install and start it on the Pi

Sign in to the Pi (keyboard and screen, or SSH), then run:

```
sudo apt update
sudo apt install -y nodejs npm git curl
git clone https://github.com/hyperchessgame/hyperchessgame.github.io.git ~/hyperchess
cd ~/hyperchess/server
sh install.sh
```

The last line should print `ok  <- the Hyper Chess server is running`. It now starts by itself whenever the Pi turns on.

## 2. Let phones reach it from anywhere

Phones need a secure (https) address for the Pi. Tailscale Funnel gives one for free, with no router changes:

```
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale funnel --bg 8787
```

`tailscale up` prints a link: open it and sign in to make a free Tailscale account. If Funnel asks you to turn it on, follow the link it prints.
The last command prints an address like `https://raspberrypi.tail1234.ts.net`. Open that address with `/health` on the end in a phone browser: it should say `ok`.

## 3. Point the game at it

Put the address in `channels.json` at the top of this repository, with `wss://` in place of `https://` and `/ws` on the end:

```
"server": {"url": "wss://raspberrypi.tail1234.ts.net/ws"}
```

The alpha only shows on the start screens while the server answers.

## Updating

```
cd ~/hyperchess && git pull && sudo systemctl restart hyperchess
```
