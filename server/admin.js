// Hyper Chess server helper for the Pi owner. Stop the server first, then run for example:
//   sudo systemctl stop hyperchess
//   sudo -u hyperchess node /opt/hyperchess/admin.js list
//   sudo -u hyperchess node /opt/hyperchess/admin.js reset-pin "Nickname" 4821
//   sudo -u hyperchess node /opt/hyperchess/admin.js delete "Nickname"
//   sudo systemctl start hyperchess
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DIR = process.env.DATA_DIR || '/var/lib/hyperchess', FILE = path.join(DIR, 'profiles.json');
const [cmd, nick, pin] = process.argv.slice(2);
const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { profiles: {}, pairs: {} };
const key = nick ? nick.toLowerCase().replace(/\s+/g, ' ').trim() : '';
const write = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
if (cmd === 'list') {
  for (const p of Object.values(db.profiles)) console.log(p.nick.padEnd(15), String(Math.round(p.r)).padStart(5), 'games', p.games);
} else if (cmd === 'reset-pin' && db.profiles[key] && /^[0-9]{4,8}$/.test(pin || '')) {
  const p = db.profiles[key]; p.salt = crypto.randomBytes(16).toString('base64url');
  p.pin = crypto.scryptSync(pin, p.salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('base64url');
  p.tokens = []; p.fails = 0; p.lockUntil = 0; write(); console.log('New PIN set for', p.nick, '(signed out everywhere).');
} else if (cmd === 'delete' && db.profiles[key]) {
  delete db.profiles[key]; write(); console.log('Deleted', nick);
} else {
  console.log('Use: list | reset-pin "Nickname" NEWPIN | delete "Nickname"'); process.exit(1);
}
