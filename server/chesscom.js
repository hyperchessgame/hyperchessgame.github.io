// chess.com games for the coach: the server fetches a player's public finished games by username
// (chess.com's public API, no password) and looks for patterns without an engine.
'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');
const { Chess } = require('chess.js');

const UA = 'HyperChess/2.0 (family chess server)';  // a plain name: chess.com turns browser-like names away
function get(url) {
  return new Promise((res, rej) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'api.chess.com') return rej(new Error('bad url'));
    const req = https.get(u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout: 20000 }, r => {
      if (r.statusCode === 404) { r.resume(); return rej(Object.assign(new Error('not found'), { code: 404 })); }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('chess.com answered ' + r.statusCode)); }
      let body = '', n = 0;
      r.setEncoding('utf8');
      r.on('data', d => { n += d.length; if (n > 20e6) { req.destroy(); rej(new Error('too big')); } else body += d; });
      r.on('end', () => { try { res(JSON.parse(body)); } catch (e) { rej(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// fetch up to `months` recent monthly archives; finished months are cached on disk
async function fetchGames(user, dir, months) {
  const arch = await get('https://api.chess.com/pub/player/' + encodeURIComponent(user) + '/games/archives');
  const urls = (arch.archives || []).filter(u => /^https:\/\/api\.chess\.com\/pub\/player\/[^/]+\/games\/\d{4}\/\d{2}$/.test(u)).slice(-months);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const now = new Date(), cur = now.getUTCFullYear() + '-' + String(now.getUTCMonth() + 1).padStart(2, '0');
  const games = [];
  for (const u of urls) {
    const ym = u.slice(-7).replace('/', '-'), f = path.join(dir, ym + '.json');
    let data = null;
    if (ym !== cur && fs.existsSync(f)) { try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {} }
    if (!data) { data = await get(u); try { fs.writeFileSync(f, JSON.stringify(data), { mode: 0o600 }); } catch (e) {} await sleep(400); }
    for (const g of data.games || []) games.push(g);
  }
  return games;
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
function knightHits(c, sq, victim) {  // the victim's pieces a knight on sq attacks
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1, out = [];
  for (const [df, dr] of KN) { const F = f + df, R = r + dr; if (F < 0 || F > 7 || R < 0 || R > 7) continue; const s = String.fromCharCode(97 + F) + (R + 1), p = c.get(s); if (p && p.color === victim) out.push(p.type); }
  return out;
}
const LOSS = { checkmated: 'mate', timeout: 'time', resigned: 'resign', abandoned: 'resign', lose: 'resign', bughousepartnerlose: 'resign', kingofthehill: 'resign', threecheck: 'resign' };
const DRAW = { agreed: 1, repetition: 1, stalemate: 1, insufficient: 1, '50move': 1, timevsinsufficient: 1 };

// the moves of a PGN, without headers, comments, side lines or move numbers
function sanList(pgn) {
  let t = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (let i = 0; i < 5 && /\([^()]*\)/.test(t); i++) t = t.replace(/\([^()]*\)/g, ' ');
  return t.replace(/\$\d+/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').split(/\s+/).filter(x => x && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x));
}
// one game: themes it shows and its worst blunder, for the player `user`
function analyzeGame(g, user) {
  if (!g || g.rules !== 'chess' || typeof g.pgn !== 'string' || !g.white || !g.black) return null;
  const me = String(g.white.username).toLowerCase() === user ? 'w' : String(g.black.username).toLowerCase() === user ? 'b' : null;
  if (!me) return null;
  const mine = me === 'w' ? g.white : g.black, res = String(mine.result || '');
  const outcome = res === 'win' ? 'win' : DRAW[res] ? 'draw' : 'loss';
  const r = new Chess(), th = {}, add = k => { th[k] = 1; };
  if (g.initial_setup && g.initial_setup !== r.fen()) return null;   // only games from the normal start
  const hist = [], mat = [0], fens = [];
  let m0 = 0;
  for (const san of sanList(g.pgn).slice(0, 400)) {
    const f = r.fen(), m = r.move(san, { sloppy: true });
    if (!m) break;
    if (m.captured) m0 += (m.color === me ? 1 : -1) * VAL[m.captured];
    if (m.promotion) m0 += (m.color === me ? 1 : -1) * (VAL[m.promotion] - 1);
    if (m.color !== me && m.piece === 'n') {
      const hits = knightHits(r, m.to, me);
      if (hits.filter(x => x === 'k' || x === 'q' || x === 'r').length >= 2) m._fork = true;
    }
    fens.push(m.color === me ? f : null); hist.push(m); mat.push(m0);
  }
  if (hist.length < 2) return null;
  let maxAhead = -99, myQueenMoves = 0, myMoves = 0, castled = false, worst = null;
  for (let i = 0; i < hist.length; i++) {
    const m = hist[i];
    if (i >= 20) maxAhead = Math.max(maxAhead, Math.min(mat[i + 1], mat[i], mat[i - 1], mat[i - 2]));
    if (m.color !== me) continue;
    myMoves++;
    if (m.piece === 'q' && myMoves <= 8) myQueenMoves++;
    if (m.flags.indexOf('k') >= 0 || m.flags.indexOf('q') >= 0) castled = true;
    if (myMoves === 12 && !castled && hist.length > 30) add('nocastle');
    // material lost over my move, their reply and my next move
    const a = mat[i], b = mat[Math.min(hist.length, i + 3)], drop = a - b;
    if (drop >= 3 && b > -30) { add('hung'); if (!worst || drop > worst.drop) worst = { fen: fens[i], played: m.san, drop, ply: i }; }
    if (hist[i + 1] && hist[i + 1]._fork && mat[Math.min(hist.length, i + 4)] <= a - 3) add('fellfork');
  }
  if (myQueenMoves >= 3) add('earlyq');
  const how = outcome === 'loss' ? (LOSS[res] || 'resign') : outcome === 'draw' ? res : 'win';
  if (outcome === 'loss') {
    if (how === 'time') add('time');
    if (how === 'mate') {
      const last = hist[hist.length - 1], kb = me === 'w' ? '1' : '8';
      if (hist.length <= 14 && last.piece === 'q' && (last.to === 'f7' || last.to === 'f2')) add('scholar');
      else if ((last.piece === 'r' || last.piece === 'q') && last.to[1] === kb) add('backrank');
      else if (last.to === 'h7' || last.to === 'h2') add('matedh7');
    }
    if (maxAhead >= 3) add('aheadlost');
    if (me === 'b' && hist[0].san === 'e4') add('vse4');
    if (me === 'b' && hist[0].san === 'd4') add('vsd4');
    if (hist.length <= 50) add(me === 'w' ? 'openw' : 'openb');
  }
  if (res === 'stalemate' && maxAhead >= 3) add('stalemate');
  return { me, outcome, how, th, worst, end: g.end_time || 0, tc: g.time_class || '', opp: String(me === 'w' ? g.black.username : g.white.username) };
}

// all of a player's games, in small steps so the server keeps answering
async function analyzeAll(games, user) {
  const out = { g: 0, w: 0, l: 0, d: 0, th: {}, bl: [], tc: {}, timeLoss: 0 };
  const sorted = games.slice().sort((a, b) => (b.end_time || 0) - (a.end_time || 0)).slice(0, 400);
  for (let i = 0; i < sorted.length; i++) {
    let a = null;
    try { a = analyzeGame(sorted[i], user); } catch (e) {}
    if (a) {
      out.g++; out[a.outcome === 'win' ? 'w' : a.outcome === 'loss' ? 'l' : 'd']++;
      out.tc[a.tc] = (out.tc[a.tc] || 0) + 1;
      for (const k of Object.keys(a.th)) out.th[k] = (out.th[k] || 0) + 1;
      if (a.worst && a.worst.fen) out.bl.push({ src: 'cc', fen: a.worst.fen, played: a.worst.played, best: null, drop: a.worst.drop * 100, when: a.end * 1000, vs: String(a.opp || '').slice(0, 30), tc: a.tc });
    }
    await new Promise(r => setImmediate(r));  // let the server answer between games
  }
  out.bl.sort((a, b) => b.drop - a.drop || b.when - a.when);
  out.bl = out.bl.slice(0, 10);
  return out;
}
module.exports = { fetchGames, analyzeAll, analyzeGame };
