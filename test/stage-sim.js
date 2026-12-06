'use strict';
// 无限关卡平衡模拟：1-50 关 × 三档玩家进度模型（滞后/正常/超前）
// 玩家模型（按「正常游玩推进到该关时的典型养成」估算，源自 economy-sim 节奏）：
//   账号等级 ≈ 1 + 0.9×关卡号；英雄等级滞后账号 0→13 级；星级/阶位/技能/装备随关卡递进。
// 目标：正常档胜率在 40-90% 区间平滑下降，无断崖（相邻关胜率差 < 40 个百分点）。
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;
function equipSet(quality, lv) { return SLOTS.map((slot) => ({ slot, quality, lv })); }
function growthFor(team, g) { const o = {}; team.forEach((id) => { if (id) o[id] = g; }); return o; }
function levelsFor(team, lv) { const o = {}; team.forEach((id) => { if (id) o[id] = lv; }); return o; }

const OPTIMAL = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera']; // 5 人（上阵上限 5）

// 玩家模型：Opus 成长表（天 → 账号/英雄/星/阶/技能/装备），按 3 天/章节奏映射到关卡号插值
const P_TABLE = [
  { day: 8, acc: 20, hero: 15, star: 5, tier: 3, skillLv: 3, equip: ['epic', 3] },
  { day: 18, acc: 30, hero: 22, star: 7, tier: 4, skillLv: 4, equip: ['epic', 6] },
  { day: 35, acc: 40, hero: 32, star: 8, tier: 5, skillLv: 5, equip: ['epic', 9] },
  { day: 63, acc: 50, hero: 42, star: 9, tier: 5, skillLv: 6, equip: ['legend', 8] },
  { day: 105, acc: 60, hero: 52, star: 10, tier: 5, skillLv: 6, equip: ['legend', 10] }
];
function lerp(a, b, t) { return a + (b - a) * t; }
function playerAt(idx, mode) {
  let acc, hero, star, tier, skillLv, equip;
  if (idx < 10) {
    acc = 2 + idx * 2; hero = 1 + idx; star = 1 + Math.floor(idx / 3);
    tier = Math.floor(idx / 4); skillLv = 1 + Math.floor(idx / 4); equip = equipSet('rare', 2);
  } else {
    const day = 8 + (idx - 9) * 0.3;
    let lo = P_TABLE[0], hi = P_TABLE[P_TABLE.length - 1];
    for (let i = 0; i < P_TABLE.length - 1; i++) {
      if (day >= P_TABLE[i].day && day <= P_TABLE[i + 1].day) { lo = P_TABLE[i]; hi = P_TABLE[i + 1]; break; }
    }
    const t = hi.day === lo.day ? 0 : Math.max(0, Math.min(1, (day - lo.day) / (hi.day - lo.day)));
    acc = Math.round(lerp(lo.acc, hi.acc, t)); hero = Math.round(lerp(lo.hero, hi.hero, t));
    star = Math.round(lerp(lo.star, hi.star, t)); tier = Math.round(lerp(lo.tier, hi.tier, t));
    skillLv = Math.round(lerp(lo.skillLv, hi.skillLv, t));
    equip = equipSet(t < 0.5 ? lo.equip[0] : hi.equip[0], Math.round(lerp(lo.equip[1], hi.equip[1], t)));
  }
  if (mode === 'lag') { hero = Math.max(1, hero - 6); star = Math.max(1, star - 1); tier = Math.max(0, tier - 1); }
  if (mode === 'ahead') { hero = Math.min(acc, hero + 4); star = Math.min(10, star + 1); skillLv = Math.min(6, skillLv + 1); }
  return {
    team: OPTIMAL.slice(),
    lv: hero,
    accountLv: acc,
    growth: { star, tier, skillLv, equip }
  };
}

const SEEDS = 100;
function winRate(cfg, stageIdx) {
  const s = GD.stageAt(stageIdx);
  let wins = 0;
  const levelsB = {}, growthB = {};
  s.team.forEach((id) => {
    if (!id) return;
    levelsB[id] = s.enemyLv || 1;
    growthB[id] = { star: s.enemyStar || 1, tier: s.enemyTier || 0, skillLv: s.enemySkillLv || 1 };
  });
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = B.simulate(cfg.team, s.team, {
      seed: seed * 7919,
      multB: GD.stageMultB(s), starB: s.enemyStar || 1,
      bossB: s.isBoss ? s.bossSlot : undefined,
      levelsA: levelsFor(cfg.team, cfg.lv), accountLvA: cfg.accountLv,
      growthA: growthFor(cfg.team, cfg.growth),
      levelsB, growthB
    });
    if (r.winner === 'A') wins++;
  }
  return Math.round(wins / SEEDS * 100);
}

console.log('关卡 | 敌Lv | 敌星 | 敌阶 | 倍率 | BOSS | 滞后 | 正常 | 超前');
let prevNormal = null, cliffs = [];
for (let i = 0; i < 100; i++) {
  const s = GD.stageAt(i);
  const lag = winRate(playerAt(i, 'lag'), i);
  const normal = winRate(playerAt(i, 'normal'), i);
  const ahead = winRate(playerAt(i, 'ahead'), i);
  if (prevNormal !== null && Math.abs(normal - prevNormal) >= 40) cliffs.push(`S${i + 1}: ${prevNormal}%→${normal}%`);
  prevNormal = normal;
  console.log(`S${i + 1} | ${s.enemyLv} | ${s.enemyStar} | ${s.enemyTier} | ${s.mult} | ${s.isBoss ? s.team[s.bossSlot] + '×' + (s.bossMult / s.mult).toFixed(1) : '-'} | ${lag}% | ${normal}% | ${ahead}%`);
}
console.log(cliffs.length ? '断崖关卡: ' + cliffs.join('; ') : '无断崖（正常档相邻关胜率差均 <40pp）');
