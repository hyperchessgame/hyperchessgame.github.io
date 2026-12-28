// Hyper Chess game server (version 2). A small relay so two phones can play online
// through this server instead of linking to each other directly.
// Run: node hyperchess-server.js   (listens on port 8787, or set PORT)
// GET /health answers "ok" so the game can tell the server is running.
'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_SOCKETS = 400;          // more than enough for a family and friends
const MAX_MSG = 16 * 1024;        // a game state is about 1 KB
const MAX_PER_10S = 120;          // messages a phone may send in 10 seconds
const ID_RE = /^[a-z0-9-]{1,64}$/;

const byId = new Map();           // registered id -> socket
let sockets = 0;

const server = http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  if (req.url === '/health') { res.writeHead(200, { ...cors, 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  res.writeHead(404, cors); res.end();
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });
const send = (ws, o) => { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (e) {} };
const rid = () => 'p' + Math.random().toString(36).slice(2, 12);

wss.on('connection', ws => {
  if (sockets >= MAX_SOCKETS) { ws.close(1013, 'busy'); return; }
  sockets++;
  ws.alive = true; ws.id = null; ws.key = null; ws.conns = new Map(); // cid -> other socket
  ws.count = 0; ws.since = Date.now();
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    const now = Date.now();
    if (now - ws.since > 10000) { ws.since = now; ws.count = 0; }
    if (++ws.count > MAX_PER_10S) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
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
      if (!dst || dst === ws) { send(ws, { t: 'err', type: 'peer-unavailable', cid }); return; }
      ws.conns.set(cid, dst); dst.conns.set(cid, ws);
      send(dst, { t: 'conn', cid, from: ws.id });
      send(ws, { t: 'copen', cid });
      return;
    }
    const other = ws.conns.get(cid);
    if (!other) return;
    if (m.t === 'data') send(other, { t: 'data', cid, d: m.d });
    else if (m.t === 'close') { ws.conns.delete(cid); other.conns.delete(cid); send(other, { t: 'close', cid }); }
  });
  ws.on('close', () => { sockets--; dropSocket(ws); });
  ws.on('error', () => {});
});

function dropSocket(ws) {
  if (ws.id && byId.get(ws.id) === ws) byId.delete(ws.id);
  for (const [cid, other] of ws.conns) { other.conns.delete(cid); send(other, { t: 'close', cid }); }
  ws.conns.clear();
}

// drop phones that went away without saying so
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { try { ws.terminate(); } catch (e) {} continue; }
    ws.alive = false; try { ws.ping(); } catch (e) {}
  }
}, 30000);

server.listen(PORT, HOST, () => console.log('Hyper Chess server on port ' + PORT));
