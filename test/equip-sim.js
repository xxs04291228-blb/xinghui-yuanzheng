'use strict';
// 装备平衡模拟：套装+洗练满配 vs 中配 vs 无装备（PK 胜率）+ 关卡复核 + 洗练石节奏
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

const TEAM = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;

function lcg(seed) {
  let s = seed >>> 0;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
// 中配：稀有/史诗混搭 +2 强化，随机副属性，随机套装（约 2-3 件同套）
function midGear(rng) {
  return SLOTS.map((slot) => {
    const q = rng() < 0.5 ? 'rare' : 'epic';
    return { slot, quality: q, lv: 2, set: GD.rollSet(q, rng), subs: GD.rollSubs(q, rng) };
  });
}
// 满配：传说 +5，力量 6 件套，副属性取中高值
function fullGear() {
  return SLOTS.map((slot) => ({
    slot, quality: 'legend', lv: 5, set: 'might',
    subs: [{ k: 'atkPct', v: 6 }, { k: 'hpPct', v: 5 }, { k: 'crit', v: 8 }]
  }));
}
function growthFor(gearFn) {
  const out = {};
  TEAM.forEach((id) => { if (id) out[id] = { star: 3, tier: 2, skillLv: 3, equip: gearFn() }; });
  return out;
}
function levelsFor(lv) {
  const out = {};
  TEAM.forEach((id) => { if (id) out[id] = lv; });
  return out;
}
// 双向各打一半种子，消除先手偏差
function pkWinRate(gA, gB, lv, n) {
  let wins = 0;
  for (let seed = 1; seed <= n; seed++) {
    const flip = seed % 2 === 0;
    const r = B.simulate(TEAM, TEAM, {
      seed,
      levelsA: levelsFor(lv), levelsB: levelsFor(lv), accountLvA: lv, accountLvB: lv,
      growthA: flip ? gB : gA, growthB: flip ? gA : gB
    });
    const winnerIsA = (r.winner === 'A') !== flip;
    if (r.winner !== 'draw' && winnerIsA) wins++;
  }
  return Math.round(wins / n * 100);
}

const rng = lcg(20261202);
const gNone = growthFor(() => []);
const gMid = growthFor(() => midGear(rng));
const gFull = growthFor(fullGear);

function teamPower(g, lv) {
  let s = 0;
  TEAM.forEach((id) => { if (id) s += GD.unitPowerOf(GD.calcStats(GD.HERO_MAP[id], { lv, accountLv: lv, growth: g[id] })); });
  return Math.round(s);
}
const pN = teamPower(gNone, 10);
console.log('== 队伍战力（Lv10 同养成，仅装备不同）==');
console.log('无装备 ' + pN + ' | 中配 ' + teamPower(gMid, 10) + ' (+' + Math.round(teamPower(gMid, 10) / pN * 100 - 100) + '%) | 满配 ' + teamPower(gFull, 10) + ' (+' + Math.round(teamPower(gFull, 10) / pN * 100 - 100) + '%)');
console.log('（镜像对局会把小优势放大到必胜，战力比才是真实差距；实战 PK 阵容/等级不同，不会出现镜像 100%）');

console.log('== PK 胜率（同队同等级 Lv10/3星/蓝阶/技能3，仅装备不同，200 场双向）==');
console.log('满配 vs 无装备:', pkWinRate(gFull, gNone, 10, 200) + '%');
console.log('满配 vs 中配:  ', pkWinRate(gFull, gMid, 10, 200) + '%');
console.log('中配 vs 无装备:', pkWinRate(gMid, gNone, 10, 200) + '%');

console.log('\n== 关卡复核（中配队 Lv10 打 S9/S10；满配队 Lv15 打 S10）==');
function stageWin(g, lv, stageIdx, n) {
  const s = GD.STAGES[stageIdx];
  let wins = 0;
  for (let seed = 1; seed <= n; seed++) {
    const r = B.simulate(TEAM, s.team, {
      seed, multB: s.mult, levelsA: levelsFor(lv), accountLvA: lv, growthA: g
    });
    if (r.winner === 'A') wins++;
  }
  return Math.round(wins / n * 100) + '%';
}
console.log('中配 Lv10 S9:', stageWin(gMid, 10, 8, 200), ' S10:', stageWin(gMid, 10, 9, 200));
console.log('满配 Lv15 S10:', stageWin(gFull, 15, 9, 200));

console.log('\n== 洗练石节奏（估算）==');
// 每日：手动战斗约 8 场（stage 掉率均值 ~0.38）+ 扫荡 3 次 + 分解普通/稀有约 3 件
const dailyRefine = 8 * 0.38 + 3 * 0.4 + 3 * 0.6;
console.log('洗练石日产出约 ' + dailyRefine.toFixed(1) + ' 颗');
console.log('洗练一次消耗：稀有 2 颗 / 史诗 3 颗 / 传说 5 颗（+锁定 2 颗）');
console.log('→ 每日可洗约 ' + Math.floor(dailyRefine / 3) + ' 次史诗装备，节奏合理（攒 2-3 天可定向洗传说）');
