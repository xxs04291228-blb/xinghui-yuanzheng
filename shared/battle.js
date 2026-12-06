// 战斗模拟（客户端 PvE 与服务器 PvP 共用同一套逻辑）
// UMD: 浏览器挂 window.Battle，Node 用 module.exports
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./heroes.js'));
  else root.Battle = factory(root.GameData);
})(typeof self !== 'undefined' ? self : this, function (GameData) {
  'use strict';

  var HERO_MAP = GameData.HERO_MAP;

  // 可复现随机数（mulberry32）
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 取某英雄的等级：levels 可为 {heroId: lv} 对象或与 teamIds 平行的数组；缺省 1 级
  function levelOf(levels, teamIds, i, id) {
    if (!levels) return 1;
    var lv = Array.isArray(levels) ? levels[i] : levels[id];
    return GameData.clampLv(lv, GameData.LEVELS.MAX_HERO_LV);
  }

  // 取某英雄的养成数据：growth 可为 {heroId: growth} 对象或与 teamIds 平行的数组；缺省无养成
  function growthOf(growth, teamIds, i, id) {
    if (!growth) return undefined;
    return Array.isArray(growth) ? growth[i] : growth[id];
  }

  // 三排阵型（对齐闪烁之光 3×3 九宫格）：槽位 0-2 前排 / 3-5 中排 / 6-8 后排，上阵 1-5 人任意选位
  // （2026-12-02 用户决定对齐官方 5v5：上阵上限 6→5）
  var TEAM_SLOTS = 9;
  var MAX_DEPLOY = 5;
  var ROW_NAMES = ['front', 'mid', 'back'];
  // 近战：前排优先，前排全灭打中排，再打后排；远程：可打任意排，按排权重随机（每单位 前3/中2/后1，
  // 保留坦克承伤价值，又让后排不再绝对安全）
  var MELEE_CLASSES = { tank: true, warrior: true, assassin: true };
  var RANGED_ROW_WEIGHT = { front: 3, mid: 2, back: 1 };

  function rowOfSlot(slot) {
    return ROW_NAMES[Math.floor(slot / 3)] || 'back';
  }

  // 阵容规整到 9 格：旧两排 6 格 → 前排不变、后排（3-5）映射到后排（6-8），中排空；
  // 9 格清洗非法 id；其他长度按槽位前缀补齐。非法输入返回 null
  function normalizeTeam(team) {
    if (!Array.isArray(team)) return null;
    function clean(v) { return (typeof v === 'string' && HERO_MAP[v]) ? v : null; }
    var out = [];
    var i;
    for (i = 0; i < TEAM_SLOTS; i++) out.push(null);
    if (team.length === 6) {
      for (i = 0; i < 3; i++) out[i] = clean(team[i]);
      for (i = 0; i < 3; i++) out[6 + i] = clean(team[3 + i]);
      return out;
    }
    if (team.length <= TEAM_SLOTS) {
      for (i = 0; i < team.length; i++) out[i] = clean(team[i]);
      return out;
    }
    return null;
  }

  // 与旧 6 格阵容平行的数组（levels/growth 数组形态）同步映射到 9 格下标
  function remapParallel(arr, origLen) {
    if (!Array.isArray(arr) || origLen !== 6) return arr;
    var out = new Array(TEAM_SLOTS);
    for (var i = 0; i < 3; i++) out[i] = arr[i];
    for (var j = 0; j < 3; j++) out[6 + j] = arr[3 + j];
    return out;
  }

  // ---- 被动技能（闪烁之光式：被动1=3星解锁，被动2=5星解锁；数值随技能等级缩放） ----
  // 服务端按清洗后的星级/技能等级在此重算，不信任客户端任何结论
  // G1（Opus 评审）：只有伤害/治疗/护盾/属性加成随技能等级缩放；触发概率、怒气值、复活血量固定
  function scaledFx(fx, skillLv) {
    var m = GameData.skillMultOf(skillLv);
    var out = {};
    Object.keys(fx).forEach(function (k) { out[k] = fx[k]; });
    var noScale = { startEnergy: 1, onKillEnergy: 1, revive: 1 };
    if (noScale[fx.type]) return out;
    ['pct', 'mult', 'spd', 'crit', 'lifesteal', 'critBuff'].forEach(function (k) {
      if (typeof out[k] === 'number') out[k] = Math.round(out[k] * m * 10) / 10;
    });
    return out;
  }
  function passivesOf(hero, star, skillLv) {
    var list = [];
    (hero.passives || []).forEach(function (p, i) {
      var need = i === 0 ? 3 : 5;
      if (star >= need) list.push({ name: p.name, desc: p.desc, fx: scaledFx(p.fx, skillLv) });
    });
    return list;
  }
  function fxOf(u, type) {
    for (var i = 0; i < u.passives.length; i++) if (u.passives[i].fx.type === type) return u.passives[i].fx;
    return null;
  }
  // 专属魂器效果取用（主效果或副效果命中类型即返回；无魂器返回 null，不消耗 rng，旧战斗结果不变）
  function soulFxOf(u, type) {
    if (!u.soul) return null;
    if (u.soul.fx && u.soul.fx.type === type) return u.soul.fx;
    if (u.soul.minor && u.soul.minor.type === type) return u.soul.minor;
    if (u.soul.extra && u.soul.extra.type === type) return u.soul.extra; // 额外效果（2026-12-04 新增第三效果位）
    return null;
  }
  // 有效属性：基础 × (1 + buff/debuff 合计%)；低血增攻在此判定
  function buffPct(u, stat) {
    var s = 0;
    u.buffs.forEach(function (b) { if (b.stat === stat) s += b.pct; });
    return s;
  }
  function effAtk(u) {
    var m = 1 + buffPct(u, 'atk') / 100;
    var lh = fxOf(u, 'lowHpAtk');
    if (lh && u.hp / u.maxHp * 100 < lh.threshold) m *= 1 + lh.pct / 100;
    return u.atk * m;
  }
  function effDef(u) { return u.def * (1 + buffPct(u, 'def') / 100); }
  function effSpd(u) { return u.spd + buffPct(u, 'spd'); }
  function addBuff(u, stat, pct, turns, name) {
    // 同名状态刷新持续时间，不叠加
    for (var i = 0; i < u.buffs.length; i++) {
      if (u.buffs[i].name === name) { u.buffs[i].pct = pct; u.buffs[i].turns = turns; return; }
    }
    u.buffs.push({ stat: stat, pct: pct, turns: turns, name: name });
  }
  function addDot(u, name, pct, turns, srcAtk) {
    // G2：同类 DoT 不叠加，刷新持续时间并取较高数值
    for (var i = 0; i < u.dots.length; i++) {
      if (u.dots[i].name === name) {
        if (pct > u.dots[i].pct) { u.dots[i].pct = pct; u.dots[i].srcAtk = srcAtk; }
        u.dots[i].turns = turns;
        return;
      }
    }
    u.dots.push({ name: name, pct: pct, turns: turns, srcAtk: srcAtk });
  }

  // teamIds: 长度 9 的数组（0-2 前排、3-5 中排、6-8 后排，元素为 heroId 或 null）；
  // 旧 6 格数组自动兼容转换。mult: 属性倍率（PvE 敌方缩放用）
  // levels: 英雄等级（对象或平行数组，可选）；accountLv: 账号等级（可选，全队生命/攻击加成）
  // growth: 养成数据（对象或平行数组，可选；升星/进阶/装备/技能等级，内部统一清洗钳制）
  // starOverride: 无养成数据时使用的星级（PvE 敌方按关卡给被动档位用）
  // mult 可为单值（整队共用）或与 9 格平行的数组（单单位倍率，BOSS 关强化单个敌方单位用）
  function multOf(mult, i) {
    if (Array.isArray(mult)) {
      var m = mult[i];
      return (typeof m === 'number' && m > 0) ? m : 1;
    }
    return mult;
  }
  // 分离倍率（每周 BOSS 用）：statMult 可为整队对象 {hpMult,atkMult,defMult} 或与 9 格平行的数组
  function statMultOf(statMult, i) {
    if (!statMult) return null;
    if (Array.isArray(statMult)) return statMult[i] || null;
    return statMult;
  }

  function buildTeam(teamIds, side, mult, levels, accountLv, growth, starOverride, statMult) {
    var origLen = Array.isArray(teamIds) ? teamIds.length : 0;
    var team = normalizeTeam(teamIds) || [];
    levels = remapParallel(levels, origLen);
    growth = remapParallel(growth, origLen);
    if (Array.isArray(mult)) mult = remapParallel(mult, origLen);
    if (Array.isArray(statMult)) statMult = remapParallel(statMult, origLen);
    var units = [];
    for (var i = 0; i < TEAM_SLOTS; i++) {
      var id = team[i];
      if (!id || !HERO_MAP[id]) continue;
      var h = HERO_MAP[id];
      var lv = levelOf(levels, team, i, id);
      var g = growthOf(growth, team, i, id);
      if (!g && starOverride) g = { star: starOverride };
      var st = GameData.calcStats(h, {
        lv: lv, accountLv: accountLv, mult: multOf(mult, i),
        growth: g,
        hpMult: (statMultOf(statMult, i) || {}).hpMult,
        atkMult: (statMultOf(statMult, i) || {}).atkMult,
        defMult: (statMultOf(statMult, i) || {}).defMult
      });
      var passives = passivesOf(h, st.growth.star, st.growth.skillLv);
      var u = {
        uid: side + i,
        side: side,
        pos: i,
        row: rowOfSlot(i),
        heroId: id,
        level: lv,
        star: st.growth.star,
        tier: st.growth.tier,
        skillLv: st.growth.skillLv,
        name: h.name,
        cls: h.cls,
        quality: h.quality,
        color: h.color,
        maxHp: st.hp,
        hp: st.hp,
        atk: st.atk,
        def: st.def,
        spd: st.spd,
        critRate: st.critRate || 0,
        critDmg: st.critDmg || 0,
        hitRate: st.hitRate || 0,
        dodgeRate: st.dodgeRate || 0,
        energy: st.startEnergy || 0,
        shield: 0,
        stunned: false,
        alive: true,
        buffs: [],
        dots: [],
        revived: false,
        taunt: null, // 嘲讽：{turns, dr} 期间敌方单体攻击强制打自己，自身减伤 dr%
        reviveAllyUsed: false,
        passives: passives,
        skill: {
          name: h.skill.name, kind: h.skill.kind, desc: h.skill.desc, stun: h.skill.stun,
          mustCrit: !!h.skill.mustCrit, // 必定暴击（2026-12-04 新增）
          mult: h.skill.mult * st.skillMult,
          fb: h.skill.fb ? h.skill.fb * st.skillMult : undefined // revive_ally 无阵亡队友时的治疗兜底倍率
        }
      };
      // 常驻被动（属性/开局怒气/暴击等）直接并入基础数值
      passives.forEach(function (p) {
        var fx = p.fx;
        if (fx.type === 'stat') {
          if (fx.stat === 'atk') u.atk = Math.round(u.atk * (1 + fx.pct / 100));
          else if (fx.stat === 'def') u.def = Math.round(u.def * (1 + fx.pct / 100));
          else if (fx.stat === 'hp') { u.maxHp = Math.round(u.maxHp * (1 + fx.pct / 100)); u.hp = u.maxHp; }
          else if (fx.stat === 'crit') u.critRate += fx.pct / 100;
          else if (fx.stat === 'spdCrit') { u.spd += fx.spd; u.critRate += fx.crit / 100; }
          else if (fx.stat === 'critDmg') { u.critRate += fx.crit / 100; u.critDmg += fx.pct / 100; }
          if (fx.lifesteal) u.lifesteal = (u.lifesteal || 0) + fx.lifesteal / 100;
        } else if (fx.type === 'startEnergy') {
          u.energy = Math.min(100, u.energy + fx.v);
        }
      });
      // 专属魂器（2026-12-02 新增）：等级/开关已经过 sanitizeOneGrowth 清洗（服务端同口径），
      // 即时型效果在此并入基础数值；触发型效果（skillDot/skillStun/skillDebuff/skillShield/
      // skillHeal/skillBuff/energyRefund/dmgPct/takenPct/healPct/shieldPct）在行动结算时取用。
      // 无魂器时 soul 为 null，后续全部短路，不消耗 rng，旧战斗结果不变。
      u.soul = (st.growth.soulOn && st.growth.soulLv > 0) ? GameData.soulFxAt(id, st.growth.soulLv) : null;
      if (u.soul) {
        [u.soul.fx, u.soul.minor, u.soul.extra].forEach(function (fx) {
          if (!fx) return;
          if (fx.type === 'statPct') {
            if (fx.stat === 'atk') u.atk = Math.round(u.atk * (1 + fx.v / 100));
            else if (fx.stat === 'def') u.def = Math.round(u.def * (1 + fx.v / 100));
            else if (fx.stat === 'hp') { u.maxHp = Math.round(u.maxHp * (1 + fx.v / 100)); u.hp = u.maxHp; }
            else if (fx.stat === 'crit') u.critRate += fx.v / 100;
            else if (fx.stat === 'critDmg') u.critDmg += fx.v / 100; // 暴伤常驻（2026-12-04 新增）
            else if (fx.stat === 'spd') u.spd += fx.v;
          } else if (fx.type === 'startEnergy') {
            u.energy = Math.min(100, u.energy + fx.v);
          } else if (fx.type === 'skillMult') {
            u.skill.mult = u.skill.mult * (1 + fx.v / 100);
            if (u.skill.fb) u.skill.fb = u.skill.fb * (1 + fx.v / 100);
          } else if (fx.type === 'passiveAmp' || fx.type === 'passiveChance') {
            var target = u.passives[fx.idx || 0]; // 被动未解锁（星级不足）时无此被动，放大不生效
            if (target) {
              if (fx.type === 'passiveChance') {
                if (typeof target.fx.chance === 'number') target.fx.chance = Math.min(95, target.fx.chance + fx.v);
              } else {
                ['pct', 'mult', 'spd', 'crit', 'lifesteal', 'critBuff', 'v', 'dr', 'energy'].forEach(function (k) {
                  if (typeof target.fx[k] === 'number') target.fx[k] = Math.round(target.fx[k] * (1 + fx.v / 100) * 10) / 10;
                });
              }
            }
          }
        });
      }
      // G4：开局怒气总和上限 50（装备开局怒气 + 被动 + 魂器合计）
      u.energy = Math.min(50, u.energy);
      units.push(u);
    }
    // 全队光环被动（teamStat）：对本队全体生效
    var auras = [];
    units.forEach(function (uu) {
      uu.passives.forEach(function (p) { if (p.fx.type === 'teamStat') auras.push(p.fx); });
    });
    auras.forEach(function (fx) {
      units.forEach(function (uu) {
        if (fx.stat === 'atk') uu.atk = Math.round(uu.atk * (1 + fx.pct / 100));
        else if (fx.stat === 'def') uu.def = Math.round(uu.def * (1 + fx.pct / 100));
        else if (fx.stat === 'hp') { uu.maxHp = Math.round(uu.maxHp * (1 + fx.pct / 100)); uu.hp = uu.maxHp; }
      });
    });
    return units;
  }

  function aliveOf(units, side) {
    return units.filter(function (u) { return u.side === side && u.alive; });
  }

  // 索敌：近战打最靠前的非空排（前→中→后）；远程按排权重（前3/中2/后1 每单位）随机任意排
  function pickTarget(rng, units, foeSide, attacker) {
    var foes = aliveOf(units, foeSide);
    if (!foes.length) return null;
    // 嘲讽：敌方有嘲讽单位时单体攻击强制打嘲讽者（不消耗 rng）
    for (var ti = 0; ti < foes.length; ti++) if (foes[ti].taunt && foes[ti].taunt.turns > 0) return foes[ti];
    if (attacker && !MELEE_CLASSES[attacker.cls]) {
      var total = 0;
      foes.forEach(function (u) { total += RANGED_ROW_WEIGHT[u.row] || 1; });
      var roll = rng() * total;
      for (var i = 0; i < foes.length; i++) {
        roll -= RANGED_ROW_WEIGHT[foes[i].row] || 1;
        if (roll < 0) return foes[i];
      }
      return foes[foes.length - 1];
    }
    for (var r = 0; r < ROW_NAMES.length; r++) {
      var pool = foes.filter(function (u) { return u.row === ROW_NAMES[r]; });
      if (pool.length) return pool[Math.floor(rng() * pool.length)];
    }
    return foes[Math.floor(rng() * foes.length)];
  }

  function pickLowest(units, side) {
    var list = aliveOf(units, side);
    if (!list.length) return null;
    list.sort(function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); });
    return list[0];
  }

  // 死亡处理：有复活被动且未用过则复活一次（复活血量固定不缩放，复活后怒气清零）
  function tryRevive(u) {
    var fx = fxOf(u, 'revive');
    if (!fx || u.revived) return false;
    u.revived = true;
    u.alive = true;
    u.hp = Math.max(1, Math.round(u.maxHp * fx.pct / 100));
    u.energy = 0;
    u.stunned = false;
    return true;
  }
  // G3：眩晕免疫（眩晕结束后 1 回合免控；PvP 第 1 回合双方免控由 simulate 注入 roundImmune）
  function canStun(u) { return !u.stunImmune && !u.roundImmune; }

  function dealDamage(rng, attacker, target, mult, opts) {
    opts = opts || {};
    // 闪避：目标闪避 - 攻击者命中，钳制 0-25%；双方都无命中/闪避时不消耗 rng（旧战斗结果不变）
    if (target.dodgeRate > 0 || attacker.hitRate > 0) {
      var miss = Math.max(0, Math.min(0.25, target.dodgeRate - attacker.hitRate));
      if (miss > 0 && rng() < miss) {
        target.energy = Math.min(100, target.energy + 5);
        return { uid: target.uid, dmg: 0, dodged: true, hpAfter: target.hp, shieldAfter: target.shield, energyAfter: target.energy, died: false };
      }
    }
    var raw = effAtk(attacker) * mult - effDef(target) * 0.5;
    var dmg = Math.max(1, Math.round(raw * (0.9 + rng() * 0.2)));
    // 斩杀（execute 被动）：目标低血时增伤
    var ex = fxOf(attacker, 'execute');
    if (ex && target.hp / target.maxHp * 100 < ex.threshold) dmg = Math.round(dmg * (1 + ex.pct / 100));
    // 暴击（装备/被动提供暴击率时触发；暴击倍率 = 150% + 暴击伤害加成 + 暴伤 buff%；无暴击时不消耗 rng）
    // mustCrit（技能必定暴击，2026-12-04 新增）：不消耗 rng，仍可被闪避（闪避判定在上方先行）
    var crit = false;
    var critRate = attacker.critRate + buffPct(attacker, 'crit') / 100;
    if (opts.mustCrit || (critRate > 0 && rng() < critRate)) {
      crit = true;
      var critMult = 1.5 + (attacker.critDmg || 0) + buffPct(attacker, 'critDmg') / 100;
      // 魂器：斩杀暴伤（execCritDmg，2026-12-04 新增）——目标生命低于阈值时暴伤额外 +v%
      var ec = soulFxOf(attacker, 'execCritDmg');
      if (ec && target.hp / target.maxHp * 100 < (ec.threshold || 35)) critMult += ec.v / 100;
      dmg = Math.round(dmg * critMult);
    }
    // 魂器：造成伤害 +v%（dmgPct）
    var soulDmg = soulFxOf(attacker, 'dmgPct');
    if (soulDmg) dmg = Math.round(dmg * (1 + soulDmg.v / 100));
    // 嘲讽减伤：嘲讽期间自身受到伤害 -dr%（护盾吸收前结算）
    if (target.taunt && target.taunt.turns > 0 && target.taunt.dr > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - target.taunt.dr / 100)));
    }
    // 魂器：受到伤害 -v%（takenPct，护盾吸收前结算）
    var soulTaken = soulFxOf(target, 'takenPct');
    if (soulTaken) dmg = Math.max(1, Math.round(dmg * (1 - soulTaken.v / 100)));
    var absorbed = 0;
    if (target.shield > 0) {
      absorbed = Math.min(target.shield, dmg);
      target.shield -= absorbed;
      dmg -= absorbed;
    }
    target.hp -= dmg;
    var energyGain = 10;
    var oh = fxOf(target, 'onHitShield');
    if (oh) energyGain += oh.energy || 0;
    target.energy = Math.min(100, target.energy + energyGain);
    var died = false, revived = false;
    if (target.hp <= 0) {
      target.hp = 0; target.alive = false; died = true;
      if (tryRevive(target)) { died = false; revived = true; }
    }
    var res = { uid: target.uid, dmg: dmg, absorbed: absorbed, crit: crit, hpAfter: target.hp, shieldAfter: target.shield, energyAfter: target.energy, died: died };
    if (revived) res.revived = true;
    // 吸血（lifesteal 被动/装备词条并入 u.lifesteal；G6：只对直接伤害生效，单英雄总上限 30%）
    var ls = Math.min(0.30, (attacker.lifesteal || 0) + ((fxOf(attacker, 'lifesteal') || {}).pct || 0) / 100);
    if (ls > 0 && attacker.alive && dmg + absorbed > 0) {
      var healAmt = Math.min(attacker.maxHp - attacker.hp, Math.round((dmg + absorbed) * ls));
      if (healAmt > 0) { attacker.hp += healAmt; res.lifesteal = { uid: attacker.uid, heal: healAmt, hpAfter: attacker.hp }; }
    }
    // 反伤（reflect 被动）：反弹所受直接伤害（含护盾吸收部分）的 pct%，单次上限=自身攻击×1.0，不暴击/不触发吸血/不递归
    var rf = fxOf(target, 'reflect');
    if (rf && !opts.noReflect && attacker.alive && dmg + absorbed > 0) {
      var reflected = Math.min(Math.round((dmg + absorbed) * rf.pct / 100), Math.round(effAtk(target) * 1.0));
      if (reflected > 0) {
        var rAbs = 0;
        if (attacker.shield > 0) { rAbs = Math.min(attacker.shield, reflected); attacker.shield -= rAbs; reflected -= rAbs; }
        attacker.hp -= reflected;
        var rDied = false, rRevived = false;
        if (attacker.hp <= 0) { attacker.hp = 0; attacker.alive = false; rDied = true; if (tryRevive(attacker)) { rDied = false; rRevived = true; } }
        res.reflect = { uid: attacker.uid, dmg: reflected, absorbed: rAbs, hpAfter: attacker.hp, shieldAfter: attacker.shield, died: rDied };
        if (rRevived) res.reflect.revived = true;
      }
    }
    // 命中触发：持续伤害 / 眩晕
    if (target.alive) {
      var dot = fxOf(attacker, 'dotOnHit');
      if (dot && rng() < dot.chance / 100) {
        addDot(target, dot.dotName, dot.pct, dot.turns, effAtk(attacker));
        res.dot = { name: dot.dotName, turns: dot.turns };
      }
      var st = fxOf(attacker, 'stunOnHit');
      if (st && canStun(target) && rng() < st.chance / 100) { target.stunned = true; res.stunned = true; }
      if (opts.skillStunDot) {
        var sd = opts.skillStunDot;
        if (canStun(target) && rng() < sd.chance / 100) { target.stunned = true; res.stunned = true; }
        addDot(target, sd.dotName, sd.pct, sd.turns, effAtk(attacker));
        res.dot = { name: sd.dotName, turns: sd.turns };
      }
      // 魂器：怒气技能附加持续伤害/眩晕（仅技能命中时经 opts 传入；无魂器不消耗 rng）
      if (opts.soulSkill) {
        var ss = opts.soulSkill;
        if (ss.dot) {
          addDot(target, ss.dot.dotName, ss.dot.pct, ss.dot.turns, effAtk(attacker));
          res.soulDot = { name: ss.dot.dotName, turns: ss.dot.turns };
        }
        if (ss.stunChance && canStun(target) && rng() < ss.stunChance / 100) { target.stunned = true; res.soulStun = true; }
      }
      // 受击套盾（坚韧）
      if (oh && rng() < oh.chance / 100) {
        var shAmt = Math.round(effAtk(target) * oh.mult);
        target.shield = Math.max(target.shield, shAmt);
        res.selfShield = shAmt;
        res.shieldAfter = target.shield;
      }
    }
    // 击杀回怒（G5：每次行动至多触发 1 次；触发复活不算击杀——died 已为 false）
    if (died && !attacker._keUsed) {
      var ok = fxOf(attacker, 'onKillEnergy');
      if (ok) {
        attacker._keUsed = true;
        attacker.energy = Math.min(100, attacker.energy + ok.v);
        var okName = (attacker.passives.filter(function (p) { return p.fx === ok; })[0] || {}).name || '击杀增益';
        if (ok.critBuff) addBuff(attacker, 'crit', ok.critBuff, ok.critBuffTurns || 2, okName);
        // 击杀暴伤增益（2026-12-04 新增，尧均 P2）：critDmgBuff 为暴击伤害 +%，与 P1 异名叠加
        if (ok.critDmgBuff) addBuff(attacker, 'critDmg', ok.critDmgBuff, ok.critDmgBuffTurns || 2, okName);
      }
    }
    return res;
  }

  function healTarget(healer, target, mult) {
    var hb = fxOf(healer, 'healBonus');
    var amount = Math.round(effAtk(healer) * mult * (hb ? 1 + hb.pct / 100 : 1));
    var soulHeal = soulFxOf(healer, 'healPct'); // 魂器：治疗量 +v%
    if (soulHeal) amount = Math.round(amount * (1 + soulHeal.v / 100));
    var before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + amount);
    var res = { uid: target.uid, heal: target.hp - before, hpAfter: target.hp, shieldAfter: target.shield, energyAfter: target.energy, died: false };
    // 溢疗转盾（overhealShield 被动，治疗者或目标持有均可）：溢出量 pct% 转护盾，上限=目标最大生命×20%
    var oh = fxOf(healer, 'overhealShield') || fxOf(target, 'overhealShield');
    var overflow = amount - (target.hp - before);
    if (oh && overflow > 0) {
      var gain = Math.min(Math.round(overflow * oh.pct / 100), Math.round(target.maxHp * 0.2));
      if (gain > 0) {
        target.shield = Math.max(target.shield, gain);
        res.shieldGain = gain;
        res.shieldAfter = target.shield;
      }
    }
    return res;
  }

  function shieldTarget(caster, target, mult) {
    var amount = Math.round(effAtk(caster) * mult);
    var soulShield = soulFxOf(caster, 'shieldPct'); // 魂器：护盾量 +v%
    if (soulShield) amount = Math.round(amount * (1 + soulShield.v / 100));
    target.shield = Math.max(target.shield, amount);
    return { uid: target.uid, shieldGain: amount, hpAfter: target.hp, shieldAfter: target.shield, energyAfter: target.energy, died: false };
  }

  // 主模拟：返回 { events, winner: 'A'|'B'|'draw', rounds }
  // events[0] 为 start（含双方初始单位快照），之后每条为一次行动，末条为 end
  function simulate(teamAIds, teamBIds, opts) {
    opts = opts || {};
    var rng = makeRng(opts.seed || 12345);
    var units = buildTeam(teamAIds, 'A', opts.multA, opts.levelsA, opts.accountLvA, opts.growthA, opts.starA, opts.statMultA)
      .concat(buildTeam(teamBIds, 'B', opts.multB, opts.levelsB, opts.accountLvB, opts.growthB, opts.starB, opts.statMultB));
    // BOSS 标记（仅表现层：标识/专属血条/体型放大，不改变任何战斗规则；PvP 不传 bossB 不受影响）
    if (typeof opts.bossB === 'number') {
      units.forEach(function (u) { if (u.side === 'B' && u.pos === opts.bossB) u.boss = true; });
    }
    // PvP 先手平衡（Opus 评审）：后手方（B）全体开局怒气补偿（受 G4 上限 50 约束）。
    // Opus 原案 +15 与同速随机排序叠加后实测后手胜率 85%（过补偿），6v6 时按其 50-55% 目标调至 +4（实测先手 53%）。
    // 2026-12-02 上阵 6→5：Opus 建议 +5，但 5v5 镜像 1000 局实测 +1 起即跨怒气断点过补偿（A 胜 40%），
    // +0 时各阵容/等级 A 胜 47.5-48.4%（最接近 50%），故补偿取 0（保留机制，后续版本可再调）。
    if (opts.isPvp) {
      units.forEach(function (u) { if (u.side === 'B') u.energy = Math.min(50, u.energy + 0); });
    }
    var events = [{
      type: 'start',
      units: units.map(function (u) {
        return { uid: u.uid, side: u.side, pos: u.pos, row: u.row, heroId: u.heroId, level: u.level, star: u.star, tier: u.tier, skillLv: u.skillLv, name: u.name, cls: u.cls, quality: u.quality, color: u.color, maxHp: u.maxHp, hp: u.hp, atk: u.atk, def: u.def, spd: u.spd, energy: u.energy, shield: 0, boss: !!u.boss, soul: u.soul ? { name: u.soul.name, lv: u.soul.lv } : null, passives: u.passives.map(function (p) { return p.name; }), skill: { name: u.skill.name, kind: u.skill.kind, mult: u.skill.mult, desc: u.skill.desc } };
      })
    }];

    var MAX_ROUNDS = 30;
    var winner = null;
    var round = 0;

    function sideAlive(side) { return units.some(function (u) { return u.side === side && u.alive; }); }

    while (!winner && round < MAX_ROUNDS) {
      round++;
      // G3：PvP 第 1 回合双方免控
      units.forEach(function (uu) { uu.roundImmune = !!(opts.isPvp && round === 1); });
      // 出手顺序：速度降序，同速时每单位单独随机（种子 rng，确定性不变）
      var order = units.filter(function (u) { return u.alive; })
        .map(function (u) { return { u: u, key: effSpd(u) + rng() * 0.5 }; })
        .sort(function (a, b) { return b.key - a.key; })
        .map(function (x) { return x.u; });

      for (var k = 0; k < order.length; k++) {
        var u = order[k];
        if (!u.alive) continue;
        if (!sideAlive('A') || !sideAlive('B')) break;
        var foeSide = u.side === 'A' ? 'B' : 'A';

        // 回合开始状态结算：持续伤害（无视防御/护盾）+ 回复被动
        var tickResults = [];
        u.dots.forEach(function (d) {
          if (!u.alive) return;
          var dmg = Math.max(1, Math.round(d.srcAtk * d.pct / 100));
          u.hp -= dmg;
          var died = false, revived = false;
          if (u.hp <= 0) { u.hp = 0; u.alive = false; died = true; if (tryRevive(u)) { died = false; revived = true; } }
          var tr = { uid: u.uid, dmg: dmg, dotTick: d.name, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: died };
          if (revived) tr.revived = true;
          tickResults.push(tr);
        });
        var regenFx = fxOf(u, 'regen');
        if (u.alive && regenFx && u.hp < u.maxHp) {
          var healAmt = Math.min(u.maxHp - u.hp, Math.round(u.maxHp * regenFx.pct / 100));
          if (healAmt > 0) {
            u.hp += healAmt;
            tickResults.push({ uid: u.uid, heal: healAmt, regen: true, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: false });
          }
        }
        if (tickResults.length) events.push({ type: 'status_tick', uid: u.uid, round: round, results: tickResults });
        if (!u.alive) continue;

        if (u.stunned) {
          u.stunned = false;
          u.stunImmune = 1; // G3：眩晕结束后获得 1 回合免控
          events.push({ type: 'stun_skip', uid: u.uid, round: round });
          continue;
        }
        u._keUsed = false; // G5：击杀回怒每次行动至多 1 次

        var useSkill = u.energy >= 100;
        var results = [];
        var skillName = null;

        if (useSkill) {
          u.energy = 0;
          skillName = u.skill.name;
          var sk = u.skill;
          var targets = [];
          if (sk.kind === 'damage_single') {
            var t1 = pickTarget(rng, units, foeSide, u); if (t1) targets = [t1];
          } else if (sk.kind === 'damage_lowest') {
            var t2 = pickLowest(units, foeSide); if (t2) targets = [t2];
          } else if (sk.kind === 'damage_all') {
            targets = aliveOf(units, foeSide);
          } else if (sk.kind === 'heal_single') {
            var t3 = pickLowest(units, u.side); if (t3) targets = [t3];
          } else if (sk.kind === 'heal_all' || sk.kind === 'shield_all') {
            targets = aliveOf(units, u.side);
          } else if (sk.kind === 'shield_self') {
            targets = [u];
          } else if (sk.kind === 'revive_ally') {
            // 复活队友：每场每名施法者至多 1 次；无阵亡队友时改为治疗生命最低队友
            var dead = units.filter(function (x) { return x.side === u.side && !x.alive; });
            if (dead.length && !u.reviveAllyUsed) targets = [dead[0]];
            else { var t4 = pickLowest(units, u.side); if (t4) targets = [t4]; }
          }
          var skillStunDot = fxOf(u, 'skillStunDot');
          // 魂器：怒气技能附加持续伤害/眩晕（随技能命中结算）
          var soulDotFx = soulFxOf(u, 'skillDot');
          var soulStunFx = soulFxOf(u, 'skillStun');
          var soulSkill = (soulDotFx || soulStunFx) ? {
            dot: soulDotFx ? { dotName: soulDotFx.dotName, pct: soulDotFx.v, turns: soulDotFx.turns } : null,
            stunChance: soulStunFx ? soulStunFx.v : 0
          } : null;
          targets.forEach(function (t) {
            var r;
            if (sk.kind.indexOf('damage') === 0) {
              r = dealDamage(rng, u, t, sk.mult, { skillStunDot: skillStunDot, soulSkill: soulSkill, mustCrit: !!sk.mustCrit });
              if (sk.stun && t.alive && canStun(t)) { t.stunned = true; r.stunned = true; }
            } else if (sk.kind === 'revive_ally' && !t.alive) {
              u.reviveAllyUsed = true;
              t.alive = true;
              t.hp = Math.max(1, Math.round(t.maxHp * sk.mult));
              t.energy = 0;
              t.stunned = false;
              t.dots = [];
              t.buffs = [];
              t.taunt = null;
              r = { uid: t.uid, revived: true, heal: t.hp, hpAfter: t.hp, shieldAfter: t.shield, energyAfter: 0, died: false };
            } else if (sk.kind === 'revive_ally') {
              r = healTarget(u, t, sk.fb || 2.0);
            } else if (sk.kind.indexOf('heal') === 0) {
              r = healTarget(u, t, sk.mult);
            } else {
              r = shieldTarget(u, t, sk.mult);
            }
            results.push(r);
          });
          // 技能附加被动：增益 / 全队护盾 / 全体减益
          var sb = fxOf(u, 'skillBuff');
          if (sb) {
            var buffTargets = sb.target === 'allies' ? aliveOf(units, u.side) : [u];
            buffTargets.forEach(function (t) {
              addBuff(t, sb.stat, sb.pct, sb.turns, u.passives.filter(function (p) { return p.fx === sb; })[0].name);
              results.push({ uid: t.uid, buff: { stat: sb.stat, pct: sb.pct, turns: sb.turns }, hpAfter: t.hp, shieldAfter: t.shield, energyAfter: t.energy, died: false });
            });
          }
          var ssa = fxOf(u, 'skillShieldAllies');
          if (ssa) {
            aliveOf(units, u.side).forEach(function (t) { results.push(shieldTarget(u, t, ssa.mult)); });
          }
          var sda = fxOf(u, 'skillDebuffAll');
          if (sda) {
            aliveOf(units, foeSide).forEach(function (t) {
              addBuff(t, sda.stat, -sda.pct, sda.turns, '雷霆领域');
              results.push({ uid: t.uid, debuff: { stat: sda.stat, pct: sda.pct, turns: sda.turns }, hpAfter: t.hp, shieldAfter: t.shield, energyAfter: t.energy, died: false });
            });
          }
          // 净化：清除全队减益（pct<0）与持续伤害
          if (fxOf(u, 'skillCleanse')) {
            aliveOf(units, u.side).forEach(function (t) {
              var had = t.dots.length > 0 || t.buffs.some(function (b) { return b.pct < 0; });
              if (!had) return;
              t.buffs = t.buffs.filter(function (b) { return b.pct >= 0; });
              t.dots = [];
              results.push({ uid: t.uid, cleansed: true, hpAfter: t.hp, shieldAfter: t.shield, energyAfter: t.energy, died: false });
            });
          }
          // 嘲讽：敌方单体攻击强制打自己，期间减伤 dr%
          var stn = fxOf(u, 'skillTaunt');
          if (stn) {
            u.taunt = { turns: stn.turns, dr: stn.dr || 0 };
            results.push({ uid: u.uid, taunt: stn.turns, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: false });
          }
          // 魂器：释放技能后附加效果（减益/护盾/治疗/增益/回怒），结果带 soul 标记供表现层闪光
          var sDebuff = soulFxOf(u, 'skillDebuff');
          if (sDebuff) {
            aliveOf(units, foeSide).forEach(function (t) {
              addBuff(t, sDebuff.stat, -sDebuff.v, sDebuff.turns, '魂器·' + u.soul.name);
              results.push({ uid: t.uid, debuff: { stat: sDebuff.stat, pct: sDebuff.v, turns: sDebuff.turns }, soul: true, hpAfter: t.hp, shieldAfter: t.shield, energyAfter: t.energy, died: false });
            });
          }
          var sShield = soulFxOf(u, 'skillShield');
          if (sShield) {
            var shTargets = sShield.target === 'allies' ? aliveOf(units, u.side) : [u];
            shTargets.forEach(function (t) { var r = shieldTarget(u, t, sShield.v); r.soul = true; results.push(r); });
          }
          var sHeal = soulFxOf(u, 'skillHeal');
          if (sHeal) {
            var ht = pickLowest(units, u.side);
            if (ht) { var hr = healTarget(u, ht, sHeal.v); hr.soul = true; results.push(hr); }
          }
          var sBuff = soulFxOf(u, 'skillBuff');
          if (sBuff) {
            addBuff(u, sBuff.stat, sBuff.v, sBuff.turns, '魂器·' + u.soul.name);
            results.push({ uid: u.uid, buff: { stat: sBuff.stat, pct: sBuff.v, turns: sBuff.turns }, soul: true, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: false });
          }
          var sRefund = soulFxOf(u, 'energyRefund');
          if (sRefund) {
            u.energy = Math.min(100, u.energy + sRefund.v);
            results.push({ uid: u.uid, soulRefund: sRefund.v, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: false });
          }
        } else {
          var target = pickTarget(rng, units, foeSide, u);
          if (target) {
            var r0 = dealDamage(rng, u, target, 1.0);
            results.push(r0);
            // 连击（doubleStrike 被动）：概率追加一次低倍率攻击；追加段不给双方加怒（dealDamage 内受击+10 仍生效，攻击者怒气在下方统一 +45 不变）
            var ds = fxOf(u, 'doubleStrike');
            if (ds && target.alive && u.alive && rng() < ds.chance / 100) {
              var r2 = dealDamage(rng, u, target, ds.mult);
              r2.doubleStrike = true;
              results.push(r2);
            }
            // 普攻命中增益（onHitBuff 被动，2026-12-04 新增，尧均 P1「鸮目」）：主段命中（未闪避）后自身获得增益
            var ohb = fxOf(u, 'onHitBuff');
            if (ohb && !r0.dodged && u.alive) {
              var ohbName = (u.passives.filter(function (p) { return p.fx === ohb; })[0] || {}).name || '增益';
              addBuff(u, ohb.stat, ohb.pct, ohb.turns, ohbName);
              results.push({ uid: u.uid, buff: { stat: ohb.stat, pct: ohb.pct, turns: ohb.turns }, hpAfter: u.hp, shieldAfter: u.shield, energyAfter: u.energy, died: false });
            }
          }
          u.energy = Math.min(100, u.energy + 45);
        }

        events.push({
          type: 'action',
          round: round,
          uid: u.uid,
          action: useSkill ? 'skill' : 'attack',
          skillName: skillName,
          energyAfter: u.energy,
          results: results
        });
      }

      // 回合结束：状态持续时间递减
      units.forEach(function (uu) {
        uu.buffs = uu.buffs.filter(function (b) { b.turns--; return b.turns > 0; });
        uu.dots = uu.dots.filter(function (d) { d.turns--; return d.turns > 0; });
        if (uu.stunImmune) uu.stunImmune--;
        if (uu.taunt) { uu.taunt.turns--; if (uu.taunt.turns <= 0) uu.taunt = null; }
      });

      if (!sideAlive('A') && !sideAlive('B')) winner = 'draw';
      else if (!sideAlive('A')) winner = 'B';
      else if (!sideAlive('B')) winner = 'A';
    }

    if (!winner) {
      var hpA = aliveOf(units, 'A').reduce(function (s, u) { return s + u.hp / u.maxHp; }, 0);
      var hpB = aliveOf(units, 'B').reduce(function (s, u) { return s + u.hp / u.maxHp; }, 0);
      winner = hpA === hpB ? 'draw' : (hpA > hpB ? 'A' : 'B');
    }

    events.push({ type: 'end', winner: winner, rounds: round });
    return { events: events, winner: winner, rounds: round };
  }

  // 校验阵容：9 格（旧 6 格自动转换后校验），上阵 1-5 名，heroId 合法且不重复
  function validTeam(teamIds) {
    var team = normalizeTeam(teamIds);
    if (!team) return false;
    var seen = {};
    var count = 0;
    for (var i = 0; i < TEAM_SLOTS; i++) {
      var id = team[i];
      if (id === null || id === undefined) continue;
      if (!HERO_MAP[id] || seen[id]) return false;
      seen[id] = true; count++;
    }
    return count >= 1 && count <= MAX_DEPLOY;
  }

  // 阵容截断到上阵上限：按格位顺序保留前 MAX_DEPLOY 名（重复/非法 id 清除）。
  // 老版本客户端上报 6 人阵容时服务端用此截断（下阵者英雄本体不受影响）；非法输入返回 null
  function trimTeam(teamIds) {
    var team = normalizeTeam(teamIds);
    if (!team) return null;
    var seen = {};
    var count = 0;
    return team.map(function (id) {
      if (!id || seen[id] || count >= MAX_DEPLOY) return null;
      seen[id] = true; count++;
      return id;
    });
  }

  // 随机阵容（AI 练手用）：随机 5 名不重复英雄，按职业顺位布入三排（前2 / 中1 / 后2）
  var CLASS_RANK = { tank: 0, warrior: 1, assassin: 2, mage: 3, priest: 4, archer: 5 };
  var AUTO_SLOTS = [0, 1, 3, 6, 7]; // 前2 / 中1 / 后2
  function randomTeam(rng) {
    rng = rng || Math.random;
    var ids = GameData.HEROES.map(function (h) { return h.id; });
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    }
    var picked = ids.slice(0, MAX_DEPLOY).sort(function (a, b) {
      return CLASS_RANK[HERO_MAP[a].cls] - CLASS_RANK[HERO_MAP[b].cls];
    });
    var team = [];
    for (var k = 0; k < TEAM_SLOTS; k++) team.push(null);
    picked.forEach(function (id, idx) { team[AUTO_SLOTS[idx]] = id; });
    return team;
  }

  return {
    simulate: simulate,
    buildTeam: buildTeam,
    validTeam: validTeam,
    trimTeam: trimTeam,
    randomTeam: randomTeam,
    normalizeTeam: normalizeTeam,
    rowOfSlot: rowOfSlot,
    makeRng: makeRng,
    passivesOf: passivesOf,
    MAX_DEPLOY: MAX_DEPLOY
  };
});
