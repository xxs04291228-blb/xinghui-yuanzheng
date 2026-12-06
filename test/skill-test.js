'use strict';
// 技能体系测试：12 英雄被动触发 / 状态系统 / 命中闪避暴伤 / 升星进阶上限 / 装备新属性池
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } console.log('✓', msg); };

const ALL = GD.HEROES.map(h => h.id);
function growthAll(star, tier, skillLv, equip) {
  const g = {};
  ALL.forEach(id => { g[id] = { star, tier, skillLv, equip: equip || [] }; });
  return g;
}
function collectFlags(events) {
  const f = { dot: 0, buff: 0, debuff: 0, revived: 0, dodged: 0, lifesteal: 0, selfShield: 0, stunned: 0, dotTick: 0, regen: 0, shieldGain: 0, crit: 0 };
  events.forEach(e => (e.results || []).forEach(r => { Object.keys(f).forEach(k => { if (r[k]) f[k]++; }); }));
  return f;
}

// 1. 被动解锁：星级门槛
assert(B.passivesOf(GD.HERO_MAP.ron, 2, 1).length === 0, '2星无被动');
assert(B.passivesOf(GD.HERO_MAP.ron, 3, 1).length === 1, '3星解锁被动1');
assert(B.passivesOf(GD.HERO_MAP.ron, 5, 1).length === 2, '5星解锁被动2');
assert(B.passivesOf(GD.HERO_MAP.ron, 10, 6).length === 2, '10星仍为2被动');
// 技能等级缩放：6级被动数值 > 1级
const p1 = B.passivesOf(GD.HERO_MAP.ron, 3, 1)[0].fx.pct;
const p6 = B.passivesOf(GD.HERO_MAP.ron, 3, 6)[0].fx.pct;
assert(p6 > p1, '被动数值随技能等级提升 (' + p1 + '→' + p6 + ')');

// 2. 全员 5 星多场战斗：状态系统各机制实际触发
const teamA = ['grum', 'kaiser', 'barok', 'yueli', 'nightowl', 'ron', 'elena', 'thorn', 'sera'].slice(0, 9);
const teamB = ['ron', 'barok', null, 'nightowl', null, null, 'vera', 'lia', 'karl'];
// 9 格上阵上限 5 人，换成合法阵容
const TA = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
const TB = ['ron', 'barok', null, 'nightowl', null, null, 'vera', 'lia', null];
const g5 = growthAll(5, 4, 5);
const total = { dot: 0, buff: 0, debuff: 0, revived: 0, lifesteal: 0, selfShield: 0, stunned: 0, dotTick: 0, regen: 0, shieldGain: 0 };
for (let s = 1; s <= 30; s++) {
  const r = B.simulate(TA, TB, { seed: s * 977, growthA: g5, growthB: g5 });
  const f = collectFlags(r.events);
  Object.keys(total).forEach(k => { total[k] += f[k]; });
}
console.log('  flags:', JSON.stringify(total));
assert(total.dot > 0, '持续伤害（灼烧/中毒）实际施加');
assert(total.dotTick > 0, '持续伤害回合结算');
assert(total.stunned > 0, '眩晕实际触发');
assert(total.lifesteal > 0, '吸血实际触发');
assert(total.shieldGain > 0, '护盾技能实际生效');
assert(total.regen > 0, '回复被动实际触发');
assert(total.shieldGain > 0, '护盾技能实际生效');
// buff/debuff 在长战斗中验证（6v6 短战斗可能未及释放）
{
  const g1 = { vera: { star: 5, tier: 4, skillLv: 5, equip: [] }, thorn: { star: 5, tier: 4, skillLv: 5, equip: [] }, grum: { star: 5, tier: 4, skillLv: 5, equip: [] } };
  let b = 0, d = 0;
  for (let s = 1; s <= 6; s++) {
    const r = B.simulate([null, null, null, null, null, null, 'vera', 'thorn', null],
      ['grum', null, null, null, null, null, null, null, null],
      { seed: s * 41, growthA: g1, growthB: g1 });
    const f = collectFlags(r.events);
    b += f.buff; d += f.debuff;
  }
  assert(b > 0, '技能增益实际触发 (n=' + b + ')');
  assert(d > 0, '技能减益实际触发 (n=' + d + ')');
}
assert(total.revived > 0, '复活被动实际触发');

// 3. 复活只触发一次：ron 1v1 多种子统计每场复活次数 ≤1
let maxRevive = 0;
for (let s = 1; s <= 40; s++) {
  const r = B.simulate(['ron', null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, 'kaiser', null, null],
    { seed: s * 131, growthA: g5, growthB: g5 });
  const n = collectFlags(r.events).revived;
  if (n > maxRevive) maxRevive = n;
}
assert(maxRevive <= 1, '复活每场至多一次 (max=' + maxRevive + ')');

// 4. 命中/闪避/暴伤：满闪避装备出现 dodged；暴击伤害倍率 > 1.5
const SLOTS = GD.GROWTH.EQUIP.SLOT_ORDER;
const dodgeEq = SLOTS.map(slot => ({ slot, quality: 'legend', lv: 10, subs: [{ k: 'dodge', v: 8 }, { k: 'critDmg', v: 24 }, { k: 'crit', v: 10 }] }));
const gDodge = growthAll(1, 0, 1, dodgeEq);
let dodges = 0, crits = 0;
for (let s = 1; s <= 20; s++) {
  const r = B.simulate(TA, TB, { seed: s * 733, growthA: gDodge, growthB: gDodge });
  const f = collectFlags(r.events);
  dodges += f.dodged; crits += f.crit;
}
assert(dodges > 0, '闪避实际触发 (n=' + dodges + ')');
assert(crits > 0, '暴击实际触发 (n=' + crits + ')');
const stD = GD.calcStats(GD.HERO_MAP.karl, { lv: 1, growth: { star: 1, tier: 0, skillLv: 1, equip: dodgeEq } });
assert(stD.dodgeRate <= 0.25, '闪避率钳制 ≤25% (' + stD.dodgeRate + ')');
assert(stD.critDmg > 0, '暴击伤害进属性 (' + stD.critDmg + ')');

// 5. 升星/进阶上限与钳制
assert(GD.GROWTH.MAX_STAR === 10 && GD.GROWTH.MAX_TIER === 5, '星级上限10 / 阶位上限6阶(红)');
assert(GD.GROWTH.STAR_COST.length === 9, '升星消耗曲线 9 档');
assert(GD.GROWTH.TIER_COST.length === 5 && GD.GROWTH.TIER_COST[4].gold > 0, '进阶含金币消耗');
const clamped = GD.sanitizeOneGrowth({ star: 99, tier: 99, skillLv: 99, equip: [] });
assert(clamped.star === 10 && clamped.tier === 5 && clamped.skillLv === 6, '服务端钳制 星10/红阶/技能6');
assert(GD.skillMaxLv(4, 8) === 6, '8星技能上限+1（橙阶可达6级）');
assert(GD.skillMaxLv(5, 1) === 6, '红阶技能上限6级');
assert(GD.skillMaxLv(0, 1) === 1, '白阶技能上限1级');

// 6. 装备新体系：饰品主属性暴击、宝物双属性、强化上限按品质、新副属性清洗
const acc = GD.equipPieceStats({ slot: 'accessory', quality: 'legend', lv: 10 });
assert(acc.crit > 8, '饰品主属性暴击随强化成长 (' + acc.crit + ')');
const tre = GD.equipPieceStats({ slot: 'treasure', quality: 'epic', lv: 0 });
assert(tre.atk > 0 && tre.hp > 0, '宝物攻击+生命双主属性');
assert(GD.equipMaxLv({ quality: 'common' }) === 3 && GD.equipMaxLv({ quality: 'legend' }) === 10, '强化上限按品质 3/5/8/10');
const subs = GD.sanitizeSubs([{ k: 'critDmg', v: 999 }, { k: 'hit', v: 5 }, { k: 'dodge', v: 5 }, { k: 'bad', v: 1 }], 'epic');
assert(subs.length === 3 && subs[0].v === 10, '新副属性清洗+区间钳制');
const rolled = GD.rollSubs('legend', () => 0.5);
assert(rolled.length === 3 && rolled.every(s => GD.GROWTH.EQUIP.SUBS.KEYS.includes(s.k)), '洗练新池 8 种可roll');

// 7. 旧存档兼容：旧 5 星/橙阶/旧副属性装备清洗后不丢
const old = GD.sanitizeOneGrowth({ star: 5, tier: 4, skillLv: 5, equip: [{ slot: 'weapon', quality: 'rare', lv: 5, subs: [{ k: 'atkPct', v: 4 }] }] });
assert(old.star === 5 && old.tier === 4 && old.skillLv === 5 && old.equip[0].lv === 5 && old.equip[0].subs.length === 1, '旧存档（5星橙阶/旧装备）完整保留');

// 8. 种子确定性（新机制下仍成立）
const r1 = B.simulate(TA, TB, { seed: 424242, growthA: g5, growthB: g5 });
const r2 = B.simulate(TA, TB, { seed: 424242, growthA: g5, growthB: g5 });
assert(JSON.stringify(r1.events) === JSON.stringify(r2.events), '种子确定性保持');

console.log('\n全部技能体系测试通过');
