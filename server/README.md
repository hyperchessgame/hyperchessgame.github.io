# Hyper Chess server (version 2)

Hyper Chess plays online games through this small server, so two phones never need to link up directly.
It also keeps **online profiles**: a nickname and a PIN, with a rating that changes after every online game.

It runs on a Raspberry Pi (a Pi 3 B with Raspberry Pi OS Lite is plenty).

## What it keeps

- For each profile: the nickname, the PIN **scrambled** (scrypt with its own salt, so the real PIN can't be read back), the rating, and the number of wins, losses and draws.
- Sign-in tokens for the devices that stay signed in, also scrambled.
- No emails, real names, locations or anything else. Kids play, so pick nicknames, not full names.
- Everything is in one file, `/var/lib/hyperchess/profiles.json`, that only the server can read, plus its daily copies (see Backing up).
- Each rated game adds the new rating to a short history (for the ratings chart on the Stats page).
- **Coach notes** for each profile: how often each kind of mistake came up (like "lost to the Scholar's mate" or "lost on time") and up to 10 of the biggest blunders (the position before and the move played). These come from the player's own phone after each game, and are kept apart from anything from chess.com.
- **chess.com games**, only for a profile that linked its chess.com username: the server downloads that player's public finished games from chess.com's public API (no password), keeps a copy in `/var/lib/hyperchess/chesscom/`, and saves the same kind of coach notes, marked as chess.com. Unlinking removes the notes. It checks for new games once a day.
- **Usage counts** in `/var/lib/hyperchess/stats.json`: per day, how many devices opened the game and how many games were started and finished (by kind, and how many were rated). Each device is a random ID the game makes up, with its time zone (like America/New_York) as the only hint of where it is. No IP addresses, names or exact places are kept. Bots and one-time visits are marked. Counts older than about 13 months are dropped.
- Hints and move ratings come from Stockfish running in each player's own browser, not on the Pi.

## Ratings

Ratings use **Glicko-2**, the system many chess sites use. Everyone starts at 1500 with a `?` next to the number, which means the rating is still settling.
For the first games it moves a lot, then it settles down as more games are played. After a few weeks without playing it starts moving faster again.

An **online game** counts when both devices are signed in to different profiles, both report the same result, and the game had at least 2 moves each.
Two players can have up to 12 rated games against each other in a day.

A **game against a bot** counts too, at that bot's measured rating for its level (Level 10 is about 1720, Level 15 is 2700).
The phone sends the moves and the server replays them to check they are legal and that the result fits the last position.
It needs at least 2 moves each, and it isn't rated if a hint or an undo was used. Up to 40 bot games a day count for each player.

## Stats page

Only the profiles in the `ADMINS` setting can open it. It is `cool212dad` to start with (set in the systemd unit that `install.sh` writes; more than one can be listed, separated by commas).
Sign in to that profile in the game, open **Player and settings**, then **Profile**, and tap **Stats**.
It shows visitors per day, returning and one-time devices, bots, games per day, where players are (by time zone), ratings over time and the profiles with their rating, games and record. PINs and their scrambled copies are never sent to it.

## How it's locked down

- It runs as its own user, `hyperchess`, which can't log in and can't read or change the rest of the Pi (home folders, system files and devices are hidden from it).
- The only place it connects out to is api.chess.com, for profiles that linked a chess.com username.
- It only listens on the Pi itself (127.0.0.1). Tailscale Funnel carries the phones' traffic to it, so nothing new is open on your home network or router.
- It only accepts games from the Hyper Chess site (hyperchessgame.github.io).
- Limits: 16 KB per message, 120 messages per 10 seconds per phone, 24 connections per address, 300 in all, 5 new profiles per hour per address and 30 in all. Five wrong PINs lock a nickname for 15 minutes.
- Security updates for the Pi install themselves every day.

## 1. Install and start it on the Pi

Sign in to the Pi (keyboard and screen, or SSH), then run:

```
sudo apt update
sudo apt install -y git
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

Online play and profiles only work while the server answers.

## Forgotten PIN, or removing a profile

```
sudo systemctl stop hyperchess
sudo -u hyperchess node /opt/hyperchess/admin.js list
sudo -u hyperchess node /opt/hyperchess/admin.js reset-pin "Nickname" 4821
sudo -u hyperchess node /opt/hyperchess/admin.js delete "Nickname"
sudo systemctl start hyperchess
```

## Backing up the ratings

SD cards wear out, so keep a copy of the profiles somewhere other than the Pi.

- **On the Pi, by itself:** the server copies the profiles once a day to `/var/lib/hyperchess/backups/` and keeps the last 14 days.
- **Off the Pi, now and then** (once a month is plenty): on the Pi run

  ```
  sudo tar czf ~/hyperchess-backup.tgz -C /var/lib/hyperchess .
  ```

  then on your computer, in a terminal:

  ```
  scp pi@raspberrypi.local:hyperchess-backup.tgz .
  ```

  (use your Pi's user name and name if they differ). Keep the file private: it holds the scrambled PINs.

**To put a backup back** (for example on a new SD card, after step 1 above):

```
sudo systemctl stop hyperchess
sudo tar xzf ~/hyperchess-backup.tgz -C /var/lib/hyperchess
sudo chown -R hyperchess:hyperchess /var/lib/hyperchess
sudo systemctl start hyperchess
```

To use one of the daily copies instead, copy it over `/var/lib/hyperchess/profiles.json` the same way, with the server stopped.

## Updating

```
cd ~/hyperchess && git pull && cd server && sh install.sh
```

## Checking on it

```
systemctl status hyperchess
sudo journalctl -u hyperchess -n 50
```
