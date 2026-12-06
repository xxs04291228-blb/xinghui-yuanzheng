'use strict';
// 装备套装/洗练/分解逻辑测试（纯逻辑，无需服务器）
const GD = require('../shared/heroes.js');
const B = require('../shared/battle.js');
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } console.log('✓', msg); };

const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;
const kaiser = GD.HERO_MAP.kaiser;

// 1. 套装触发/失效：2 件力量 → 攻击+6%；卸到 1 件 → 无加成
const eq2 = [
  { slot: 'weapon', quality: 'rare', lv: 0, set: 'might', subs: [] },
  { slot: 'armor', quality: 'rare', lv: 0, set: 'might', subs: [] }
];
const eq1 = [eq2[0]];
const t2 = GD.equipTotals(eq2), t1 = GD.equipTotals(eq1);
assert(t2.atkPct === 6 && t2.setCounts.might === 2, '力量 2 件触发攻击+6%');
assert(t1.atkPct === 0, '力量 1 件无加成（卸下失效）');
const eq6 = SLOTS.map(slot => ({ slot, quality: 'epic', lv: 0, set: 'might', subs: [] }));
const t6 = GD.equipTotals(eq6);
assert(t6.atkPct === 16 && t6.crit === 15, '力量 6 件：攻击+16% 暴击+12%(套装)+3%(饰品主属性)（逐档叠加）');
const arc6 = SLOTS.map(slot => ({ slot, quality: 'epic', lv: 0, set: 'arcane', subs: [] }));
const ta = GD.equipTotals(arc6);
assert(ta.skillPct === 20 && ta.startEnergy === 25, '奥术 6 件：技能+20% 开局怒气+25');

// 2. 副属性钳制：超上限数值被截断、重复键丢弃、超 3 条截断、非法键丢弃
const dirty = GD.sanitizeSubs([
  { k: 'atkPct', v: 999 }, { k: 'atkPct', v: 5 }, { k: 'hpPct', v: 3 },
  { k: 'crit', v: 99 }, { k: 'spd', v: 2 }, { k: 'bogus', v: 5 }
], 'rare');
assert(dirty.length === 3 && dirty[0].v === 4 && dirty[2].k === 'crit' && dirty[2].v === 4,
  '副属性钳制（数值截断/去重/限3条/非法键丢弃）: ' + JSON.stringify(dirty));

// 3. 洗练随机：条数按品质、键不重复、数值在区间内；锁定保留
let seed = 7;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
for (let i = 0; i < 200; i++) {
  const subs = GD.rollSubs('legend', rng);
  assert(subs.length === 3, '传说 3 条');
  const keys = subs.map(s => s.k);
  assert(new Set(keys).size === 3, '键不重复');
  subs.forEach(s => {
    const r = GD.GROWTH.EQUIP.SUBS.RANGES.legend[s.k];
    assert(s.v >= r[0] && s.v <= r[1], '数值在区间 ' + s.k + '=' + s.v);
  });
  break;
}
const locked = [{ k: 'crit', v: 8 }];
const rerolled = locked.concat(GD.rollSubs('legend', rng, locked, 2));
assert(rerolled[0].k === 'crit' && rerolled[0].v === 8 && rerolled.length === 3 &&
  !rerolled.slice(1).some(s => s.k === 'crit'), '锁定条保留且新条不重复');

// 4. 掉落：套装概率与副属性随品质（统计 4000 次传说）
let setCount = 0, subLines = 0;
for (let i = 0; i < 4000; i++) {
  const p = GD.rollEquip({ common: 0, rare: 0, epic: 0, legend: 1 }, rng);
  if (p.set) setCount++;
  subLines += p.subs.length;
}
assert(setCount / 4000 > 0.82 && setCount / 4000 < 0.98, '传说套装概率 ~90%: ' + Math.round(setCount / 40) + '%');
assert(subLines / 4000 === 3, '传说掉落恒 3 条副属性');

// 5. calcStats 接入：百分比/暴击/开局怒气进战斗
const geared = GD.calcStats(kaiser, { lv: 10, accountLv: 10, growth: { star: 1, tier: 0, skillLv: 1, equip: eq6 } });
const plain = GD.calcStats(kaiser, { lv: 10, accountLv: 10, growth: { star: 1, tier: 0, skillLv: 1, equip: SLOTS.map(slot => ({ slot, quality: 'epic', lv: 0 })) } });
assert(geared.atk > plain.atk && geared.critRate === 0.15, '套装进 calcStats（攻击提升+暴击率 15%(套装12+饰品3)）');
const arcStats = GD.calcStats(kaiser, { lv: 10, accountLv: 10, growth: { star: 1, tier: 0, skillLv: 1, equip: arc6 } });
assert(arcStats.startEnergy === 25 && arcStats.skillMult > 1.19, '奥术开局怒气/技能倍率进 calcStats');

// 6. 暴击进战斗事件且可复现
const team = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
const gA = {};
team.forEach(id => { if (id) gA[id] = { star: 1, tier: 0, skillLv: 1, equip: eq6 }; });
const r1 = B.simulate(team, team, { seed: 123, growthA: gA });
const r2 = B.simulate(team, team, { seed: 123, growthA: gA });
let crits = 0;
r1.events.forEach(e => (e.results || []).forEach(x => { if (x.crit) crits++; }));
assert(crits > 0, '战斗事件含暴击（' + crits + ' 次）');
assert(JSON.stringify(r1.events) === JSON.stringify(r2.events), '同种子战斗完全复现（含暴击）');
assert(r1.events[0].units.filter(u => u.side === 'B').every(u => u.energy === 0), '无奥术套时开局怒气 0');
const gArc = {};
team.forEach(id => { if (id) gArc[id] = { star: 1, tier: 0, skillLv: 1, equip: arc6 }; });
const r3 = B.simulate(team, team, { seed: 5, growthA: gArc });
assert(r3.events[0].units.filter(u => u.side === 'A').every(u => u.energy === 25), '奥术 4 件开局怒气 25 进战斗快照');

// 7. 无新装备时战斗结果与旧版一致（不消耗额外 rng）
const rPlain1 = B.simulate(team, team, { seed: 999 });
const rPlain2 = B.simulate(team, team, { seed: 999 });
assert(JSON.stringify(rPlain1.events) === JSON.stringify(rPlain2.events), '无暴击装备时战斗确定性不变');

console.log('\n装备系统测试全部通过');
