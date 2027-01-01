// Glicko-2 rating system (Mark Glickman, glicko.net/glicko/glicko2.pdf), one game per rating period.
'use strict';
const SCALE = 173.7178, TAU = 0.5, EPS = 1e-6;
const START = { r: 1500, rd: 350, vol: 0.06 };
const MAX_RD = 350, MIN_RD = 45;
const DAY = 864e5, PERIOD_DAYS = 7; // rating deviation grows again for each week without a game

// rating deviation grows while a player is away
function aged(p, now) {
  const periods = p.last ? Math.max(0, (now - p.last) / (PERIOD_DAYS * DAY)) : 0;
  const phi = p.rd / SCALE;
  const phi2 = Math.sqrt(phi * phi + p.vol * p.vol * periods);
  return Math.min(MAX_RD, phi2 * SCALE);
}

// one game: player p (r, rd, vol) against opponent o, score 1 win, .5 draw, 0 loss
function update(p, o, score) {
  const mu = (p.r - 1500) / SCALE, phi = p.rd / SCALE, sigma = p.vol;
  const muj = (o.r - 1500) / SCALE, phij = o.rd / SCALE;
  const g = 1 / Math.sqrt(1 + 3 * phij * phij / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muj)));
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (score - E);
  // new volatility (Illinois algorithm, step 5 of the paper)
  const a = Math.log(sigma * sigma);
  const f = x => {
    const ex = Math.exp(x), d = phi * phi + v + ex;
    return ex * (delta * delta - phi * phi - v - ex) / (2 * d * d) - (x - a) / (TAU * TAU);
  };
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * TAU) < 0 && k < 100) k++; B = a - k * TAU; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > EPS; i++) {
    const C = A + (A - B) * fA / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA = fA / 2;
    B = C; fB = fC;
  }
  const sigma2 = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + sigma2 * sigma2);
  const phi2 = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const mu2 = mu + phi2 * phi2 * g * (score - E);
  return {
    r: Math.max(100, Math.min(3500, mu2 * SCALE + 1500)),
    rd: Math.max(MIN_RD, Math.min(MAX_RD, phi2 * SCALE)),
    vol: Math.min(0.2, sigma2),
  };
}
module.exports = { update, aged, START };
