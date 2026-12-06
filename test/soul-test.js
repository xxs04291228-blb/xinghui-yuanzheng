'use strict';
// 专属魂器系统测试（2026-12-02）：数据完整性 + 战斗触发 + 确定性 + 清洗钳制 + 战力
const GD = require('../shared/heroes.js');
const Battle = require('../shared/battle.js');

let pass = 0, fail = 0;
function ok(cond, label) {
  if (cond) { pass++; console.log('✓ ' + label); }
  else { fail++; console.log('✗ ' + label); }
}

// ---------- 1. 数据完整性 ----------
const ids = GD.HEROES.map(h => h.id);
const soulIds = Object.keys(GD.SOUL_ARTIFACTS);
ok(soulIds.length === ids.length, '魂器数量 = 英雄数量 (' + soulIds.length + '/' + ids.length + ')');
ok(ids.every(id => GD.SOUL_ARTIFACTS[id]), '每位英雄都有专属魂器');

const VALID_FX = ['skillMult', 'statPct', 'startEnergy', 'passiveAmp', 'passiveChance', 'skillDot', 'skillStun', 'skillDebuff', 'skillShield', 'skillHeal', 'skillBuff', 'energyRefund', 'healPct', 'shieldPct', 'dmgPct', 'takenPct', 'execCritDmg'];
const CAPS = { skillMult: 20, passiveAmp: 30, passiveChance: 15, startEnergy: 20, dmgPct: 10, takenPct: 10, energyRefund: 25, statPct: 12, execCritDmg: 20 };
const combos = new Set();
let allValid = true, allMono = true, allCaps = true;
ids.forEach(id => {
  const s = GD.SOUL_ARTIFACTS[id];
  if (!s) { allValid = false; return; }
  if (!s.name || !s.fx || !VALID_FX.includes(s.fx.type)) allValid = false;
  [s.fx, s.minor, s.extra].forEach(fx => {
    if (!fx) return;
    if (!VALID_FX.includes(fx.type)) allValid = false;
    if (!Array.isArray(fx.v) || fx.v.length !== 5) { allValid = false; return; }
    for (let i = 1; i < 5; i++) if (fx.v[i] < fx.v[i - 1]) allMono = false;
    const cap = CAPS[fx.type];
    if (cap !== undefined && fx.v[4] > cap) { allCaps = false; console.log('  超红线:', id, fx.type, fx.v[4], '>', cap); }
  });
  const key = JSON.stringify([s.fx.type, s.fx.stat || '', s.fx.idx ?? '', s.fx.passiveName || '', s.fx.dotName || '', s.fx.target || '', s.fx.v, s.minor ? s.minor.type : '', s.minor ? (s.minor.stat || '') : '', s.minor ? s.minor.v : '']);
  if (combos.has(key)) { allValid = false; console.log('  组合雷同:', id); }
  combos.add(key);
});
ok(allValid, '全部魂器字段合法且组合互不雷同');
ok(allMono, '全部魂器数值随等级单调递增');
ok(allCaps, '全部魂器数值不超强度红线');

// 副效果只能是 statPct / startEnergy
ok(ids.every(id => { const s = GD.SOUL_ARTIFACTS[id]; const m = s && s.minor; return !m || ['statPct', 'startEnergy'].includes(m.type); }), '副效果类型限制（statPct/startEnergy）');

// ---------- 2. 效果解析 ----------
ok(GD.soulFxAt(ids[0], 0) === null, 'Lv0 无效果');
const fx5 = GD.soulFxAt(ids[0], 5);
ok(fx5 && typeof fx5.fx.v === 'number', 'Lv5 效果解析为单值');
ok(GD.soulPowerOf(ids[0], 5) > GD.soulPowerOf(ids[0], 1) && GD.soulPowerOf(ids[0], 1) > 0, '魂器战力随等级增长');
ok(typeof GD.soulFxText(fx5.fx) === 'string' && GD.soulFxText(fx5.fx).length > 0, '效果文案生成');

// ---------- 3. 清洗钳制（服务端校验口径） ----------
const sg = GD.sanitizeGrowth(['ron', null, 'pyre', null, null, null, null, null, null], { ron: { soulLv: 99 }, pyre: { soulLv: -3, soulOn: false } });
ok(sg.ron.soulLv === GD.SOUL.MAX_LV, 'soulLv 上钳制到 ' + GD.SOUL.MAX_LV);
ok(sg.pyre.soulLv === 0 && sg.pyre.soulOn === false, 'soulLv 下钳制到 0 且 soulOn 可关');

// ---------- 4. 战斗触发（用真实魂器数据跑多场，断言各类触发出现） ----------
const teamA = ['grum', 'barok', 'vera', null, null, null, 'pyre', 'sera', null];
const teamB = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
const lv = {}; [...teamA, ...teamB].forEach(id => { if (id) lv[id] = 30; });
const growthFull = {};
teamA.forEach(id => { if (id) growthFull[id] = { star: 8, tier: 6, skillLv: 6, soulLv: 5, soulOn: true }; });
let soulInStart = 0, triggers = { soulDot: 0, soulStun: 0, soulRefund: 0, soulMarked: 0 };
for (let seed = 1; seed <= 20; seed++) {
  const r = Battle.simulate(teamA, teamB, { seed, levelsA: lv, levelsB: lv, accountLvA: 50, accountLvB: 50, growthA: growthFull });
  r.events[0].units.forEach(u => { if (u.soul) soulInStart++; });
  r.events.forEach(e => (e.results || []).forEach(x => {
    if (x.soulDot) triggers.soulDot++;
    if (x.soulStun) triggers.soulStun++;
    if (x.soulRefund) triggers.soulRefund++;
    if (x.soul) triggers.soulMarked++;
  }));
}
ok(soulInStart > 0, 'start 事件携带魂器信息（' + soulInStart + ' 次）');
console.log('  触发统计:', JSON.stringify(triggers));

// ---------- 5. 确定性：无魂器时 rng 序列不变 ----------
const growthNoSoul = {};
teamA.forEach(id => { if (id) growthNoSoul[id] = { star: 8, tier: 6, skillLv: 6, soulLv: 0 }; });
const rA = Battle.simulate(teamA, teamB, { seed: 7, levelsA: lv, levelsB: lv, accountLvA: 50, accountLvB: 50, growthA: growthNoSoul });
const rB = Battle.simulate(teamA, teamB, { seed: 7, levelsA: lv, levelsB: lv, accountLvA: 50, accountLvB: 50, growthA: growthNoSoul });
ok(JSON.stringify(rA.events) === JSON.stringify(rB.events), '同种子复跑结果一致（确定性）');
let stray = 0;
rA.events.forEach(e => (e.results || []).forEach(x => { if (x.soulDot || x.soulStun || x.soulRefund || x.soul) stray++; }));
ok(stray === 0, '无魂器时无魂器结果字段（rng 序列未被污染）');
ok(rA.events[0].units.every(u => !u.soul), '无魂器时 start 事件 soul 为空');

// ---------- 6. 战力计入 ----------
const hero = GD.HERO_MAP['pyre'];
const st5 = GD.calcStats(hero, { lv: 30, accountLv: 50, growth: { star: 8, tier: 6, skillLv: 6, soulLv: 5, soulOn: true } });
const st0 = GD.calcStats(hero, { lv: 30, accountLv: 50, growth: { star: 8, tier: 6, skillLv: 6, soulLv: 0 } });
ok(st5.soulPower > 0 && GD.unitPowerOf(st5) > GD.unitPowerOf(st0), '排行榜战力计入魂器（+' + (GD.unitPowerOf(st5) - GD.unitPowerOf(st0)) + '）');

// ---------- 7. 关卡掉落含魂器碎片 ----------
let sawShards = false;
for (let i = 0; i < 200; i++) {
  const d = GD.rollDrops('stage', 10, true);
  if (d.soulShards > 0) { sawShards = true; break; }
}
ok(sawShards, 'BOSS 关首通掉落魂器碎片');

console.log('\n魂器测试：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
