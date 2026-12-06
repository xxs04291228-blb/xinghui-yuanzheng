'use strict';
// BOSS 关校准模拟：每十关一个 BOSS 关（idx%10===9），测正常/滞后/超前三档胜率、
// 失败局超时占比、BOSS 击杀回合中位数。验收线（Opus 评审）：
//   正常档 BOSS 关胜率约 35-55%（普通关 70% 玩家约 42%），不出现 <20% 硬墙；
//   BOSS 击杀回合中位 ≤15；失败局超时占比 ≤15%。
// 玩家模型与 stage-sim.js 一致（Opus 成长表按 3 天/章映射）。
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

// 校准扫参：环境变量覆盖 BOSS 参数（不改 heroes.js 即可试值）
if (process.env.BOSS_WARRIOR) GD.BOSS.FACTOR_BY_CLS.warrior = parseFloat(process.env.BOSS_WARRIOR);
if (process.env.BOSS_ARCHER) GD.BOSS.FACTOR_BY_CLS.archer = parseFloat(process.env.BOSS_ARCHER);
if (process.env.BOSS_MAGE) GD.BOSS.FACTOR_BY_CLS.mage = parseFloat(process.env.BOSS_MAGE);
if (process.env.BOSS_ASSASSIN) GD.BOSS.FACTOR_BY_CLS.assassin = parseFloat(process.env.BOSS_ASSASSIN);
if (process.env.BOSS_OTHER) GD.BOSS.OTHER = parseFloat(process.env.BOSS_OTHER);
if (process.env.BOSS_OTHER_ASSASSIN) GD.BOSS.OTHER_ASSASSIN = parseFloat(process.env.BOSS_OTHER_ASSASSIN);
if (process.env.BOSS_FIRST) GD.BOSS.FACTOR_FIRST = parseFloat(process.env.BOSS_FIRST);
if (process.env.BOSS_OTHER_FIRST) GD.BOSS.OTHER_FIRST = parseFloat(process.env.BOSS_OTHER_FIRST);

const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;
function equipSet(quality, lv) { return SLOTS.map((slot) => ({ slot, quality, lv })); }
function growthFor(team, g) { const o = {}; team.forEach((id) => { if (id) o[id] = g; }); return o; }
function levelsFor(team, lv) { const o = {}; team.forEach((id) => { if (id) o[id] = lv; }); return o; }

const OPTIMAL = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera']; // 5 人（上阵上限 5）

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
  return { team: OPTIMAL.slice(), lv: hero, accountLv: acc, growth: { star, tier, skillLv, equip } };
}

const SEEDS = 200;
function bossStats(cfg, stageIdx) {
  const s = GD.stageAt(stageIdx);
  const levelsB = {}, growthB = {};
  s.team.forEach((id) => {
    if (!id) return;
    levelsB[id] = s.enemyLv || 1;
    growthB[id] = { star: s.enemyStar || 1, tier: s.enemyTier || 0, skillLv: s.enemySkillLv || 1 };
  });
  const bossUid = 'B' + s.bossSlot;
  let wins = 0, timeoutLoss = 0, losses = 0;
  const killRounds = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = B.simulate(cfg.team, s.team, {
      seed: seed * 7919,
      multB: GD.stageMultB(s), starB: s.enemyStar || 1, bossB: s.bossSlot,
      levelsA: levelsFor(cfg.team, cfg.lv), accountLvA: cfg.accountLv,
      growthA: growthFor(cfg.team, cfg.growth),
      levelsB, growthB
    });
    if (r.winner === 'A') wins++;
    else { losses++; if (r.rounds >= 30) timeoutLoss++; }
    for (const ev of r.events) {
      if (!ev.results) continue;
      const hit = ev.results.find((x) => x.uid === bossUid && x.died);
      if (hit) { killRounds.push(ev.round || r.rounds); break; }
    }
  }
  killRounds.sort((a, b) => a - b);
  const med = killRounds.length ? killRounds[Math.floor(killRounds.length / 2)] : -1;
  return {
    win: Math.round(wins / SEEDS * 100),
    timeoutPct: losses ? Math.round(timeoutLoss / losses * 100) : 0,
    bossKillMed: med,
    bossKillPct: Math.round(killRounds.length / SEEDS * 100)
  };
}

console.log('BOSS关 | BOSS英雄(职业) | 倍率(其余/BOSS) | 滞后 | 正常 | 超前 | 正常档超时占比 | BOSS击杀回合中位 | BOSS被杀率');
let walls = [];
for (let idx = 9; idx < 100; idx += 10) {
  const s = GD.stageAt(idx);
  const hero = GD.HERO_MAP[s.team[s.bossSlot]];
  const lag = bossStats(playerAt(idx, 'lag'), idx);
  const normal = bossStats(playerAt(idx, 'normal'), idx);
  const ahead = bossStats(playerAt(idx, 'ahead'), idx);
  if (normal.win < 20) walls.push('S' + (idx + 1) + ' 正常档 ' + normal.win + '%');
  console.log(`S${idx + 1} | ${hero.id}(${hero.cls}) | ${s.mult}/${s.bossMult} | ${lag.win}% | ${normal.win}% | ${ahead.win}% | ${normal.timeoutPct}% | ${normal.bossKillMed} | ${normal.bossKillPct}%`);
}
console.log(walls.length ? '硬墙 BOSS 关: ' + walls.join('; ') : '无硬墙（正常档 BOSS 关胜率均 ≥20%）');
