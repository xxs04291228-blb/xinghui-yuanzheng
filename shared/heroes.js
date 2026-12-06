// 英雄数据与关卡配置（客户端与服务器共享）
// UMD: 浏览器挂 window.GameData，Node 用 module.exports
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 品质: common 普通 / rare 稀有 / epic 史诗 / legend 传说
  // 职业: tank 坦克 / warrior 战士 / mage 法师 / archer 射手 / assassin 刺客 / priest 牧师
  // 阵营: 王国 / 森野 / 圣光 / 奥术 / 暗影 / 荒野 / 矮人 / 精灵 / 龙裔（展示用）
  // skill.kind: damage_single(单体,前排优先) damage_lowest(单体,最低血量) damage_all(全体)
  //             heal_single(治疗最低血量队友) heal_all(群体治疗) shield_self(自身护盾) shield_all(群体护盾)
  // skill.stun: 命中后眩晕回合数；skill.mustCrit: 必定暴击（2026-12-04 新增，仍可被闪避）
  // passives: [被动1(3星解锁), 被动2(5星解锁)]，fx 为引擎效果描述，数值随技能等级缩放（skillMultOf）
  // fx.type: stat(常驻属性%) teamStat(全队光环%) startEnergy(开局怒气) healBonus(治疗加成%)
  //   lifesteal(吸血%) regen(每回合回血%上限) onKillEnergy(击杀回怒) onHitEnergy(受击回怒)
  //   onHitShield(受击概率套盾) dotOnHit(概率持续伤害) stunOnHit(概率眩晕) debuffOnHit(概率降属性)
  //   skillBuff(放技能后增益) skillShieldAllies(放技能给全队套盾) skillDebuffAll(放技能降全体敌属性)
  //   skillStun(技能概率眩晕) skillDot(技能附带持续伤害) revive(复活一次) lowHpAtk(低血增攻) execute(斩杀增伤)
  //   onHitBuff(普攻命中后自身增益，2026-12-04 新增；stat 可为 critDmg 暴伤)
  //   onKillEnergy 附带 critDmgBuff/critDmgBuffTurns：击杀后暴伤增益（2026-12-04 新增）
  var HEROES = [
    { id: 'ron',    name: '铁壁·罗恩',     cls: 'tank',     quality: 'common', faction: '王国', hp: 1120, atk: 72, def: 84, spd: 81,
      skill: { name: '盾墙', kind: 'shield_self', mult: 3.0, desc: '为自己套上可吸收 300% 攻击力伤害的护盾。' },
      passives: [
        { name: '铁壁', desc: '防御 +12%。', fx: { type: 'stat', stat: 'def', pct: 12 } },
        { name: '不屈', desc: '受到致命伤害时复活一次，回复 30% 生命。', fx: { type: 'revive', pct: 30 } }
      ],
      color: '#8a94a6', desc: '王国边境的守夜人，盾牌从未离开过手臂。' },
    { id: 'karl',   name: '疾风·卡尔',     cls: 'archer',   quality: 'common', faction: '森野', hp: 630, atk: 111, def: 39, spd: 130,
      skill: { name: '连珠箭', kind: 'damage_single', mult: 2.2, desc: '对单体敌人造成 220% 攻击力的伤害。' },
      passives: [
        { name: '疾风步', desc: '速度 +8，暴击率 +8%。', fx: { type: 'stat', stat: 'spdCrit', spd: 8, crit: 8 } },
        { name: '穿云', desc: '击杀敌人时回复 40 点怒气。', fx: { type: 'onKillEnergy', v: 40 } }
      ],
      color: '#7fb069', desc: '林间猎手，出手快得像一阵风。' },
    { id: 'lia',    name: '见习牧师·莉亚', cls: 'priest',   quality: 'common', faction: '圣光', hp: 665, atk: 78, def: 42, spd: 95,
      skill: { name: '微光治愈', kind: 'heal_single', mult: 2.5, desc: '治疗生命最低的队友，回复 250% 攻击力的生命。' },
      passives: [
        { name: '圣洁', desc: '治疗量 +15%。', fx: { type: 'healBonus', pct: 15 } },
        { name: '晨光', desc: '每回合回复自身 4% 生命上限。', fx: { type: 'regen', pct: 4 } }
      ],
      color: '#f2d492', desc: '刚离开修道院，口袋里装满绷带和薄荷糖。' },

    { id: 'vera',   name: '烈焰·薇拉',     cls: 'mage',     quality: 'rare',   faction: '奥术', hp: 754, atk: 168, def: 41, spd: 104,
      skill: { name: '火球术', kind: 'damage_single', mult: 2.4, desc: '对单体敌人造成 240% 攻击力的火焰伤害。' },
      passives: [
        { name: '余烬', desc: '攻击有 40% 概率使目标灼烧，每回合受到 25% 攻击力的伤害，持续 2 回合。', fx: { type: 'dotOnHit', chance: 40, pct: 25, turns: 2, dotName: '灼烧' } },
        { name: '爆燃', desc: '释放怒气技能后，自身攻击 +20%，持续 2 回合。', fx: { type: 'skillBuff', stat: 'atk', pct: 20, turns: 2, target: 'self' } }
      ],
      color: '#e07a5f', desc: '脾气和她的火球一样爆，图书馆的头号危险人物。' },
    { id: 'nightowl', name: '影刃·尧均',   cls: 'assassin', quality: 'legend', faction: '暗影', hp: 1480, atk: 415, def: 80,  spd: 170,
      skill: { name: '影袭', kind: 'damage_lowest', mult: 2.5, mustCrit: true, desc: '突袭生命最低的敌人，造成 250% 攻击力的伤害，必定暴击。' },
      passives: [
        { name: '鸮目', desc: '普通攻击命中后，自身暴击伤害 +25%，持续 2 回合。', fx: { type: 'onHitBuff', stat: 'critDmg', pct: 25, turns: 2 } },
        { name: '影遁', desc: '击杀敌人时回复 50 点怒气，并获得暴击伤害 +25%，持续 2 回合。', fx: { type: 'onKillEnergy', v: 50, critDmgBuff: 25, critDmgBuffTurns: 2 } }
      ],
      color: '#6d6875', desc: '没人见过他的脸，只见过他收刀的背影。' },
    { id: 'barok',  name: '狂战·巴洛克',   cls: 'warrior',  quality: 'rare',   faction: '荒野', hp: 1107, atk: 152, def: 70, spd: 94,
      skill: { name: '旋风斩', kind: 'damage_all', mult: 1.3, desc: '旋转巨斧，对全体敌人造成 130% 攻击力的伤害。' },
      passives: [
        { name: '血怒', desc: '造成伤害的 12% 转化为自身生命。', fx: { type: 'lifesteal', pct: 12 } },
        { name: '狂暴', desc: '生命低于 50% 时，攻击 +25%。', fx: { type: 'lowHpAtk', threshold: 50, pct: 25 } }
      ],
      color: '#bc4749', desc: '酒馆里最能打的人，斧头比他的个头还大。' },
    { id: 'sera',   name: '圣光·塞拉',     cls: 'priest',   quality: 'rare',   faction: '圣光', hp: 861, atk: 120, def: 57, spd: 109,
      skill: { name: '群体治愈', kind: 'heal_all', mult: 1.2, desc: '治疗全体队友，回复 120% 攻击力的生命。' },
      passives: [
        { name: '祝福', desc: '全队攻击 +8%。', fx: { type: 'teamStat', stat: 'atk', pct: 8 } },
        { name: '圣光庇护', desc: '释放怒气技能时，额外为全体队友套上可吸收 80% 攻击力伤害的护盾。', fx: { type: 'skillShieldAllies', mult: 0.8 } }
      ],
      color: '#ffe8a3', desc: '唱诗班出身，歌声能让伤口自己合上。' },

    { id: 'thorn',  name: '雷霆·索恩',     cls: 'mage',     quality: 'epic',   faction: '奥术', hp: 1000, atk: 250, def: 60,  spd: 115,
      skill: { name: '连锁闪电', kind: 'damage_all', mult: 1.6, desc: '召唤连锁闪电，对全体敌人造成 160% 攻击力的伤害。' },
      passives: [
        { name: '麻痹', desc: '攻击有 15% 概率使目标眩晕 1 回合。', fx: { type: 'stunOnHit', chance: 15 } },
        { name: '雷霆领域', desc: '释放怒气技能时，使全体敌人防御 -25%，持续 2 回合。', fx: { type: 'skillDebuffAll', stat: 'def', pct: 25, turns: 2 } }
      ],
      color: '#5e8ce6', desc: '在雷暴之夜登上高塔，从此头发再没服帖过。' },
    { id: 'yueli',  name: '疾影·月璃',     cls: 'assassin', quality: 'epic',   faction: '暗影', hp: 980,  atk: 270, def: 58,  spd: 165,
      skill: { name: '月影绝杀', kind: 'damage_single', mult: 3.0, stun: 1, desc: '对单体敌人造成 300% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '月蚀', desc: '暴击率 +12%。', fx: { type: 'stat', stat: 'crit', pct: 12 } },
        { name: '绝杀', desc: '对生命低于 40% 的敌人造成伤害 +30%。', fx: { type: 'execute', threshold: 40, pct: 30 } }
      ],
      color: '#b388eb', desc: '月下独行的刺客，刀锋过处只剩月光。' },
    { id: 'grum',   name: '山岳·格鲁姆',   cls: 'tank',     quality: 'epic',   faction: '矮人', hp: 2100, atk: 140, def: 150, spd: 80,
      skill: { name: '大地守护', kind: 'shield_all', mult: 1.8, desc: '为全体队友套上可吸收 180% 攻击力伤害的护盾。' },
      passives: [
        { name: '山岳', desc: '生命 +12%。', fx: { type: 'stat', stat: 'hp', pct: 12 } },
        { name: '坚韧', desc: '受击时额外回复 8 点怒气，并有 20% 概率为自己套上可吸收 60% 攻击力伤害的护盾。', fx: { type: 'onHitShield', chance: 20, mult: 0.6, energy: 8 } }
      ],
      color: '#a98467', desc: '矮人王的贴身护卫，站在原地就是一座山。' },

    { id: 'elena',  name: '苍穹之翼·艾琳娜', cls: 'archer', quality: 'legend', faction: '精灵', hp: 1495, atk: 390, def: 94, spd: 156,
      skill: { name: '天穹箭雨', kind: 'damage_all', mult: 1.8, desc: '箭雨倾泻而下，对全体敌人造成 180% 攻击力的伤害。' },
      passives: [
        { name: '鹰眼', desc: '暴击率 +10%，暴击伤害 +25%。', fx: { type: 'stat', stat: 'critDmg', crit: 10, pct: 25 } },
        { name: '风语', desc: '开局获得 30 点怒气。', fx: { type: 'startEnergy', v: 30 } }
      ],
      color: '#ffd166', desc: '精灵王庭的首席射手，一箭可穿云裂空。' },
    { id: 'kaiser', name: '龙血·凯撒',     cls: 'warrior',  quality: 'legend', faction: '龙裔', hp: 1950, atk: 265, def: 125, spd: 109,
      skill: { name: '龙焰斩', kind: 'damage_single', mult: 3.2, desc: '燃起龙焰挥剑，对单体敌人造成 320% 攻击力的伤害。' },
      passives: [
        { name: '龙血', desc: '攻击 +8%，造成伤害的 5% 转化为自身生命。', fx: { type: 'stat', stat: 'atk', pct: 8, lifesteal: 5 } },
        { name: '龙威', desc: '怒气技能有 25% 概率眩晕目标 1 回合，并使目标灼烧（每回合 30% 攻击力，2 回合）。', fx: { type: 'skillStunDot', chance: 25, pct: 30, turns: 2, dotName: '灼烧' } }
      ],
      color: '#ef476f', desc: '体内流淌着古龙之血，剑锋所指无物不燃。' },

    // ===== 新增 30 位（2026-12-02，Opus 5.5 设计稿 --effort high，按引擎语义与平衡红线修正）=====
    // 新增效果：doubleStrike 连击 / reflect 反伤 / skillCleanse 净化 / skillTaunt 嘲讽 / overhealShield 溢疗转盾 / revive_ally 复活队友（技能 kind）
    { id: 'aegis', name: '铁誓·岳崇', cls: 'tank', quality: 'legend', faction: '王国', hp: 3120, atk: 208, def: 219, spd: 89,
      skill: { name: '不动山岳', kind: 'shield_self', mult: 3.4, desc: '为自己套上可吸收 340% 攻击力伤害的护盾。' },
      passives: [
        { name: '挑衅战吼', desc: '释放怒气技能后嘲讽敌方 2 回合（敌方单体攻击强制打自己），期间自身受到伤害 -20%。', fx: { type: 'skillTaunt', turns: 2, dr: 20 } },
        { name: '荆棘鳞甲', desc: '受击时额外回复 6 点怒气，并有 25% 概率为自己套上可吸收 70% 攻击力伤害的护盾。', fx: { type: 'onHitShield', chance: 25, mult: 0.7, energy: 6 } }
      ],
      color: '#c9a86a', desc: '边关最后一位守城将军，传说他站立之处城门从未失守。' },
    { id: 'crystwall', name: '晶壁·琉音', cls: 'tank', quality: 'legend', faction: '星晶', hp: 2990, atk: 202, def: 213, spd: 94,
      skill: { name: '琉璃穹庐', kind: 'shield_all', mult: 2.0, desc: '为全体队友套上可吸收 200% 攻击力伤害的护盾。' },
      passives: [
        { name: '澄澈之光', desc: '释放怒气技能时，清除全队减益与持续伤害。', fx: { type: 'skillCleanse' } },
        { name: '晶甲共鸣', desc: '全队防御 +8%。', fx: { type: 'teamStat', stat: 'def', pct: 8 } }
      ],
      color: '#7dd3fc', desc: '星晶矿脉中苏醒的守护灵，她的歌声能凝结成护盾。' },
    { id: 'thornking', name: '棘王·雷戈', cls: 'warrior', quality: 'legend', faction: '荆棘', hp: 2015, atk: 260, def: 138, spd: 106,
      skill: { name: '棘渊裂斩', kind: 'damage_single', mult: 3.0, stun: 1, desc: '对单体敌人造成 300% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '荆棘之躯', desc: '受到直接伤害时，反弹 15% 给攻击者。', fx: { type: 'reflect', pct: 15 } },
        { name: '濒死狂血', desc: '生命低于 50% 时，攻击 +20%。', fx: { type: 'lowHpAtk', threshold: 50, pct: 20 } }
      ],
      color: '#65a30d', desc: '被流放的荆棘王族，越受伤越凶猛。' },
    { id: 'twinblade', name: '双刃·夜绡', cls: 'assassin', quality: 'legend', faction: '暗影', hp: 1456, atk: 413, def: 83, spd: 172,
      skill: { name: '影噬', kind: 'damage_lowest', mult: 2.6, desc: '突袭生命最低的敌人，造成 260% 攻击力的伤害。' },
      passives: [
        { name: '双生残影', desc: '普攻有 25% 概率追加一次 60% 攻击力的连击。', fx: { type: 'doubleStrike', chance: 25, mult: 0.6 } },
        { name: '猎杀本能', desc: '击杀敌人时回复 50 点怒气。', fx: { type: 'onKillEnergy', v: 50 } }
      ],
      color: '#a78bfa', desc: '影阁双刃传人，出刀时总有第二道看不见的影子。' },
    { id: 'verdict', name: '断罪·墨蝉', cls: 'assassin', quality: 'legend', faction: '夜巡', hp: 1404, atk: 429, def: 78, spd: 168,
      skill: { name: '断首', kind: 'damage_single', mult: 3.4, desc: '对单体敌人造成 340% 攻击力的伤害。' },
      passives: [
        { name: '终裁', desc: '对生命低于 25% 的敌人造成伤害 +60%。', fx: { type: 'execute', threshold: 25, pct: 60 } },
        { name: '寒蝉锋芒', desc: '暴击率 +12%，暴击伤害 +20%。', fx: { type: 'stat', stat: 'critDmg', crit: 12, pct: 20 } }
      ],
      color: '#f43f5e', desc: '夜巡司的处刑人，从不对垂死之人留情。' },
    { id: 'stormstring', name: '窃辉·岚弦', cls: 'archer', quality: 'legend', faction: '星海', hp: 1755, atk: 403, def: 110, spd: 164,
      skill: { name: '星坠箭雨', kind: 'damage_all', mult: 1.8, desc: '星辉化箭倾泻而下，对全体敌人造成 180% 攻击力的伤害。' },
      passives: [
        { name: '眩目之矢', desc: '攻击有 12% 概率使目标眩晕 1 回合。', fx: { type: 'stunOnHit', chance: 12 } },
        { name: '疾风步', desc: '速度 +10，暴击率 +12%。', fx: { type: 'stat', stat: 'spdCrit', spd: 10, crit: 12 } }
      ],
      color: '#38bdf8', desc: '游荡在星海边缘的猎手，箭矢能偷走敌人的光辉。' },
    { id: 'pyre', name: '焚天·赤羽', cls: 'mage', quality: 'legend', faction: '火山', hp: 1508, atk: 403, def: 85, spd: 123,
      skill: { name: '焚天陨火', kind: 'damage_all', mult: 1.7, desc: '召唤陨火坠落，对全体敌人造成 170% 攻击力的伤害。' },
      passives: [
        { name: '余烬缠身', desc: '攻击有 30% 概率使目标灼烧，每回合受到 15% 攻击力的伤害，持续 3 回合。', fx: { type: 'dotOnHit', chance: 30, pct: 15, turns: 3, dotName: '灼烧' } },
        { name: '熔甲诅咒', desc: '释放怒气技能时，使全体敌人防御 -15%，持续 2 回合。', fx: { type: 'skillDebuffAll', stat: 'def', pct: 15, turns: 2 } }
      ],
      color: '#f97316', desc: '火山祭司之女，生来便能听见熔岩的低语。' },
    { id: 'frostveil', name: '永冻·霜澜', cls: 'mage', quality: 'legend', faction: '冰原', hp: 1482, atk: 358, def: 88, spd: 120,
      skill: { name: '永冬封域', kind: 'damage_all', mult: 1.1, stun: 1, desc: '极寒降临，对全体敌人造成 110% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '霜噬', desc: '攻击有 6% 概率使目标眩晕 1 回合。', fx: { type: 'stunOnHit', chance: 6 } },
        { name: '寒潮先兆', desc: '开局获得 10 点怒气。', fx: { type: 'startEnergy', v: 10 } }
      ],
      color: '#93c5fd', desc: '冰原禁咒的唯一传承者，她每一次呼吸都在凝结时间。' },
    { id: 'soulguide', name: '归魂·素心', cls: 'priest', quality: 'legend', faction: '冥河', hp: 1690, atk: 225, def: 113, spd: 127,
      skill: { name: '归魂引', kind: 'revive_ally', mult: 0.4, fb: 2.25, desc: '复活一名阵亡队友，回复其 40% 生命上限；无阵亡队友时改为治疗生命最低的队友（225% 攻击力）。' },
      passives: [
        { name: '慈光', desc: '治疗量 +20%。', fx: { type: 'healBonus', pct: 20 } },
        { name: '生息', desc: '每回合回复自身 5% 生命上限。', fx: { type: 'regen', pct: 5 } }
      ],
      color: '#c4b5fd', desc: '守在冥河渡口的引魂人，曾把千名战士从彼岸带回。' },
    { id: 'overflow', name: '溢光·白蘅', cls: 'priest', quality: 'legend', faction: '白塔', hp: 1664, atk: 235, def: 108, spd: 123,
      skill: { name: '溢光圣歌', kind: 'heal_all', mult: 1.0, desc: '治疗全体队友，回复 100% 攻击力的生命。' },
      passives: [
        { name: '满溢之佑', desc: '治疗溢出的部分有 30% 转化为护盾。', fx: { type: 'overhealShield', pct: 30 } },
        { name: '圣歌鼓舞', desc: '全队攻击 +3%。', fx: { type: 'teamStat', stat: 'atk', pct: 3 } }
      ],
      color: '#fde68a', desc: '白塔圣歌团团长，她的祝福多到身体装不下，余下的就化为护盾。' },

    { id: 'bastion', name: '磐誓·铎岩', cls: 'tank', quality: 'epic', faction: '王国', hp: 2150, atk: 135, def: 155, spd: 78,
      skill: { name: '不落壁垒', kind: 'shield_all', mult: 1.6, desc: '为全体队友套上可吸收 160% 攻击力伤害的护盾。' },
      passives: [
        { name: '荆棘甲', desc: '受到直接伤害时，反弹 15% 给攻击者。', fx: { type: 'reflect', pct: 15 } },
        { name: '守誓嘲锋', desc: '释放怒气技能后嘲讽敌方 2 回合，期间自身受到伤害 -15%。', fx: { type: 'skillTaunt', turns: 2, dr: 15 } }
      ],
      color: '#94a3b8', desc: '北境要塞最后的守门人，誓言城破之日方可卸甲。' },
    { id: 'emberheart', name: '熔心·赫戈', cls: 'tank', quality: 'epic', faction: '矮人', hp: 2050, atk: 150, def: 140, spd: 85,
      skill: { name: '熔岩冲撞', kind: 'damage_all', mult: 0.7, stun: 1, desc: '裹挟熔岩冲撞敌阵，对全体敌人造成 70% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '炉心护甲', desc: '受击时额外回复 2 点怒气，并有 20% 概率为自己套上可吸收 50% 攻击力伤害的护盾。', fx: { type: 'onHitShield', chance: 20, mult: 0.5, energy: 2 } },
        { name: '余烬不灭', desc: '受到致命伤害时复活一次，回复 20% 生命。', fx: { type: 'revive', pct: 20 } }
      ],
      color: '#fb923c', desc: '胸中嵌着火山之心的矮人锻匠，熄火即是死亡。' },
    { id: 'frostvow', name: '霜誓·伊斯塔', cls: 'tank', quality: 'epic', faction: '冰原', hp: 2700, atk: 210, def: 175, spd: 90,
      skill: { name: '冰晶庇护', kind: 'shield_self', mult: 5.0, desc: '为自己套上可吸收 500% 攻击力伤害的护盾。' },
      passives: [
        { name: '霜脉', desc: '每回合回复自身 6% 生命上限。', fx: { type: 'regen', pct: 6 } },
        { name: '凝冰甲', desc: '受到治疗溢出的部分有 50% 转化为护盾。', fx: { type: 'overhealShield', pct: 50 } }
      ],
      color: '#bae6fd', desc: '冰原神殿的守誓骑士，血液早已与永冻之泉交融。' },
    { id: 'riftcleaver', name: '裂空·拓跋烈', cls: 'warrior', quality: 'epic', faction: '荒野', hp: 1500, atk: 220, def: 95, spd: 100,
      skill: { name: '断岳斩', kind: 'damage_single', mult: 2.4, desc: '对单体敌人造成 240% 攻击力的伤害。' },
      passives: [
        { name: '战意沸腾', desc: '生命低于 50% 时，攻击 +30%。', fx: { type: 'lowHpAtk', threshold: 50, pct: 30 } },
        { name: '饮血刃', desc: '造成伤害的 12% 转化为自身生命。', fx: { type: 'lifesteal', pct: 12 } }
      ],
      color: '#d97706', desc: '草原部族的弃子，以一柄断刀斩出自己的王座。' },
    { id: 'twinfang', name: '双刃·卡修', cls: 'warrior', quality: 'epic', faction: '角斗场', hp: 1450, atk: 215, def: 90, spd: 108,
      skill: { name: '旋风连斩', kind: 'damage_all', mult: 1.3, desc: '双刀旋舞，对全体敌人造成 130% 攻击力的伤害。' },
      passives: [
        { name: '连击', desc: '普攻有 20% 概率追加一次 60% 攻击力的连击。', fx: { type: 'doubleStrike', chance: 20, mult: 0.6 } },
        { name: '战吼', desc: '击杀敌人时回复 30 点怒气。', fx: { type: 'onKillEnergy', v: 30 } }
      ],
      color: '#eab308', desc: '角斗场百战不败的双刀手，观众只记得他的影子。' },
    { id: 'bellwarden', name: '鸣钟·奥伦', cls: 'warrior', quality: 'epic', faction: '王国', hp: 1550, atk: 200, def: 100, spd: 96,
      skill: { name: '破阵号令', kind: 'damage_lowest', mult: 2.0, desc: '钟声破阵，对生命最低的敌人造成 200% 攻击力的伤害。' },
      passives: [
        { name: '战鼓激昂', desc: '全队攻击 +4%。', fx: { type: 'teamStat', stat: 'atk', pct: 4 } },
        { name: '净化号角', desc: '释放怒气技能时，清除全队减益与持续伤害。', fx: { type: 'skillCleanse' } }
      ],
      color: '#a8a29e', desc: '老兵团的掌钟人，钟声响处，溃兵也会重新列阵。' },
    { id: 'souldrain', name: '夺息·莫戈', cls: 'warrior', quality: 'epic', faction: '深渊', hp: 1480, atk: 210, def: 92, spd: 102,
      skill: { name: '夺魄重击', kind: 'damage_single', mult: 2.2, stun: 1, desc: '对单体敌人造成 220% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '夺息', desc: '击杀敌人时回复 35 点怒气。', fx: { type: 'onKillEnergy', v: 35 } },
        { name: '碎甲之吼', desc: '释放怒气技能时，使全体敌人防御 -15%，持续 2 回合。', fx: { type: 'skillDebuffAll', stat: 'def', pct: 15, turns: 2 } }
      ],
      color: '#7c3aed', desc: '被深渊低语附身的狂战士，靠吞噬敌人的战意保持清醒。' },
    { id: 'shadowmaw', name: '影噬·夜绯', cls: 'assassin', quality: 'epic', faction: '暗影', hp: 960, atk: 265, def: 56, spd: 162,
      skill: { name: '暗影收割', kind: 'damage_lowest', mult: 2.8, desc: '收割生命最低的敌人，造成 280% 攻击力的伤害。' },
      passives: [
        { name: '处刑', desc: '对生命低于 25% 的敌人造成伤害 +50%。', fx: { type: 'execute', threshold: 25, pct: 50 } },
        { name: '影遁', desc: '开局获得 30 点怒气。', fx: { type: 'startEnergy', v: 30 } }
      ],
      color: '#6d28d9', desc: '暗巷公会的头号猎手，名单上的名字从未活过黎明。' },
    { id: 'venomthorn', name: '毒棘·薇诺', cls: 'assassin', quality: 'epic', faction: '巫族', hp: 940, atk: 255, def: 55, spd: 158,
      skill: { name: '千毒刺', kind: 'damage_all', mult: 1.4, desc: '毒刺如雨，对全体敌人造成 140% 攻击力的伤害。' },
      passives: [
        { name: '淬毒', desc: '攻击有 35% 概率使目标中毒，每回合受到 15% 攻击力的伤害，持续 2 回合。', fx: { type: 'dotOnHit', chance: 35, pct: 15, turns: 2, dotName: '中毒' } },
        { name: '麻痹毒雾', desc: '怒气技能有 20% 概率眩晕目标 1 回合，并使目标中毒（每回合 12% 攻击力，2 回合）。', fx: { type: 'skillStunDot', chance: 20, pct: 12, turns: 2, dotName: '中毒' } }
      ],
      color: '#84cc16', desc: '沼泽巫族的叛逃者，把祖传的蛊毒炼进了每一根袖箭。' },
    { id: 'starfall', name: '星刃·赛琳', cls: 'assassin', quality: 'epic', faction: '星塔', hp: 990, atk: 260, def: 57, spd: 160,
      skill: { name: '星坠', kind: 'damage_single', mult: 2.6, desc: '如流星坠地，对单体敌人造成 260% 攻击力的伤害。' },
      passives: [
        { name: '锋芒', desc: '暴击率 +15%。', fx: { type: 'stat', stat: 'crit', pct: 15 } },
        { name: '星痕', desc: '攻击有 10% 概率使目标眩晕 1 回合。', fx: { type: 'stunOnHit', chance: 10 } }
      ],
      color: '#f0abfc', desc: '观星塔遗失的星辰之女，刀光所至如流星坠地。' },
    { id: 'lanyu', name: '苍穹·澜羽', cls: 'archer', quality: 'epic', faction: '天空城', hp: 1020, atk: 265, def: 62, spd: 142,
      skill: { name: '裂空连矢', kind: 'damage_single', mult: 2.6, desc: '对单体敌人造成 260% 攻击力的伤害。' },
      passives: [
        { name: '疾风之弦', desc: '普攻有 20% 概率追加一次 60% 攻击力的连击。', fx: { type: 'doubleStrike', chance: 20, mult: 0.6 } },
        { name: '猎手直觉', desc: '对生命低于 25% 的敌人造成伤害 +30%。', fx: { type: 'execute', threshold: 25, pct: 30 } }
      ],
      color: '#60a5fa', desc: '天空城的守望射手，能在云层之上一箭射落飞龙。' },
    { id: 'chisun', name: '荒原·赤隼', cls: 'archer', quality: 'epic', faction: '荒野', hp: 1000, atk: 264, def: 60, spd: 148,
      skill: { name: '鹰坠', kind: 'damage_lowest', mult: 2.4, desc: '如鹰隼俯冲，对生命最低的敌人造成 240% 攻击力的伤害。' },
      passives: [
        { name: '血契箭簇', desc: '造成伤害的 15% 转化为自身生命。', fx: { type: 'lifesteal', pct: 15 } },
        { name: '狩猎余韵', desc: '击杀敌人时回复 40 点怒气。', fx: { type: 'onKillEnergy', v: 40 } }
      ],
      color: '#f59e0b', desc: '赤沙荒原的游猎者，只追最虚弱的猎物。' },
    { id: 'zhiwu', name: '暮霭·织雾', cls: 'archer', quality: 'epic', faction: '巫族', hp: 1060, atk: 250, def: 64, spd: 136,
      skill: { name: '毒雾箭雨', kind: 'damage_all', mult: 1.1, desc: '毒雾化箭，对全体敌人造成 110% 攻击力的伤害。' },
      passives: [
        { name: '蚀骨毒', desc: '攻击有 30% 概率使目标中毒，每回合受到 5% 攻击力的伤害，持续 2 回合。', fx: { type: 'dotOnHit', chance: 30, pct: 5, turns: 2, dotName: '中毒' } },
        { name: '先机', desc: '开局获得 10 点怒气。', fx: { type: 'startEnergy', v: 10 } }
      ],
      color: '#4ade80', desc: '沼泽巫族的弃女，用毒雾编织箭阵。' },
    { id: 'ithel', name: '霜烬·伊瑟', cls: 'mage', quality: 'epic', faction: '冰原', hp: 980, atk: 255, def: 58, spd: 106,
      skill: { name: '冰狱封印', kind: 'damage_all', mult: 0.9, stun: 1, desc: '冰狱降临，对全体敌人造成 90% 攻击力的伤害，并使其眩晕 1 回合。' },
      passives: [
        { name: '霜甲', desc: '受击时有 15% 概率为自己套上可吸收 50% 攻击力伤害的护盾。', fx: { type: 'onHitShield', chance: 15, mult: 0.5 } },
        { name: '极寒', desc: '释放怒气技能时，使全体敌人防御 -10%，持续 2 回合。', fx: { type: 'skillDebuffAll', stat: 'def', pct: 10, turns: 2 } }
      ],
      color: '#7dd3fc', desc: '北境冰塔最后的守塔人，心中只剩一块不化的冰。' },
    { id: 'karan', name: '雷鸣·卡兰', cls: 'mage', quality: 'epic', faction: '奥术', hp: 1080, atk: 262, def: 60, spd: 118,
      skill: { name: '天雷贯', kind: 'damage_single', mult: 3.8, desc: '天雷贯体，对单体敌人造成 380% 攻击力的伤害。' },
      passives: [
        { name: '静电', desc: '攻击有 15% 概率使目标眩晕 1 回合。', fx: { type: 'stunOnHit', chance: 15 } },
        { name: '过载', desc: '释放怒气技能后，自身攻击 +25%，持续 3 回合。', fx: { type: 'skillBuff', stat: 'atk', pct: 25, turns: 3, target: 'self' } }
      ],
      color: '#facc15', desc: '被雷劈中却活下来的铁匠学徒，从此能驾驭雷霆。' },
    { id: 'veylo', name: '炽焰·薇洛', cls: 'mage', quality: 'epic', faction: '火山', hp: 1020, atk: 245, def: 62, spd: 110,
      skill: { name: '焚城', kind: 'damage_all', mult: 1.5, desc: '烈焰焚城，对全体敌人造成 150% 攻击力的伤害。' },
      passives: [
        { name: '燎原', desc: '怒气技能有 15% 概率眩晕目标 1 回合，并使目标灼烧（每回合 12% 攻击力，2 回合）。', fx: { type: 'skillStunDot', chance: 15, pct: 12, turns: 2, dotName: '灼烧' } },
        { name: '炎心', desc: '开局获得 30 点怒气。', fx: { type: 'startEnergy', v: 30 } }
      ],
      color: '#ef4444', desc: '火山祭司之女，曾独自烧尽一支入侵的军团。' },
    { id: 'luti', name: '星咏·露缇', cls: 'mage', quality: 'epic', faction: '星塔', hp: 960, atk: 250, def: 56, spd: 122,
      skill: { name: '星陨', kind: 'damage_lowest', mult: 2.5, desc: '星辰陨落，对生命最低的敌人造成 250% 攻击力的伤害。' },
      passives: [
        { name: '星律', desc: '全队攻击 +5%。', fx: { type: 'teamStat', stat: 'atk', pct: 5 } },
        { name: '绝境咏唱', desc: '生命低于 40% 时，攻击 +25%。', fx: { type: 'lowHpAtk', threshold: 40, pct: 25 } }
      ],
      color: '#e879f9', desc: '观星台的少女占星师，越接近命运终点歌声越亮。' },
    { id: 'ailu', name: '晨曦·艾露', cls: 'priest', quality: 'epic', faction: '圣光', hp: 1150, atk: 170, def: 74, spd: 112,
      skill: { name: '晨光普照', kind: 'heal_all', mult: 1.2, desc: '治疗全体队友，回复 120% 攻击力的生命。' },
      passives: [
        { name: '净化之光', desc: '释放怒气技能时，清除全队减益与持续伤害。', fx: { type: 'skillCleanse' } },
        { name: '溢光', desc: '治疗溢出的部分有 50% 转化为护盾。', fx: { type: 'overhealShield', pct: 50 } }
      ],
      color: '#fde047', desc: '黎明教会的见习圣女，第一缕晨光总会落在她身上。' },
    { id: 'linsai', name: '圣棘·琳赛', cls: 'priest', quality: 'epic', faction: '圣光', hp: 1200, atk: 165, def: 80, spd: 105,
      skill: { name: '荆棘祷言', kind: 'heal_single', mult: 2.4, desc: '治疗生命最低的队友，回复 240% 攻击力的生命。' },
      passives: [
        { name: '荆棘之誓', desc: '受到直接伤害时，反弹 12% 给攻击者。', fx: { type: 'reflect', pct: 12 } },
        { name: '庇佑', desc: '释放怒气技能时，额外为全体队友套上可吸收 90% 攻击力伤害的护盾。', fx: { type: 'skillShieldAllies', mult: 0.9 } }
      ],
      color: '#a3e635', desc: '荆棘修道院的院长，用带刺的信仰守护信徒。' },
    { id: 'moying', name: '魂灯·墨萤', cls: 'priest', quality: 'epic', faction: '冥河', hp: 1100, atk: 160, def: 70, spd: 118,
      skill: { name: '引魂灯', kind: 'revive_ally', mult: 0.4, fb: 1.6, desc: '复活一名阵亡队友，回复其 40% 生命上限；无阵亡队友时改为治疗生命最低的队友（160% 攻击力）。' },
      passives: [
        { name: '长明', desc: '每回合回复自身 4% 生命上限。', fx: { type: 'regen', pct: 4 } },
        { name: '魂引', desc: '速度 +8。', fx: { type: 'stat', stat: 'spdCrit', spd: 8, crit: 0 } }
      ],
      color: '#818cf8', desc: '冥河渡口的提灯人，能把迷途的灵魂领回人间。' }
  ];

  var HERO_MAP = {};
  HEROES.forEach(function (h) { HERO_MAP[h.id] = h; });

  var CLS_NAME = { tank: '坦克', warrior: '战士', mage: '法师', archer: '射手', assassin: '刺客', priest: '牧师' };
  var QUALITY_NAME = { common: '普通', rare: '稀有', epic: '史诗', legend: '传说' };
  var QUALITY_ORDER = { common: 1, rare: 2, epic: 3, legend: 4 };

  // PvE 关卡：敌方阵容（3×3 九宫格：0-2 前排 / 3-5 中排 / 6-8 后排）+ 属性倍率
  // 站位原则：坦克前排、战士前排（单坦克时）/中排、刺客中排、法师/射手/牧师后排
  var STAGES = [
    { name: '第1关 · 林间小径', team: ['ron', null, null, null, null, null, 'karl', 'lia', null], mult: 0.85, enemyStar: 1, reward: { gold: 100, gem: 5 } },
    { name: '第2关 · 废弃矿洞', team: ['ron', 'barok', null, null, null, null, 'karl', 'lia', null], mult: 0.9, enemyStar: 1, reward: { gold: 150, gem: 5 } },
    { name: '第3关 · 雾沼泽', team: ['barok', null, null, 'nightowl', null, null, 'vera', 'lia', 'karl'], mult: 0.62, enemyStar: 1, reward: { gold: 200, gem: 8 } },
    // 2026-12-02 上阵 6→5（Opus 方案）：第 4-10 关各删 1 名敌人（重复职业优先），mult 第 4-10 关 ×1.05、第 7-8 关 ×1.06 保新手节奏
    // 2026-12-04 品质拉档+尧均升传说：敌方尧均变强，第 3-6 关倍率下调保新手曲线（balance-sim 复测）
    { name: '第4关 · 盗贼营地', team: ['ron', 'barok', null, 'nightowl', null, null, 'vera', 'sera', null], mult: 0.60, enemyStar: 3, reward: { gold: 250, gem: 10 } },
    { name: '第5关 · 熔火裂谷', team: ['grum', 'barok', null, 'nightowl', null, null, null, 'thorn', 'sera'], mult: 0.50, enemyStar: 3, reward: { gold: 300, gem: 12 } },
    { name: '第6关 · 幽影回廊', team: ['grum', null, null, 'yueli', 'nightowl', null, 'thorn', 'sera', null], mult: 0.46, enemyStar: 3, reward: { gold: 350, gem: 15 } },
    { name: '第7关 · 雷霆高塔', team: ['grum', 'kaiser', null, null, null, null, 'thorn', 'elena', 'sera'], mult: 1.01, enemyStar: 3, reward: { gold: 400, gem: 18 } },
    { name: '第8关 · 苍穹之巅', team: ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'], mult: 1.06, enemyStar: 3, reward: { gold: 500, gem: 20 } },
    // 第 9/10 关倍率按「中度养成」校准（2026-12-02 三排改版后重新模拟，见 test/balance-sim.js）
    // 2026-12-02 升星主线调整：敌方 5★ 吃新星级表增益更多，倍率 ×0.9 回补新手胜率（S9 50%→约80%）
    { name: '第9关 · 龙血王座', team: ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'], mult: 1.13, enemyStar: 5, reward: { gold: 600, gem: 25 } },
    { name: '第10关 · 终焉之门', team: ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera'], mult: 1.23, enemyStar: 5, reward: { gold: 800, gem: 40 } }
  ];

  // ---------- 等级系统（闪烁之光模式） ----------
  // 英雄：每级生命/攻击/防御 +2%（速度不变，避免先手优势滚雪球）；升级消耗金币（heroLvCost），
  //       英雄等级 ≤ 账号等级。账号：每级全队生命/攻击 +0.5%（20 级后 +0.25%），账号经验来自战斗/挂机/快速战斗。
  // 账号/英雄等级无上限（2026-12-02 改版，Opus 评审）：MAX_*_LV 仅作防溢出安全上限 999。
  var LEVELS = {
    MAX_HERO_LV: 999,
    MAX_ACCOUNT_LV: 999,
    // 英雄等级成长分段递减（2026-12-02 Opus 5.5 升星主线方案）：Lv1-20 +1.2%/级，Lv21-50 +1.0%/级，Lv51+ +0.2%/级
    HERO_GROWTH_EARLY: 0.012, HERO_GROWTH_MID: 0.010, HERO_GROWTH_LATE: 0.002,
    ACCOUNT_BONUS_PER_LV: 0.005,        // 20 级前每级全队生命/攻击 +0.5%
    ACCOUNT_BONUS_PER_LV_LATE: 0.0025,  // 20 级后每级 +0.25%（压 PvP 长期膨胀，Opus 评审）
    ACCOUNT_BONUS_SPLIT_LV: 20,
    GOLD_MULT_PER_LV: 0.05,             // 20 级后金币产出（挂机/快速战斗/扫荡）每级 +5%
    GOLD_MULT_CAP_LV: 40                // 金币倍率封顶：Lv60 起 ×3.0
  };

  // 账号升级所需经验：lv -> lv+1。20 级前线性（80+40/级），20 级后加二次项 2·(lv-20)²（Opus 评审，系数 2）
  // 节奏（日经验约 1087）：20→30 约 10 天，30→50 约 45 天，50→100 约 431 天
  function accountExpNeed(lv) {
    lv = Math.max(1, Math.floor(Number(lv)) || 1);
    var late = Math.max(0, lv - 20);
    return 80 + 40 * (lv - 1) + 2 * late * late;
  }
  // 旧版英雄经验曲线（仅存档迁移折算金币时参考，英雄升级已改金币消耗）
  function heroExpNeed(lv) { return 40 + 20 * (lv - 1); }

  // 英雄升级金币消耗：lv -> lv+1。20 级前二次（30+22d+4d²），20 级后改线性 1722+170/级（Opus 评审，
  // 与 19→20 的 1722 衔接无断点；配合金币产出倍率，英雄等级滞后账号约 5-10 级、Lv85 左右追平）
  // 1->2: 30 金，10->11: 552 金，19->20: 1722 金，29->30: 3422 金，49->50: 6822 金
  function heroLvCost(lv) {
    lv = clampLv(lv, LEVELS.MAX_HERO_LV);
    // 51 级起单级增益降至 +0.2%（升星主线方案），金币成本 ×0.4（Opus 5.5 定稿）
    if (lv >= 51) return Math.round((1722 + 170 * (lv - 19)) * 0.4);
    if (lv >= 20) return 1722 + 170 * (lv - 19);
    var d = lv - 1;
    return 30 + 22 * d + 4 * d * d;
  }
  // 从 from 级升到 to 级的总金币消耗（to ≤ from 时为 0）
  function heroLvCostTotal(from, to) {
    from = clampLv(from, LEVELS.MAX_HERO_LV);
    to = clampLv(to, LEVELS.MAX_HERO_LV);
    var sum = 0;
    for (var lv = from; lv < to; lv++) sum += heroLvCost(lv);
    return sum;
  }

  // 战力公式（客户端展示与服务器排行榜钳制共用，保证一致）：生命/10 + 攻击×2 + 防御 + 速度/2
  // 魂器战力（soulPower）由 calcStats 按魂器等级与英雄品质计入（见 SOUL.POWER_BY_Q）
  function unitPowerOf(st) {
    return st.hp / 10 + st.atk * 2 + st.def + st.spd / 2
      + (st.critRate || 0) * 300 + (st.critDmg || 0) * 150
      + (st.hitRate || 0) * 100 + (st.dodgeRate || 0) * 200
      + (st.soulPower || 0);
  }

  function heroStatMult(lv) {
    lv = clampLv(lv, LEVELS.MAX_HERO_LV);
    return 1 + LEVELS.HERO_GROWTH_EARLY * (Math.min(lv, 20) - 1)
      + LEVELS.HERO_GROWTH_MID * Math.max(0, Math.min(lv - 20, 30))
      + LEVELS.HERO_GROWTH_LATE * Math.max(0, lv - 50);
  }
  // 账号加成：20 级前 +0.5%/级，20 级后 +0.25%/级（Lv20 +9.5%，Lv30 +12%，Lv50 +17%，Lv100 +29.5%）
  function accountStatMult(lv) {
    lv = clampLv(lv, LEVELS.MAX_ACCOUNT_LV);
    var split = LEVELS.ACCOUNT_BONUS_SPLIT_LV;
    if (lv <= split) return 1 + LEVELS.ACCOUNT_BONUS_PER_LV * (lv - 1);
    return 1 + LEVELS.ACCOUNT_BONUS_PER_LV * (split - 1) + LEVELS.ACCOUNT_BONUS_PER_LV_LATE * (lv - split);
  }
  // 金币产出倍率（挂机/快速战斗/扫荡重复通关金币）：20 级后每级 +5%，Lv60 起封顶 ×3.0（Opus 评审）
  function goldMult(accountLv) {
    var lv = Math.max(1, Math.floor(Number(accountLv)) || 1);
    return 1 + LEVELS.GOLD_MULT_PER_LV * Math.min(Math.max(0, lv - 20), LEVELS.GOLD_MULT_CAP_LV);
  }

  function clampLv(lv, max) {
    lv = Math.floor(Number(lv)) || 1;
    return Math.max(1, Math.min(max, lv));
  }

  // 给 {lv, exp} 增加经验（就地修改），返回升级次数；满级后经验清零不再累积
  function addExp(state, amount, needFn, maxLv) {
    if (!state || !(amount > 0)) return 0;
    if (state.lv >= maxLv) { state.exp = 0; return 0; }
    state.exp += amount;
    var ups = 0;
    while (state.lv < maxLv && state.exp >= needFn(state.lv)) {
      state.exp -= needFn(state.lv);
      state.lv++;
      ups++;
    }
    if (state.lv >= maxLv) state.exp = 0;
    return ups;
  }

  // 无限关卡经济曲线（Opus 评审定版）：r 为对数增长因子，锚定 S10（idx=9）重复值
  // 重复金币 240、重复经验 101；首通 = 重复 + 挂机速率 × hB（章内位置加成，章末关尖峰）
  function stageGrowthR(idx) { return 1 + 0.065 * Math.log(1 + (idx - 9) / 10); }
  function idleBaseOf(c) {
    if (c <= 10) return { gold: ECONOMY.IDLE.goldPerHour + ECONOMY.IDLE.goldPerStage * c, exp: ECONOMY.IDLE.expPerHour + ECONOMY.IDLE.expPerStage * c };
    var f = 1 + 0.065 * Math.log(1 + (c - 10) / 10);
    return { gold: 210 * f, exp: 30 * f };
  }
  function firstBonusHours(idx) { var s = idx % 10 + 1; return s === 10 ? 2.4 : 0.2 + 0.05 * (s - 1); }
  function firstGoldOf(idx) { return 240 * stageGrowthR(idx) + idleBaseOf(idx).gold * firstBonusHours(idx); }
  function firstExpOf(idx) { return 101 * stageGrowthR(idx) + idleBaseOf(idx).exp * firstBonusHours(idx); }

  // 战斗经验奖励（hero: 每位出战英雄，account: 账号）
  var EXP_REWARDS = {
    stageFirstWin: function (idx) {
      if (idx < 10) return { hero: 25 + 5 * idx, account: 40 + 6 * idx };
      return { hero: 0, account: Math.round(firstExpOf(idx)) };
    },
    stageRepeatWin: function (idx) {
      if (idx < 10) return { hero: 15 + 3 * idx, account: 20 + 3 * idx };
      return { hero: 0, account: Math.round(101 * stageGrowthR(idx)) };
    },
    stageLoss: { hero: 6, account: 8 },
    aiWin: { hero: 12, account: 15 },
    aiLoss: { hero: 5, account: 6 },
    pkWin: { hero: 20, account: 30 },
    pkLoss: { hero: 8, account: 12 },
    pkDraw: { hero: 12, account: 18 }
  };

  // ---------- 召唤与经济系统 ----------
  // 新账号初始 0 英雄，全部英雄靠召唤获得；STARTER_HEROES/STARTER_TEAM 仅供老存档迁移保留解锁用
  var STARTER_HEROES = ['ron', 'karl', 'lia', 'vera', 'barok', 'sera', 'grum'];
  var STARTER_TEAM = ['grum', 'barok', null, null, null, null, 'vera', 'sera', 'karl']; // 5 人（上阵上限 5）

  // 快速战斗（对齐闪烁之光）：立即获得 120 分钟挂机收益（按当前最高通关速率），
  // 每日 3 次：第 1 次免费、第 2 次 20 钻、第 3 次 40 钻。满通关单次 420 金 ≈ 全天挂机产出 8%，不通胀
  var QUICK_BATTLE = { minutes: 120, dailyMax: 3, costs: [0, 20, 40] };

  var ECONOMY = {
    // 起始货币：够金币十连(900) + 钻石十连(450) 再加若干单抽，新手第一步就能去召唤
    STARTER_GOLD: 2000,
    STARTER_GEM: 600,
    WELCOME_GOLD: 500,   // 老玩家迁移礼包（一次性）
    WELCOME_GEM: 50,
    // 召唤池：rates 为各品质权重（合计 100）；tenGuarantee 为十连保底最低品质
    SUMMON: {
      gold: { cost1: 100, cost10: 900, rates: { common: 52, rare: 37, epic: 10, legend: 1 }, tenGuarantee: 'rare', pityEpic: 50 },
      gem:  { cost1: 50,  cost10: 450, rates: { common: 27, rare: 45, epic: 22, legend: 6 }, tenGuarantee: 'epic', pityLegend: 80 }
    },
    GEM_PITY: 20,        // 钻石池连续 20 抽无史诗以上，下一次必出史诗以上
    // 重复英雄转碎片见 GROWTH.DUP_SHARDS（养成系统上线后不再转经验：碎片是升星的专属货币，
    // 每一次重复都有长期价值；经验仍可通过战斗稳定获得，两条成长线互不挤占）
    // 战斗货币奖励（首通奖励在 STAGES.reward 里）
    CURRENCY: {
      stageRepeatWin: function (idx, accountLv) {
        var base = idx < 10 ? STAGES[idx].reward.gold * 0.3 : 240 * stageGrowthR(idx);
        return { gold: Math.round(base * goldMult(accountLv || 20)), gem: 0 };
      },
      stageLoss: { gold: 10, gem: 0 },
      aiWin: { gold: 30, gem: 0 },
      aiLoss: { gold: 10, gem: 0 },
      pkWin: { gold: 60, gem: 3 },
      pkLoss: { gold: 20, gem: 0 },
      pkDraw: { gold: 30, gem: 1 }
    },
    // 挂机收益：每小时累积，上限 12 小时；速率随最高通关关卡提升（见 idleRates）
    IDLE: { goldPerHour: 60, expPerHour: 10, capHours: 12, goldPerStage: 15, expPerStage: 2 },
    // 每日任务（key 对应存档 daily 计数；reward 可含养成材料与扫荡券）
    DAILY_TASKS: [
      { key: 'stage', name: '完成推图 1 次', target: 1, reward: { gold: 120, gem: 0, breakStone: 2, sweepTicket: 2, uniShards: 15 } },
      { key: 'pk', name: '完成联机 PK 1 次', target: 1, reward: { gold: 0, gem: 10, sweepTicket: 1, uniShards: 15 } },
      { key: 'summon', name: '召唤 1 次', target: 1, reward: { gold: 80, gem: 0, enhanceStone: 2, uniShards: 15 } },
      { key: 'ai', name: '完成练手 1 次', target: 1, reward: { gold: 60, gem: 0, skillBook: 1, uniShards: 15 } }
    ],
    // 7 日签到（循环）
    SIGNIN: [
      { gold: 200, gem: 0 }, { gold: 0, gem: 20, sweepTicket: 2 }, { gold: 300, gem: 0 }, { gold: 0, gem: 30 },
      { gold: 500, gem: 0, sweepTicket: 3 }, { gold: 0, gem: 50 }, { gold: 800, gem: 80 }
    ]
  };

  // 挂机速率：随最高通关关卡线性提升（通关 0 关 60 金/h → 满 10 关 210 金/h；
  // 满通关 12h 上限 2520 金/日，相对单英雄养满约 1.67 万金的消耗不通胀，模拟已验证）
  function idleRates(cleared, accountLv) {
    var c = clampInt(cleared, 0, 1000); // 无限关卡：10 关后对数增长（Opus 评审），账号金币倍率另乘
    var base = idleBaseOf(c);
    return {
      goldPerHour: Math.round(base.gold * goldMult(accountLv || 20)),
      expPerHour: Math.round(base.exp)
    };
  }

  // ---------- 战役系统（出击：章节地图 / 星级 / 章节宝箱 / 扫荡） ----------
  // 星级规则（胜利时评定）：1 星 = 通关；2 星 = 存活率 ≥ 2/3（5 人队即存活 ≥4）；3 星 = 全员存活
  // 旧存档迁移：已通关关卡默认补 2 星（规则见 app.js migrateSave）
  var CAMPAIGN = {
    CHAPTER_NAME: '第一章 · 星辉大陆',
    // 章节星数宝箱（总星数达标一次性领取；12/21/30 需真实星级进度，非纯通关）
    CHESTS: [
      { stars: 12, reward: { gold: 500, sweepTicket: 3 } },
      { stars: 21, reward: { gold: 800, gem: 30, sweepTicket: 5 } },
      { stars: 30, reward: { gold: 1200, gem: 60, sweepTicket: 8, skillBook: 5 } }
    ],
    // 扫荡：仅 3 星关卡可扫荡，每次消耗 1 张扫荡券，获得一次「重复通关」奖励
    // （金币/经验/掉落与手动重复通关完全一致，模拟已验证；券为唯一限制，日产出约 3 张）
    SWEEP: { ticketPer: 1, requireStars: 3 },
    FIRST_CLEAR_TICKET_CHANCE: 0.4  // 首通额外掉落 1 张扫荡券的概率
  };
  // 星级评定：survivors 我方存活人数，fielded 我方出战人数（调用方保证已胜利）
  function starRating(survivors, fielded) {
    if (!fielded || fielded < 1) return 1;
    if (survivors >= fielded) return 3;
    if (survivors * 3 >= fielded * 2) return 2;
    return 1;
  }
  function totalStars(stageStars) {
    var t = 0;
    (stageStars || []).forEach(function (s) { t += clampInt(s, 0, 3); });
    return t;
  }

  // ---------- 无限关卡（2026-12-02 改版，Opus 评审）----------
  // idx<10 用手写 STAGES（第一章）；idx>=10 程序化生成：种子=关卡号（mulberry32，确定性，
  // 客户端/服务端/模拟三处一致）。每章 10 关；敌方等级/星级/阶位/技能/倍率按曲线随关卡号递增。
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var CHAPTER_NAMES = ['星辉大陆', '幽影回廊', '熔火裂谷', '雷霆高塔', '苍穹之巅', '龙血王座', '终焉之门', '雾沼泽地', '星陨荒原', '霜寒绝境', '烈焰深渊', '暗月秘境'];
  var CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function cnNum(n) {
    if (n <= 10) return n === 10 ? '十' : CN_DIGITS[n];
    if (n < 20) return '十' + CN_DIGITS[n - 10];
    var t = Math.floor(n / 10), o = n % 10;
    return CN_DIGITS[t] + '十' + (o ? CN_DIGITS[o] : '');
  }
  function chapterOf(idx) { return Math.floor(idx / 10); }
  function chapterName(ch) {
    var name = CHAPTER_NAMES[ch % CHAPTER_NAMES.length];
    var cycle = Math.floor(ch / CHAPTER_NAMES.length);
    return '第' + cnNum(ch + 1) + '章 · ' + name + (cycle > 0 ? '·' + cnNum(cycle + 1) + '重' : '');
  }
  function chapterStars(stageStars, ch) {
    var t = 0;
    for (var i = ch * 10; i < ch * 10 + 10; i++) t += clampInt((stageStars || [])[i], 0, 3);
    return t;
  }
  // 章节宝箱奖励随章节递增（基础值 = 第一章，公式外推）
  function chapterChestReward(ch, ci) {
    var base = CAMPAIGN.CHESTS[ci].reward;
    var q = 1 + 0.25 * Math.log(ch + 1);
    var r = {};
    Object.keys(base).forEach(function (key) { r[key] = base[key]; });
    r.gold = Math.round((base.gold || 0) * (1 + 0.15 * ch));
    if (base.gem) r.gem = Math.round(base.gem * (1 + 0.1 * ch));
    ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (key) {
      if (r[key]) r[key] = Math.round(r[key] * q);
    });
    return r;
  }
  // 敌方强度曲线（Opus 评审定版）：目标系数 E(n) 由章节增长 G(k) 与章内呼吸 p(s) 决定，
  // mult 由 E 反解（星/阶跳变被 mult 吸收，E 始终连续）；锚点 S10: E=1.456（5星×1.30）
  function stageG(k) { // k: 1-based 章节
    if (k <= 22) return Math.pow(1 + (k - 1) / 3, 0.47);
    return 2.657 * Math.pow(1.02, k - 22);
  }
  function enemyTargetE(idx) {
    var k = chapterOf(idx) + 1;
    var s = idx % 10 + 1;
    var gk = stageG(k) / stageG(k - 1);
    var p = -0.3 + 1.3 * (s - 1) / 9;
    // 模拟校准（2026-12-02 stage-sim 实测）：本引擎 P/E≈0.8 时胜率约 50%（Opus 模型假设 1.5），
    // 整体 ×1.55 使「按 Opus 成长表到达的玩家」在 S11-50 胜率约 30-100%（均值约 65%）、无硬墙；曲线形状不变。
    // 2026-12-02 新增 30 英雄后敌方池变强（新机制 PS 不计入），校准系数 1.55→1.2 复测：S11-100 正常档多在 34-100%，boss-sim 无硬墙。
    // 2026-12-02 上阵 6→5（Opus 方案）：敌方总强度降 16.7%、玩家只丢最弱第 6 位（约 13-15%），校准系数先按 1.22，
    // stage-sim 复测后取区间下限 1.18（正常档平均胜率 79%、<30% 关卡 9/100，与 6v6 基线 6/100 同量级，无硬墙）。
    return 1.456 * stageG(k - 1) * Math.pow(gk, p) * 1.18;
  }
  var STAGE_CURVE = {
    enemyLv: function (idx) { return 1 + Math.floor(0.3 * (idx - 9)); },
    enemyStar: function (idx) { var k = chapterOf(idx) + 1; return Math.min(10, 5 + Math.floor((k - 1) / 3)); },
    enemyTier: function (idx) { var k = chapterOf(idx) + 1; return Math.min(5, Math.floor(k / 2)); },
    enemySkillLv: function () { return 1; },
    mult: function (idx) {
      var lv = STAGE_CURVE.enemyLv(idx), star = STAGE_CURVE.enemyStar(idx), tier = STAGE_CURVE.enemyTier(idx);
      var denom = heroStatMult(lv) * starMult(star) * tierMult(tier); // 与玩家属性同一套系数函数（单一来源）
      return enemyTargetE(idx) / denom;
    },
    rewardGold: function (idx) { return Math.round(firstGoldOf(idx)); },
    rewardGem: function (idx) { return [5, 5, 6, 6, 8, 8, 10, 10, 12, 30][idx % 10]; }
  };
  var STAGE_NAME_A = ['幽影', '熔火', '雷霆', '苍穹', '龙血', '雾隐', '星陨', '霜寒', '烈焰', '暗月', '星辉', '终焉'];
  var STAGE_NAME_B = ['回廊', '裂谷', '高塔', '之巅', '王座', '营地', '矿洞', '沼泽', '小径', '之门', '荒原', '绝境'];
  // 敌方阵容（Opus 评审）：固定 5 人 + 6 种职业模板 + 章节主题模板 + 战力分归一化
  // 2026-12-02 上阵上限 6→5 后按 Opus 5.5 方案（medium 档）重定 5 人模板
  var ENEMY_TEMPLATES = [
    { name: '均衡', counts: { tank: 1, warrior: 1, mage: 1, archer: 1, assassin: 0, priest: 1 } },
    { name: '铁壁', counts: { tank: 2, warrior: 1, mage: 0, archer: 1, assassin: 0, priest: 1 } },
    { name: '爆发', counts: { tank: 1, warrior: 0, mage: 2, archer: 1, assassin: 1, priest: 0 } },
    { name: '远程', counts: { tank: 1, warrior: 0, mage: 1, archer: 2, assassin: 0, priest: 1 } },
    { name: '突袭', counts: { tank: 1, warrior: 1, mage: 1, archer: 0, assassin: 2, priest: 0 } },
    { name: '重装', counts: { tank: 2, warrior: 2, mage: 0, archer: 1, assassin: 0, priest: 0 } }
  ];
  var CLS_ORDER = ['tank', 'warrior', 'mage', 'archer', 'assassin', 'priest'];
  var LEGEND_IDS = HEROES.filter(function (h) { return h.quality === 'legend'; }).map(function (h) { return h.id; }); // 全部传说英雄（关卡敌方传说槽/BOSS 里程碑轮换池）
  function chapterTheme(ch) { // ch: 0-based 章节（生成关卡 ch>=1）
    var rng = mulberry32((ch + 1) * 40503 + 7);
    var t = Math.floor(rng() * ENEMY_TEMPLATES.length);
    if (ch > 1 && t === chapterTheme(ch - 1)) t = (t + 1) % ENEMY_TEMPLATES.length;
    return t;
  }
  function legendTarget(ch, s, rng) {
    var k = ch + 1, t = 0;
    if (k <= 4) t = s === 10 ? 1 : (s >= 6 && rng() < 0.3 ? 1 : 0);
    else if (k <= 9) t = s === 10 ? 2 : (s >= 6 ? 1 : (rng() < 0.3 ? 1 : 0));
    else if (k <= 19) t = s === 10 ? 2 : (s >= 6 ? (rng() < 0.5 ? 2 : 1) : 1);
    else t = s === 10 ? 3 : (s >= 6 ? 2 : (rng() < 0.5 ? 2 : 1));
    return Math.min(LEGEND_IDS.length, t);
  }
  function genEnemyTeam(idx, rng) {
    var ch = chapterOf(idx);
    var s = idx % 10 + 1;
    var theme = chapterTheme(ch);
    var tplIdx = theme;
    if (s < 10 && rng() >= 0.7) { // 30% 用相邻模板
      tplIdx = (theme + (rng() < 0.5 ? 1 : ENEMY_TEMPLATES.length - 1)) % ENEMY_TEMPLATES.length;
    }
    var counts = ENEMY_TEMPLATES[tplIdx].counts;
    var legTarget = legendTarget(ch, s, rng);
    var used = {};
    var picks = []; // {id, cls}
    // 先放传说槽（kaiser=战士、elena=射手，模板均有对应职业位）
    LEGEND_IDS.forEach(function (id) {
      if (picks.filter(function (p) { return LEGEND_IDS.indexOf(p.id) >= 0; }).length >= legTarget) return;
      var cls = HERO_MAP[id].cls;
      if (counts[cls] > picks.filter(function (p) { return p.cls === cls; }).length) {
        picks.push({ id: id, cls: cls }); used[id] = true;
      }
    });
    CLS_ORDER.forEach(function (cls) {
      var need = counts[cls] - picks.filter(function (p) { return p.cls === cls; }).length;
      var pool = HEROES.filter(function (h) { return h.cls === cls && !used[h.id]; })
        .map(function (h) { return h.id; }).sort();
      while (need > 0 && pool.length) {
        var id = pool.splice(Math.floor(rng() * pool.length), 1)[0];
        picks.push({ id: id, cls: cls }); used[id] = true; need--;
      }
    });
    // 站位：坦克前排中优先，战士前排→中排，刺客中排侧翼，法师后排中优先，射手后排两侧，治疗后排中→中排中
    var team = [null, null, null, null, null, null, null, null, null];
    function place(ids, slots) {
      ids.forEach(function (id) {
        for (var i = 0; i < slots.length; i++) { if (!team[slots[i]]) { team[slots[i]] = id; return; } }
      });
    }
    function ofCls(cls) { return picks.filter(function (p) { return p.cls === cls; }).map(function (p) { return p.id; }); }
    place(ofCls('tank'), [1, 0, 2]);
    place(ofCls('priest'), [7, 4, 6, 8]);
    place(ofCls('mage'), [7, 6, 8, 4]);
    place(ofCls('archer'), [6, 8, 7, 3, 5]);
    place(ofCls('warrior'), [0, 2, 1, 3, 5, 4]);
    place(ofCls('assassin'), [3, 5, 4, 0, 2]);
    if (rng() < 0.5) { // 左右镜像
      [0, 3, 6].forEach(function (r) { var t = team[r]; team[r] = team[r + 2]; team[r + 2] = t; });
    }
    return team;
  }
  // 战力分归一化：PS = sqrt(基础生命×基础攻击)，使不同阵容组合的总强度落在目标 E 上
  var PS_REF = (function () {
    var sum = 0;
    HEROES.forEach(function (h) { sum += Math.sqrt(h.hp * h.atk); });
    return sum / HEROES.length;
  })();
  function teamPS(team) {
    var s = 0;
    team.forEach(function (id) { if (id && HERO_MAP[id]) s += Math.sqrt(HERO_MAP[id].hp * HERO_MAP[id].atk); });
    return s;
  }
  // ---------- BOSS 关（每十关一个：第 10/20/30…关，idx%10===9）----------
  // 敌方 5 人中 1 名为强化 BOSS 单位（单单位倍率），其余 4 人下调补偿，总战力相对曲线连续值
  // 线性约 1.067×、实战约 1.12×（小台阶不是硬墙）。数值按 Opus 5.5 评审定版，再经 stage-sim 校准。
  // BOSS 职业按章节轮换：战士→射手→法师→刺客，每 5 章传说里程碑
  // （kaiser/elena 交替，倍率按战力分归一化）；排除坦克（超时风险）与牧师（治疗放大拖回合）。
  var BOSS = {
    // 按职业的 BOSS 额外倍率（相对曲线 mult，生命/攻击/防御同倍）。6v6 时代 Opus 基准 1.8/刺客 1.6，
    // 射手/法师经 boss-sim 校准下调：后排远程 BOSS 受站位保护（近战打不到、远程索敌权重低），
    // 同等倍率下实战强度远高于前排 BOSS，1.8 会形成硬墙（S30/S70/S80/S100 实测 2-12%）。
    // 2026-12-02 上阵 6→5（Opus 方案）：BOSS 占队比 1/6→1/5，只下调 BOSS 倍率使总强度与 6v6 持平
    // （(B+4r)/5=(B6+5r)/6），其余单位倍率不变。
    FACTOR_BY_CLS: { warrior: 1.65, archer: 1.32, mage: 1.20, assassin: 1.49, tank: 1.65, priest: 1.65 },
    FACTOR_FIRST: 1.40,    // 第 10 关 BOSS 倍率（新手保护）
    OTHER: 0.92,           // 其余 4 人倍率
    OTHER_ASSASSIN: 0.94,  // 刺客 BOSS 章其余 4 人倍率
    OTHER_FIRST: 0.90,     // 第 10 关其余 4 人倍率
    GEM: 50,               // BOSS 首通钻石（固定值；普通第 10 关为 30）
    MAT_EXTRA: 1.5,        // BOSS 首通材料额外倍数（在首通 ×2 之上，总 ×3）
    MAT_EXTRA_BREAK: 2     // 进阶石额外倍数（总 ×4，助应对下一章阶位跳变）
  };
  function isBossStage(idx) { return (Math.max(0, Math.floor(Number(idx)) || 0) + 1) % 10 === 0; }
  // 本章 BOSS 目标：职业名或传说英雄 id（k 为 1-based 章节）
  // 里程碑（每 5 章）传说轮换：kaiser→elena→新传说依次（保持旧关卡前两章不变）
  var BOSS_LEGEND_ROT = ['kaiser', 'elena'].concat(LEGEND_IDS.filter(function (id) { return id !== 'kaiser' && id !== 'elena'; }));
  function bossTargetOf(idx) {
    var k = chapterOf(idx) + 1;
    var m = k % 5;
    if (m === 0) return BOSS_LEGEND_ROT[(k / 5 - 1) % BOSS_LEGEND_ROT.length];
    return ['warrior', 'archer', 'mage', 'assassin'][m - 1];
  }
  // BOSS 选位：在已生成阵容中找目标职业/英雄（替换同职业位置，站位不变）；缺位时按
  // 战士>射手>法师>刺客>非坦克牧师>任意 兜底（确定性，不消耗 rng，旧关卡阵容不变）
  function pickBossSlot(team, idx) {
    var target = bossTargetOf(idx);
    function find(pred) {
      for (var i = 0; i < 9; i++) { if (team[i] && pred(team[i], i)) return i; }
      return -1;
    }
    var slot = -1;
    if (HERO_MAP[target]) { // 传说里程碑：找该英雄本人
      slot = find(function (id) { return id === target; });
      if (slot < 0) target = HERO_MAP[target].cls; // 不在队中则退到同职业
    }
    // 非里程碑章节优先普通英雄（传说只在每 5 章作 BOSS）；同职业只有传说时才用传说（倍率已归一化）
    if (slot < 0) slot = find(function (id) { return HERO_MAP[id] && HERO_MAP[id].cls === target && HERO_MAP[id].quality !== 'legend'; });
    if (slot < 0) slot = find(function (id) { return HERO_MAP[id] && HERO_MAP[id].cls === target; });
    if (slot < 0) {
      var order = ['warrior', 'archer', 'mage', 'assassin'];
      for (var o = 0; o < order.length && slot < 0; o++) {
        slot = find(function (id) { return HERO_MAP[id] && HERO_MAP[id].cls === order[o]; });
      }
    }
    if (slot < 0) slot = find(function (id) { return HERO_MAP[id] && HERO_MAP[id].cls !== 'tank' && HERO_MAP[id].cls !== 'priest'; });
    if (slot < 0) slot = find(function () { return true; });
    return slot;
  }
  // BOSS 倍率：按职业取基准，传说英雄按战力分归一化（PS_REF/ps）保证实战强度一致
  function bossFactorOf(hero, idx) {
    var base = idx < 10 ? BOSS.FACTOR_FIRST : (BOSS.FACTOR_BY_CLS[hero.cls] || 1.8);
    if (hero.quality === 'legend') {
      var ratio = Math.sqrt(hero.hp * hero.atk) / PS_REF;
      if (ratio > 0) base = base / ratio;
    }
    return base;
  }
  // 给关卡对象注入 BOSS：入参 st.mult 为曲线（PS 归一化后）倍率；其余单位 ×OTHER，BOSS ×factor
  function applyBoss(st, idx) {
    var slot = pickBossSlot(st.team, idx);
    if (slot < 0) return st;
    var hero = HERO_MAP[st.team[slot]];
    var otherF = idx < 10 ? BOSS.OTHER_FIRST : (hero.cls === 'assassin' ? BOSS.OTHER_ASSASSIN : BOSS.OTHER);
    st.bossMult = Math.round(st.mult * bossFactorOf(hero, idx) * 1000) / 1000;
    st.mult = Math.round(st.mult * otherF * 1000) / 1000;
    st.isBoss = true;
    st.bossSlot = slot;
    st.reward = { gold: st.reward.gold, gem: BOSS.GEM };
    return st;
  }
  // 战斗用 multB：普通关为单值，BOSS 关为与 9 格平行的数组（battle.js 单单位倍率）
  function stageMultB(s) {
    if (!s) return 1;
    if (!s.isBoss || s.bossSlot < 0) return s.mult;
    var arr = [];
    for (var i = 0; i < 9; i++) arr.push(s.mult);
    arr[s.bossSlot] = s.bossMult;
    return arr;
  }
  function stageAt(idx) {
    idx = Math.max(0, Math.floor(Number(idx)) || 0);
    if (idx < STAGES.length) {
      var s = STAGES[idx];
      var out = { name: s.name, team: s.team, mult: s.mult, enemyStar: s.enemyStar || 1, enemyLv: 1, enemyTier: 0, enemySkillLv: 1, reward: s.reward, isBoss: false, bossSlot: -1, bossMult: s.mult };
      if (isBossStage(idx)) applyBoss(out, idx);
      return out;
    }
    var rng = mulberry32((idx + 1) * 2654435761);
    var name = '第' + (idx + 1) + '关 · ' + STAGE_NAME_A[Math.floor(rng() * STAGE_NAME_A.length)] + STAGE_NAME_B[Math.floor(rng() * STAGE_NAME_B.length)];
    var team = genEnemyTeam(idx, rng);
    var count = team.filter(Boolean).length;
    var ps = teamPS(team);
    var mult = STAGE_CURVE.mult(idx) * (ps > 0 ? (PS_REF * count) / ps : 1);
    var out2 = {
      name: name,
      team: team,
      mult: Math.round(mult * 1000) / 1000,
      enemyStar: STAGE_CURVE.enemyStar(idx),
      enemyLv: STAGE_CURVE.enemyLv(idx),
      enemyTier: STAGE_CURVE.enemyTier(idx),
      enemySkillLv: STAGE_CURVE.enemySkillLv(idx),
      reward: { gold: STAGE_CURVE.rewardGold(idx), gem: STAGE_CURVE.rewardGem(idx) },
      isBoss: false, bossSlot: -1, bossMult: Math.round(mult * 1000) / 1000
    };
    if (isBossStage(idx)) applyBoss(out2, idx);
    return out2;
  }

  // ---------- 养成系统（升星 / 进阶 / 装备 / 技能升级） ----------
  // 强度预算：满养成（5星+橙阶+传说装备满强化+技能5级，不含等级）约 +20~25% 等效属性，
  // 约等于 8-10 级英雄等级差——养成有明显体感，但阵容克制 + 等级仍可翻盘（与现有等级系统同一量级）。
  // 叠加规则：生命/攻击/防御 = 基础 × 等级系数 × 星级系数 × 进阶系数 × 账号系数（仅生命/攻击） + 装备固定值；
  // 速度 = 基础 + 靴子固定值（不受任何倍率影响）。装备固定值不参与倍率放大，天然限幅。
  var GROWTH = {
    MAX_STAR: 10,
    // 星级累计系数表（2026-12-02 Opus 5.5 升星主线方案）：下标 = 星级-1；2-7★ 每星 +5.5%，8★/9★ +11%，10★ +12%（跳档与 8★ 技能上限+1 重合）
    STAR_MULT: [1.00, 1.055, 1.11, 1.165, 1.22, 1.275, 1.33, 1.44, 1.55, 1.67],
    MAX_TIER: 5,
    TIER_BONUS: 0.03,           // 每阶生命/攻击/防御 +3%，红阶共 +15%
    TIER_NAMES: ['白', '绿', '蓝', '紫', '橙', '红'],
    TIER_COLORS: ['#e5e7eb', '#4ade80', '#38bdf8', '#c084fc', '#fb923c', '#f43f5e'],
    MAX_SKILL_LV: 6,
    SKILL_BONUS: 0.06,          // 技能每级（高于 1 级）倍率 +6%，6 级共 +30%
    // 重复英雄转碎片（该英雄专属）；节奏：每天 1 次金币十连，主力约 2.5 周到 4 星
    DUP_SHARDS: { common: 10, rare: 20, epic: 60, legend: 150 },
    // 升星消耗：下标为目标星级-2（升到 2..10 星）；3 星解锁被动1、5 星解锁被动2、8 星技能上限+1
    STAR_COST: [
      { shards: 50, gold: 100 }, { shards: 100, gold: 200 },
      { shards: 150, gold: 400 }, { shards: 250, gold: 800 },
      { shards: 400, gold: 1200 }, { shards: 600, gold: 1800 },
      { shards: 900, gold: 5200 }, { shards: 1300, gold: 7600 },
      { shards: 1900, gold: 11000 }
    ], // 8-10★ 金币 ×2（升星主线方案：Lv51+ 升级省下的金币转入高星升星）
    // 进阶消耗：下标为目标阶位-1（升到 绿/蓝/紫/橙/红）；技能等级上限 = 阶位 + 1（8 星额外 +1）
    TIER_COST: [
      { stone: 10, gold: 400 }, { stone: 20, gold: 800 },
      { stone: 40, gold: 1600 }, { stone: 80, gold: 3200 },
      { stone: 160, gold: 6400 }
    ],
    // 技能升级消耗：下标为目标等级-2（升到 2..6 级）
    SKILL_COST: [
      { book: 2, gold: 200 }, { book: 4, gold: 400 },
      { book: 7, gold: 700 }, { book: 12, gold: 1200 },
      { book: 20, gold: 2000 }
    ],
    EQUIP: {
      MAX_LV: 10,
      MAX_LV_BY_Q: { common: 3, rare: 5, epic: 8, legend: 10 }, // 强化上限按品质；旧装备超上限保留不降
      ENHANCE_BONUS: 0.12,      // 每强化 1 级，装备属性 +12%（靴子速度除外，速度只由品质决定）
      SLOTS: { weapon: '武器', helmet: '头盔', armor: '铠甲', boots: '靴子', accessory: '饰品', treasure: '宝物' },
      SLOT_ORDER: ['weapon', 'helmet', 'armor', 'boots', 'accessory', 'treasure'],
      // 各部位各品质基础属性（强化 0 级）；spd 为靴子速度固定值
      // 满强化传说整套合计约 生命+144 / 攻击+30 / 防御+27 / 速度+4（固定值不随倍率放大）
      // 部位主属性（闪烁之光式固定主属性，Opus 评审数值）：武器=攻击 头盔=生命 铠甲=防御 靴子=速度(+少量生命)
      // 饰品=暴击率(+少量生命) 宝物=攻击+生命双属性。数值按品质，强化按 ENHANCE_BONUS 放大（速度每 3 级 +1）
      STATS: {
        weapon:    { common: { atk: 9 },            rare: { atk: 15 },           epic: { atk: 21 },           legend: { atk: 28 } },
        helmet:    { common: { hp: 50 },            rare: { hp: 80 },            epic: { hp: 115 },           legend: { hp: 150 } },
        armor:     { common: { def: 4 },            rare: { def: 7 },            epic: { def: 10 },           legend: { def: 13 } },
        boots:     { common: { spd: 1, hp: 9 },     rare: { spd: 2, hp: 15 },    epic: { spd: 3, hp: 22 },    legend: { spd: 4, hp: 28 } },
        accessory: { common: { crit: 1.5, hp: 15 }, rare: { crit: 2.5, hp: 25 }, epic: { crit: 3, hp: 35 },   legend: { crit: 4, hp: 45 } },
        treasure:  { common: { atk: 4, hp: 13 },    rare: { atk: 7, hp: 22 },    epic: { atk: 10, hp: 31 },   legend: { atk: 14, hp: 40 } }
      },
      // 装备名（部位 × 品质）
      NAMES: {
        weapon:    { common: '铁剑', rare: '精钢剑', epic: '星纹剑', legend: '苍穹之刃' },
        helmet:    { common: '皮盔', rare: '钢盔', epic: '月银盔', legend: '龙鳞战盔' },
        armor:     { common: '布甲', rare: '锁子甲', epic: '星辰铠', legend: '山岳重铠' },
        boots:     { common: '草鞋', rare: '疾行靴', epic: '踏风靴', legend: '流云战靴' },
        accessory: { common: '木坠', rare: '银坠', epic: '星辉坠', legend: '苍穹之心' },
        treasure:  { common: '铜镜', rare: '玉佩', epic: '星盘', legend: '龙血宝珠' }
      },
      // 强化消耗：下标为目标等级-1（强化到 1..10 级）；强化上限按品质（见 MAX_LV_BY_Q）
      ENHANCE_COST: [
        { stone: 1, gold: 50 }, { stone: 3, gold: 100 }, { stone: 5, gold: 200 },
        { stone: 8, gold: 300 }, { stone: 12, gold: 500 }, { stone: 16, gold: 700 },
        { stone: 22, gold: 1000 }, { stone: 30, gold: 1400 }, { stone: 40, gold: 1900 },
        { stone: 55, gold: 2600 }
      ],
      // ---- 套装（闪烁之光式）：同套穿 2/4/6 件逐档叠加加成 ----
      SETS: {
        might:  { name: '力量套装', bonuses: [{ n: 2, atkPct: 6 }, { n: 4, atkPct: 10 }, { n: 6, crit: 12 }] },
        guard:  { name: '守护套装', bonuses: [{ n: 2, hpPct: 8 }, { n: 4, defPct: 12 }, { n: 6, hpPct: 10, defPct: 8 }] },
        swift:  { name: '疾风套装', bonuses: [{ n: 2, spd: 4 }, { n: 4, crit: 8 }, { n: 6, spd: 6, crit: 6 }] },
        arcane: { name: '奥术套装', bonuses: [{ n: 2, skillPct: 8 }, { n: 4, startEnergy: 25 }, { n: 6, skillPct: 12 }] }
      },
      // 掉落带套装标签的概率（品质越高越高）
      SET_CHANCE: { common: 0.25, rare: 0.45, epic: 0.7, legend: 0.9 },
      // ---- 副属性（洗练对象，8 种）：条数与数值区间按品质 ----
      SUBS: {
        KEYS: ['atkPct', 'hpPct', 'defPct', 'spd', 'crit', 'critDmg', 'hit', 'dodge'],
        NAMES: { atkPct: '攻击', hpPct: '生命', defPct: '防御', spd: '速度', crit: '暴击率', critDmg: '暴击伤害', hit: '命中', dodge: '闪避' },
        RANGES: {
          // Opus 评审：传说为基准（暴击3-6/暴伤6-12/命中4-8/闪避3-6/速度2-4），其余品质取 50%/65%/80%
          common: { lines: 1, atkPct: [1, 3],  hpPct: [1, 3],  defPct: [1, 3],  spd: [1, 2], crit: [1, 3], critDmg: [3, 6],  hit: [2, 4],  dodge: [1, 3] },
          rare:   { lines: 2, atkPct: [2, 4],  hpPct: [2, 4],  defPct: [2, 4],  spd: [1, 3], crit: [2, 4], critDmg: [4, 8],  hit: [3, 5],  dodge: [2, 4] },
          epic:   { lines: 3, atkPct: [2, 5],  hpPct: [2, 5],  defPct: [2, 5],  spd: [2, 3], crit: [2, 5], critDmg: [5, 10], hit: [3, 6],  dodge: [2, 5] },
          legend: { lines: 3, atkPct: [3, 6],  hpPct: [3, 6],  defPct: [3, 6],  spd: [2, 4], crit: [3, 6], critDmg: [6, 12], hit: [4, 8],  dodge: [3, 6] }
        }
      },
      // 洗练消耗（按品质）；锁定一条额外消耗
      REFINE_COST: {
        common: { stone: 1, gold: 50 }, rare: { stone: 2, gold: 100 },
        epic: { stone: 3, gold: 200 }, legend: { stone: 5, gold: 400 }
      },
      REFINE_LOCK_COST: { stone: 2, gold: 100 },
      // 分解产出（按品质）+ 每强化等级额外强化石
      SALVAGE: {
        common: { enhanceStone: 1, refineStone: 0 }, rare: { enhanceStone: 2, refineStone: 1 },
        epic: { enhanceStone: 4, refineStone: 2 }, legend: { enhanceStone: 8, refineStone: 4 }
      },
      SALVAGE_PER_LV: 1
    },
    // 材料名（背包/提示文案用）
    MATERIALS: { breakStone: '进阶石', enhanceStone: '强化石', skillBook: '技能书', refineStone: '洗练石' },
    // 装备掉落品质权重（按关卡段）
    EQUIP_QUALITY_BY_STAGE: [
      { common: 60, rare: 32, epic: 7, legend: 1 },   // 第 1-3 关
      { common: 40, rare: 40, epic: 16, legend: 4 },  // 第 4-6 关
      { common: 25, rare: 40, epic: 27, legend: 8 },  // 第 7-8 关
      { common: 10, rare: 35, epic: 40, legend: 15 }  // 第 9-10 关
    ],
    EQUIP_QUALITY_PK: { common: 0, rare: 60, epic: 32, legend: 8 },
    EQUIP_QUALITY_AI: { common: 50, rare: 40, epic: 10, legend: 0 }
  };

  function clampInt(v, min, max) {
    v = Math.floor(Number(v));
    if (!isFinite(v)) return min;
    return Math.max(min, Math.min(max, v));
  }
  function starMult(star) { return GROWTH.STAR_MULT[clampInt(star, 1, GROWTH.MAX_STAR) - 1]; }
  function tierMult(tier) { return 1 + GROWTH.TIER_BONUS * clampInt(tier, 0, GROWTH.MAX_TIER); }
  function skillMultOf(skillLv) { return 1 + GROWTH.SKILL_BONUS * (clampInt(skillLv, 1, GROWTH.MAX_SKILL_LV) - 1); }
  function skillMaxLv(tier, star) {
    return Math.min(GROWTH.MAX_SKILL_LV, clampInt(tier, 0, GROWTH.MAX_TIER) + 1 + (clampInt(star, 1, GROWTH.MAX_STAR) >= 8 ? 1 : 0));
  }

  // 单件装备主属性（强化后）：生命/攻击/防御/暴击按 (1 + 12% × 等级) 放大，速度每 3 级 +1
  function equipPieceStats(piece) {
    var out = { hp: 0, atk: 0, def: 0, spd: 0, crit: 0 };
    if (!piece || !GROWTH.EQUIP.STATS[piece.slot] || !GROWTH.EQUIP.STATS[piece.slot][piece.quality]) return out;
    var base = GROWTH.EQUIP.STATS[piece.slot][piece.quality];
    var lv = clampInt(piece.lv, 0, GROWTH.EQUIP.MAX_LV);
    var m = 1 + GROWTH.EQUIP.ENHANCE_BONUS * lv;
    ['hp', 'atk', 'def'].forEach(function (k) { if (base[k]) out[k] = Math.round(base[k] * m); });
    if (base.crit) out.crit = Math.round(base.crit * m * 10) / 10;
    if (base.spd) out.spd = base.spd + Math.floor(lv / 3);
    return out;
  }
  // 该装备强化上限（按品质）
  function equipMaxLv(piece) {
    if (!piece) return 0;
    return GROWTH.EQUIP.MAX_LV_BY_Q[piece.quality] || 3;
  }
  // 副属性清洗：至多 3 条、键合法不重复、数值钳制到品质区间（客户端存档与服务端 PK 上报共用）
  function sanitizeSubs(subs, quality) {
    var out = [];
    if (!Array.isArray(subs)) return out;
    var range = GROWTH.EQUIP.SUBS.RANGES[quality] || GROWTH.EQUIP.SUBS.RANGES.common;
    var seen = {};
    subs.forEach(function (s) {
      if (!s || typeof s !== 'object' || out.length >= 3) return;
      if (!GROWTH.EQUIP.SUBS.NAMES[s.k] || seen[s.k]) return;
      var r = range[s.k];
      if (!r) return;
      seen[s.k] = true;
      out.push({ k: s.k, v: clampInt(s.v, r[0], r[1]) });
    });
    return out;
  }
  // 随机副属性：count 条（默认按品质条数），避开 keep 里的键
  function rollSubs(quality, rng, keep, count) {
    rng = rng || Math.random;
    var range = GROWTH.EQUIP.SUBS.RANGES[quality] || GROWTH.EQUIP.SUBS.RANGES.common;
    var keepKeys = {};
    (keep || []).forEach(function (s) { keepKeys[s.k] = true; });
    var keys = GROWTH.EQUIP.SUBS.KEYS.filter(function (k) { return !keepKeys[k]; });
    for (var i = keys.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = keys[i]; keys[i] = keys[j]; keys[j] = t;
    }
    var n = Math.min(count == null ? range.lines : count, keys.length);
    var out = [];
    for (var i2 = 0; i2 < n; i2++) {
      var k = keys[i2], r = range[k];
      out.push({ k: k, v: r[0] + Math.floor(rng() * (r[1] - r[0] + 1)) });
    }
    return out;
  }
  // 随机套装标签（按品质概率，无标签返回 null）
  function rollSet(quality, rng) {
    rng = rng || Math.random;
    if (rng() >= (GROWTH.EQUIP.SET_CHANCE[quality] || 0)) return null;
    var ids = Object.keys(GROWTH.EQUIP.SETS);
    return ids[Math.floor(rng() * ids.length)];
  }
  // 装备合计：基础属性 + 副属性 + 套装加成（套装件数按实际装备计算，不信任任何上报结论）
  function equipTotals(equip) {
    var tot = {
      hp: 0, atk: 0, def: 0, spd: 0,
      atkPct: 0, hpPct: 0, defPct: 0, crit: 0, critDmg: 0, hit: 0, dodge: 0, skillPct: 0, startEnergy: 0, setCounts: {}
    };
    (equip || []).forEach(function (p) {
      var s = equipPieceStats(p);
      tot.hp += s.hp; tot.atk += s.atk; tot.def += s.def; tot.spd += s.spd; tot.crit += s.crit;
      (p.subs || []).forEach(function (sub) {
        if (sub.k === 'atkPct') tot.atkPct += sub.v;
        else if (sub.k === 'hpPct') tot.hpPct += sub.v;
        else if (sub.k === 'defPct') tot.defPct += sub.v;
        else if (sub.k === 'spd') tot.spd += sub.v;
        else if (sub.k === 'crit') tot.crit += sub.v;
        else if (sub.k === 'critDmg') tot.critDmg += sub.v;
        else if (sub.k === 'hit') tot.hit += sub.v;
        else if (sub.k === 'dodge') tot.dodge += sub.v;
      });
      if (p.set && GROWTH.EQUIP.SETS[p.set]) tot.setCounts[p.set] = (tot.setCounts[p.set] || 0) + 1;
    });
    Object.keys(tot.setCounts).forEach(function (setId) {
      var n = tot.setCounts[setId];
      GROWTH.EQUIP.SETS[setId].bonuses.forEach(function (b) {
        if (n < b.n) return;
        if (b.atkPct) tot.atkPct += b.atkPct;
        if (b.hpPct) tot.hpPct += b.hpPct;
        if (b.defPct) tot.defPct += b.defPct;
        if (b.spd) tot.spd += b.spd;
        if (b.crit) tot.crit += b.crit;
        if (b.skillPct) tot.skillPct += b.skillPct;
        if (b.startEnergy) tot.startEnergy += b.startEnergy;
      });
    });
    // 百分比总上限（防满配碾压）：攻/血/防各 35%，暴击率 30%，暴击伤害 60%，命中 30%，闪避 25%，速度 +25
    // 统计范围：装备主属性+副属性+套装（被动不计入）
    tot.atkPct = Math.min(35, tot.atkPct);
    tot.hpPct = Math.min(35, tot.hpPct);
    tot.defPct = Math.min(35, tot.defPct);
    tot.crit = Math.min(30, tot.crit);
    tot.critDmg = Math.min(60, tot.critDmg);
    tot.hit = Math.min(30, tot.hit);
    tot.dodge = Math.min(25, tot.dodge);
    tot.spd = Math.min(25, tot.spd);
    return tot;
  }

  // ---------- 专属魂器系统（2026-12-02 新增，Opus 5.5 设计）----------
  // 每位英雄一件专属魂器，只能由对应英雄装备；效果与其怒气技能/被动强绑定，1-5 级成长。
  // fx 主效果 + 可选副效果 minor（仅 statPct/startEnergy 小数值）；v 为 Lv1-5 五档数值（单调递增）。
  // 效果类型：skillMult(技能倍率+v%) statPct(常驻属性) startEnergy(开局怒气+v)
  //   passiveAmp(放大指定被动 idx 的数值字段 +v%) passiveChance(指定被动概率 +v 点)
  //   skillDot(技能附加持续伤害 dotName/turns) skillStun(技能 v% 概率眩晕)
  //   skillDebuff(技能后全体敌人 stat -v%, turns) skillShield(技能后护盾 target=self/allies, 倍率 v)
  //   skillHeal(技能后治疗最低血队友, 倍率 v) skillBuff(技能后自身 stat +v%, turns)
  //   energyRefund(技能后回怒 v) healPct(治疗量+v%) shieldPct(护盾量+v%)
  //   dmgPct(造成伤害+v%) takenPct(受到伤害-v%)
  //   execCritDmg(目标生命<threshold% 时暴伤额外 +v%，2026-12-04 新增)；statPct 支持 critDmg
  //   魂器结构：fx 主效果 + minor 副效果 + extra 额外效果（2026-12-04 新增第三效果位，尧均鸮瞳匕首用）
  var SOUL = {
    MAX_LV: 5,
    POWER_BY_Q: { common: 15, rare: 22, epic: 30, legend: 40 }, // 每级战力
    SYNTH_COST: { common: 20, rare: 25, epic: 30, legend: 40 }, // 合成 Lv1 所需该英雄魂器碎片（Opus 5.5 定稿）
    // 升级成本（按品质分档）：下标为目标等级-2（升到 2..5 级）；碎片为该英雄魂器碎片（Opus 5.5 定稿）
    UPGRADE_COST: {
      common: [{ shards: 15, gold: 500 }, { shards: 25, gold: 1000 }, { shards: 35, gold: 2000 }, { shards: 50, gold: 3500 }],
      rare: [{ shards: 15, gold: 500 }, { shards: 25, gold: 1000 }, { shards: 35, gold: 2000 }, { shards: 50, gold: 3500 }],
      epic: [{ shards: 20, gold: 600 }, { shards: 30, gold: 1200 }, { shards: 45, gold: 2500 }, { shards: 60, gold: 4500 }],
      legend: [{ shards: 25, gold: 600 }, { shards: 40, gold: 1200 }, { shards: 55, gold: 2500 }, { shards: 80, gold: 4500 }]
    },
    DUP_SHARDS: { common: 3, rare: 5, epic: 8, legend: 15 }, // 召唤重复英雄额外掉落该英雄魂器碎片（Opus 5.5 定稿）
    FULL_CONVERT_GOLD: 300, // 魂器已满 Lv5 时，每片多余魂器碎片改发金币（Opus 5.5 定稿）
    DROP: { // 推图掉落魂器碎片（定向已上阵随机一名未满级英雄，见 app.js applyDrops；Opus 5.5 定稿）
      firstChance: 1, firstCount: 2, repeatChance: 0, repeatCount: 0,
      bossFirstCount: 6, bossRepeatCount: 0,
      idlePerHour: 1, idleCap: 12 // 挂机每小时 1 片（按结算时上阵阵容），每日上限 12 片
    }
  };
  // 碎片商店与通用碎片「星辉尘」（反馈10条第 9 项，Opus 5.5 high 定稿）
  var SHOP = {
    // 指定英雄碎片包：金币区/钻石区分别限购，限购按品质共享（所有同品质英雄合计）
    PACKS: {
      legend: { size: 5, gold: 1000, goldLimit: 3, gem: 60, gemLimit: 2 },
      epic:   { size: 5, gold: 400, goldLimit: 4, gem: 30, gemLimit: 2 },
      rare:   { size: 10, gold: 300, goldLimit: 3, gem: 20, gemLimit: 2 },
      common: { size: 10, gold: 150, goldLimit: 3, gem: 0, gemLimit: 0 }
    },
    UNI_PER_SHARD: { common: 0.5, rare: 1, epic: 2, legend: 5 }, // 星辉尘兑换：N 尘 = 1 指定英雄碎片（普通 1 尘 = 2 片）
    UNI_DAILY_TASK: 15, UNI_ALL_BONUS: 30, // 每日任务每项 15 尘，全部完成额外 30 尘（合计 90/天）
    FIRST_CLEAR: { common: [15, 75], rare: [10, 50], epic: [5, 25], legend: [2, 10] } // 首通碎片（按被抽中英雄品质）：[普通关, BOSS关]
  };
  // 42 件专属魂器（Opus 5.5 设计稿，逐件与技能/被动绑定；数据在下方 SOUL_ARTIFACTS 中）
  var SOUL_ARTIFACTS = {
    ron: { name: '磐盾徽', desc: '盾墙 300% 护盾加厚，防御副词条叠 P1 铁壁。', fx: { type: 'shieldPct', v: [7, 10, 13, 16, 20] }, minor: { type: 'statPct', stat: 'def', v: [1, 2, 3, 4, 5] } },
    karl: { name: '逐风翎', desc: '连珠箭更易打出击杀并触发 P2 回 40 怒；速度配合 P1 疾风步抢先出手。', fx: { type: 'skillMult', v: [6, 9, 12, 15, 18] }, minor: { type: 'statPct', stat: 'spd', v: [1, 2, 3, 4, 5] } },
    lia: { name: '晨曦铃', desc: '与 P1 圣洁的治疗加成叠加；开局怒气让第一口奶更早到。', fx: { type: 'healPct', v: [6, 8, 11, 13, 16] }, minor: { type: 'startEnergy', v: [4, 6, 8, 10, 12] } },
    vera: { name: '焰心坠', desc: '火球附带独立 DoT，与 P1 余烬灼烧并存；P2 爆燃加攻期间 DoT 同样受益。', fx: { type: 'skillDot', dotName: '炎灼', turns: 2, v: [8, 11, 14, 17, 20] }, minor: { type: 'statPct', stat: 'atk', v: [0.5, 1, 1.5, 2, 3] } },
    nightowl: { name: '鸮瞳匕', desc: '暴伤常驻叠加鸮目与影遁，影袭必暴收割残血时暴伤再涨，开局怒气让滚雪球更早启动。', fx: { type: 'statPct', stat: 'critDmg', v: [5, 7, 9, 11, 12] }, minor: { type: 'startEnergy', v: [3, 5, 7, 9, 10] }, extra: { type: 'execCritDmg', threshold: 35, v: [8, 10, 12, 15, 18] } },
    barok: { name: '狂血图腾', desc: '旋风斩后自带护盾，在 50% 血以下活得更久，延长 P2 狂暴窗口。', fx: { type: 'skillShield', target: 'self', v: [0.4, 0.55, 0.7, 0.85, 1.0] }, minor: { type: 'statPct', stat: 'atk', v: [1, 1.5, 2, 2.5, 3] } },
    sera: { name: '庇光冠', desc: 'P2 圣光庇护的全队护盾从 80% 提到 97.6%；速度让群奶在敌方行动前落地。', fx: { type: 'passiveAmp', idx: 1, passiveName: '圣光庇护', v: [6, 10, 14, 18, 22] }, minor: { type: 'statPct', stat: 'spd', v: [1, 2, 3, 4, 5] } },
    thorn: { name: '裂雷之核', desc: 'P2 雷霆领域从 -25% 提到 -31.5% 防御，全队增伤；开局怒气让破防窗口更早开。', fx: { type: 'passiveAmp', idx: 1, passiveName: '雷霆领域', v: [8, 12, 17, 22, 26] }, minor: { type: 'startEnergy', v: [3, 5, 7, 9, 10] } },
    yueli: { name: '月蚀镜', desc: '月影绝杀更容易把目标打到 40% 以下，触发 P2 绝杀。', fx: { type: 'skillMult', v: [4, 7, 10, 13, 16] }, minor: { type: 'statPct', stat: 'atk', v: [1, 1.5, 2, 2.5, 3] } },
    grum: { name: '山心石', desc: '同时放大大地守护的全队护盾和 P2 坚韧的自盾；开局怒气补上空档。', fx: { type: 'shieldPct', v: [5, 8, 10, 12, 15] }, minor: { type: 'startEnergy', v: [3, 5, 7, 9, 10] } },
    elena: { name: '苍羽弦', desc: '与 P2 风语相加，Lv5 时开局 50 怒正好到上限，首轮箭雨提前约 1 次行动。', fx: { type: 'startEnergy', v: [8, 11, 14, 17, 20] }, minor: { type: 'statPct', stat: 'atk', v: [1.5, 2, 2.5, 3, 3.5] } },
    kaiser: { name: '龙焰纹章', desc: 'P2 龙威「眩晕 + 灼烧」概率从 25% 提到 40%。', fx: { type: 'passiveChance', idx: 1, passiveName: '龙威', v: [3, 6, 9, 12, 15] }, minor: { type: 'statPct', stat: 'atk', v: [2, 2.5, 3, 4, 5] } },
    aegis: { name: '不动誓环', desc: '与 P1 嘲讽期间的 -20% 受伤叠加，Lv5 嘲讽期合计 -28%。', fx: { type: 'takenPct', v: [2, 4, 5, 7, 8] }, minor: { type: 'statPct', stat: 'hp', v: [1, 1.5, 2, 2.5, 3] } },
    crystwall: { name: '澄晶穹核', desc: '释放频率提升约 15%，全队护盾和 P1 澄澈之光净化都更频繁。', fx: { type: 'energyRefund', v: [4, 6, 8, 10, 13] }, minor: { type: 'statPct', stat: 'def', v: [1, 2, 3, 4, 5] } },
    thornking: { name: '棘冠', desc: 'P1 荆棘反伤从 15% 提到 19.5%；血量越厚，承伤越多，反伤也越多。', fx: { type: 'passiveAmp', idx: 0, passiveName: '荆棘之躯', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'hp', v: [1, 2, 3, 4, 5] } },
    twinblade: { name: '残影双环', desc: '一个词条同时放大普攻、P1 连击和影噬，更易击杀并触发 P2 回 50 怒。', fx: { type: 'dmgPct', v: [3, 5, 7, 9, 10] }, minor: { type: 'statPct', stat: 'spd', v: [1, 2, 3, 4, 5] } },
    verdict: { name: '终裁蝉刃', desc: '断首更容易把目标压到 25% 以下进入 P1 终裁斩杀区。', fx: { type: 'skillMult', v: [5, 8, 11, 14, 17] }, minor: { type: 'statPct', stat: 'crit', v: [1, 2, 3, 4, 5] } },
    stormstring: { name: '星窃箭囊', desc: 'P1 眩目之矢从 12% 提到 20%，群攻每个目标单独判定。', fx: { type: 'passiveChance', idx: 0, passiveName: '眩目之矢', v: [2, 4, 5, 7, 8] }, minor: { type: 'statPct', stat: 'spd', v: [1, 2, 3, 4, 5] } },
    pyre: { name: '焚天余烬', desc: '陨火给全体敌人挂独立 DoT，与 P1 灼烧并存；开局怒气让 P2 熔甲减防更早生效。', fx: { type: 'skillDot', dotName: '熔火', turns: 2, v: [4, 6, 7, 9, 10] }, minor: { type: 'startEnergy', v: [2, 4, 6, 8, 10] } },
    frostveil: { name: '霜澜冰冕', desc: '全体眩晕结束后的回合敌方攻击降低，把控制延伸成减伤。', fx: { type: 'skillDebuff', stat: 'atk', turns: 2, v: [5, 8, 11, 14, 17] }, minor: { type: 'statPct', stat: 'hp', v: [1, 2, 3, 4, 5] } },
    soulguide: { name: '引魂灯', desc: '复活出来的 40% 血队友立刻有护盾保护，避免被秒回去。', fx: { type: 'skillShield', target: 'allies', v: [0.1, 0.15, 0.2, 0.25, 0.3] }, minor: { type: 'statPct', stat: 'hp', v: [1, 2, 3, 4, 5] } },
    overflow: { name: '溢光圣杯', desc: '治疗越多，溢出越多，P1 满溢之佑转化的护盾也越多。', fx: { type: 'healPct', v: [6, 9, 13, 16, 20] }, minor: { type: 'statPct', stat: 'atk', v: [1, 1.5, 2, 2.5, 3] } },
    bastion: { name: '誓岩重铠', desc: '技能的全队 160% 护盾是核心价值，Lv5 每次为每人多吸收 32% 攻击。', fx: { type: 'shieldPct', v: [8, 11, 14, 17, 20] }, minor: { type: 'statPct', stat: 'def', v: [2, 3, 4, 5, 6] } },
    emberheart: { name: '不熄炉心', desc: '坦克受击频繁，P1 护盾触发率从 30% 提到 42%，延后 P2 复活触发。', fx: { type: 'passiveChance', idx: 0, passiveName: '炉心护甲', v: [4, 6, 8, 10, 12] }, minor: { type: 'statPct', stat: 'hp', v: [2, 3, 3, 4, 5] } },
    frostvow: { name: '凝霜圣瓶', desc: '治疗溢出转化率从 50% 提到 65%；加血量同时放大 P1 每回合回复。', fx: { type: 'passiveAmp', idx: 1, passiveName: '凝冰甲', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'hp', v: [2, 3, 4, 5, 6] } },
    riftcleaver: { name: '狂血战魂', desc: 'P2 吸血让他长期停在 50% 血线以下，P1 狂暴攻击从 30% 提到 39%。', fx: { type: 'passiveAmp', idx: 0, passiveName: '战意沸腾', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'atk', v: [2, 3, 4, 5, 6] } },
    twinfang: { name: '双牙刃环', desc: '连击触发率从 20% 提到 34%，更多出手也提高击杀回怒频率。', fx: { type: 'passiveChance', idx: 0, passiveName: '连击', v: [3, 5, 8, 11, 14] }, minor: { type: 'statPct', stat: 'atk', v: [1, 2, 3, 4, 5] } },
    bellwarden: { name: '破阵铜钟', desc: '全队攻击光环从 6% 提到 7.8%；开局怒气让 P2 净化更早覆盖开场 DoT。', fx: { type: 'passiveAmp', idx: 0, passiveName: '战鼓激昂', v: [10, 15, 20, 25, 30] }, minor: { type: 'startEnergy', v: [4, 6, 8, 10, 12] } },
    souldrain: { name: '碎甲魂锁', desc: 'P2 全体减防从 15% 提到 19.5%，团队增伤；加速度让减防抢在敌方大招前生效。', fx: { type: 'passiveAmp', idx: 1, passiveName: '碎甲之吼', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'spd', v: [1, 2, 3, 4, 5] } },
    shadowmaw: { name: '噬影獠牙', desc: '技能打生命最低目标，常落在 P1 处刑区间，与 +50% 乘算。', fx: { type: 'skillMult', v: [6, 9, 12, 15, 18] }, minor: { type: 'startEnergy', v: [4, 6, 8, 10, 12] } },
    venomthorn: { name: '麻痹毒囊', desc: '群体技能的 P2 眩晕加中毒触发率从 20% 提到 30%。全体控制，数值刻意压低。', fx: { type: 'passiveChance', idx: 1, passiveName: '麻痹毒雾', v: [2, 4, 6, 8, 10] }, minor: null },
    starfall: { name: '坠星之眼', desc: '单体 260% 爆发配合 P1 的 +15 暴击，暴击点数直接放大技能期望。', fx: { type: 'skillMult', v: [5, 8, 11, 14, 18] }, minor: { type: 'statPct', stat: 'crit', v: [2, 3, 4, 5, 6] } },
    lanyu: { name: '风翎箭羽', desc: '增伤对普攻、P1 连击每段和技能全部生效，并与 P2 斩杀 +30% 乘算。', fx: { type: 'dmgPct', v: [3, 5, 6, 8, 10] }, minor: null },
    chisun: { name: '赤隼血爪', desc: '技能更容易击杀生命最低目标，触发 P2 回 40 怒，P1 吸血也更多。', fx: { type: 'skillMult', v: [6, 8, 11, 14, 17] }, minor: { type: 'statPct', stat: 'hp', v: [1, 2, 3, 4, 5] } },
    zhiwu: { name: '暮霭毒壶', desc: '群体技能附带独立中毒，与 P1 中毒并存压低全体血线。', fx: { type: 'skillDot', dotName: '暮毒', turns: 2, v: [6, 8, 10, 12, 14] }, minor: { type: 'startEnergy', v: [3, 5, 6, 8, 10] } },
    ithel: { name: '冰狱寒晶', desc: '群体眩晕后再附加全体减攻，与 P2 减防组成攻防双削。', fx: { type: 'skillDebuff', stat: 'atk', turns: 2, v: [2, 3, 5, 6, 8] }, minor: { type: 'statPct', stat: 'def', v: [1, 2, 3, 4, 5] } },
    karan: { name: '过载雷核', desc: '回怒缩短大招间隔，让 P2 过载（+15% 攻击）更接近常驻。', fx: { type: 'energyRefund', v: [5, 8, 10, 13, 15] }, minor: { type: 'statPct', stat: 'atk', v: [1, 2, 2, 3, 4] } },
    veylo: { name: '焚城火种', desc: '150% 群伤是全部输出来源，P1 灼烧也随技能触发。', fx: { type: 'skillMult', v: [5, 7, 10, 13, 16] }, minor: { type: 'startEnergy', v: [3, 5, 7, 8, 10] } },
    luti: { name: '绝境星盘', desc: 'P2 低血狂暴从 25% 提到 32.5%；副效果给得更高，保证常驻收益。', fx: { type: 'passiveAmp', idx: 1, passiveName: '绝境咏唱', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'atk', v: [3, 4, 5, 6, 7] } },
    ailu: { name: '溢光晨露', desc: '群疗量提高后，溢出部分经 P2 转成更多护盾；开局怒气让群疗更早释放。', fx: { type: 'healPct', v: [5, 7, 10, 12, 15] }, minor: { type: 'startEnergy', v: [5, 7, 9, 11, 13] } },
    linsai: { name: '荆棘圣徽', desc: '技能附带的全队护盾从 90% 提到 117%，副效果加攻同时放大治疗与护盾。', fx: { type: 'passiveAmp', idx: 1, passiveName: '庇佑', v: [10, 15, 20, 25, 30] }, minor: { type: 'statPct', stat: 'atk', v: [1, 2, 3, 4, 5] } },
    moying: { name: '长明魂灯', desc: '护盾在复活后结算，刚复活的队友立刻获得护盾，不会被秒回去。', fx: { type: 'skillShield', target: 'allies', v: [0.2, 0.3, 0.4, 0.5, 0.6] }, minor: { type: 'statPct', stat: 'spd', v: [1, 1, 2, 2, 3] } }
  };
  function soulOf(heroId) { return SOUL_ARTIFACTS[heroId] || null; }
  // 按等级解析魂器效果：把 v 数组取为当前等级单值；无魂器/等级 0 返回 null
  function soulFxAt(heroId, lv) {
    var art = SOUL_ARTIFACTS[heroId];
    if (!art) return null;
    lv = clampInt(lv, 0, SOUL.MAX_LV);
    if (lv < 1) return null;
    function resolve(fx) {
      if (!fx) return null;
      var out = {};
      Object.keys(fx).forEach(function (k) { out[k] = fx[k]; });
      if (Array.isArray(fx.v)) out.v = fx.v[Math.min(lv, fx.v.length) - 1];
      return out;
    }
    return { name: art.name, lv: lv, fx: resolve(art.fx), minor: resolve(art.minor), extra: resolve(art.extra) };
  }
  function soulPowerOf(heroId, lv) {
    var h = HERO_MAP[heroId];
    if (!h || !SOUL_ARTIFACTS[heroId]) return 0;
    return (SOUL.POWER_BY_Q[h.quality] || 0) * clampInt(lv, 0, SOUL.MAX_LV);
  }
  // 魂器升级成本：从当前 lv 升到 lv+1（lv=0 为合成，返回合成成本）；满级返回 null
  function soulUpgradeCost(heroId, lv) {
    var h = HERO_MAP[heroId];
    if (!h) return null;
    lv = clampInt(lv, 0, SOUL.MAX_LV);
    if (lv >= SOUL.MAX_LV) return null;
    if (lv === 0) return { shards: SOUL.SYNTH_COST[h.quality], gold: 0 };
    var arr = SOUL.UPGRADE_COST[h.quality] || [];
    return arr[lv - 1] || null;
  }
  // 魂器效果描述文案（按等级取当前数值；UI 与战斗提示共用）
  function soulFxText(fx) {
    if (!fx) return '';
    var v = fx.v;
    switch (fx.type) {
      case 'skillMult': return '怒气技能倍率 +' + v + '%';
      case 'statPct': return { atk: '攻击', hp: '生命', def: '防御' }[fx.stat] ? ({ atk: '攻击', hp: '生命', def: '防御' }[fx.stat] + ' +' + v + '%')
        : (fx.stat === 'crit' ? '暴击率 +' + v + '%' : (fx.stat === 'critDmg' ? '暴击伤害 +' + v + '%' : '速度 +' + v));
      case 'startEnergy': return '开局怒气 +' + v;
      case 'passiveAmp': return '被动「' + (fx.passiveName || '') + '」效果 +' + v + '%';
      case 'passiveChance': return '被动「' + (fx.passiveName || '') + '」触发概率 +' + v + '%';
      case 'skillDot': return '怒气技能命中附加' + fx.dotName + '（每回合 ' + v + '% 攻击力，' + fx.turns + ' 回合）';
      case 'skillStun': return '怒气技能命中 ' + v + '% 概率眩晕 1 回合';
      case 'skillDebuff': return '释放技能后全体敌人' + ({ atk: '攻击', def: '防御', spd: '速度' }[fx.stat] || fx.stat) + ' -' + v + '%（' + fx.turns + ' 回合）';
      case 'skillShield': return '释放技能后为' + (fx.target === 'allies' ? '全体队友' : '自己') + '套上 ' + Math.round(v * 100) + '% 攻击力的护盾';
      case 'skillHeal': return '释放技能后治疗生命最低队友 ' + Math.round(v * 100) + '% 攻击力';
      case 'skillBuff': return '释放技能后自身' + ({ atk: '攻击', def: '防御', spd: '速度', crit: '暴击率', critDmg: '暴击伤害' }[fx.stat] || fx.stat) + ' +' + v + '%（' + fx.turns + ' 回合）';
      case 'energyRefund': return '释放技能后回复 ' + v + ' 点怒气';
      case 'healPct': return '治疗量 +' + v + '%';
      case 'shieldPct': return '护盾量 +' + v + '%';
      case 'dmgPct': return '造成伤害 +' + v + '%';
      case 'takenPct': return '受到伤害 -' + v + '%';
      case 'execCritDmg': return '目标生命低于 ' + (fx.threshold || 35) + '% 时，暴击伤害额外 +' + v + '%';
    }
    return '';
  }

  // ---------- 每周 BOSS（2026-12-02 新增，Opus 5.5 设计）----------
  // 周一 00:00 - 周日 24:00（Asia/Shanghai）一只世界 BOSS，跨周自动轮换；
  // BOSS 以英雄为基体 + 分离倍率（hpMult/atkMult/defMult，见 calcStats 的 hpMult 等参数）。
  var WEEKLY_BOSS = {
    ATTEMPTS_PER_DAY: 3,
    ATTEMPT_BANK_CAP: 6, // 未用次数可累积上限（Opus 5.5 定稿）
    H0: 537600,          // 单场战斗内 BOSS 实例血量（hpMult 归一化基准）
    ATTEMPT_CAP_PCT: 40, // 单次计分封顶 = 40% × H0 = 215,040
    // 全服血池：HP_w = max(HP_FLOOR, K × ΣD_i)，周一锁定；K 周间校准 [K_MIN, K_MAX]（Opus 5.5 定稿）
    K_INIT: 12, K_MIN: 8, K_MAX: 18, HP_FLOOR: 134400,
    // 新玩家单次伤害估算锚点：按阵容战力在三档间线性插值（战力为三档模型实测）
    POWER_ANCHORS: [{ power: 4733, dmg: 5700 }, { power: 7396, dmg: 42000 }, { power: 11812, dmg: 161000 }],
    RANK_MIN_DAMAGE: 60000, // 周榜领奖门槛（累计伤害）
    POOL: [
      // 倍率按 H0=537,600 归一化（2026-12-02 升星主线调整后按 5★ 系数 1.22 重归一：原值 ×1.12/1.22）
      { id: 'wb-aegis', name: '渊铸守望·阿格隆', heroId: 'aegis', star: 5, slot: 1, hpMult: 183.61, atkMult: 13.77, defMult: 2.75, desc: '封守深渊之门的古卫，被渊火侵蚀后反噬王城。' },
      { id: 'wb-elena', name: '赤潮女王·赛勒涅', heroId: 'elena', star: 5, slot: 1, hpMult: 383.18, atkMult: 2.3, defMult: 3.49, desc: '潮汐神殿的叛祭司，以血浪淹没沿岸诸港。' },
      { id: 'wb-crystwall', name: '霜冠巨像·约顿', heroId: 'crystwall', star: 5, slot: 1, hpMult: 191.59, atkMult: 17.44, defMult: 3.26, desc: '北境冰川苏醒的守山造物，所过之处万物凝结。' },
      { id: 'wb-thornking', name: '枯萎先知·莫尔瓦', heroId: 'thornking', star: 5, slot: 1, hpMult: 284.3, atkMult: 3.19, defMult: 4.6, desc: '预言星辉终将熄灭的盲眼先知，以枯咒加速末日。' },
      { id: 'wb-kaiser', name: '雷鸣兽王·卡拉什', heroId: 'kaiser', star: 5, slot: 1, hpMult: 293.77, atkMult: 3.03, defMult: 4.58, desc: '雷原兽群之主，每次咆哮都引落天雷。' }
    ],
    MILESTONES: [
      { dmg: 3000, reward: { gold: 300, breakStone: 1 } },
      { dmg: 20000, reward: { gold: 400, gem: 3, breakStone: 1, soulShards: { amount: 2 } } },
      { dmg: 60000, reward: { gold: 500, gem: 3, breakStone: 1, soulShards: { amount: 2 } } },
      { dmg: 150000, reward: { gold: 600, gem: 3, breakStone: 1, soulShards: { amount: 3 } } },
      { dmg: 400000, reward: { gold: 700, gem: 4, breakStone: 2, soulShards: { amount: 3 } } },
      { dmg: 800000, reward: { gold: 800, gem: 4, breakStone: 2, soulShards: { amount: 3 } } },
      { dmg: 1500000, reward: { gold: 800, gem: 4, breakStone: 2, soulShards: { amount: 3 } } },
      { dmg: 3000000, reward: { gold: 900, gem: 4, breakStone: 2, soulShards: { amount: 4 } } }
    ],
    RANK_REWARDS: [
      { from: 1, to: 1, reward: { gold: 1500, gem: 10, breakStone: 5, soulShards: { amount: 5 } } },
      { from: 2, to: 2, reward: { gold: 1200, gem: 8, breakStone: 4, soulShards: { amount: 4 } } },
      { from: 3, to: 3, reward: { gold: 1000, gem: 6, breakStone: 3, soulShards: { amount: 3 } } },
      { from: 4, to: 5, reward: { gold: 800, gem: 4, breakStone: 2, soulShards: { amount: 2 } } },
      { from: 6, to: 10, reward: { gold: 500, gem: 2, breakStone: 1, soulShards: { amount: 1 } } },
      { from: 11, to: 20, reward: { gold: 300, soulShards: { amount: 1 } } }
    ],
    // 全服进度奖（本周挑战 ≥1 次的玩家，按最终进度各档累计发放）
    PROGRESS_REWARDS: [
      { pct: 50, reward: { gold: 150, gem: 1, breakStone: 1 } },
      { pct: 75, reward: { gold: 150, gem: 2, breakStone: 1 } },
      { pct: 100, reward: { gold: 200, gem: 2, breakStone: 1 } }
    ],
    KILL_REWARD: { gem: 5, soulShards: { amount: 5 } }, // 击杀者额外奖励（称号/头像框为外观项，本批未做）
    SERVER_KILL_REWARD: {} // 已由 PROGRESS_REWARDS 取代（保留字段兼容）
  };
  // Asia/Shanghai 日期工具（UTC+8 算术，客户端/服务端一致，不依赖宿主机时区）
  function shanghaiParts(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 8 * 3600 * 1000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, day: d.getUTCDate(), dow: d.getUTCDay() };
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function shanghaiTodayStr(ts) {
    var p = shanghaiParts(ts);
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.day);
  }
  // 周标识 = 本周周一的上海日期 'YYYY-MM-DD'
  function weekKeyOf(ts) {
    var base = (ts == null ? Date.now() : ts) + 8 * 3600 * 1000;
    var d = new Date(base);
    var diff = (d.getUTCDay() + 6) % 7; // 距周一的天数
    var monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff));
    return monday.toISOString().slice(0, 10);
  }
  function weekIndexOf(weekKey) {
    return Math.floor(Date.parse(weekKey + 'T00:00:00Z') / 86400000 / 7);
  }
  // 本周结束时间戳（下周一 00:00 上海时间 = UTC 前一日 16:00）
  function weekEndTs(weekKey) {
    return Date.parse(weekKey + 'T00:00:00Z') - 8 * 3600 * 1000 + 7 * 86400000;
  }
  function weeklyBossAt(weekKey) {
    if (!WEEKLY_BOSS.POOL.length) return null;
    var idx = ((weekIndexOf(weekKey) % WEEKLY_BOSS.POOL.length) + WEEKLY_BOSS.POOL.length) % WEEKLY_BOSS.POOL.length;
    return WEEKLY_BOSS.POOL[idx];
  }

  // 清洗单个英雄的养成数据（客户端上报/存档读取共用）：星 1-5、阶 0-4、技能 1..阶+1、装备每部位至多 1 件
  function sanitizeOneGrowth(g) {
    var out = { star: 1, tier: 0, skillLv: 1, equip: [], soulLv: 0, soulOn: true };
    if (!g || typeof g !== 'object') return out;
    out.star = clampInt(g.star, 1, GROWTH.MAX_STAR);
    out.tier = clampInt(g.tier, 0, GROWTH.MAX_TIER);
    out.skillLv = clampInt(g.skillLv, 1, skillMaxLv(out.tier, out.star));
    // 专属魂器等级 0-5（0=未拥有）；soulOn 为装备开关（默认开）。魂器与英雄一一对应，
    // 养成数据按 heroId 归档，服务端清洗即完成归属校验（无法把 A 的魂器装到 B 身上）
    out.soulLv = clampInt(g.soulLv, 0, SOUL.MAX_LV);
    out.soulOn = g.soulOn !== false;
    if (Array.isArray(g.equip)) {
      var seen = {};
      g.equip.forEach(function (p) {
        if (!p || typeof p !== 'object') return;
        if (!GROWTH.EQUIP.SLOTS[p.slot] || seen[p.slot]) return;
        if (!QUALITY_ORDER[p.quality]) return;
        seen[p.slot] = true;
        out.equip.push({
          slot: p.slot, quality: p.quality, lv: clampInt(p.lv, 0, GROWTH.EQUIP.MAX_LV),
          set: (p.set && GROWTH.EQUIP.SETS[p.set]) ? p.set : null,
          subs: sanitizeSubs(p.subs, p.quality)
        });
      });
    }
    return out;
  }
  // 清洗整队养成数据：只保留阵容内英雄，返回 {heroId: growth}
  function sanitizeGrowth(teamIds, growth) {
    var out = {};
    if (!growth || typeof growth !== 'object') return out;
    (teamIds || []).forEach(function (id) {
      if (id && HERO_MAP[id] && growth[id] !== undefined) out[id] = sanitizeOneGrowth(growth[id]);
    });
    return out;
  }

  // 最终属性计算（战斗与界面展示共用，保证客户端/服务器一致）
  // o: { lv, accountLv, mult（PvE 敌方缩放）, growth, hpMult/atkMult/defMult（每周 BOSS 分离倍率，默认 1） }
  // 返回 { hp, atk, def, spd, skillMult, soulPower, growth（清洗后）, eq（装备合计）, parts（各倍率明细） }
  function calcStats(hero, o) {
    o = o || {};
    var lv = clampLv(o.lv, LEVELS.MAX_HERO_LV);
    var g = sanitizeOneGrowth(o.growth);
    var mult = (typeof o.mult === 'number' && o.mult > 0) ? o.mult : 1;
    var hpMult = (typeof o.hpMult === 'number' && o.hpMult > 0) ? o.hpMult : 1;
    var atkMult = (typeof o.atkMult === 'number' && o.atkMult > 0) ? o.atkMult : 1;
    var defMult = (typeof o.defMult === 'number' && o.defMult > 0) ? o.defMult : 1;
    var hm = heroStatMult(lv), sm = starMult(g.star), tm = tierMult(g.tier), am = accountStatMult(o.accountLv);
    var eq = equipTotals(g.equip);
    return {
      hp: Math.round((Math.round(hero.hp * mult * hm * sm * tm * am * (1 + eq.hpPct / 100)) + eq.hp) * hpMult),
      atk: Math.round((Math.round(hero.atk * mult * hm * sm * tm * am * (1 + eq.atkPct / 100)) + eq.atk) * atkMult),
      def: Math.round((Math.round(hero.def * mult * hm * sm * tm * (1 + eq.defPct / 100)) + eq.def) * defMult),
      spd: hero.spd + eq.spd,
      skillMult: skillMultOf(g.skillLv) * (1 + eq.skillPct / 100),
      soulPower: g.soulOn ? soulPowerOf(hero.id, g.soulLv) : 0,
      critRate: eq.crit / 100,
      critDmg: eq.critDmg / 100,   // 暴击伤害加成（暴击倍率 = 1.5 + 此值）
      hitRate: eq.hit / 100,       // 命中（抵消目标闪避）
      dodgeRate: eq.dodge / 100,   // 闪避（上限 25% 已在 equipTotals 钳制）
      startEnergy: eq.startEnergy,
      growth: g,
      eq: eq,
      parts: { lvMult: hm, starMult: sm, tierMult: tm, accMult: am, mult: mult }
    };
  }

  // 随机一件装备（部位均匀随机，品质按权重表）
  function rollEquip(qualityWeights, rng) {
    rng = rng || Math.random;
    var slots = GROWTH.EQUIP.SLOT_ORDER;
    var slot = slots[Math.floor(rng() * slots.length)];
    var order = ['common', 'rare', 'epic', 'legend'];
    var total = 0;
    order.forEach(function (q) { total += qualityWeights[q] || 0; });
    var roll = rng() * total, q = 'common', acc = 0;
    for (var i = 0; i < order.length; i++) {
      acc += qualityWeights[order[i]] || 0;
      if (roll < acc) { q = order[i]; break; }
    }
    return { slot: slot, quality: q, lv: 0, set: rollSet(q, rng), subs: rollSubs(q, rng) };
  }

  // 战斗掉落：kind = 'stage'|'pk'|'ai'，idx 为关卡下标（stage 用），first 为是否首通
  // 返回 { breakStone, enhanceStone, skillBook, equip: {slot,quality,lv}|null }
  // 装备品质分布（k>=2 章节）：锚定第 1 章第 4 段实际分布（10/35/40/15），按 Opus 斜率外推
  function equipWeightsForChapter(k) {
    var legend = Math.min(25, 15 + 1.2 * (k - 2));
    var epic = Math.min(60, 40 + 3 * (k - 2));
    var common = Math.max(0, 10 - 2.5 * (k - 2));
    var rare = Math.max(0, 100 - common - epic - legend);
    return { common: common, rare: rare, epic: epic, legend: legend };
  }
  function rollDrops(kind, idx, first, rng) {
    rng = rng || Math.random;
    var d = { breakStone: 0, enhanceStone: 0, skillBook: 0, refineStone: 0, equip: null, soulShards: 0, heroShards: 0 };
    if (kind === 'stage') {
      // 英雄碎片：首通必掉（随机一名上阵未满星英雄，数量按其品质，客户端 applyDrops 分配）；1=普通关首通 2=BOSS关首通
      if (first) d.heroShards = isBossStage(idx) ? 2 : 1;
      // 魂器碎片：定向掉落给已上阵随机一名英雄（客户端 applyDrops 分配），BOSS 关首通必掉更多
      if (first && isBossStage(idx)) d.soulShards = SOUL.DROP.bossFirstCount;
      else if (first) { if (rng() < SOUL.DROP.firstChance) d.soulShards = SOUL.DROP.firstCount; }
      else if (isBossStage(idx)) d.soulShards = SOUL.DROP.bossRepeatCount;
      else if (rng() < SOUL.DROP.repeatChance) d.soulShards = SOUL.DROP.repeatCount;
      var k = chapterOf(idx) + 1;
      var q = idx >= 10 ? 1 + 0.25 * Math.log(k) : 1; // 材料数量随章节对数增长（Opus 评审）
      d.breakStone = Math.round((1 + (rng() < 0.3 ? 1 : 0) + (idx >= 6 && rng() < 0.3 ? 1 : 0)) * q);
      d.enhanceStone = Math.round((1 + (rng() < 0.5 ? 1 : 0)) * q);
      if (idx < 10) {
        if (rng() < 0.30 + idx * 0.02) d.skillBook = 1;
      } else {
        // 技能书期望值外推（Opus 评审）：EV 超过 1 时必掉 1 本 + 概率再掉 1 本
        var ev = 0.48 + 0.2 * Math.log(1 + (idx - 9) / 10);
        d.skillBook = Math.floor(ev) + (rng() < ev - Math.floor(ev) ? 1 : 0);
      }
      if (rng() < (idx >= 4 ? 0.45 : 0.3)) d.refineStone = Math.round(q);
      var weights;
      if (idx < 10) {
        var seg = idx <= 2 ? 0 : (idx <= 5 ? 1 : (idx <= 7 ? 2 : 3));
        weights = GROWTH.EQUIP_QUALITY_BY_STAGE[seg];
      } else weights = equipWeightsForChapter(k);
      if (rng() < (first ? 0.7 : 0.35)) d.equip = rollEquip(weights, rng);
      if (first) { d.breakStone *= 2; d.enhanceStone *= 2; if (d.skillBook) d.skillBook *= 2; if (d.refineStone) d.refineStone *= 2; }
      // BOSS 关首通材料尖峰：在首通 ×2 之上再乘（总 ×3，进阶石总 ×4；Opus 评审）
      if (first && isBossStage(idx)) {
        d.breakStone = Math.round(d.breakStone * BOSS.MAT_EXTRA_BREAK);
        d.enhanceStone = Math.round(d.enhanceStone * BOSS.MAT_EXTRA);
        if (d.skillBook) d.skillBook = Math.round(d.skillBook * BOSS.MAT_EXTRA);
        if (d.refineStone) d.refineStone = Math.round(d.refineStone * BOSS.MAT_EXTRA);
      }
    } else if (kind === 'pk') {
      d.enhanceStone = 1;
      if (rng() < 0.25) d.skillBook = 1;
      if (rng() < 0.35) d.refineStone = 1;
      if (rng() < 0.2) d.equip = rollEquip(GROWTH.EQUIP_QUALITY_PK, rng);
    } else if (kind === 'ai') {
      if (rng() < 0.6) d.enhanceStone = 1;
      if (rng() < 0.2) d.refineStone = 1;
      if (rng() < 0.15) d.equip = rollEquip(GROWTH.EQUIP_QUALITY_AI, rng);
    }
    return d;
  }

  // ---------- 成就系统（设计借鉴 abyssal-legends 的分类成就：主线/养成/累计，达标一次性领奖） ----------
  // stat 为统计键，客户端从存档推导：stageCleared / unlockedCount / maxStar / maxTier / maxSkillLv /
  // equipCount / legendEquipCount / summonCount / pkWin / aiWin / accountLv / signinDays
  var ACHIEVEMENTS = [
    { id: 'stage1', cat: 'main', name: '初露锋芒', desc: '通关第 1 关', stat: 'stageCleared', target: 1, reward: { gold: 100 } },
    { id: 'stage3', cat: 'main', name: '渐入佳境', desc: '通关第 3 关', stat: 'stageCleared', target: 3, reward: { gold: 200, enhanceStone: 3 } },
    { id: 'stage5', cat: 'main', name: '熔火行者', desc: '通关第 5 关', stat: 'stageCleared', target: 5, reward: { gold: 300, breakStone: 5 } },
    { id: 'stage8', cat: 'main', name: '苍穹征服者', desc: '通关第 8 关', stat: 'stageCleared', target: 8, reward: { gold: 500, gem: 20, skillBook: 3 } },
    { id: 'stage10', cat: 'main', name: '终焉之门开启者', desc: '通关第 10 关', stat: 'stageCleared', target: 10, reward: { gold: 1000, gem: 50, breakStone: 15 } },
    { id: 'stage20', cat: 'main', name: '回廊征服者', desc: '通关第 20 关', stat: 'stageCleared', target: 20, reward: { gold: 2000, gem: 80, breakStone: 20 } },
    { id: 'stage30', cat: 'main', name: '裂谷行者', desc: '通关第 30 关', stat: 'stageCleared', target: 30, reward: { gold: 3500, gem: 120, breakStone: 30, skillBook: 5 } },
    { id: 'stage50', cat: 'main', name: '星辉远征者', desc: '通关第 50 关', stat: 'stageCleared', target: 50, reward: { gold: 8000, gem: 200, breakStone: 50, skillBook: 10 } },
    { id: 'collect3', cat: 'main', name: '初识伙伴', desc: '解锁 3 位英雄', stat: 'unlockedCount', target: 3, reward: { gold: 100 } },
    { id: 'collect6', cat: 'main', name: '队伍初成', desc: '解锁 6 位英雄', stat: 'unlockedCount', target: 6, reward: { gold: 250, gem: 10 } },
    { id: 'collect9', cat: 'main', name: '群星汇聚', desc: '解锁 9 位英雄', stat: 'unlockedCount', target: 9, reward: { gold: 400, gem: 20 } },
    { id: 'collect12', cat: 'main', name: '全图鉴', desc: '解锁全部 12 位英雄', stat: 'unlockedCount', target: 12, reward: { gold: 800, gem: 40, skillBook: 5 } },
    { id: 'star2', cat: 'grow', name: '星光初绽', desc: '任意英雄升到 2 星', stat: 'maxStar', target: 2, reward: { gold: 150 } },
    { id: 'star3', cat: 'grow', name: '星辉闪耀', desc: '任意英雄升到 3 星', stat: 'maxStar', target: 3, reward: { gold: 300, enhanceStone: 5 } },
    { id: 'star5', cat: 'grow', name: '五星传说', desc: '任意英雄升到 5 星', stat: 'maxStar', target: 5, reward: { gold: 800, gem: 30 } },
    { id: 'tier2', cat: 'grow', name: '崭露头角', desc: '任意英雄进阶到蓝阶', stat: 'maxTier', target: 2, reward: { gold: 200, breakStone: 5 } },
    { id: 'tier4', cat: 'grow', name: '橙光加身', desc: '任意英雄进阶到橙阶', stat: 'maxTier', target: 4, reward: { gold: 600, gem: 25, skillBook: 4 } },
    { id: 'skill3', cat: 'grow', name: '技能精进', desc: '任意英雄技能升到 3 级', stat: 'maxSkillLv', target: 3, reward: { gold: 200, skillBook: 2 } },
    { id: 'skill5', cat: 'grow', name: '炉火纯青', desc: '任意英雄技能升到 5 级', stat: 'maxSkillLv', target: 5, reward: { gold: 500, gem: 20 } },
    { id: 'equip6', cat: 'grow', name: '初具武装', desc: '拥有 6 件装备', stat: 'equipCount', target: 6, reward: { gold: 200, enhanceStone: 5 } },
    { id: 'equip18', cat: 'grow', name: '军械库', desc: '拥有 18 件装备', stat: 'equipCount', target: 18, reward: { gold: 400, enhanceStone: 10 } },
    { id: 'legend1', cat: 'grow', name: '传说之器', desc: '获得 1 件传说装备', stat: 'legendEquipCount', target: 1, reward: { gold: 300, gem: 15 } },
    { id: 'summon10', cat: 'total', name: '召唤新手', desc: '累计召唤 10 次', stat: 'summonCount', target: 10, reward: { gold: 100 } },
    { id: 'summon50', cat: 'total', name: '召唤达人', desc: '累计召唤 50 次', stat: 'summonCount', target: 50, reward: { gold: 300, gem: 15 } },
    { id: 'summon100', cat: 'total', name: '召唤大师', desc: '累计召唤 100 次', stat: 'summonCount', target: 100, reward: { gold: 600, gem: 30 } },
    { id: 'pk1', cat: 'total', name: '竞技首胜', desc: '联机 PK 获胜 1 次', stat: 'pkWin', target: 1, reward: { gold: 150 } },
    { id: 'pk10', cat: 'total', name: '竞技常胜', desc: '联机 PK 获胜 10 次', stat: 'pkWin', target: 10, reward: { gold: 400, gem: 20 } },
    { id: 'pk30', cat: 'total', name: '竞技王者', desc: '联机 PK 获胜 30 次', stat: 'pkWin', target: 30, reward: { gold: 800, gem: 40 } },
    { id: 'ai10', cat: 'total', name: '试炼达人', desc: '试炼场获胜 10 次', stat: 'aiWin', target: 10, reward: { gold: 250, enhanceStone: 5 } },
    { id: 'acc5', cat: 'total', name: '小有成就', desc: '账号等级达到 5 级', stat: 'accountLv', target: 5, reward: { gold: 200 } },
    { id: 'acc10', cat: 'total', name: '声名鹊起', desc: '账号等级达到 10 级', stat: 'accountLv', target: 10, reward: { gold: 400, gem: 15 } },
    { id: 'acc20', cat: 'total', name: '星辉领主', desc: '账号等级达到 20 级', stat: 'accountLv', target: 20, reward: { gold: 1000, gem: 50 } },
    { id: 'acc30', cat: 'total', name: '星辉霸主', desc: '账号等级达到 30 级', stat: 'accountLv', target: 30, reward: { gold: 15000, gem: 100 } },
    { id: 'acc50', cat: 'total', name: '星辉传说', desc: '账号等级达到 50 级', stat: 'accountLv', target: 50, reward: { gold: 50000, gem: 200 } },
    { id: 'sign7', cat: 'total', name: '七日之约', desc: '累计签到 7 天', stat: 'signinDays', target: 7, reward: { gold: 300, gem: 20 } }
  ];
  var ACH_CATEGORIES = [
    { id: 'main', name: '主线成就' },
    { id: 'grow', name: '养成成就' },
    { id: 'total', name: '累计成就' }
  ];

  // 装备出售与合成（借鉴 abyssal-legends 批量出售 + NineChronicles 装备合成的轻量版）
  var EQUIP_ECONOMY = {
    SELL_PRICE: { common: 20, rare: 50, epic: 120, legend: 300 },  // 基础价 + 强化等级 ×10
    SELL_PER_LV: 10,
    CRAFT_COUNT: 3,        // 3 件同品质未装备 → 合成 1 件高一品质随机部位
    CRAFT_GOLD: 100
  };

  return {
    HEROES: HEROES,
    HERO_MAP: HERO_MAP,
    CLS_NAME: CLS_NAME,
    QUALITY_NAME: QUALITY_NAME,
    QUALITY_ORDER: QUALITY_ORDER,
    STAGES: STAGES,
    LEVELS: LEVELS,
    ACHIEVEMENTS: ACHIEVEMENTS,
    ACH_CATEGORIES: ACH_CATEGORIES,
    EQUIP_ECONOMY: EQUIP_ECONOMY,
    heroExpNeed: heroExpNeed,
    heroLvCost: heroLvCost,
    heroLvCostTotal: heroLvCostTotal,
    unitPowerOf: unitPowerOf,
    heroStatMult: heroStatMult,
    starMult: starMult,
    tierMult: tierMult,
    accountExpNeed: accountExpNeed,
    heroStatMult: heroStatMult,
    accountStatMult: accountStatMult,
    goldMult: goldMult,
    clampLv: clampLv,
    clampInt: clampInt,
    addExp: addExp,
    EXP_REWARDS: EXP_REWARDS,
    STARTER_HEROES: STARTER_HEROES,
    STARTER_TEAM: STARTER_TEAM,
    QUICK_BATTLE: QUICK_BATTLE,
    ECONOMY: ECONOMY,
    idleRates: idleRates,
    CAMPAIGN: CAMPAIGN,
    starRating: starRating,
    totalStars: totalStars,
    stageAt: stageAt,
    BOSS: BOSS,
    isBossStage: isBossStage,
    stageMultB: stageMultB,
    chapterOf: chapterOf,
    chapterName: chapterName,
    chapterStars: chapterStars,
    chapterChestReward: chapterChestReward,
    STAGE_CURVE: STAGE_CURVE,
    GROWTH: GROWTH,
    starMult: starMult,
    tierMult: tierMult,
    skillMultOf: skillMultOf,
    skillMaxLv: skillMaxLv,
    equipPieceStats: equipPieceStats,
    equipMaxLv: equipMaxLv,
    equipTotals: equipTotals,
    sanitizeOneGrowth: sanitizeOneGrowth,
    sanitizeGrowth: sanitizeGrowth,
    calcStats: calcStats,
    rollEquip: rollEquip,
    rollDrops: rollDrops,
    sanitizeSubs: sanitizeSubs,
    rollSubs: rollSubs,
    rollSet: rollSet,
    SOUL: SOUL,
    SHOP: SHOP,
    SOUL_ARTIFACTS: SOUL_ARTIFACTS,
    soulOf: soulOf,
    soulFxAt: soulFxAt,
    soulPowerOf: soulPowerOf,
    soulUpgradeCost: soulUpgradeCost,
    soulFxText: soulFxText,
    WEEKLY_BOSS: WEEKLY_BOSS,
    weekKeyOf: weekKeyOf,
    weekIndexOf: weekIndexOf,
    weekEndTs: weekEndTs,
    weeklyBossAt: weeklyBossAt,
    shanghaiTodayStr: shanghaiTodayStr
  };
});
