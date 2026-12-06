'use strict';
// 新增 30 英雄与 6 种新效果测试：连击/反伤/净化/嘲讽/溢疗转盾/复活队友 + 确定性 + 关卡生成池
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } console.log('✓', msg); };

const ALL = GD.HEROES.map(h => h.id);
function growthAll(star, tier, skillLv) {
  const g = {};
  ALL.forEach(id => { g[id] = { star, tier, skillLv, equip: [] }; });
  return g;
}
const g5 = growthAll(5, 4, 5);

// 0. 数据完整性
assert(GD.HEROES.length === 42, '英雄总数 42（12 旧 + 30 新）');
assert(GD.HEROES.filter(h => h.quality === 'legend').length === 13, '传说 13 位'); // 2026-12-04 尧均升传说
assert(GD.HEROES.filter(h => h.quality === 'epic').length === 23, '史诗 23 位');
assert(new Set(ALL).size === 42, 'id 唯一');
GD.HEROES.forEach(h => {
  assert(h.skill && h.skill.kind && h.skill.mult > 0, h.id + ' 技能完整');
  assert(h.passives.length === 2, h.id + ' 双被动');
});
const rateSum = p => Object.values(GD.ECONOMY.SUMMON[p].rates).reduce((a, b) => a + b, 0);
assert(rateSum('gold') === 100 && rateSum('gem') === 100, '召唤概率合计 100');

// 1. 确定性：同种子两次模拟完全一致；旧英雄战斗不出现新效果字段
const TA = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'];
const TB = ['ron', 'barok', null, 'nightowl', null, null, 'vera', 'lia', null];
const r1 = B.simulate(TA, TB, { seed: 12345, growthA: g5, growthB: g5 });
const r2 = B.simulate(TA, TB, { seed: 12345, growthA: g5, growthB: g5 });
assert(JSON.stringify(r1.events) === JSON.stringify(r2.events), '同种子战斗结果完全一致（确定性）');
let newFieldLeak = 0;
r1.events.forEach(e => (e.results || []).forEach(r => { if (r.reflect || r.cleansed || r.taunt || r.doubleStrike) newFieldLeak++; }));
assert(newFieldLeak === 0, '旧英雄战斗不触发新效果（旧结果不变）');

// 2. 连击 doubleStrike
let ds = 0;
for (let s = 1; s <= 20; s++) {
  const r = B.simulate(['twinblade', 'twinfang', 'lanyu', null, null, null], ['grum', 'ron', null, null, null, null], { seed: s * 31, growthA: g5, growthB: g5 });
  r.events.forEach(e => (e.results || []).forEach(x => { if (x.doubleStrike) ds++; }));
}
assert(ds > 0, '连击触发 ' + ds + ' 次');

// 3. 反伤 reflect
let rf = 0, rfDmg = 0;
for (let s = 1; s <= 10; s++) {
  const r = B.simulate(['thornking', 'bastion', 'linsai', null, null, null], ['kaiser', 'elena', 'yueli', null, null, null], { seed: s * 77, growthA: g5, growthB: g5 });
  r.events.forEach(e => (e.results || []).forEach(x => { if (x.reflect) { rf++; rfDmg += x.reflect.dmg; } }));
}
assert(rf > 0 && rfDmg > 0, '反伤触发 ' + rf + ' 次，累计反伤 ' + rfDmg);

// 4. 嘲讽 skillTaunt：嘲讽后敌方单体攻击命中嘲讽者
let tauntSeen = 0, tauntHits = 0, offTauntHits = 0;
for (let s = 1; s <= 12; s++) {
  const r = B.simulate(['aegis', 'sera', 'lia', null, null, null], ['karl', 'vera', 'nightowl', null, null, null], { seed: s * 101, growthA: g5, growthB: g5 });
  let tauntUntilRound = -1;
  let aegisDead = false; // 嘲讽者阵亡后嘲讽失效（2026-12-04 补：拉档后 seed101 中 aegis 阵亡暴露此口径）
  const aegisUid = r.events[0].units.find(u => u.heroId === 'aegis').uid;
  r.events.forEach(e => {
    if (e.type !== 'action') return;
    (e.results || []).forEach(x => { if (x.taunt) { tauntSeen++; tauntUntilRound = e.round + x.taunt - 1; } if (x.uid === aegisUid && x.died) aegisDead = true; });
    // 敌方单体索敌行动（普攻/damage_single）嘲讽期内应打 aegis；damage_lowest 为定向刺杀不受嘲讽
    const actor = r.events[0].units.find(u => u.uid === e.uid);
    const isLowestSkill = e.action === 'skill' && actor && actor.skill && actor.skill.kind === 'damage_lowest';
    if (e.uid[0] === 'B' && e.round <= tauntUntilRound && !isLowestSkill && !aegisDead) {
      const dmgRes = (e.results || []).filter(x => x.dmg !== undefined);
      if (dmgRes.length === 1) {
        if (dmgRes[0].uid === aegisUid) tauntHits++;
        else offTauntHits++;
      }
    }
  });
}
assert(tauntSeen > 0, '嘲讽触发 ' + tauntSeen + ' 次');
assert(tauntHits > 0 && offTauntHits === 0, '嘲讽期内敌方单体攻击全部命中嘲讽者（命中 ' + tauntHits + ' / 脱靶 ' + offTauntHits + '）');

// 5. 净化 skillCleanse
let cl = 0;
for (let s = 1; s <= 15; s++) {
  const r = B.simulate(['crystwall', 'ailu', 'bellwarden', null, null, null], ['vera', 'thorn', 'nightowl', null, null, null], { seed: s * 53, growthA: g5, growthB: g5 });
  r.events.forEach(e => (e.results || []).forEach(x => { if (x.cleansed) cl++; }));
}
assert(cl > 0, '净化触发 ' + cl + ' 次');

// 6. 复活队友 revive_ally（含无阵亡时治疗兜底）
let rev = 0, fallbackHeal = 0;
for (let s = 1; s <= 25; s++) {
  const r = B.simulate(['soulguide', 'moying', 'karl', null, null, null], ['kaiser', 'elena', 'yueli', 'verdict', null, null], { seed: s * 89, growthA: g5, growthB: g5 });
  r.events.forEach(e => {
    if (e.action !== 'skill') return;
    const actor = r.events[0].units.find(u => u.uid === e.uid);
    if (!actor || (actor.heroId !== 'soulguide' && actor.heroId !== 'moying')) return;
    (e.results || []).forEach(x => {
      if (x.revived) rev++;
      else if (x.heal !== undefined) fallbackHeal++;
    });
  });
}
assert(rev > 0, '复活队友触发 ' + rev + ' 次');
// 兜底治疗：强队打弱敌（无人阵亡）时复活技能应改为治疗
let fb2 = 0;
for (let s = 1; s <= 10; s++) {
  const r = B.simulate(['soulguide', 'moying', 'grum', 'kaiser', null, null], ['ron', null, null, null, null, null], { seed: s * 61, growthA: g5, growthB: g5 });
  r.events.forEach(e => {
    if (e.action !== 'skill') return;
    const actor = r.events[0].units.find(u => u.uid === e.uid);
    if (!actor || (actor.heroId !== 'soulguide' && actor.heroId !== 'moying')) return;
    (e.results || []).forEach(x => { if (x.heal !== undefined && !x.revived) fb2++; });
  });
}
assert(fb2 > 0, '无阵亡时治疗兜底 ' + fb2 + ' 次');

// 7. 溢疗转盾 overhealShield
let oh = 0;
for (let s = 1; s <= 10; s++) {
  const r = B.simulate(['overflow', 'ailu', 'grum', null, null, null], ['ron', null, null, null, null, null], { seed: s * 37, growthA: g5, growthB: g5 });
  r.events.forEach(e => (e.results || []).forEach(x => { if (x.heal !== undefined && x.shieldGain) oh++; }));
}
assert(oh > 0, '溢疗转盾触发 ' + oh + ' 次');

// 8. 关卡生成池含新英雄 + BOSS 轮换不崩
const seenNew = new Set();
for (let idx = 10; idx < 300; idx++) {
  const st = GD.stageAt(idx);
  st.team.forEach(id => { if (id && !['ron', 'karl', 'lia', 'vera', 'nightowl', 'barok', 'sera', 'thorn', 'yueli', 'grum', 'elena', 'kaiser'].includes(id)) seenNew.add(id); });
  if (st.isBoss) assert(st.bossSlot >= 0 && st.team[st.bossSlot], 'BOSS 关 idx=' + idx + ' 有 BOSS 单位');
}
assert(seenNew.size >= 25, '关卡敌方池覆盖新英雄 ' + seenNew.size + '/30 位');
// 2026-12-02 上阵 6→5 后关卡阵容按 5 人模板重新生成，里程碑 BOSS 按新阵容选位（不再保证旧关卡不变）
const boss50 = GD.stageAt(49);
assert(boss50.isBoss && boss50.team[boss50.bossSlot] === 'kaiser', '第 50 关里程碑 BOSS 为凯撒');
const boss100 = GD.stageAt(99);
assert(boss100.isBoss && boss100.bossSlot >= 0 && boss100.team[boss100.bossSlot], '第 100 关里程碑 BOSS 已选位: ' + boss100.team[boss100.bossSlot]);

console.log('全部新英雄/新效果测试通过');
