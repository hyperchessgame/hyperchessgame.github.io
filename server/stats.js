// Usage stats kept on the Pi: no IP addresses, no names. Each device has a random ID the game makes;
// "where" is the device's time zone (like America/New_York), which is only a rough region.
'use strict';
const fs = require('fs');
const path = require('path');
const KINDS = ['online', 'cpu', 'pass', 'watch', 'learn'];
const MAX_DEVICES = 20000, KEEP_DAYS = 400;

function Stats(dir) {
  const file = path.join(dir, 'stats.json');
  let S = { days: {}, devs: {} }, timer = null;
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && d.days) S = { days: d.days, devs: d.devs || {} }; } catch (e) {}
  const save = now => {
    const go = () => { timer = null; try { fs.writeFileSync(file + '.tmp', JSON.stringify(S), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); } catch (e) { console.error('could not save stats:', e.message); } };
    if (now) { clearTimeout(timer); go(); } else if (!timer) timer = setTimeout(go, 5000);
  };
  const today = () => new Date().toISOString().slice(0, 10);
  function day(d) {
    return S.days[d] || (S.days[d] = { v: 0, dv: {}, st: {}, fi: {}, rated: 0, tz: {}, bots: 0 });
  }
  function event(m) {
    const dev = typeof m.dev === 'string' && /^[a-z0-9]{6,40}$/.test(m.dev) ? m.dev : null;
    if (!dev) return;
    const e = m.e, d = today(), D = day(d), now = Date.now();
    const tz = typeof m.tz === 'string' && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(m.tz) ? m.tz.slice(0, 40) : null;
    let v = S.devs[dev];
    if (!v) {
      if (Object.keys(S.devs).length >= MAX_DEVICES) return;
      v = S.devs[dev] = { f: now, l: now, n: 0, days: 0, tz: tz || 'Unknown', bot: !!m.bot, ld: '' };
    }
    v.l = now; if (m.bot) v.bot = true; if (tz) v.tz = tz;
    if (v.ld !== d) { v.ld = d; v.days++; }
    if (e === 'visit') { v.n++; D.v++; if (!D.dv[dev]) { D.dv[dev] = 1; D.tz[v.tz] = (D.tz[v.tz] || 0) + 1; if (v.bot) D.bots++; } }
    else if (e === 'start' || e === 'finish') {
      const k = KINDS.indexOf(m.kind) >= 0 ? m.kind : 'cpu', box = e === 'start' ? D.st : D.fi;
      box[k] = (box[k] || 0) + 1;
      if (e === 'finish' && m.rated) D.rated++;
    } else return;
    save();
  }
  function prune() {
    const keys = Object.keys(S.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete S.days[k];
    const cut = Date.now() - KEEP_DAYS * 864e5;
    for (const [k, v] of Object.entries(S.devs)) if (v.l < cut) delete S.devs[k];
  }
  setInterval(prune, 6 * 3600e3).unref();
  // what the dashboard shows: no device IDs leave the server
  function summary(nDays) {
    const out = [], now = new Date();
    for (let i = nDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 864e5).toISOString().slice(0, 10), D = S.days[d];
      out.push(D ? { d, visitors: Object.keys(D.dv).length, visits: D.v, st: D.st, fi: D.fi, rated: D.rated, bots: D.bots } : { d, visitors: 0, visits: 0, st: {}, fi: {}, rated: 0, bots: 0 });
    }
    const tz = {}, cut = Date.now() - 30 * 864e5;
    let all = 0, once = 0, back = 0, bots = 0, last30 = 0;
    for (const v of Object.values(S.devs)) {
      all++; if (v.bot) { bots++; continue; }
      if (v.days <= 1) once++; else back++;
      if (v.l >= cut) { last30++; tz[v.tz] = (tz[v.tz] || 0) + 1; }
    }
    const places = Object.entries(tz).sort((a, b) => b[1] - a[1]).slice(0, 12);
    return { days: out, devices: { all, once, back, bots, last30 }, places };
  }
  return { event, summary, save };
}
module.exports = { Stats };
