# Hyper Chess

Hyper Chess is an original chess game by Keith and Tate. It runs in any web browser on a phone, tablet or computer.

**Play it:** open this repository's GitHub Pages site in any browser.

## One version

The site has one game, version 2.0, at the top of the site. The old `/alpha/` and `/beta/` addresses open it too.
Earlier versions (1.5, 1.6 and 1.7) are in this repository's history.

`channels.json` holds the Hyper Chess server's address (see `server/`).

## What's in it

- **Made for phones:** the buttons you need sit right under the board, with the rest under More. Dark mode is on by default.
- **Play online:** two phones, through the Hyper Chess server on a Raspberry Pi. One phone makes a 2-digit game number, and the other joins by typing it, scanning a QR code or tapping a texted link.
- **Online profiles:** a nickname and a PIN, no email. A Glicko-2 rating changes after every rated game, online or against a bot (unless a hint or undo was used). Each game can be Rated or Unrated.
- **Play the computer:** 15 levels and eight bots, each with its own style and a measured rating.
- **Two players on one phone** and **Watch** (bots play bots).
- **Move ratings and hints:** every move is rated, from Brilliant to Dumb move, by full-strength Stockfish in the browser.
- **Game review:** step through a finished game with accuracy for each side and the better move shown.
- **Learn:** lessons and drills on how pieces move, checkmates, tactics, openings, defenses and game skills (finishing a won game without a stalemate, keeping your king safe, using your clock, and a Scholar's mate drill that repeats until you stop it 5 times in a row).
- **Ghost mode** in Learn drills shows the best 3 moves ahead as faded pieces. It never appears in games.
- **My coach** (on your profile): looks at your Hyper Chess games and, if you link it, your public chess.com games. It picks the top 3 things to work on in each Learn section, with one-tap buttons to the lessons, and gives one tip after each game. Every tip is marked Hyper Chess or chess.com so you can see where it came from.
- **Replay your biggest mistakes:** the coach lists your biggest blunders. Replay from the move before against the computer at the level you pick, and see what went wrong at the end.
- **Stats:** the server keeps anonymous counts (a random device ID and the device's time zone, no names or addresses). The owner's profile sees a Stats page with visitors, places, games, ratings over time and the list of profiles (never PINs).

## How online play connects

Moves travel through the small Hyper Chess server on a Raspberry Pi (see `server/README.md`), reached through Tailscale Funnel.

## Running it yourself

Everything is in `index.html`. Open it in a browser, or serve the folder with any static web server.

## Credits

- Game design: Keith and Tate
- Chess rules: [chess.js](https://github.com/jhlywa/chess.js) (BSD 2-Clause license)
- QR codes: [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT license)
- Levels 11 to 15, hints and move ratings: [Stockfish](https://github.com/official-stockfish/Stockfish) through [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPLv3, see `engine/`)

## Versions

- **2.0 (Jan 2, 2027, the main game):** everything in 1.7, plus:
  - online play through the Hyper Chess server on a Raspberry Pi (see `server/`), so two phones no longer need to link up directly.;
  - online profiles with a nickname and PIN (no email), and a Glicko-2 rating that changes after every online game and every game against a bot (no hints or undo);
  - a rating for every bot at every level, on the same scale;
  - hints and move ratings from full-strength Stockfish in the browser (the built-in engine takes over if Stockfish can't load);
  - Invite: a QR code for someone nearby, or a link to text a friend, that opens straight into the game.
  - fewer buttons on screen, Online first, and a Rated or Unrated choice.
  (1.5, 1.6 and 1.7 are in this repository's history.)

### Bot ratings (version 2)

Measured on Jan 1, 2027 in about 700 games between the bots, on the same scale as the online ratings. Levels 11 to 15 are set by Stockfish's own rating.
Levels 1 to 3 play about the same, below 100, so they show as 100.

| Bot | 1–3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Zappy, Granite | 100 | 410 | 530 | 840 | 980 | 1090 | 1380 | 1720 | 1800 | 2050 | 2300 | 2500 | 2700 |
| Professor Bolt | 100 | 470 | 590 | 900 | 1040 | 1150 | 1440 | 1780 | 1800 | 2050 | 2300 | 2500 | 2700 |
| Tate | 100 | 480 | 600 | 910 | 1050 | 1160 | 1450 | 1790 | 1800 | 2050 | 2300 | 2500 | 2700 |
| Trixie | 100 | 370 | 490 | 800 | 940 | 1050 | 1340 | 1680 | 1800 | 2050 | 2300 | 2500 | 2700 |
| Brooks, Tycho | 100 | 360 | 480 | 790 | 930 | 1040 | 1330 | 1670 | 1800 | 2050 | 2300 | 2500 | 2700 |
| Dylan | 100 | 410 | 490 | 760 | 900 | 1010 | 1300 | 1480 | 1630 | 1790 | 1950 | 2060 | 2170 |

- **1.7:** everything in 1.6, plus a pawn that takes a pawn pulls out a dagger and the other pawn's ghost floats away, lightning when a queen is taken, sparks on captures, a red pulse around a king in check, and a checkmate can now be rated Brilliant (the !! shows first, then the checkmate party).
- **1.6:** computer Levels 11 to 15 (Stockfish set from 1800 up to 2700, a grandmaster at Level 15), Levels 8 to 10 rebuilt so each level beats the one below (Level 7 used to beat Level 10), opening checklist hints that no longer walk a piece out and back, a cheeky face that pops up on the piece that gives checkmate, four new computer opponents from Tate (Tate the grandmaster, Dylan the erratic one, Brooks the all-out attacker, Tycho the trap setter), a Two rooks vs two rooks battle in Checkmates, mate drill hints that find the quickest mate, a stronger built-in engine for hints and move ratings, quiz hints that no longer show the computer's move, fixed spelling, and five new level badges.
- **1.4:** Learn works like Play: pick a topic and a lesson, then the board sits on top with a button row under it. New checkmate drills against a running king (two rooks, queen and rook, queen, rook, pawn to queen) with hints and undo, six new mate patterns (12 in all), and a check mark on every lesson you finish.
- **1.5:** Practice drills in every Learn topic, with Hint, Undo and Restart: six pawn grab challenges (take every pawn in the fewest moves, some guarded), four mate-in-2 puzzles, six tactics to find yourself (forks, pin, skewer, discovered check) against a defending computer, three threats to stop as Black, and five openings to play with a checklist (develop and castle, Italian, London, beat the Scholar's mate, develop against 1.d4). Bot vs bot setup no longer shows the player card.
- **1.3:** the board sits at the top of the phone screen during a game (the header comes back on the setup screen), a simpler game-over box with one main button, roomier review buttons.
- **1.2.2:** built for phones: game buttons right under the board, a one-line header with a small sound icon, dark mode by default (Light or Match phone in Settings), simpler game-mode tiles, review shows the better move and the played move together, draw by repetition always caught, a steady clock, and captured pieces on one line
- **1.2.1:** a 2-digit game number, Cancel while joining or waiting, a quick message for a wrong number, and rematches on the same number
- **1.2:** online play on two devices with a game code
- **1.1:** castling by moving the king onto its rook, game review, a Level 1 best-move star, player profiles and level badges
- **1.0:** the first version
