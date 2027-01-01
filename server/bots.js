// Bot ratings, the same numbers the game shows (measured Jan 1, 2027). Keep in step with BOT_RATINGS in alpha/index.html.
'use strict';
const BOT_RATINGS = {levels:[-140,-70,-50,410,530,840,980,1090,1380,1720,1800,2050,2300,2500,2700],style:{"Professor Bolt":[57,57,57,57,57,57,57,57,57,57],"Granite":[0,0,0,0,0,0,0,0,0,0],"Trixie":[-36,-36,-36,-36,-36,-36,-36,-36,-36,-36],"Tate":[67,67,67,67,67,67,67,67,67,67],"Dylan":[41,41,41,0,-42,-83,-83,-83,-83,-241,-173,-262,-351,-440,-529],"Brooks":[-50,-50,-50,-50,-50,-50,-50,-50,-50,-50],"Tycho":[-53,-53,-53,-53,-53,-53,-53,-53,-53,-53]}};
const NAMES = ['Zappy', 'Professor Bolt', 'Granite', 'Trixie', 'Tate', 'Dylan', 'Brooks', 'Tycho'];
function botRating(level, name) {
  const base = BOT_RATINGS.levels[level - 1], st = BOT_RATINGS.style[name];
  let add = 0;
  if (st) { const k = level <= 10 || name === 'Dylan' ? Math.min(level, st.length) - 1 : -1; add = k >= 0 ? st[k] : 0; }
  return Math.max(100, Math.round((base + add) / 10) * 10);
}
module.exports = { botRating, NAMES };
