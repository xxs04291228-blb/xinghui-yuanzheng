'use strict';
// 三排改版平衡模拟：10 关胜率曲线（新手/中度养成/满养成）+ PK 镜像平衡
// 目标曲线：新手过 1-6、中度养成过 7-8、9-10 有挑战（满养成可过）
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');

const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;
function equipSet(quality, lv) {
  return SLOTS.map((slot) => ({ slot, quality, lv }));
}
function growthFor(team, g) {
  const out = {};
  team.forEach((id) => { if (id) out[id] = g; });
  return out;
}
function levelsFor(team, lv) {
  const out = {};
  team.forEach((id) => { if (id) out[id] = lv; });
  return out;
}

const OPTIMAL = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera']; // 5 人（上阵上限 5）

const TEAMS = {
  // 新手：初始队（前排三坦/战，后排输出治疗），Lv2，无养成
  newbie: {
    team: GD.STARTER_TEAM.slice(), lv: 2, accountLv: 2, growth: null
  },
  // 中度养成：最优阵容 Lv6（=账号上限）、3 星、蓝阶、技能 3 级、稀有装备整套、账号 6 级
  mid: {
    team: OPTIMAL.slice(), lv: 6, accountLv: 6,
    growth: { star: 3, tier: 2, skillLv: 3, equip: equipSet('rare', 2) }
  },
  // 中高养成（Opus 评审新增档）：Lv10、5 星、紫阶、技能 4 级、史诗装备+5、账号 10 级
  midHigh: {
    team: OPTIMAL.slice(), lv: 10, accountLv: 10,
    growth: { star: 5, tier: 3, skillLv: 4, equip: equipSet('epic', 5) }
  },
  // 满养成：最优阵容 Lv20（=账号上限）、10 星、红阶、技能 6 级、传说装备强化10、账号 20 级
  full: {
    team: OPTIMAL.slice(), lv: 20, accountLv: 20,
    growth: { star: 10, tier: 5, skillLv: 6, equip: equipSet('legend', 10) }
  }
};

const SEEDS = 200;
function winRate(teamCfg, stageIdx) {
  const s = GD.stageAt(stageIdx);
  let wins = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = B.simulate(teamCfg.team, s.team, {
      seed: seed * 7919,
      multB: GD.stageMultB(s),
      bossB: s.isBoss ? s.bossSlot : undefined,
      starB: s.enemyStar || 1,
      levelsA: levelsFor(teamCfg.team, teamCfg.lv),
      accountLvA: teamCfg.accountLv,
      growthA: teamCfg.growth ? growthFor(teamCfg.team, teamCfg.growth) : undefined
    });
    if (r.winner === 'A') wins++;
  }
  return Math.round(wins / SEEDS * 100);
}

console.log('关卡 | 倍率 | 新手 | 中度养成 | 中高养成 | 满养成');
GD.STAGES.forEach((raw, i) => {
  const s = GD.stageAt(i);
  const row = [winRate(TEAMS.newbie, i), winRate(TEAMS.mid, i), winRate(TEAMS.midHigh, i), winRate(TEAMS.full, i)];
  console.log(`S${i + 1} ${s.name.split('·')[1].trim()}${s.isBoss ? ' (BOSS)' : ''} | ${s.mult} | ${row[0]}% | ${row[1]}% | ${row[2]}% | ${row[3]}%`);
});

// PK 镜像：中度养成同阵容互打 1000 局（isPvp：后手+15怒气、首回合免控、同速随机），A 胜率目标 50-55%
const MIRROR_SEEDS = 1000;
let aWins = 0, draws = 0;
for (let seed = 1; seed <= MIRROR_SEEDS; seed++) {
  const r = B.simulate(TEAMS.mid.team, TEAMS.mid.team, {
    seed: seed * 104729,
    isPvp: true,
    levelsA: levelsFor(TEAMS.mid.team, TEAMS.mid.lv), levelsB: levelsFor(TEAMS.mid.team, TEAMS.mid.lv),
    accountLvA: TEAMS.mid.accountLv, accountLvB: TEAMS.mid.accountLv,
    growthA: growthFor(TEAMS.mid.team, TEAMS.mid.growth), growthB: growthFor(TEAMS.mid.team, TEAMS.mid.growth)
  });
  if (r.winner === 'A') aWins++;
  else if (r.winner === 'draw') draws++;
}
console.log(`PK 镜像 1000 局（中度养成同队）: A 胜 ${Math.round(aWins / MIRROR_SEEDS * 100)}% / 平 ${Math.round(draws / MIRROR_SEEDS * 100)}% / B 胜 ${Math.round((MIRROR_SEEDS - aWins - draws) / MIRROR_SEEDS * 100)}%`);

// 快速战斗经济：满通关单次收益 vs 全天挂机上限
const rates10 = GD.idleRates(10);
const qbGold = Math.floor(rates10.goldPerHour * GD.QUICK_BATTLE.minutes / 60);
console.log(`快速战斗（满通关）: 单次金币 ${qbGold}，每日上限 ${GD.QUICK_BATTLE.dailyMax} 次共 ${qbGold * GD.QUICK_BATTLE.dailyMax}；全天挂机上限 ${rates10.goldPerHour * GD.ECONOMY.IDLE.capHours}（占比 ${Math.round(qbGold * GD.QUICK_BATTLE.dailyMax / (rates10.goldPerHour * GD.ECONOMY.IDLE.capHours) * 100)}%）；钻石成本 ${GD.QUICK_BATTLE.costs.join('/')}`);
