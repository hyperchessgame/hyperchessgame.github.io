// Hyper Chess game server (version 2).
// 1. Relays online games, so two phones never have to link up directly.
// 2. Keeps player profiles: a nickname and a PIN (stored hashed), and a Glicko-2 rating that
//    changes after every online game both devices agree on. No emails or other personal data.
// Run: node hyperchess-server.js   (port 8787; PORT, HOST, DATA_DIR and ALLOWED_ORIGINS can be set)
// GET /health answers "ok" so the game can tell the server is running.
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const G = require('./glicko2.js');
const BOTS = require('./bots.js');
const { Chess } = require('chess.js');
const { Stats } = require('./stats.js');
const { THEMES } = require('./themes.js');
const CC = require('./chesscom.js');

const PORT = +process.env.PORT || 8787;
const HOST = process.env.HOST || '127.0.0.1';            // Tailscale Funnel reaches it on this machine
const DATA_DIR = process.env.STATE_DIRECTORY || process.env.DATA_DIR || path.join(__dirname, 'data');
// profiles that may open the stats dashboard (nicknames, any capitals)
const ADMINS = new Set((process.env.ADMINS || 'cool212dad').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://hyperchessgame.github.io').split(',').map(s => s.trim()).filter(Boolean);

// limits
const MAX_SOCKETS = 300, MAX_PER_IP = 24;
const MAX_MSG = 16 * 1024;              // one message; a whole game state is about 1 KB
const MAX_PER_10S = 120;                // messages a phone may send in 10 seconds
const MAX_PROFILES = 5000;
const SIGNUPS_PER_HOUR = 30;            // new profiles, all phones together
const SIGNUPS_PER_IP_HOUR = 5;
const PIN_TRIES = 5, LOCK_MIN = 15;     // wrong PINs before a nickname locks for a while
const TRIES_PER_SOCKET = 12;            // sign-in tries on one connection
const TOKENS_PER_PROFILE = 6;           // devices that stay signed in
const RATED_PER_PAIR_DAY = 12;          // rated games between the same two players in a day
const MIN_PLIES = 4;                    // a game needs at least 2 moves each to be rated
const BOT_GAMES_PER_DAY = 40;           // rated games against the bots, per player per day
const BOT_RD = 60;                      // how sure we are of a bot's rating (measured in about 700 games)

const ID_RE = /^[a-z0-9-]{1,64}$/;
const NICK_RE = /^[A-Za-z][A-Za-z0-9 _-]{2,13}$/;
const PIN_RE = /^[0-9]{4,8}$/;
// nicknames kids should not see (checked without spaces, digits swapped for letters)
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'penis', 'vagina', 'sex', 'porn', 'nazi', 'hitler', 'nigg', 'fag', 'rape', 'slut', 'whore', 'bastard', 'asshole', 'kill', 'admin', 'claude', 'moderator'];
const leet = s => s.toLowerCase().replace(/[\s_-]/g, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/\$/g, 's');
const niceNick = s => NICK_RE.test(s) && !/\s{2}/.test(s) && !BAD.some(b => leet(s).includes(b));

// ---------- stored data ----------
let DB = { profiles: {}, pairs: {} };
const FILE = path.join(DATA_DIR, 'profiles.json');
try { fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 }); } catch (e) {}
try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (d && d.profiles) DB = { profiles: d.profiles, pairs: d.pairs || {} }; } catch (e) {}
let saveTimer = null;
function save(now) {
  if (saveTimer && !now) return;
  const go = () => {
    saveTimer = null;
    const tmp = FILE + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(DB), { mode: 0o600 }); fs.renameSync(tmp, FILE); }
    catch (e) { console.error('could not save profiles:', e.message); }
  };
  if (now) { clearTimeout(saveTimer); go(); } else saveTimer = setTimeout(go, 1500);
}
// a copy of the profiles each day in DATA_DIR/backups, the last 14 days kept (SD cards wear out: copy them off the Pi too)
const BACKUPS = path.join(DATA_DIR, 'backups');
function backup() {
  try {
    if (!fs.existsSync(FILE)) return;
    fs.mkdirSync(BACKUPS, { recursive: true, mode: 0o700 });
    const f = path.join(BACKUPS, 'profiles-' + new Date().toISOString().slice(0, 10) + '.json');
    if (!fs.existsSync(f)) fs.copyFileSync(FILE, f);
    const old = fs.readdirSync(BACKUPS).filter(n => /^profiles-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -14);
    for (const n of old) fs.unlinkSync(path.join(BACKUPS, n));
  } catch (e) { console.error('backup failed:', e.message); }
}
setTimeout(backup, 60e3).unref(); setInterval(backup, 3600e3).unref();
const STATS = Stats(DATA_DIR);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { save(true); STATS.save(true); process.exit(0); });

const keyOf = nick => nick.toLowerCase().replace(/\s+/g, ' ').trim();
const sha = s => crypto.createHash('sha256').update(s).digest('base64url');
const scrypt = (pin, salt) => new Promise((res, rej) => crypto.scrypt(pin, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? rej(e) : res(k.toString('base64url'))));
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

function shown(p, now) {
  const rd = G.aged(p, now || Date.now());
  return { nick: p.nick, rating: Math.round(p.r), prov: rd > 110, games: p.games, w: p.w, l: p.l, d: p.d };
}
// rating after each rated game, for the stats page; the first entry is the starting rating
function noteRating(p, now, before) { p.hist = (p.hist && p.hist.length ? p.hist : [{ t: now - 1000, r: Math.round(before) }]).concat({ t: now, r: Math.round(p.r) }).slice(-300); }
function issueToken(p) {
  const t = crypto.randomBytes(32).toString('base64url');
  p.tokens = (p.tokens || []).concat({ h: sha(t), at: Date.now() }).slice(-TOKENS_PER_PROFILE);
  save(); return t;
}

// ---------- rate limits ----------
const buckets = new Map(); // name -> [times]
function allow(name, max, ms) {
  const now = Date.now(), list = (buckets.get(name) || []).filter(t => now - t < ms);
  if (list.length >= max) { buckets.set(name, list); return false; }
  list.push(now); buckets.set(name, list); return true;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of buckets) if (!v.some(t => now - t < 3600e3)) buckets.delete(k); }, 600e3).unref();

// ---------- web server ----------
const server = http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (req.method === 'GET' && req.url === '/health') { res.writeHead(200, { ...cors, 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  res.writeHead(404, cors); res.end();
});
server.headersTimeout = 10000; server.requestTimeout = 15000;

const perIp = new Map();
function ipOf(req) {
  const remote = req.socket.remoteAddress || '';
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd && /^(::1|127\.|::ffff:127\.)/.test(remote)) ? fwd.slice(0, 64) : remote;
}
const wss = new WebSocketServer({
  server, path: '/ws', maxPayload: MAX_MSG, perMessageDeflate: false,
  verifyClient: (info, done) => {
    if (ORIGINS.indexOf(info.origin) < 0) return done(false, 403);
    if (wss.clients.size >= MAX_SOCKETS) return done(false, 503);
    if ((perIp.get(ipOf(info.req)) || 0) >= MAX_PER_IP) return done(false, 429);
    done(true);
  },
});
const send = (ws, o) => { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (e) {} };
const rid = () => 'p' + crypto.randomBytes(6).toString('hex');

const byId = new Map();      // registered id -> socket
const results = new Map();   // game id -> first report

wss.on('connection', (ws, req) => {
  ws.ip = ipOf(req); perIp.set(ws.ip, (perIp.get(ws.ip) || 0) + 1);
  ws.alive = true; ws.id = null; ws.key = null; ws.conns = new Map(); // cid -> other socket
  ws.count = 0; ws.since = Date.now(); ws.tries = 0; ws.prof = null; // key of the signed-in profile
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    const now = Date.now();
    if (now - ws.since > 10000) { ws.since = now; ws.count = 0; }
    if (++ws.count > MAX_PER_10S) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (m.t.startsWith('p-')) { profileMsg(ws, m).catch(e => { console.error(e.message); send(ws, { t: 'p-err', why: 'server' }); }); return; }
    if (m.t === 'res') { resultMsg(ws, m); return; }
    if (m.t === 'botres') { botResult(ws, m); return; }
    if (m.t === 'ev') { if (allow('ev:' + ws.ip, 60, 60e3)) STATS.event(m); return; }
    if (m.t === 'reg') {
      let id = typeof m.id === 'string' && m.id ? m.id.toLowerCase() : rid();
      const key = typeof m.key === 'string' ? m.key.slice(0, 40) : '';
      if (!ID_RE.test(id)) { send(ws, { t: 'err', type: 'invalid-id' }); return; }
      const old = byId.get(id);
      if (old && old !== ws) {
        if (key && old.key === key) { dropSocket(old); try { old.terminate(); } catch (e) {} }
        else { send(ws, { t: 'err', type: 'unavailable-id' }); return; }
      }
      if (ws.id && byId.get(ws.id) === ws) byId.delete(ws.id);
      ws.id = id; ws.key = key; byId.set(id, ws);
      send(ws, { t: 'open', id });
      return;
    }
    if (!ws.id) return;
    const cid = typeof m.cid === 'string' ? m.cid.slice(0, 20) : '';
    if (!cid) return;
    if (m.t === 'conn') {
      const dst = byId.get(String(m.to || '').toLowerCase());
      if (!dst || dst === ws || ws.conns.size > 8) { send(ws, { t: 'err', type: 'peer-unavailable', cid }); return; }
      ws.conns.set(cid, dst); dst.conns.set(cid, ws);
      send(dst, { t: 'conn', cid, from: ws.id });
      send(ws, { t: 'copen', cid });
      tellPeers(ws); tellPeers(dst);
      return;
    }
    const other = ws.conns.get(cid);
    if (!other) return;
    if (m.t === 'data') send(other, { t: 'data', cid, d: m.d });
    else if (m.t === 'close') { ws.conns.delete(cid); other.conns.delete(cid); send(other, { t: 'close', cid }); }
  });
  ws.on('close', () => { const n = (perIp.get(ws.ip) || 1) - 1; if (n > 0) perIp.set(ws.ip, n); else perIp.delete(ws.ip); dropSocket(ws); });
  ws.on('error', () => {});
});

function dropSocket(ws) {
  if (ws.id && byId.get(ws.id) === ws) byId.delete(ws.id);
  for (const [cid, other] of ws.conns) { other.conns.delete(cid); send(other, { t: 'close', cid }); }
  ws.conns.clear();
}
// tell everyone linked to this socket who is signed in on it
function tellPeers(ws) {
  const p = ws.prof && DB.profiles[ws.prof];
  for (const [cid, other] of ws.conns) send(other, { t: 'p-peer', cid, prof: p ? shown(p) : null });
}
function signIn(ws, key, token) {
  ws.prof = key; const p = DB.profiles[key];
  send(ws, { t: 'p-ok', me: Object.assign(shown(p), { admin: ADMINS.has(key) || undefined }), token: token || undefined });
  tellPeers(ws);
}

async function profileMsg(ws, m) {
  const now = Date.now();
  if (m.t === 'p-dash' || m.t === 'p-coach' || m.t === 'p-getcoach' || m.t === 'p-cc' || m.t === 'p-ccsync') { coachMsg(ws, m); return; }
  if (m.t === 'p-top') {
    const list = Object.values(DB.profiles).filter(p => p.games > 0).map(p => shown(p, now))
      .sort((a, b) => (a.prov - b.prov) || (b.rating - a.rating)).slice(0, 20);
    send(ws, { t: 'p-top', list }); return;
  }
  if (m.t === 'p-out') {
    const p = ws.prof && DB.profiles[ws.prof];
    if (p && typeof m.token === 'string') { p.tokens = (p.tokens || []).filter(x => x.h !== sha(m.token)); save(); }
    ws.prof = null; send(ws, { t: 'p-out' }); tellPeers(ws); return;
  }
  if (m.t === 'p-tok') {
    if (typeof m.token !== 'string' || m.token.length > 100) return;
    if (!allow('tok:' + ws.ip, 60, 600e3)) { send(ws, { t: 'p-err', why: 'slow' }); return; }
    const h = sha(m.token);
    for (const [key, p] of Object.entries(DB.profiles)) if ((p.tokens || []).some(x => safeEq(x.h, h))) { signIn(ws, key); return; }
    send(ws, { t: 'p-err', why: 'token' }); return;
  }
  const nick = typeof m.nick === 'string' ? m.nick.trim().replace(/\s+/g, ' ') : '';
  const pin = typeof m.pin === 'string' ? m.pin : '';
  if (m.t === 'p-new') {
    if (!niceNick(nick)) { send(ws, { t: 'p-err', why: 'nick' }); return; }
    if (!PIN_RE.test(pin) || /^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) { send(ws, { t: 'p-err', why: 'pin' }); return; }
    const key = keyOf(nick);
    if (DB.profiles[key]) { send(ws, { t: 'p-err', why: 'taken' }); return; }
    if (Object.keys(DB.profiles).length >= MAX_PROFILES || !allow('new', SIGNUPS_PER_HOUR, 3600e3) || !allow('new:' + ws.ip, SIGNUPS_PER_IP_HOUR, 3600e3)) { send(ws, { t: 'p-err', why: 'slow' }); return; }
    const salt = crypto.randomBytes(16).toString('base64url');
    const p = { nick, salt, pin: await scrypt(pin, salt), r: G.START.r, rd: G.START.rd, vol: G.START.vol, games: 0, w: 0, l: 0, d: 0, made: now, last: 0, fails: 0, lockUntil: 0, tokens: [] };
    if (DB.profiles[key]) { send(ws, { t: 'p-err', why: 'taken' }); return; }
    DB.profiles[key] = p; const token = issueToken(p); signIn(ws, key, token); return;
  }
  if (m.t === 'p-in') {
    const key = keyOf(nick), p = DB.profiles[key];
    if (++ws.tries > TRIES_PER_SOCKET || !allow('in:' + ws.ip, 30, 600e3)) { send(ws, { t: 'p-err', why: 'slow' }); return; }
    if (!p || !PIN_RE.test(pin)) { await scrypt('0000', 'x'); send(ws, { t: 'p-err', why: 'wrong' }); return; }
    if (p.lockUntil > now) { send(ws, { t: 'p-err', why: 'locked', mins: Math.ceil((p.lockUntil - now) / 60000) }); return; }
    const h = await scrypt(pin, p.salt);
    if (!safeEq(h, p.pin)) {
      p.fails = (p.fails || 0) + 1;
      if (p.fails >= PIN_TRIES) { p.lockUntil = now + LOCK_MIN * 60000; p.fails = 0; }
      save(); send(ws, { t: 'p-err', why: 'wrong' }); return;
    }
    p.fails = 0; const token = issueToken(p); signIn(ws, key, token); return;
  }
}

// both devices report the end of a game; it is rated when the reports agree
function resultMsg(ws, m) {
  const cid = typeof m.cid === 'string' ? m.cid : '', gid = typeof m.gid === 'string' ? m.gid.slice(0, 40) : '';
  const me = m.me === 'w' || m.me === 'b' ? m.me : null, win = m.winner === 'w' || m.winner === 'b' ? m.winner : null;
  const plies = Number.isInteger(m.plies) ? m.plies : 0;
  const other = ws.conns.get(cid);
  if (!gid || !me || !other) return;
  // a game against someone who isn't signed in can't be rated: say so at once
  if (!ws.prof || !other.prof) { if (ws.prof) send(ws, { t: 'rated', gid, no: 'anon' }); return; }
  const now = Date.now(), first = results.get(gid);
  if (!first) { results.set(gid, { ws, prof: ws.prof, me, win, plies, at: now }); setTimeout(() => results.delete(gid), 600e3).unref(); return; }
  if (first.done || first.ws === ws || first.ws !== other) return;
  first.done = true;
  const a = DB.profiles[first.prof], b = DB.profiles[ws.prof];
  const tell = why => { send(first.ws, { t: 'rated', gid, no: why }); send(ws, { t: 'rated', gid, no: why }); };
  if (!a || !b || first.prof === ws.prof) return tell('same');
  if (first.me === me || first.win !== win) return tell('differ');
  if (Math.max(plies, first.plies) < MIN_PLIES) return tell('short');
  const pair = [first.prof, ws.prof].sort().join('|'), day = new Date(now).toISOString().slice(0, 10);
  const pc = DB.pairs[pair] && DB.pairs[pair].day === day ? DB.pairs[pair] : (DB.pairs[pair] = { day, n: 0 });
  if (pc.n >= RATED_PER_PAIR_DAY) return tell('many');
  pc.n++;
  const sa = win === null ? .5 : win === first.me ? 1 : 0;
  const A = { r: a.r, rd: G.aged(a, now), vol: a.vol }, B = { r: b.r, rd: G.aged(b, now), vol: b.vol };
  const na = G.update(A, B, sa), nb = G.update(B, A, 1 - sa);
  const before = [Math.round(a.r), Math.round(b.r)];
  const ra = a.r, rb = b.r;
  Object.assign(a, na, { last: now, games: a.games + 1 }); Object.assign(b, nb, { last: now, games: b.games + 1 });
  noteRating(a, now, ra); noteRating(b, now, rb);
  if (sa === 1) { a.w++; b.l++; } else if (sa === 0) { a.l++; b.w++; } else { a.d++; b.d++; }
  save();
  send(first.ws, { t: 'rated', gid, before: before[0], me: shown(a, now), opp: shown(b, now) });
  send(ws, { t: 'rated', gid, before: before[1], me: shown(b, now), opp: shown(a, now) });
  tellPeers(first.ws); tellPeers(ws);
  // old per-pair counters
  for (const k of Object.keys(DB.pairs)) if (DB.pairs[k].day !== day) delete DB.pairs[k];
}


// a game against a bot, played on the phone. The server replays the moves to check that they are legal and
// that the result fits the last position; a game with a hint or an undo is not rated.
const botSeen = new Map(); // game id -> time
setInterval(() => { const now = Date.now(); for (const [k, t] of botSeen) if (now - t > 864e5) botSeen.delete(k); }, 3600e3).unref();
function botResult(ws, m) {
  const gid = typeof m.gid === 'string' ? m.gid.slice(0, 40) : '';
  const no = why => send(ws, { t: 'rated', gid, no: why, bot: true });
  if (!gid) return;
  const p = ws.prof && DB.profiles[ws.prof];
  if (!p) return no('anon');
  if (botSeen.has(ws.prof + '|' + gid)) return;
  botSeen.set(ws.prof + '|' + gid, Date.now());
  if (m.helped) return no('help');
  const lv = m.lv, name = m.bot, me = m.color, how = m.how;
  if (!Number.isInteger(lv) || lv < 1 || lv > 15 || BOTS.NAMES.indexOf(name) < 0 || (me !== 'w' && me !== 'b')) return no('bad');
  const moves = Array.isArray(m.moves) ? m.moves : [];
  if (moves.length > 600 || !moves.every(u => typeof u === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u))) return no('bad');
  if (moves.length < MIN_PLIES) return no('short');
  const c = new Chess();
  for (const u of moves) if (!c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' })) return no('bad');
  // who won, from the last position
  let score;
  if (how === 'mate') { if (!c.in_checkmate()) return no('bad'); score = c.turn() === me ? 0 : 1; }
  else if (how === 'draw') { if (!(c.in_draw() || c.in_stalemate() || c.in_threefold_repetition() || c.insufficient_material())) return no('bad'); score = .5; }
  else if (how === 'resign') { if (c.game_over()) return no('bad'); score = 0; }            // only the player resigns
  else if (how === 'time' && (m.winner === 'w' || m.winner === 'b')) { if (c.game_over() || (m.winner === me && moves.length < 40)) return no('bad'); score = m.winner === me ? 1 : 0; }
  else return no('bad');
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10), key = 'bot|' + ws.prof;
  const pc = DB.pairs[key] && DB.pairs[key].day === day ? DB.pairs[key] : (DB.pairs[key] = { day, n: 0 });
  if (pc.n >= BOT_GAMES_PER_DAY) return no('many');
  pc.n++;
  const before = Math.round(p.r), br = BOTS.botRating(lv, name);
  const np = G.update({ r: p.r, rd: G.aged(p, now), vol: p.vol }, { r: br, rd: BOT_RD, vol: .06 }, score);
  const rp = p.r;
  Object.assign(p, np, { last: now, games: p.games + 1 });
  noteRating(p, now, rp);
  if (score === 1) p.w++; else if (score === 0) p.l++; else p.d++;
  save();
  send(ws, { t: 'rated', gid, before, me: shown(p, now), bot: true, botRating: br });
  tellPeers(ws);
}


// ---------- the coach: what each player can work on, from Hyper Chess games and chess.com ----------
const CC_RE = /^[A-Za-z0-9_-]{3,25}$/;
function coachOf(p) { return p.coach || (p.coach = { hc: { g: 0, w: 0, l: 0, d: 0, th: {}, bl: [], day: '', n: 0 } }); }
function coachView(p) {
  const c = coachOf(p), cc = p.cc || null;
  const bl = (c.hc.bl || []).concat(cc && cc.bl ? cc.bl : []).sort((a, b) => b.drop - a.drop).slice(0, 10);
  return { t: 'p-coach', hc: { g: c.hc.g, w: c.hc.w, l: c.hc.l, d: c.hc.d, th: c.hc.th }, cc: cc ? { user: cc.user, at: cc.at, status: cc.status, g: cc.g || 0, w: cc.w || 0, l: cc.l || 0, d: cc.d || 0, th: cc.th || {}, tc: cc.tc || {} } : null, bl };
}
const sockets = key => [...wss.clients].filter(w => w.prof === key);
let syncing = null;
async function ccSync(key) {
  const p = DB.profiles[key]; if (!p || !p.cc || syncing) return;
  syncing = key; p.cc.status = 'fetching'; p.cc.asked = Date.now();
  for (const w of sockets(key)) send(w, coachView(p));
  try {
    const user = p.cc.user.toLowerCase();
    const games = await CC.fetchGames(user, path.join(DATA_DIR, 'chesscom', user), 12);
    const sig = games.length + ':' + games.reduce((x, g) => Math.max(x, g.end_time || 0), 0);
    const q0 = DB.profiles[key];
    const a = q0 && q0.cc && q0.cc.sig === sig && q0.cc.q0.cc.g ? null : await CC.analyzeAll(games, user);  // nothing new: keep what we had
    const q = DB.profiles[key];
    if (q && q.cc && q.cc.user.toLowerCase() === user) Object.assign(q.cc, a || {}, { at: Date.now(), status: 'ok', sig });
  } catch (e) {
    const q = DB.profiles[key];
    if (q && q.cc) q.cc.status = e.code === 404 ? 'nouser' : 'error';
    console.error('chess.com sync for one profile failed:', e.message);
  }
  syncing = null; save();
  const q = DB.profiles[key]; if (q) for (const w of sockets(key)) send(w, coachView(q));
}
// refresh linked chess.com games a few times a day
setInterval(() => { const now = Date.now(); for (const [k, p] of Object.entries(DB.profiles)) if (p.cc && p.cc.status !== 'nouser' && now - (p.cc.at || 0) > 24 * 3600e3) { ccSync(k); break; } }, 600e3).unref();

function okFen(f) { if (typeof f !== 'string' || f.length > 100) return false; try { return new Chess().load(f); } catch (e) { return false; } }
const short = (x, n) => typeof x === 'string' ? x.slice(0, n) : null;
function coachMsg(ws, m) {
  const p = ws.prof && DB.profiles[ws.prof];
  if (!p) { send(ws, { t: 'p-err', why: 'anon' }); return; }
  const now = Date.now();
  if (m.t === 'p-dash') {
    if (!ADMINS.has(ws.prof)) { send(ws, { t: 'p-err', why: 'admin' }); return; }
    const profiles = Object.values(DB.profiles).map(q => Object.assign(shown(q, now), { made: q.made, last: q.last, cc: !!(q.cc && q.cc.user), hist: (q.hist || []).slice(-60) }))
      .sort((a, b) => b.games - a.games || b.rating - a.rating);
    send(ws, { t: 'p-dash', stats: STATS.summary(60), profiles });
    return;
  }
  if (m.t === 'p-getcoach') { send(ws, coachView(p)); return; }
  if (m.t === 'p-cc') {
    const user = typeof m.user === 'string' ? m.user.trim() : '';
    if (user === '') { delete p.cc; save(); send(ws, coachView(p)); return; }
    if (!CC_RE.test(user)) { send(ws, { t: 'p-err', why: 'ccuser' }); return; }
    p.cc = { user, at: 0, status: 'fetching' }; save(); send(ws, coachView(p)); ccSync(ws.prof); return;
  }
  if (m.t === 'p-ccsync') {
    if (p.cc && now - (p.cc.asked || 0) > 10 * 60e3) ccSync(ws.prof); else send(ws, coachView(p));
    return;
  }
  if (m.t === 'p-coach') {   // one finished Hyper Chess game: its themes and worst moves
    const c = coachOf(p), day = new Date(now).toISOString().slice(0, 10);
    if (c.hc.day !== day) { c.hc.day = day; c.hc.n = 0; }
    if (++c.hc.n > 60) return;
    const gid = short(m.gid, 40);
    if (!gid || (c.hc.gids || []).indexOf(gid) >= 0) return;
    c.hc.gids = (c.hc.gids || []).concat(gid).slice(-100);
    const out = m.outcome === 'win' ? 'w' : m.outcome === 'loss' ? 'l' : m.outcome === 'draw' ? 'd' : null;
    if (!out) return;
    c.hc.g++; c.hc[out]++;
    if (m.th && typeof m.th === 'object') for (const k of Object.keys(m.th).slice(0, 20)) if (THEMES[k]) c.hc.th[k] = (c.hc.th[k] || 0) + 1;
    if (Array.isArray(m.bl)) for (const b of m.bl.slice(0, 3)) {
      if (!b || !okFen(b.fen) || !Number.isInteger(b.drop) || b.drop < 100 || b.drop > 100000) continue;
      c.hc.bl.push({ src: 'hc', fen: b.fen, played: short(b.played, 10), best: short(b.best, 10), drop: Math.min(b.drop, 5000), when: now, vs: short(b.vs, 30), tc: short(m.kind, 10) });
    }
    c.hc.bl.sort((a, b) => b.drop - a.drop || b.when - a.when); c.hc.bl = c.hc.bl.slice(0, 10);
    save(); send(ws, coachView(p));
  }
}

// drop phones that went away without saying so
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { try { ws.terminate(); } catch (e) {} continue; }
    ws.alive = false; try { ws.ping(); } catch (e) {}
  }
}, 30000).unref();

server.listen(PORT, HOST, () => console.log('Hyper Chess server on ' + HOST + ':' + PORT + ', profiles in ' + DATA_DIR));
