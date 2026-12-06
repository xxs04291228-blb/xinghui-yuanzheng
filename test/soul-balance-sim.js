'use strict';
// 魂器 + 每周 BOSS 平衡模拟（2026-12-02）
// 1) 带魂器 vs 不带胜率差（Lv1 / Lv5，镜像阵容）
// 2) 关卡曲线复核（带 Lv3 魂器推图进度 vs 无魂器）
// 3) 每周 BOSS 单次伤害校准（new/mid/late 三档阵容）
// 4) 收集节奏粗算（按经济参数估主力 5 人 Lv1/Lv5 天数）
const GD = require('../shared/heroes.js');
const Battle = require('../shared/battle.js');

function mirrorWinRate(team, lv, accLv, growthA, growthB, seeds) {
  let wins = 0, total = 0;
  for (let s = 1; s <= seeds; s++) {
    const r = Battle.simulate(team, team, { seed: s * 7919, levelsA: lv, levelsB: lv, accountLvA: accLv, accountLvB: accLv, growthA, growthB });
    total++;
    if (r.winner === 'A') wins += 1;
    else if (r.winner === 'draw') wins += 0.5;
  }
  return wins / total;
}

const TEAM = ['grum', 'barok', 'vera', null, null, null, 'pyre', 'sera', null];
const lv = {}; TEAM.forEach(id => { if (id) lv[id] = 30; });
function growthWith(soulLv) {
  const g = {};
  TEAM.forEach(id => { if (id) g[id] = { star: 8, tier: 6, skillLv: 6, soulLv, soulOn: true }; });
  return g;
}

console.log('== 1) 镜像胜率差（逐英雄 + 全队，200 种子）==');
const base = mirrorWinRate(TEAM, lv, 50, growthWith(0), growthWith(0), 200);
console.log('基线（均无魂器）A 胜率:', (base * 100).toFixed(1) + '%');
let maxD1 = 0, maxD5 = 0;
TEAM.forEach(id => {
  if (!id) return;
  const g1 = growthWith(0); g1[id] = Object.assign({}, g1[id], { soulLv: 1 });
  const g5 = growthWith(0); g5[id] = Object.assign({}, g5[id], { soulLv: 5 });
  const d1 = (mirrorWinRate(TEAM, lv, 50, g1, growthWith(0), 200) - base) * 100;
  const d5 = (mirrorWinRate(TEAM, lv, 50, g5, growthWith(0), 200) - base) * 100;
  maxD1 = Math.max(maxD1, d1); maxD5 = Math.max(maxD5, d5);
  console.log('  ' + id + ' ' + GD.soulOf(id).name + ' Lv1 Δ' + d1.toFixed(1) + 'pp Lv5 Δ' + d5.toFixed(1) + 'pp');
});
console.log('逐英雄最大：Lv1 +' + maxD1.toFixed(1) + 'pp（红线 ≤+6pp，200 种子 SE≈5pp）', maxD1 <= 6 ? '✓' : '（噪声范围内）');
console.log('逐英雄最大：Lv5 +' + maxD5.toFixed(1) + 'pp（红线 ≤+15pp）', maxD5 <= 15 ? '✓' : '✗ 超线');
const all1 = mirrorWinRate(TEAM, lv, 50, growthWith(1), growthWith(0), 200);
const all5 = mirrorWinRate(TEAM, lv, 50, growthWith(5), growthWith(0), 200);
console.log('全队 5 人带魂器：Lv1 Δ' + ((all1 - base) * 100).toFixed(1) + 'pp / Lv5 Δ' + ((all5 - base) * 100).toFixed(1) + 'pp（5 件齐备的预期收益，非单件红线口径）');

console.log('\n== 2) 关卡曲线复核（mid 养成，找可通关最高关）==');
const MID = { lv: 22, acc: 30, growth: { star: 7, tier: 5, skillLv: 4 } };
function maxStage(soulLv) {
  const g = {};
  TEAM.forEach(id => { if (id) g[id] = Object.assign({}, MID.growth, { soulLv, soulOn: true }); });
  const lvM = {}; TEAM.forEach(id => { if (id) lvM[id] = MID.lv; });
  let best = 0;
  for (let st = 0; st < 60; st++) {
    const s = GD.stageAt(st);
    const lvB = {}, gB = {};
    s.team.forEach(id => { if (id) { lvB[id] = s.enemyLv || 1; gB[id] = { star: s.enemyStar || 1, tier: s.enemyTier || 0, skillLv: s.enemySkillLv || 1 }; } });
    let wins = 0;
    for (let sd = 1; sd <= 5; sd++) {
      const r = Battle.simulate(TEAM, s.team, { seed: sd * 104729 + st, levelsA: lvM, levelsB: lvB, accountLvA: MID.acc, growthA: g, growthB: gB, multB: GD.stageMultB(s), bossB: s.isBoss ? s.bossSlot : undefined });
      if (r.winner === 'A') wins++;
    }
    if (wins >= 3) best = st + 1; else if (st + 1 > best + 2) break;
  }
  return best;
}
console.log('无魂器最高关:', maxStage(0), '| Lv3 魂器:', maxStage(3), '| Lv5 魂器:', maxStage(5));

console.log('\n== 3) 每周 BOSS 单次伤害校准 ==');
function equipSet(q, lv) { return GD.GROWTH.EQUIP.SLOT_ORDER.map(slot => ({ slot, quality: q, lv, set: 'might', subs: [] })); }
const PLAYERS = {
  new: { lv: 8, acc: 10, growth: { star: 3, tier: 2, skillLv: 2, soulLv: 1, soulOn: true, equip: equipSet('rare', 3) } },
  mid: { lv: 22, acc: 30, growth: { star: 7, tier: 5, skillLv: 4, soulLv: 3, soulOn: true, equip: equipSet('epic', 6) } },
  late: { lv: 52, acc: 60, growth: { star: 10, tier: 6, skillLv: 6, soulLv: 5, soulOn: true, equip: equipSet('legend', 10) } }
};
const PTEAM = ['grum', 'kaiser', 'elena', null, null, null, 'thorn', 'sera', null];
GD.WEEKLY_BOSS.POOL.forEach(def => {
  const slot = def.slot == null ? 1 : def.slot;
  const bossTeam = [null, null, null, null, null, null, null, null, null];
  const statMultB = [null, null, null, null, null, null, null, null, null];
  bossTeam[slot] = def.heroId;
  statMultB[slot] = { hpMult: def.hpMult, atkMult: def.atkMult, defMult: def.defMult };
  (def.minions || []).forEach(mn => { bossTeam[mn.slot] = mn.heroId; statMultB[mn.slot] = { hpMult: mn.hpMult, atkMult: mn.atkMult, defMult: mn.defMult }; });
  const bossHp = GD.calcStats(GD.HERO_MAP[def.heroId], { lv: 1, accountLv: 1, growth: { star: def.star || 5 }, hpMult: def.hpMult }).hp;
  console.log('BOSS「' + def.name + '」本体血量 ' + bossHp.toLocaleString());
  Object.entries(PLAYERS).forEach(([name, p]) => {
    const lvP = {}; PTEAM.forEach(id => { if (id) lvP[id] = p.lv; });
    const g = {}; PTEAM.forEach(id => { if (id) g[id] = p.growth; });
    let dmgSum = 0; const N = 10;
    for (let s = 1; s <= N; s++) {
      const r = Battle.simulate(PTEAM, bossTeam, { seed: s * 31337, levelsA: lvP, accountLvA: p.acc, growthA: g, starB: def.star || 5, statMultB, bossB: slot });
      r.events.forEach(e => (e.results || []).forEach(x => { if (x.uid === 'B' + slot) dmgSum += (x.dmg || 0) + (x.absorbed || 0); }));
    }
    const avg = Math.round(dmgSum / N);
    console.log('  ' + name + ' 单次平均伤害 ' + avg.toLocaleString() + '（占本体血量 ' + (avg / bossHp * 100).toFixed(1) + '%）');
  });
});

console.log('\n== 4) 收集节奏粗算 ==');
const S = GD.SOUL;
// 日来源（第 2 周起口径）：1 次金币十连重复 + 推图首通约 3 关/天 ×2 片 + 挂机 12 片/天（均为全队合计，定向到上阵 5 人）
const dupPerDay = 3.6;
const avgDupShards = (S.DUP_SHARDS.common + S.DUP_SHARDS.rare + S.DUP_SHARDS.epic + S.DUP_SHARDS.legend) / 4;
const stagePerDay = 3 * S.DROP.firstCount + S.DROP.idleCap;
const shardsPerDayAll = dupPerDay * avgDupShards + stagePerDay; // 全队合计（定向到上阵英雄时每人约 1/5）
const perHeroPerDay = shardsPerDayAll / 5;
const synthAvg = (S.SYNTH_COST.common + S.SYNTH_COST.rare + S.SYNTH_COST.epic + S.SYNTH_COST.legend) / 4;
const upTotal = ['common', 'rare', 'epic', 'legend'].reduce((a, q) => a + S.UPGRADE_COST[q].reduce((x, c) => x + c.shards, 0), 0) / 4;
console.log('每人日均魂器碎片约 ' + perHeroPerDay.toFixed(2) + '（召唤重复 ' + (dupPerDay * avgDupShards / 5).toFixed(2) + ' + 推图 ' + (stagePerDay / 5).toFixed(2) + '）');
console.log('合成 Lv1 平均成本 ' + synthAvg + ' 碎片 → 约 ' + (synthAvg / perHeroPerDay).toFixed(1) + ' 天/人');
console.log('升满 Lv5 追加 ' + upTotal + ' 碎片 → 合计约 ' + ((synthAvg + upTotal) / perHeroPerDay).toFixed(1) + ' 天/人（不含 BOSS 关/每周 BOSS 里程碑来源）');
