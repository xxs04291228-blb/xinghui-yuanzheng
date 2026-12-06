'use strict';
// 新旧英雄同养成强度对比 + 召唤经济模拟（30 天收集进度）
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

const ALL = GD.HEROES.map(h => h.id);
function growthAll(star, tier, skillLv) { const g = {}; ALL.forEach(id => { g[id] = { star, tier, skillLv, equip: [] }; }); return g; }
const g5 = growthAll(5, 4, 5);
const g1 = growthAll(1, 0, 1);

function winRate(teamA, teamB, n, growth) {
  let w = 0;
  for (let s = 1; s <= n; s++) {
    const r = B.simulate(teamA, teamB, { seed: s * 7919, growthA: growth, growthB: growth });
    if (r.winner === 'A') w++;
  }
  return Math.round(w / n * 100);
}

// 1. 新传说 vs 旧传说：同阵容只换 1 名传说位，5 星同养成
const base = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
function swap(team, from, to) { return team.map(id => id === from ? to : id); }
console.log('--- 新传说替换旧传说（同阵容 5 星，胜率应 ≤55%）---');
[['verdict', 'kaiser'], ['twinblade', 'kaiser'], ['thornking', 'kaiser'], ['pyre', 'elena'], ['stormstring', 'elena'], ['frostveil', 'elena']].forEach(([nw, old]) => {
  const wr = winRate(swap(base, old, nw), base, 60, g5);
  console.log(nw + ' 换 ' + old + '：' + wr + '%');
});

// 2. 新史诗队 vs 旧史诗/稀有队（同养成）
console.log('--- 新史诗队 vs 旧阵容（5 星）---');
const newEpicTeam = ['bastion', 'riftcleaver', null, 'shadowmaw', null, null, 'lanyu', 'karan', 'ailu'];
const oldTeam = ['grum', 'barok', null, 'yueli', null, null, 'karl', 'thorn', 'sera'];
console.log('新史诗队 vs 旧队：' + winRate(newEpicTeam, oldTeam, 60, g5) + '%（反向 ' + winRate(oldTeam, newEpicTeam, 60, g5) + '%）');

// 3. 新传说队 vs 旧传说队
console.log('--- 新传说队 vs 旧传说队（5 星）---');
const newLegendTeam = ['aegis', 'thornking', null, 'twinblade', null, null, 'stormstring', 'pyre', 'overflow'];
console.log('新传说队 vs 旧队：' + winRate(newLegendTeam, base, 60, g5) + '%（反向 ' + winRate(base, newLegendTeam, 60, g5) + '%）');

// 4. 召唤经济模拟：免费玩家 30 天（金币 8 抽/天 + 钻石 1.5 抽/天），含保底
console.log('--- 召唤经济模拟（30 天，200 次蒙特卡洛）---');
function rollQ(rates) {
  let roll = Math.random() * 100, acc = 0;
  for (const q of ['common', 'rare', 'epic', 'legend']) { acc += rates[q]; if (roll < acc) return q; }
  return 'legend';
}
const byQ = {};
GD.HEROES.forEach(h => { (byQ[h.quality] = byQ[h.quality] || []).push(h.id); });
function simPlayer() {
  const owned = new Set(['ron', 'karl', 'lia']); // 假设已有普通
  let gemPity = 0, goldPity = 0, gemLegendPity = 0;
  const goldCfg = GD.ECONOMY.SUMMON.gold, gemCfg = GD.ECONOMY.SUMMON.gem;
  function pull(pool) {
    const cfg = pool === 'gold' ? goldCfg : gemCfg;
    let q = rollQ(cfg.rates);
    if (pool === 'gem') {
      if (gemPity >= GD.ECONOMY.GEM_PITY && GD.QUALITY_ORDER[q] < GD.QUALITY_ORDER.epic) q = 'epic';
      if (gemLegendPity >= cfg.pityLegend) q = 'legend';
      gemPity = GD.QUALITY_ORDER[q] >= GD.QUALITY_ORDER.epic ? 0 : gemPity + 1;
      gemLegendPity = q === 'legend' ? 0 : gemLegendPity + 1;
    } else {
      if (goldPity >= cfg.pityEpic && GD.QUALITY_ORDER[q] < GD.QUALITY_ORDER.epic) q = 'epic';
      goldPity = GD.QUALITY_ORDER[q] >= GD.QUALITY_ORDER.epic ? 0 : goldPity + 1;
    }
    const poolIds = byQ[q];
    owned.add(poolIds[Math.floor(Math.random() * poolIds.length)]);
  }
  for (let d = 0; d < 30; d++) {
    for (let i = 0; i < 8; i++) pull('gold');
    pull('gem');
    if (d % 2 === 0) pull('gem');
  }
  const legends = [...owned].filter(id => GD.HERO_MAP[id].quality === 'legend').length;
  const epics = [...owned].filter(id => GD.HERO_MAP[id].quality === 'epic').length;
  return { total: owned.size, legends, epics };
}
let sum = { total: 0, legends: 0, epics: 0 };
const N = 200;
for (let i = 0; i < N; i++) { const r = simPlayer(); sum.total += r.total; sum.legends += r.legends; sum.epics += r.epics; }
console.log('30 天平均收集：共 ' + (sum.total / N).toFixed(1) + '/42 位，传说 ' + (sum.legends / N).toFixed(1) + '/12，史诗 ' + (sum.epics / N).toFixed(1) + '/23');
