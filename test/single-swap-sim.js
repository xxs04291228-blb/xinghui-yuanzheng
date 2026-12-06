'use strict';
// 全英雄单换胜率基线：英雄 X 替换同职业同品质参考英雄，vs 参考队，5星4阶技能5同养成
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

const GROWTH = { star: 5, tier: 4, skillLv: 5, equip: [] };
const growthAll = {}; GD.HEROES.forEach(h => { growthAll[h.id] = GROWTH; });

// 参考英雄（每职业每品质一个）
const REF = {
  common: { tank: 'ron', archer: 'karl', priest: 'lia' },
  rare:   { warrior: 'barok', mage: 'vera', priest: 'sera' }, // 2026-12-04 尧均(nightowl)升传说，稀有无刺客
  epic:   { tank: 'grum', warrior: 'riftcleaver', mage: 'thorn', archer: 'lanyu', priest: 'ailu', assassin: 'yueli' },
  legend: { tank: 'aegis', warrior: 'kaiser', mage: 'pyre', archer: 'elena', priest: 'soulguide', assassin: 'twinblade' }
};
// 固定填充队（史诗参考队）：坦/战/法/射/牧 → 9 宫格位置：前排0,1 中排3 后排6,7
function baseTeam() {
  return ['grum', 'riftcleaver', null, 'thorn', null, null, 'lanyu', 'ailu', null];
}
const SLOT = { tank: 0, warrior: 1, assassin: 1, mage: 3, archer: 6, priest: 7 };

function winRate(teamA, teamB, n) {
  let w = 0;
  for (let s = 1; s <= n; s++) {
    const r = B.simulate(teamA, teamB, { seed: s * 104729 + 13, growthA: growthAll, growthB: growthAll });
    if (r.winner === 'A') w++;
  }
  return Math.round(w / n * 100);
}

const N = parseInt(process.argv[2] || '100', 10);
const rows = [];
GD.HEROES.forEach(h => {
  const refId = REF[h.quality] && REF[h.quality][h.cls];
  if (!refId) { rows.push({ id: h.id, name: h.name, cls: h.cls, q: h.quality, ref: '-', wr: null }); return; }
  const slot = SLOT[h.cls];
  const teamX = baseTeam(); teamX[slot] = h.id;
  const teamRef = baseTeam(); teamRef[slot] = refId;
  const wr = winRate(teamX, teamRef, N);
  rows.push({ id: h.id, name: h.name, cls: h.cls, q: h.quality, ref: refId, wr });
});
rows.sort((a, b) => (b.wr ?? -1) - (a.wr ?? -1));
rows.forEach(r => console.log(`${r.id.padEnd(14)} ${r.name.padEnd(10)} ${r.q.padEnd(7)} ${r.cls.padEnd(9)} vs ${String(r.ref).padEnd(14)} ${r.wr === null ? 'N/A' : r.wr + '%'}`));
const out = rows.filter(r => r.wr !== null && (r.wr > 65 || r.wr < 35));
console.log('--- 超出 35-65% ---');
out.forEach(r => console.log(`${r.id} ${r.wr}%`));
