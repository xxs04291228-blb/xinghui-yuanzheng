'use strict';
/* 星辉远征 客户端 */
(function () {
/* 一屏页上下偏移：按顶栏/底栏实际高度设置（iOS 安全区下底栏更高，写死值会把开战按钮压到导航下面） */
function measureBars() {
  var t = document.getElementById('topbar');
  var n = document.getElementById('bottom-nav');
  var root = document.documentElement.style;
  if (t) root.setProperty('--bar-top', t.offsetHeight + 'px');
  if (n) root.setProperty('--bar-nav', n.offsetHeight + 'px');
}
measureBars();
window.addEventListener('resize', measureBars);
window.addEventListener('orientationchange', function () { setTimeout(measureBars, 60); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureBars);
var GD = window.GameData;
var B = window.Battle;
var HEROES = GD.HEROES, HERO_MAP = GD.HERO_MAP, STAGES = GD.STAGES;
var CLS_NAME = GD.CLS_NAME, QUALITY_NAME = GD.QUALITY_NAME;

// ---------- 存档 ----------
var SAVE_KEY = 'xinghui-save-v1';
var AUTH_KEY = 'xinghui-auth-v1';
var GUEST_ACK_KEY = 'xinghui-guest-ack';
var auth = loadAuth();
var save = loadSave();
function loadSave() {
  try {
    var s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && Array.isArray(s.team)) { migrateSave(s); return s; }
  } catch (e) {}
  var fresh = {
    name: '旅者' + Math.floor(1000 + Math.random() * 9000),
    // 新账号 0 英雄起步：阵容为空（3×3 九宫格），全部英雄靠召唤获得
    team: [null, null, null, null, null, null, null, null, null],
    quickBattle: { date: '', used: 0 },
    stageCleared: 0,
    // 战役系统：每关星级（0-3）、章节宝箱领取标记、扫荡券
    stageStars: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    chapterChests: {},
    sweepTickets: 0,
    gold: GD.ECONOMY.STARTER_GOLD, gem: GD.ECONOMY.STARTER_GEM,
    pkWin: 0, pkLose: 0,
    unlocked: [],
    // 养成材料小礼包：抽到英雄后可立刻体验进阶/强化/技能升级
    materials: { breakStone: 3, enhanceStone: 5, skillBook: 1 },
    equipment: [],
    equipSeq: 0,
    souls: {},   // 专属魂器：{ heroId: { lv: 0-5（0=未拥有）, shards: 魂器碎片, on: 是否装备 } }
    v2: 1,
    v3: 1,
    v4: 1,
    v5: 1,
    v6: 1,
    lvUncapComp: true   // 等级无上限改版的满级经验补偿：新存档不触发（仅旧存档补发）
  };
  migrateSave(fresh);
  return fresh;
}
// 旧存档迁移：补账号等级与英雄等级字段，缺省 1 级 0 经验
function migrateSave(s) {
  if (!s.account || typeof s.account !== 'object') s.account = { lv: 1, exp: 0 };
  s.account.lv = GD.clampLv(s.account.lv, GD.LEVELS.MAX_ACCOUNT_LV);
  s.account.exp = Math.max(0, Math.floor(Number(s.account.exp)) || 0);
  if (s.account.lv >= GD.LEVELS.MAX_ACCOUNT_LV) s.account.exp = 0;
  // 等级无上限改版补偿：旧版满级（20）后经验被清零，一次性补一级经验 840 并立即结算升级（Opus 评审）
  if (s.account.lv >= 20 && !s.lvUncapComp) {
    s.lvUncapComp = true;
    s.account.exp += 840;
    while (s.account.exp >= GD.accountExpNeed(s.account.lv)) {
      s.account.exp -= GD.accountExpNeed(s.account.lv);
      s.account.lv++;
    }
  }
  if (!s.heroes || typeof s.heroes !== 'object') s.heroes = {};
  HEROES.forEach(function (h) {
    var st = s.heroes[h.id];
    if (!st || typeof st !== 'object') st = { lv: 1, exp: 0 };
    st.lv = GD.clampLv(st.lv, GD.LEVELS.MAX_HERO_LV);
    st.exp = Math.max(0, Math.floor(Number(st.exp)) || 0);
    if (st.lv >= GD.LEVELS.MAX_HERO_LV) st.exp = 0;
    // ---- v4 养成字段：星级/阶位/技能等级/碎片（旧存档默认 1 星、白阶、技能 1 级、0 碎片）----
    st.star = GD.clampInt(st.star, 1, GD.GROWTH.MAX_STAR);
    st.tier = GD.clampInt(st.tier, 0, GD.GROWTH.MAX_TIER);
    st.skillLv = GD.clampInt(st.skillLv, 1, GD.skillMaxLv(st.tier, st.star));
    st.shards = Math.max(0, Math.floor(Number(st.shards)) || 0);
    s.heroes[h.id] = st;
  });
  // ---- 专属魂器迁移：老玩家默认无魂器（lv 0），上线后按新规则获取；逐英雄清洗钳制 ----
  if (!s.souls || typeof s.souls !== 'object') s.souls = {};
  HEROES.forEach(function (h) {
    var so = s.souls[h.id];
    if (!so || typeof so !== 'object') so = { lv: 0, shards: 0, on: true };
    so.lv = GD.clampInt(so.lv, 0, GD.SOUL.MAX_LV);
    so.shards = Math.max(0, Math.floor(Number(so.shards)) || 0);
    so.on = so.on !== false;
    s.souls[h.id] = so;
  });
  // ---- v4 养成材料与装备背包 ----
  if (!s.materials || typeof s.materials !== 'object') s.materials = {};
  ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
    s.materials[k] = Math.max(0, Math.floor(Number(s.materials[k])) || 0);
  });
  if (!Array.isArray(s.equipment)) s.equipment = [];
  if (typeof s.equipSeq !== 'number') s.equipSeq = 0;
  var seenEquipSlot = {};
  s.equipment = s.equipment.filter(function (p) {
    if (!p || typeof p !== 'object') return false;
    if (!GD.GROWTH.EQUIP.SLOTS[p.slot] || !GD.QUALITY_ORDER[p.quality]) return false;
    p.lv = GD.clampInt(p.lv, 0, GD.GROWTH.EQUIP.MAX_LV);
    // 套装/副属性（旧装备默认无套装、无副属性，不丢装备）
    if (!p.set || !GD.GROWTH.EQUIP.SETS[p.set]) p.set = null;
    p.subs = GD.sanitizeSubs(p.subs, p.quality);
    if (typeof p.uid !== 'number') p.uid = ++s.equipSeq;
    if (p.uid > s.equipSeq) s.equipSeq = p.uid;
    if (p.hero && !HERO_MAP[p.hero]) p.hero = null;
    if (p.hero) {
      var key = p.hero + ':' + p.slot;
      if (seenEquipSlot[key]) p.hero = null;   // 同一英雄同部位只能穿一件，多余的自动卸下
      else seenEquipSlot[key] = true;
    }
    return true;
  });
  if (!s.v4) {
    // 老玩家养成上线礼包（一次性）：材料 + 3 件稀有装备，立刻可体验养成
    s.materials.breakStone += 15;
    s.materials.enhanceStone += 15;
    s.materials.skillBook += 5;
    ['weapon', 'armor', 'boots'].forEach(function (slot) {
      s.equipment.push({ uid: ++s.equipSeq, slot: slot, quality: 'rare', lv: 0, hero: null });
    });
    s.v4 = 1;
  }
  // ---- v5 迁移：英雄升级改金币消耗（闪烁之光模式）----
  // 英雄等级保留不降级；存量英雄经验按 1 经验 = 2 金币一次性折算返还，经验清零
  if (!s.v5) {
    var refund = 0;
    HEROES.forEach(function (h) {
      var st = s.heroes[h.id];
      if (st && st.exp > 0) { refund += st.exp * 2; st.exp = 0; }
    });
    if (refund > 0) s.gold = (typeof s.gold === 'number' ? s.gold : 0) + refund;
    s.v5 = 1;
  }
  if (typeof s.gold !== 'number') s.gold = 0;
  if (typeof s.gem !== 'number') s.gem = 0;
  if (typeof s.stageCleared !== 'number') s.stageCleared = 0;
  s.stageCleared = GD.clampInt(s.stageCleared, 0, 1000); // 无限关卡：上限 1000 防异常数据
  // ---- 战役系统迁移：星级 / 章节宝箱 / 扫荡券 ----
  // 旧存档无星级记录：已通关关卡默认补 2 星（存活率 ≥2/3 的中档，不白给 3 星扫荡门槛）
  if (!Array.isArray(s.stageStars)) {
    s.stageStars = [];
    for (var si0 = 0; si0 < Math.max(10, s.stageCleared); si0++) s.stageStars.push(si0 < s.stageCleared ? 2 : 0);
  }
  while (s.stageStars.length < Math.max(10, s.stageCleared)) s.stageStars.push(0);
  s.stageStars = s.stageStars.map(function (v, i) {
    var st = GD.clampInt(v, 0, 3);
    if (i < s.stageCleared && st < 1) st = 2;   // 已通关至少有星（异常数据兜底）
    if (i >= s.stageCleared) st = 0;            // 未通关无星
    return st;
  });
  if (!s.chapterChests || typeof s.chapterChests !== 'object') s.chapterChests = {};
  // 老玩家战役上线礼：5 张扫荡券（新存档在 fresh 里显式写 0，不会触发）
  if (typeof s.sweepTickets !== 'number') s.sweepTickets = 5;
  s.sweepTickets = Math.max(0, Math.floor(s.sweepTickets));
  if (typeof s.pkWin !== 'number') s.pkWin = 0;
  if (typeof s.pkLose !== 'number') s.pkLose = 0;
  // ---- v2 迁移：召唤/经济系统 ----
  if (!Array.isArray(s.unlocked)) {
    // 老存档：初始英雄 + 已上阵英雄保留解锁，其余需召唤
    var un = {};
    GD.STARTER_HEROES.forEach(function (id) { un[id] = true; });
    (s.team || []).forEach(function (id) { if (id && HERO_MAP[id]) un[id] = true; });
    s.unlocked = Object.keys(un);
  }
  s.unlocked = s.unlocked.filter(function (id) { return HERO_MAP[id]; });
  // 阵容规整：三排 9 格（旧两排 6 格自动映射：原前排→前排、原后排→后排，中排空，不丢人）；
  // 已上阵英雄一律保留解锁，绝不回收（老玩家不受 0 英雄新规影响）
  var team9 = B.normalizeTeam(Array.isArray(s.team) ? s.team : []);
  s.team = team9 || [null, null, null, null, null, null, null, null, null];
  var seenTeam = {};
  s.team = s.team.map(function (id) {
    if (!id || seenTeam[id]) return null;
    seenTeam[id] = true;
    return id;
  });
  s.team.forEach(function (id) { if (id && s.unlocked.indexOf(id) < 0) s.unlocked.push(id); });
  // 预设阵型（6 套）：旧单套阵容迁移为预设1 并设为生效，预设2-6 初始为空
  // 上阵上限 5 人（2026-12-02 对齐官方 5v5）：存量 6 人预设按格位顺序保留前 5 人，
  // 第 6 人自动下阵（英雄本体/养成不动），并置一次性提示标记
  var deployTrimmed = false;
  function sanitizePresetTeam(t) {
    var arr = B.normalizeTeam(Array.isArray(t) ? t : []) || [null, null, null, null, null, null, null, null, null];
    var seen = {}, count = 0;
    return arr.map(function (id) {
      if (!id || !HERO_MAP[id] || seen[id]) return null;
      if (count >= B.MAX_DEPLOY) { deployTrimmed = true; return null; }
      seen[id] = true; count++;
      return id;
    });
  }
  if (!Array.isArray(s.formations) || s.formations.length !== 6) {
    s.formations = [];
    for (var fi = 0; fi < 6; fi++) {
      s.formations.push({ name: '阵型' + (fi + 1), team: fi === 0 ? s.team.slice() : [null, null, null, null, null, null, null, null, null] });
    }
    s.activeFormation = 0;
  }
  s.formations.forEach(function (f, fi) {
    if (!f || typeof f !== 'object') f = s.formations[fi] = { name: '阵型' + (fi + 1), team: [] };
    if (typeof f.name !== 'string' || !f.name) f.name = '阵型' + (fi + 1);
    f.name = f.name.slice(0, 8);
    f.team = sanitizePresetTeam(f.team);
    f.team.forEach(function (id) { if (id && s.unlocked.indexOf(id) < 0) s.unlocked.push(id); });
  });
  s.activeFormation = GD.clampInt(s.activeFormation, 0, 5);
  s.team = s.formations[s.activeFormation].team.slice();
  if (deployTrimmed && !s.deployTrimNoticeShown) s.deployTrimNotice = 1; // 上线后弹一次迁移提示
  // 快速战斗每日次数
  if (!s.quickBattle || typeof s.quickBattle !== 'object') s.quickBattle = { date: '', used: 0 };
  if (typeof s.quickBattle.date !== 'string') s.quickBattle.date = '';
  s.quickBattle.used = Math.max(0, Math.floor(Number(s.quickBattle.used)) || 0);
  if (!s.v2) { s.gold += GD.ECONOMY.WELCOME_GOLD; s.gem += GD.ECONOMY.WELCOME_GEM; s.v2 = 1; }
  if (typeof s.gemPity !== 'number') s.gemPity = 0;
  if (typeof s.goldPity !== 'number') s.goldPity = 0;
  if (typeof s.gemLegendPity !== 'number') s.gemLegendPity = 0;
  if (typeof s.firstTenDone !== 'boolean') s.firstTenDone = false;
  if (!s.daily || typeof s.daily !== 'object') s.daily = { date: '', stage: 0, pk: 0, summon: 0, ai: 0, claimed: {} };
  if (!s.daily.claimed || typeof s.daily.claimed !== 'object') s.daily.claimed = {};
  if (!s.signin || typeof s.signin !== 'object') s.signin = { lastDate: '', day: 0 };
  if (typeof s.signin.day !== 'number') s.signin.day = 0;
  if (!s.idle || typeof s.idle !== 'object' || typeof s.idle.lastClaim !== 'number') s.idle = { lastClaim: Date.now() };
  if (typeof s.summonCount !== 'number') s.summonCount = 0;
  if (typeof s.aiWin !== 'number') s.aiWin = 0;
  if (typeof s.aiLose !== 'number') s.aiLose = 0;
  if (!s.achievements || typeof s.achievements !== 'object' || !s.achievements.claimed || typeof s.achievements.claimed !== 'object') {
    s.achievements = { claimed: {} };
  }
  // ---- GM 发放：已应用发放 id 记录（回执丢失时去重，防重复领取）----
  if (!Array.isArray(s.appliedGrants)) s.appliedGrants = [];
  s.appliedGrants = s.appliedGrants.filter(function (x) { return typeof x === 'string'; }).slice(-200);
  // ---- 好友系统：好友码 + 设备 uid（旧存档自动生成）----
  if (typeof s.friendCode !== 'string' || !/^[A-Z0-9]{6}$/.test(s.friendCode)) s.friendCode = genFriendCode();
  if (typeof s.uid !== 'string' || !s.uid) s.uid = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  // ---- 反馈10条（2026-12-02）：设置 / 新手引导 / 碎片商店 / 周BOSS提醒 ----
  if (!s.settings || typeof s.settings !== 'object') s.settings = {};
  s.settings.battleSpeed = [1, 2, 4].indexOf(s.settings.battleSpeed) >= 0 ? s.settings.battleSpeed : 1;
  // 老玩家（已有英雄或推图进度）不弹新手引导
  if (typeof s.tutorialDone !== 'boolean') s.tutorialDone = !!((s.unlocked && s.unlocked.length > 0) || s.stageCleared > 0);
  if (!s.shop || typeof s.shop !== 'object') s.shop = { date: '', buys: {} };
  if (typeof s.shop.date !== 'string') s.shop.date = '';
  if (!s.shop.buys || typeof s.shop.buys !== 'object') s.shop.buys = {};
  if (typeof s.bossSeenWeek !== 'string') s.bossSeenWeek = '';
  if (typeof s.uniShards !== 'number' || s.uniShards < 0) s.uniShards = 0;
  if (typeof s.updatedAt !== 'number') s.updatedAt = 0; // 云存档冲突比较用
}
function genFriendCode() {
  var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var c = '';
  for (var i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
function persist() {
  save.updatedAt = Date.now();
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  if (typeof scheduleCloudUpload === 'function') scheduleCloudUpload();
  if (typeof reportRankSoon === 'function') reportRankSoon(); // 快照变化事件上报（防抖合并）
}

// ---------- 经济系统辅助 ----------
function todayStr() {
  var d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function isUnlocked(id) { return save.unlocked.indexOf(id) >= 0; }
function teamHeroCount() {
  return save.team.filter(function (id) { return id && HERO_MAP[id]; }).length;
}
// 战斗入口统一检查：0 英雄 → 引导召唤；未满 5 人 → 提示后可选继续或去布阵
function ensureTeamForBattle() {
  var n = teamHeroCount();
  if (n === 0) {
    if (save.unlocked.length === 0) {
      alert('你还没有任何英雄！先去召唤神殿召唤英雄，再回来战斗。');
      renderSummon(); showView('summon');
    } else {
      alert('阵容是空的！先去布阵，把已解锁英雄放上阵。');
      openTeamEditor('home');
    }
    return false;
  }
  if (n < B.MAX_DEPLOY) {
    if (!confirm('当前阵容只有 ' + n + '/' + B.MAX_DEPLOY + ' 人，未满编战斗会比较吃力。\n点「确定」直接开战，点「取消」去布阵补人。')) {
      openTeamEditor('home');
      return false;
    }
  }
  return true;
}
function refreshDaily() {
  var t = todayStr();
  if (save.daily.date !== t) {
    save.daily = { date: t, stage: 0, pk: 0, summon: 0, ai: 0, claimed: {} };
    persist();
  }
}
function bumpDaily(key) {
  refreshDaily();
  save.daily[key] = (save.daily[key] || 0) + 1;
  persist();
}
function addCurrency(gold, gem) {
  save.gold += gold || 0;
  save.gem += gem || 0;
  persist();
  renderTop();
}
function currencyText(c) {
  var parts = [];
  if (c.gold) parts.push('金币 +' + c.gold);
  if (c.gem) parts.push('钻石 +' + c.gem);
  return parts.join(' · ');
}
function rewardText(r) {
  var parts = [];
  var ct = currencyText(r);
  if (ct) parts.push(ct);
  var mt = materialsText(r);
  if (mt) parts.push(mt);
  if (r.sweepTicket) parts.push('扫荡券 +' + r.sweepTicket);
  if (r.uniShards) parts.push('星辉尘 +' + r.uniShards);
  return parts.join(' · ');
}
// 通用奖励发放：金币/钻石/养成材料/扫荡券/通用碎片（任务、签到、章节宝箱共用）
function grantReward(r) {
  if (!r) return;
  ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
    if (r[k]) save.materials[k] += r[k];
  });
  if (r.sweepTicket) save.sweepTickets += r.sweepTicket;
  if (r.uniShards) save.uniShards = (save.uniShards || 0) + r.uniShards;
  addCurrency(r.gold || 0, r.gem || 0);
}
function idlePending() {
  var rates = GD.idleRates(save.stageCleared, save.account.lv);
  var hours = (Date.now() - save.idle.lastClaim) / 3600000;
  hours = Math.min(hours, GD.ECONOMY.IDLE.capHours);
  if (hours < 0) hours = 0;
  return {
    hours: hours,
    gold: Math.floor(hours * rates.goldPerHour),
    exp: Math.floor(hours * rates.expPerHour),
    rates: rates
  };
}
function claimableTaskCount() {
  refreshDaily();
  var n = 0;
  GD.ECONOMY.DAILY_TASKS.forEach(function (t) {
    if ((save.daily[t.key] || 0) >= t.target && !save.daily.claimed[t.key]) n++;
  });
  return n;
}
function refreshDots() {
  refreshDaily();
  var canSign = save.signin.lastDate !== todayStr();
  var tasks = claimableTaskCount() > 0;
  var idleP = idlePending();
  var idle = idleP.gold > 0;
  var idleFull = idleP.hours >= GD.ECONOMY.IDLE.capHours; // 满仓：红点脉冲提醒领取
  var ach = claimableAchCount() > 0;
  var fr = social.requests.length > 0 || social.gifts.length > 0;
  var wb = !!(typeof bossClient !== 'undefined' && bossClient.state && bossClient.state.boss && bossClient.state.remainingHp > 0 && bossClient.state.attemptsLeft > 0);
  var soulAct = typeof anySoulActionable === 'function' && anySoulActionable();
  [['dot-signin', canSign], ['dot-tasks', tasks], ['dot-tasks2', tasks], ['dot-idle', idle], ['dot-idle2', idle], ['dot-ach', ach], ['dot-friends', fr], ['dot-weekboss', wb], ['dot-heroes', soulAct]].forEach(function (pair) {
    var el = $(pair[0]);
    if (el) el.classList.toggle('hidden', !pair[1]);
  });
  ['dot-idle', 'dot-idle2'].forEach(function (id) {
    var el = $(id);
    if (el) el.classList.toggle('full', idleFull);
  });
}

// ---------- 等级辅助 ----------
function heroState(id) { return save.heroes[id] || { lv: 1, exp: 0, star: 1, tier: 0, skillLv: 1, shards: 0 }; }
function heroLv(id) { return heroState(id).lv; }
function teamLevels(team) {
  var o = {};
  team.forEach(function (id) { if (id && HERO_MAP[id]) o[id] = heroLv(id); });
  return o;
}

// ---------- 养成辅助 ----------
function equippedPieces(heroId) {
  return save.equipment.filter(function (p) { return p.hero === heroId; });
}
function heroGrowth(id) {
  var st = heroState(id);
  var so = (save.souls && save.souls[id]) || { lv: 0, on: true };
  return {
    star: st.star, tier: st.tier, skillLv: st.skillLv,
    soulLv: so.lv || 0, soulOn: so.on !== false,
    equip: equippedPieces(id).map(function (p) {
      return { slot: p.slot, quality: p.quality, lv: p.lv, set: p.set || null, subs: p.subs || [] };
    })
  };
}
function soulState(id) {
  if (!save.souls) save.souls = {};
  if (!save.souls[id]) save.souls[id] = { lv: 0, shards: 0, on: true };
  return save.souls[id];
}
// 魂器可操作判定（红点用）：已解锁且（可合成 或 碎片+金币够升级）
function soulActionable(id) {
  if (!isUnlocked(id)) return false;
  var h = HERO_MAP[id];
  var so = soulState(id);
  if (so.lv >= GD.SOUL.MAX_LV) return false;
  if (so.lv === 0) return so.shards >= GD.SOUL.SYNTH_COST[h.quality];
  var uc = GD.soulUpgradeCost(id, so.lv);
  return so.shards >= uc.shards && save.gold >= uc.gold;
}
function anySoulActionable() {
  return HEROES.some(function (h) { return soulActionable(h.id); });
}
// 发放魂器碎片：魂器已满 Lv5 时每片改发金币（Opus 定稿）。返回实际入账 {shards, gold}
function addSoulShards(id, n) {
  n = Math.max(0, Math.floor(n) || 0);
  if (!n || !HERO_MAP[id]) return { shards: 0, gold: 0 };
  var so = soulState(id);
  if (so.lv >= GD.SOUL.MAX_LV) {
    var g = n * (GD.SOUL.FULL_CONVERT_GOLD || 300);
    save.gold += g;
    return { shards: 0, gold: g };
  }
  so.shards += n;
  return { shards: n, gold: 0 };
}
function teamGrowth(team) {
  var o = {};
  team.forEach(function (id) { if (id && HERO_MAP[id]) o[id] = heroGrowth(id); });
  return o;
}
// 养成后属性（等级+星级+进阶+装备+魂器战力，不含账号加成；与战斗计算共用 calcStats）
function leveledStats(h) {
  var st = GD.calcStats(h, { lv: heroLv(h.id), growth: heroGrowth(h.id) });
  return { hp: st.hp, atk: st.atk, def: st.def, spd: st.spd, soulPower: st.soulPower || 0 };
}
function equipName(p) { return GD.GROWTH.EQUIP.NAMES[p.slot][p.quality]; }
function subText(sub) {
  var name = GD.GROWTH.EQUIP.SUBS.NAMES[sub.k] || sub.k;
  return name + ' +' + sub.v + (sub.k === 'spd' ? '' : '%');
}
function equipStatsText(p) {
  var s = GD.equipPieceStats(p);
  var parts = [];
  if (s.hp) parts.push('生命 +' + s.hp);
  if (s.atk) parts.push('攻击 +' + s.atk);
  if (s.def) parts.push('防御 +' + s.def);
  if (s.spd) parts.push('速度 +' + s.spd);
  if (s.crit) parts.push('暴击率 +' + s.crit + '%');
  (p.subs || []).forEach(function (sub) { parts.push(subText(sub)); });
  return parts.join(' · ');
}
function equipSetTag(p) {
  if (!p.set || !GD.GROWTH.EQUIP.SETS[p.set]) return '';
  return '<span class="set-tag set-' + p.set + '">' + GD.GROWTH.EQUIP.SETS[p.set].name + '</span>';
}
// 某英雄当前套装进度与已激活加成文本
function setBonusLines(heroId) {
  var tot = GD.equipTotals(heroGrowth(heroId).equip);
  var lines = [];
  Object.keys(GD.GROWTH.EQUIP.SETS).forEach(function (setId) {
    var n = tot.setCounts[setId] || 0;
    if (!n) return;
    var set = GD.GROWTH.EQUIP.SETS[setId];
    var active = [];
    set.bonuses.forEach(function (b) {
      if (n < b.n) return;
      var bits = [];
      if (b.atkPct) bits.push('攻击+' + b.atkPct + '%');
      if (b.hpPct) bits.push('生命+' + b.hpPct + '%');
      if (b.defPct) bits.push('防御+' + b.defPct + '%');
      if (b.spd) bits.push('速度+' + b.spd);
      if (b.crit) bits.push('暴击率+' + b.crit + '%');
      if (b.skillPct) bits.push('技能伤害+' + b.skillPct + '%');
      if (b.startEnergy) bits.push('开局怒气+' + b.startEnergy);
      active.push(b.n + '件：' + bits.join(' '));
    });
    lines.push('<div class="set-line"><span class="set-tag set-' + setId + '">' + set.name + '</span> ' +
      n + '/6 件' + (active.length ? ' · ' + active.join('；') : '（2 件激活）') + '</div>');
  });
  return lines;
}
function materialsText(m) {
  var parts = [];
  ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
    if (m[k]) parts.push(GD.GROWTH.MATERIALS[k] + ' +' + m[k]);
  });
  return parts.join(' · ');
}
function dropsText(d) {
  var parts = [];
  var mt = materialsText(d);
  if (mt) parts.push(mt);
  if (d.soulShards) parts.push('魂器碎片 +' + d.soulShards + '（随机上阵英雄）');
  if (d.equip) {
    var setName = (d.equip.set && GD.GROWTH.EQUIP.SETS[d.equip.set]) ? ' · ' + GD.GROWTH.EQUIP.SETS[d.equip.set].name : '';
    parts.push('装备「' + equipName(d.equip) + '」（' + QUALITY_NAME[d.equip.quality] + setName + '）');
  }
  return parts.length ? '掉落：' + parts.join(' · ') : '';
}
function applyDrops(d) {
  if (!d) return;
  ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
    if (d[k]) save.materials[k] += d[k];
  });
  if (d.soulShards) {
    // 魂器碎片定向：随机一名已上阵且魂器未满级的英雄（Opus 定稿：分配给未满级者）
    var pool = save.team.filter(function (id) { return id && HERO_MAP[id] && soulState(id).lv < GD.SOUL.MAX_LV; });
    if (!pool.length) pool = save.team.filter(function (id) { return id && HERO_MAP[id]; });
    if (!pool.length) pool = save.unlocked.slice();
    if (pool.length) {
      var target = pool[Math.floor(Math.random() * pool.length)];
      addSoulShards(target, d.soulShards);
    }
  }
  if (d.heroShards) {
    // 英雄碎片（首通，Opus 定稿）：随机一名上阵未满星英雄，数量按其品质；全员满星改发等值星辉尘
    var tier = d.heroShards === 2 ? 1 : 0;
    var hpool = save.team.filter(function (id) { return id && HERO_MAP[id] && heroState(id).star < GD.GROWTH.MAX_STAR; });
    if (hpool.length) {
      var htarget = hpool[Math.floor(Math.random() * hpool.length)];
      var amt = GD.SHOP.FIRST_CLEAR[HERO_MAP[htarget].quality][tier];
      save.heroes[htarget].shards += amt;
      d.heroShardsHero = htarget;
      d.heroShardsAmt = amt;
    } else {
      var anyTeam = save.team.filter(function (id) { return id && HERO_MAP[id]; });
      if (anyTeam.length) {
        var q0 = HERO_MAP[anyTeam[0]].quality;
        var uniAmt = Math.round(GD.SHOP.FIRST_CLEAR[q0][tier] * GD.SHOP.UNI_PER_SHARD[q0]);
        save.uniShards = (save.uniShards || 0) + uniAmt;
        d.heroShardsUni = uniAmt;
      }
    }
  }
  if (d.equip) {
    save.equipment.push({
      uid: ++save.equipSeq, slot: d.equip.slot, quality: d.equip.quality, lv: 0, hero: null,
      set: d.equip.set || null, subs: d.equip.subs || []
    });
  }
  persist();
}
// 战斗经验发放（闪烁之光模式）：英雄不再吃经验，原英雄经验全额折算为账号经验
// 返回升级信息 { account: {from,to}|null, heroes: [] }（heroes 保留空数组兼容旧调用）
function grantExp(teamIds, reward) {
  var ups = { account: null, heroes: [] };
  if (!reward) return ups;
  var accFrom = save.account.lv;
  var gain = (reward.account || 0) + (reward.hero || 0);
  if (GD.addExp(save.account, gain, GD.accountExpNeed, GD.LEVELS.MAX_ACCOUNT_LV) > 0) {
    ups.account = { from: accFrom, to: save.account.lv };
  }
  persist();
  return ups;
}
function showLevelUps(ups) {
  if (!ups || !ups.account) return;
  var lines = '<div class="levelup-line">账号 <span>Lv.' + ups.account.from + '</span><span class="lu-arrow">→</span><span class="lu-new">Lv.' + ups.account.to + '</span><span class="lu-note">全队生命/攻击 +' + (GD.LEVELS.ACCOUNT_BONUS_PER_LV * 100) + '% · 英雄等级上限提升至 Lv.' + ups.account.to + '</span></div>';
  $('levelup-lines').innerHTML = lines;
  $('levelup-modal').classList.remove('hidden');
}

// ---------- 工具 ----------
function $(id) { return document.getElementById(id); }
function shortName(name) { var p = name.split('·'); return p[p.length - 1]; }
function statLabel(stat) { return { atk: '攻击', def: '防御', spd: '速度', crit: '暴击率', critDmg: '暴击伤害' }[stat] || stat; }

function shade(hex, f) {
  var n = parseInt(hex.slice(1), 16);
  var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

// 每位英雄专属徽记（同职业不同变体，去掉颜色也能辨认）
var HERO_EMBLEM = {
  ron: '<path d="M50 22 L73 30 V52 C73 67 63 75 50 81 C37 75 27 67 27 52 V30 Z"/>' +
       '<path d="M50 31 L64 36 V52 C64 62 58 67 50 71 C42 67 36 62 36 52 V36 Z" fill-opacity=".35"/>',
  grum: '<path d="M31 22 H69 V56 C69 69 61 76 50 81 C39 76 31 69 31 56 Z"/>' +
        '<rect x="47.5" y="28" width="5" height="44" fill-opacity=".35"/>' +
        '<circle cx="50" cy="34" r="3.4" fill-opacity=".35"/>',
  barok: '<rect x="47" y="30" width="6" height="52" rx="2.5"/>' +
         '<path d="M53 22 C66 26 72 36 71 48 C63 42 57 40 53 40 Z"/><path d="M47 26 C40 30 37 37 38 44 C42 39 45 37 47 36 Z" fill-opacity=".6"/>',
  kaiser: '<path d="M50 14 L56 26 V54 L44 54 V26 Z"/><rect x="37" y="54" width="26" height="5.5" rx="2"/><rect x="47" y="59.5" width="6" height="11" rx="2"/><circle cx="50" cy="74" r="3.6"/>' +
          '<path d="M63 30 C68 37 68 43 64 48 C66 42 65 36 63 30 Z" fill-opacity=".7"/><path d="M36 36 C32 42 33 48 36 52 C34 46 34 41 36 36 Z" fill-opacity=".7"/>',
  vera: '<rect x="47.4" y="38" width="5.2" height="42" rx="2"/>' +
        '<path d="M50 10 C58 20 60 27 55 34 C52 38 46 38 43 33 C39 26 43 17 50 10 Z"/><path d="M50 20 C54 25 54 29 51.5 32 C49 34 45.5 32 45 28 C44.5 24 47 21 50 20 Z" fill-opacity=".45"/>',
  thorn: '<rect x="47.4" y="38" width="5.2" height="42" rx="2"/>' +
         '<path d="M54 8 L40 28 L48 28 L44 40 L60 19 L51 19 Z"/>',
  karl: '<path d="M64 20 C42 33 42 67 64 80" fill="none" stroke-width="5.5" stroke-linecap="round"/>' +
        '<path d="M64 20 L64 80" fill="none" stroke-width="2" stroke-opacity=".6"/>' +
        '<path d="M66 50 L37 50" fill="none" stroke-width="4" stroke-linecap="round"/><path d="M29 50 L41 44 L41 56 Z"/>',
  elena: '<path d="M66 14 C38 30 38 70 66 86" fill="none" stroke-width="5.5" stroke-linecap="round"/>' +
         '<path d="M66 14 L66 86" fill="none" stroke-width="2" stroke-opacity=".6"/>' +
         '<path d="M68 50 L36 50" fill="none" stroke-width="4" stroke-linecap="round"/><path d="M28 50 L40 44 L40 56 Z"/>' +
         '<path d="M70 30 C78 26 84 26 88 29 C82 33 76 34 71 33 Z" fill-opacity=".75"/><path d="M70 70 C78 74 84 74 88 71 C82 67 76 66 71 67 Z" fill-opacity=".75"/>',
  nightowl: '<path d="M50 18 L57 32 V56 L50 63 L43 56 V32 Z"/><rect x="39" y="63" width="22" height="5" rx="2"/><rect x="47.4" y="68" width="5.2" height="9" rx="2"/>' +
            '<path d="M66 24 C74 30 76 39 73 47 C68 40 65 32 66 24 Z" fill-opacity=".7"/>',
  yueli: '<path d="M50 20 L56 33 V55 L50 62 L44 55 V33 Z"/><rect x="40" y="62" width="20" height="5" rx="2"/><rect x="47.4" y="67" width="5.2" height="9" rx="2"/>' +
         '<path d="M68 16 A13 13 0 1 0 68 42 A10.5 10.5 0 1 1 68 16 Z" fill-opacity=".85"/>',
  lia: '<rect x="46" y="28" width="8" height="40" rx="2"/><rect x="36" y="39" width="28" height="8" rx="2"/>' +
       '<circle cx="50" cy="48" r="23" fill="none" stroke-width="2.4" stroke-opacity=".45"/>',
  sera: '<rect x="45.5" y="24" width="9" height="46" rx="2"/><rect x="34" y="37" width="32" height="9" rx="2"/>' +
        '<path d="M50 8 L52 16 L50 19 L48 16 Z"/><path d="M24 24 L31 28 L30 31 L24 29 Z" fill-opacity=".7"/><path d="M76 24 L69 28 L70 31 L76 29 Z" fill-opacity=".7"/>' +
        '<circle cx="50" cy="47" r="27" fill="none" stroke-width="2" stroke-opacity=".4"/>'
};

function svgAvatar(hero, cls) {
  var gid = 'g' + hero.id;
  var emblem = HERO_EMBLEM[hero.id] || HERO_EMBLEM.kaiser;
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<defs>' +
    '<radialGradient id="' + gid + '" cx=".5" cy=".36" r=".9">' +
    '<stop offset="0" stop-color="' + shade(hero.color, 1.35) + '"/>' +
    '<stop offset=".52" stop-color="' + hero.color + '"/>' +
    '<stop offset="1" stop-color="' + shade(hero.color, 0.42) + '"/></radialGradient>' +
    '<linearGradient id="' + gid + 'e" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e8e4ff"/></linearGradient>' +
    '<pattern id="' + gid + 'p" width="13" height="13" patternUnits="userSpaceOnUse">' +
    '<circle cx="2" cy="2" r="1" fill="#ffffff" opacity=".13"/></pattern></defs>' +
    '<rect width="100" height="100" fill="url(#' + gid + ')"/>' +
    '<rect width="100" height="100" fill="url(#' + gid + 'p)"/>' +
    '<circle cx="50" cy="48" r="34" fill="rgba(255,255,255,.13)"/>' +
    '<circle cx="50" cy="48" r="34" fill="none" stroke="rgba(255,255,255,.32)" stroke-width="1.2"/>' +
    '<path d="M13 16 l1.8 4.2 L19 22 l-4.2 1.8 L13 28 l-1.8 -4.2 L7 22 l4.2 -1.8 Z" fill="#fff" opacity=".6"/>' +
    '<g transform="translate(2,-2) rotate(-7 50 50)">' +
    '<g fill="rgba(18,10,46,.4)" stroke="rgba(18,10,46,.4)" transform="translate(2,2.6)">' + emblem + '</g>' +
    '<g fill="url(#' + gid + 'e)" stroke="#ffffff" stroke-opacity=".55" stroke-width=".7">' + emblem + '</g>' +
    '</g>' +
    '<rect y="84" width="100" height="16" fill="rgba(10,8,32,.3)"/>' +
    '</svg>';
  return '<img class="avatar ' + (cls || '') + '" src="data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '" alt="">';
}

// 英雄形象：全场景统一 2D 全身形象（art2d/<id>.png，AI 生成原创）；加载失败回退 SVG 徽记。
// （旧 Flare 油画头像 art/ 已下线，文件保留但不再引用。）
// 专属魂器图标：程序化 SVG（英雄主题色径向底 + 金环 + 职业器形剪影 + 等级菱点），42 件风格统一、零带宽。
var SOUL_EMBLEM = {
  tank: '<path d="M50 20 L75 29 V49 C75 66 64 77 50 83 C36 77 25 66 25 49 V29 Z"/><path d="M50 28 L67 34 V49 C67 61 60 69 50 74 C40 69 33 61 33 49 V34 Z" fill-opacity=".35"/>',
  warrior: '<path d="M50 14 L57 26 V57 H43 V26 Z"/><rect x="35" y="57" width="30" height="6" rx="2"/><rect x="47" y="63" width="6" height="12" rx="2"/><circle cx="50" cy="79" r="3.4"/>',
  mage: '<circle cx="50" cy="40" r="15"/><rect x="47" y="52" width="6" height="28" rx="2"/><path d="M50 14 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z"/><path d="M72 30 l1.4 3.4 3.4 1.4 -3.4 1.4 -1.4 3.4 -1.4 -3.4 -3.4 -1.4 3.4 -1.4 Z" fill-opacity=".8"/>',
  archer: '<path d="M63 16 C40 30 40 66 63 80" fill="none" stroke-width="5" stroke-linecap="round"/><path d="M63 16 L63 80" fill="none" stroke-width="2" stroke-opacity=".6"/><path d="M64 48 L34 48" fill="none" stroke-width="4" stroke-linecap="round"/><path d="M28 48 L38 42 L38 54 Z"/>',
  assassin: '<path d="M50 16 L57 30 V54 L50 61 L43 54 V30 Z"/><rect x="39" y="61" width="22" height="5" rx="2"/><rect x="47.4" y="66" width="5.2" height="11" rx="2"/><path d="M68 22 C75 28 77 37 74 45 C69 38 67 30 68 22 Z" fill-opacity=".75"/>',
  priest: '<rect x="45" y="22" width="10" height="48" rx="2"/><rect x="33" y="35" width="34" height="10" rx="2"/><circle cx="50" cy="46" r="26" fill="none" stroke-width="2.2" stroke-opacity=".45"/>'
};
function soulIconSVG(hero, lv) {
  var gid = 's' + hero.id;
  var owned = lv > 0;
  var base = owned ? hero.color : '#5b5f7a';
  var emblem = SOUL_EMBLEM[hero.cls] || SOUL_EMBLEM.warrior;
  var pips = '';
  for (var i = 0; i < 5; i++) {
    var x = 34 + i * 8;
    pips += '<path d="M' + x + ' 89 l3 3 -3 3 -3 -3 Z" fill="' + (i < lv ? '#F5C76B' : 'rgba(255,255,255,.25)') + '"/>';
  }
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<defs><radialGradient id="' + gid + '" cx=".5" cy=".36" r=".95">' +
    '<stop offset="0" stop-color="' + shade(base, 1.35) + '"/>' +
    '<stop offset=".55" stop-color="' + base + '"/>' +
    '<stop offset="1" stop-color="' + shade(base, 0.4) + '"/></radialGradient>' +
    '<linearGradient id="' + gid + 'e" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ffe9a8"/></linearGradient></defs>' +
    '<rect width="100" height="100" rx="14" fill="url(#' + gid + ')"/>' +
    '<circle cx="50" cy="48" r="36" fill="rgba(255,255,255,.1)"/>' +
    '<circle cx="50" cy="48" r="36" fill="none" stroke="' + (owned ? '#F5C76B' : 'rgba(255,255,255,.3)') + '" stroke-width="2"/>' +
    '<circle cx="50" cy="48" r="31" fill="none" stroke="rgba(255,233,168,.5)" stroke-width="1"/>' +
    '<g transform="translate(1.5,-3)"><g fill="rgba(18,10,46,.45)" stroke="rgba(18,10,46,.45)" transform="translate(1.6,2)">' + emblem + '</g>' +
    '<g fill="url(#' + gid + 'e)" stroke="#ffffff" stroke-opacity=".55" stroke-width=".7">' + emblem + '</g></g>' +
    pips + '</svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
function soulIconHTML(hero, lv, cls) {
  return '<img class="soul-ico ' + (cls || '') + '" src="' + soulIconSVG(hero, lv) + '" alt="">';
}
var ART_V = '20261204zi';
function spriteImg(hero, cls) {
  return '<img class="avatar sprite ' + (cls || '') + '" src="art2d/' + hero.id + '.png?v=' + ART_V +
    '" data-hero="' + hero.id + '" onerror="window.__spriteFallback(this)" alt="">';
}
window.__spriteFallback = function (img) {
  var hero = HERO_MAP[img.getAttribute('data-hero')];
  if (!hero) return;
  img.onerror = null;
  var tmp = document.createElement('div');
  tmp.innerHTML = svgAvatar(hero, img.className.replace('avatar', '').replace('sprite', '').replace('sprite-full', '').trim());
  if (tmp.firstChild) img.replaceWith(tmp.firstChild);
};
// 英雄详情立绘区：2D 全身形象（CSS contain 完整展示，脚底锚定）
function heroArtFull(hero, cls) {
  return '<img class="avatar sprite-full ' + (cls || '') + '" src="art2d/' + hero.id + '.png?v=' + ART_V +
    '" data-hero="' + hero.id + '" onerror="window.__spriteFallback(this)" alt="">';
}
// 头像场景（排行榜/聊天/好友/玩家弹窗）：2D 形象裁上半身（CSS object-position 锚顶）；
// 加载失败移除自身，露出底层首字占位
function headImgHTML(heroId) {
  return '<img class="head-crop" src="art2d/' + heroId + '.png?v=' + ART_V + '" alt="" onerror="this.remove()">';
}

var STAR_COUNT = { common: 2, rare: 3, epic: 4, legend: 5 };
function starsHTML(n) {
  n = Math.max(0, Math.min(10, n || 0));
  var total = n > 5 ? 10 : 5; // 星级超过 5 星时显示 10 格（CSS 分两排）
  var s = '';
  for (var i = 0; i < total; i++) s += '<span class="' + (i < n ? 'on' : 'off') + '">★</span>';
  return s;
}
function tierBadgeHTML(tier) {
  if (!tier) return '';
  return '<span class="tier-badge" style="color:' + GD.GROWTH.TIER_COLORS[tier] + ';border-color:' + GD.GROWTH.TIER_COLORS[tier] + '">' + GD.GROWTH.TIER_NAMES[tier] + '阶</span>';
}
var STAT_MAX = { hp: 2900, atk: 415, def: 210, spd: 165 };
function statRow(label, val, max, cls) {
  var pct = Math.max(4, Math.round(val / max * 100));
  return '<div class="stat-row"><span class="slabel">' + label + '</span>' +
    '<span class="sbar ' + cls + '"><i style="width:' + pct + '%"></i></span>' +
    '<span class="sval">' + val + '</span></div>';
}
function heroCardHTML(h, opts) {
  opts = opts || {};
  var st = heroState(h.id);
  var ls = leveledStats(h);
  var expHTML = '';
  if (opts.locked) {
    return '<div class="hero-card q-' + h.quality + ' locked-card" data-hero="' + h.id + '">' +
      '<div class="card-inner">' +
      '<div class="portrait locked-portrait">' + spriteImg(h) +
      '<span class="cls-badge cls-' + h.cls + '">' + CLS_NAME[h.cls] + '</span>' +
      '<div class="stars">' + starsHTML(STAR_COUNT[h.quality]) + '</div>' +
      '<div class="lock-veil"><span class="lock-ico"></span><span>未解锁</span></div></div>' +
      '<div class="hname">' + h.name + '</div>' +
      '<div class="hmeta"><span class="qtext-' + h.quality + '">' + QUALITY_NAME[h.quality] + '</span> · ' + CLS_NAME[h.cls] + '</div>' +
      '<div class="locked-tip">在召唤神殿召唤获得</div>' +
      (opts.desc ? '<div class="hdesc">' + h.desc + '</div>' : '') +
      '</div></div>';
  }
  if (opts.desc) {
    if (st.lv >= GD.LEVELS.MAX_HERO_LV) {
      expHTML = '<div class="hero-exp"><div class="hero-exp-bar"><i style="width:100%"></i></div>' +
        '<div class="hero-exp-text">已满级 Lv.' + st.lv + '</div></div>';
    } else if (st.lv >= save.account.lv) {
      expHTML = '<div class="hero-exp"><div class="hero-exp-bar"><i style="width:100%"></i></div>' +
        '<div class="hero-exp-text">已达账号等级上限 Lv.' + save.account.lv + '（提升账号等级解锁）</div></div>';
    } else {
      expHTML = '<div class="hero-exp"><div class="hero-exp-bar"><i style="width:' + Math.round(st.lv / save.account.lv * 100) + '%"></i></div>' +
        '<div class="hero-exp-text">Lv.' + st.lv + ' / 上限 Lv.' + save.account.lv + ' · 升级需 ' + GD.heroLvCost(st.lv) + ' 金币</div></div>';
    }
  }
  return '<div class="hero-card q-' + h.quality + (opts.inTeam ? ' in-team' : '') + '" data-hero="' + h.id + '">' +
    (opts.inTeam ? '<span class="picked-tag">已上阵</span>' : '') +
    '<div class="card-inner">' +
    '<div class="portrait">' + spriteImg(h) +
    '<span class="cls-badge cls-' + h.cls + '">' + CLS_NAME[h.cls] + '</span>' +
    (opts.inTeam ? '' : '<span class="lv-badge">Lv.' + st.lv + '</span>') +
    '<div class="stars">' + starsHTML(st.star) + '</div></div>' +
    '<div class="hname">' + h.name + '</div>' +
    '<div class="hmeta"><span class="qtext-' + h.quality + '">' + QUALITY_NAME[h.quality] + '</span> · ' + CLS_NAME[h.cls] + ' · Lv.' + st.lv + (st.tier ? ' · ' + GD.GROWTH.TIER_NAMES[st.tier] + '阶' : '') + '</div>' +
    '<div class="stat-rows">' +
    statRow('生命', ls.hp, STAT_MAX.hp, 'hp') +
    statRow('攻击', ls.atk, STAT_MAX.atk, 'atk') +
    statRow('防御', ls.def, STAT_MAX.def, 'def') +
    statRow('速度', ls.spd, STAT_MAX.spd, 'spd') +
    '</div>' +
    expHTML +
    '<div class="skill-chip"><span class="skill-ico"></span><span><span class="sk-name">' + h.skill.name + (st.skillLv > 1 ? ' <span class="sk-lv">Lv.' + st.skillLv + '</span>' : '') + '</span>' +
    '<div class="sk-desc">' + h.skill.desc + '</div></span></div>' +
    (opts.desc ? '<div class="hdesc">' + h.desc + '</div>' : '') +
    '</div></div>';
}

// ---------- 视图切换 ----------
var views = ['home', 'heroes', 'team', 'stages', 'prebattle', 'lobby', 'battle', 'summon', 'tasks', 'signin', 'idle', 'notice', 'record', 'rank', 'hero', 'bag', 'achievements', 'friends', 'boss', 'shop'];
function showView(name) {
  // 切视图时关聊天面板，避免 open 状态与实际可见性脱节导致红点不亮
  if (typeof chatState !== 'undefined' && chatState.open) closeChat();
  // 二级页（布阵/战前/英雄详情）隐藏底部导航，主按钮条贴视口底（UI v2）
  document.body.classList.toggle('no-nav', name === 'team' || name === 'prebattle' || name === 'hero');
  measureBars();
  views.forEach(function (v) { $('view-' + v).classList.toggle('hidden', v !== name); });
  // 排行榜实时推送订阅：打开排行榜页订阅，离开退订
  if (name === 'rank') {
    wsSend({ type: 'rank_subscribe', board: (typeof rankState !== 'undefined' && rankState.board) || 'power' });
    if (typeof rankSubscribed !== 'undefined') rankSubscribed = true;
  } else if (typeof rankSubscribed !== 'undefined' && rankSubscribed) {
    wsSend({ type: 'rank_unsubscribe' });
    rankSubscribed = false;
  }
  document.querySelectorAll('#bottom-nav .nav-item').forEach(function (el) {
    el.classList.toggle('active', el.getAttribute('data-nav') === name);
  });
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-back]').forEach(function (btn) {
  btn.addEventListener('click', function () {
    if (!$('view-lobby').classList.contains('hidden')) leavePk();
    showView('home'); renderHome();
  });
});
document.querySelectorAll('#bottom-nav .nav-item').forEach(function (el) {
  el.addEventListener('click', function () {
    var nav = el.getAttribute('data-nav');
    if (nav === 'lobby') { openLobby(); return; }
    if (!$('view-lobby').classList.contains('hidden')) leavePk();
    if (nav === 'home') { renderHome(); showView('home'); }
    else if (nav === 'heroes') { renderHeroes(); showView('heroes'); }
    else if (nav === 'stages') { renderStages(); showView('stages'); }
    else if (nav === 'bag') { openBag('home'); }
    else if (nav === 'trial') { startAiBattle(); }
  });
});

// ---------- 顶栏 ----------
function renderTop() {
  $('res-gold').textContent = save.gold;
  $('res-gem').textContent = save.gem;
  $('btn-name').textContent = save.name;
  $('player-lv').textContent = 'Lv.' + save.account.lv;
  if (save.account.lv >= GD.LEVELS.MAX_ACCOUNT_LV) {
    $('acc-exp-fill').style.width = '100%';
    $('acc-exp-text').textContent = 'MAX';
  } else {
    var need = GD.accountExpNeed(save.account.lv);
    $('acc-exp-fill').style.width = Math.min(100, Math.round(save.account.exp / need * 100)) + '%';
    $('acc-exp-text').textContent = save.account.exp + '/' + need;
  }
  $('player-avatar').textContent = (save.name || '旅').charAt(0);
  if (typeof updateAccountChip === 'function') updateAccountChip();
}
$('btn-name').addEventListener('click', function () {
  var n = prompt('输入你的名字（最多 12 字）', save.name);
  if (n) { save.name = n.slice(0, 12); persist(); renderTop(); sendRegister(); }
});

// ---------- 主城 ----------
function teamPreviewHTML(team) {
  var ids = (team || []).filter(function (id) { return id && HERO_MAP[id]; });
  var html = '';
  for (var i = 0; i < B.MAX_DEPLOY; i++) {
    var id = ids[i];
    if (id) {
      html += '<div class="mini-hero q-' + HERO_MAP[id].quality + '">' + spriteImg(HERO_MAP[id]) + '<div class="mname">' + shortName(HERO_MAP[id].name) + ' Lv.' + heroLv(id) + '</div></div>';
    } else {
      html += '<div class="mini-hero empty"><img class="avatar" alt=""><div class="mname">空位</div></div>';
    }
  }
  return html;
}
// 主城中央场景：当前预设阵容英雄站立（待机浮动），点场景出击
function renderShowcase() {
  var box = $('scene-team');
  if (!box) return;
  var ids = save.team.filter(function (id) { return id && HERO_MAP[id]; });
  if (!ids.length) {
    // 空阵容：展示召唤引导
    box.innerHTML = '<div class="showcase-empty">' +
      '<div class="se-title">尚无英雄</div>' +
      '<p class="se-text">你的队伍还是空的，去召唤神殿召唤第一批英雄吧！<br>首个十连必出 5 名新英雄（含史诗坦克）。</p>' +
      '<button class="btn primary big" id="btn-goto-summon">去召唤</button></div>';
    $('stage-caption').textContent = '已解锁英雄 ' + save.unlocked.length + ' / ' + HEROES.length + ' · 阵容 ' + ids.length + '/' + B.MAX_DEPLOY;
    $('btn-goto-summon').addEventListener('click', function (e) { e.stopPropagation(); renderSummon(); showView('summon'); });
    return;
  }
  box.innerHTML = ids.map(function (id, i) {
    var h = HERO_MAP[id];
    return '<div class="scene-stand q-' + h.quality + '" style="animation-delay:' + (i * 0.35) + 's">' +
      spriteImg(h, 'scene-stand-img') +
      '<div class="scene-stand-name">' + shortName(h.name) + '<br><span class="ss-lv">Lv.' + heroLv(id) + '</span></div></div>';
  }).join('');
  $('stage-caption').textContent = activePreset().name + ' · 战力 ' + Math.round(myTeamPower(save.team)) + ' · 阵容 ' + ids.length + '/' + B.MAX_DEPLOY + ' · 点场景出击';
}
function renderHome() {
  renderTop();
  renderShowcase();
  refreshDots();
  renderNextStep();
  $('home-team').innerHTML = teamPreviewHTML(save.team);
  $('home-preset-name').textContent = activePreset().name;
  $('home-power').textContent = '战力 ' + Math.round(myTeamPower(save.team));
  $('pk-record').textContent = '联机 PK 战绩：' + save.pkWin + ' 胜 / ' + save.pkLose + ' 负　·　推图进度：第 ' + save.stageCleared + ' 关　·　已解锁英雄：' + save.unlocked.length + ' / ' + HEROES.length;
  maybeStartTutorial();
}
// 主城「下一步推荐」：按当前状态给出最该做的一件事
function renderNextStep() {
  var box = $('next-step');
  if (!box) return;
  var teamCount = save.team.filter(function (id) { return id && HERO_MAP[id]; }).length;
  var html;
  if (!save.unlocked.length) {
    html = '<span class="ns-text">👉 下一步：去召唤神殿召唤你的第一批英雄</span><button class="btn small primary" id="ns-go">去召唤</button>';
    box.innerHTML = html;
    $('ns-go').addEventListener('click', function () { renderSummon(); showView('summon'); });
  } else if (!teamCount) {
    html = '<span class="ns-text">👉 下一步：去布阵场把英雄摆上阵型</span><button class="btn small primary" id="ns-go">去布阵</button>';
    box.innerHTML = html;
    $('ns-go').addEventListener('click', function () { openTeamEditor('home'); });
  } else if (save.stageCleared === 0) {
    html = '<span class="ns-text">👉 下一步：挑战第一关，赢取金币和装备</span><button class="btn small primary" id="ns-go">去挑战</button>';
    box.innerHTML = html;
    $('ns-go').addEventListener('click', function () { renderStages(); showView('stages'); });
  } else {
    var myP = myTeamPower(activePreset().team);
    var enP = enemyPowerOf(save.stageCleared);
    if (myP < enP * 0.85) {
      html = '<span class="ns-text">⚠ 第 ' + (save.stageCleared + 1) + ' 关可能吃力：试试升星、强化装备或换阵容</span><button class="btn small primary" id="ns-go">去养成</button>';
      box.innerHTML = html;
      $('ns-go').addEventListener('click', function () { renderHeroes(); showView('heroes'); });
    } else {
      html = '<span class="ns-text">👉 继续挑战第 ' + (save.stageCleared + 1) + ' 关</span><button class="btn small primary" id="ns-go">去挑战</button>';
      box.innerHTML = html;
      $('ns-go').addEventListener('click', function () { renderStages(); showView('stages'); });
    }
  }
}
// 新手引导：首次进主城高亮 3 步（召唤→布阵→挑战），可跳过，只出现一次
var tutorialActive = false;
var tutorialStep = 0;
var TUTORIAL_STEPS = [
  { target: 'b-summon', title: '第一步 · 召唤英雄', text: '欢迎来到星辉远征！先去「召唤神殿」召唤你的第一批英雄（新号有金币和钻石，够抽好几次）。' },
  { target: 'b-team', title: '第二步 · 布阵', text: '召唤到英雄后，在「布阵场」把他们摆上阵型：坦克放前排扛伤害，输出和治疗放后排。也可以点「一键推荐」自动配队。' },
  { target: 'b-stages', title: '第三步 · 挑战关卡', text: '最后去「战役之门」挑战关卡，赢取金币、装备和养成材料，让英雄越来越强。祝远征顺利！' }
];
function maybeStartTutorial() {
  if (save.tutorialDone || tutorialActive) return;
  if ($('view-home').classList.contains('hidden')) return;
  if (!$('auth-screen').classList.contains('hidden')) return;
  // 登录/游客确认前不弹（新号先过登录页，进游戏后再引导）
  if (!auth.token && !localStorage.getItem(GUEST_ACK_KEY)) return;
  tutorialActive = true;
  tutorialStep = 0;
  $('tutorial-overlay').classList.remove('hidden');
  showTutorialStep();
}
function showTutorialStep() {
  var step = TUTORIAL_STEPS[tutorialStep];
  var el = $(step.target);
  if (!el) { endTutorial(); return; }
  if (el.scrollIntoView) el.scrollIntoView({ block: 'center' });
  var r = el.getBoundingClientRect();
  var spot = $('tutorial-spot');
  spot.style.left = (r.left - 6) + 'px';
  spot.style.top = (r.top - 6) + 'px';
  spot.style.width = (r.width + 12) + 'px';
  spot.style.height = (r.height + 12) + 'px';
  $('tutorial-title').textContent = step.title;
  $('tutorial-text').textContent = step.text;
  $('tutorial-next').textContent = tutorialStep >= TUTORIAL_STEPS.length - 1 ? '开始游戏' : '下一步';
  $('tutorial-progress').textContent = (tutorialStep + 1) + ' / ' + TUTORIAL_STEPS.length;
  var card = $('tutorial-card');
  var below = r.top < window.innerHeight * 0.55;
  card.style.top = below ? Math.min(window.innerHeight - 190, r.bottom + 18) + 'px' : Math.max(12, r.top - 180) + 'px';
}
function endTutorial() {
  tutorialActive = false;
  save.tutorialDone = true;
  persist();
  $('tutorial-overlay').classList.add('hidden');
}
$('tutorial-next').addEventListener('click', function () {
  tutorialStep++;
  if (tutorialStep >= TUTORIAL_STEPS.length) endTutorial();
  else showTutorialStep();
});
$('tutorial-skip').addEventListener('click', endTutorial);
window.addEventListener('resize', function () { if (tutorialActive) showTutorialStep(); });
$('btn-edit-team').addEventListener('click', function () { openTeamEditor('home'); });
$('scene-team').addEventListener('click', function () {
  if (!save.team.some(function (id) { return id && HERO_MAP[id]; })) return;
  renderStages(); showView('stages');
});
// 功能建筑与活动列入口
$('b-summon').addEventListener('click', function () { renderSummon(); showView('summon'); });
$('b-heroes').addEventListener('click', function () { renderHeroes(); showView('heroes'); });
$('b-team').addEventListener('click', function () { openTeamEditor('home'); });
$('b-arena').addEventListener('click', function () { openLobby(); });
$('b-stages').addEventListener('click', function () { renderStages(); showView('stages'); });
$('b-idle').addEventListener('click', function () { renderIdle(); showView('idle'); });
$('b-record').addEventListener('click', function () { openRank(); });
$('btn-goto-record').addEventListener('click', function () { renderRecord(); showView('record'); });
$('b-notice').addEventListener('click', function () { showView('notice'); });
$('b-tasks').addEventListener('click', function () { renderTasks(); showView('tasks'); });
$('act-weekboss').addEventListener('click', function () { openBoss(); });
$('b-shop').addEventListener('click', function () { renderShop(); showView('shop'); });
$('act-signin').addEventListener('click', function () { renderSignin(); showView('signin'); });
$('act-notice').addEventListener('click', function () { showView('notice'); });
$('act-tasks').addEventListener('click', function () { renderTasks(); showView('tasks'); });
$('act-idle').addEventListener('click', function () { renderIdle(); showView('idle'); });
function startAiBattle() {
  if (!ensureTeamForBattle()) return;
  var enemy = B.randomTeam();
  startLocalBattle(save.team, enemy, {
    title: '试炼场 · AI 练手战', enemyLabel: 'AI 阵容', kind: 'ai', starB: 3,
    onEnd: function (winner) {
      if (winner === 'A') save.aiWin++; else save.aiLose++;
      persist();
      return '';
    },
    expFor: function (winner) { return winner === 'A' ? GD.EXP_REWARDS.aiWin : GD.EXP_REWARDS.aiLoss; },
    currencyFor: function (winner) { return winner === 'A' ? GD.ECONOMY.CURRENCY.aiWin : GD.ECONOMY.CURRENCY.aiLoss; }
  });
}
$('b-trial').addEventListener('click', startAiBattle);

// ---------- 图鉴（闪烁之光式紧凑网格：4 列小格 + 职业筛选 + 排序）----------
var codexFilter = 'all', codexSort = 'quality', codexOwnFilter = 'all';
var CLS_SHORT = { tank: '坦', warrior: '战', mage: '法', archer: '射', assassin: '刺', priest: '牧' };
function codexCellHTML(h) {
  var st = heroState(h.id);
  var unlocked = isUnlocked(h.id);
  var inTeam = save.team.indexOf(h.id) >= 0;
  var html = '<div class="codex-cell q-' + h.quality + (unlocked ? '' : ' locked') + (inTeam ? ' in-team' : '') + '" data-hero="' + h.id + '">';
  html += '<div class="cell-portrait">' + spriteImg(h) +
    '<span class="cell-cls">' + (CLS_SHORT[h.cls] || '') + '</span>' +
    (unlocked ? '<span class="cell-lv">Lv.' + st.lv + '</span>' : '<span class="cell-lock"></span>') +
    (unlocked ? '<span class="cell-owned-tag">已拥有</span>' : '') +
    (inTeam ? '<span class="cell-team-tag">上阵中</span>' : '') +
    '</div>';
  html += '<div class="cell-name">' + shortName(h.name) + '</div>';
  html += unlocked
    ? '<div class="cell-sub"><span class="cell-stars">★' + st.star + '</span><span class="cell-tier">' + GD.GROWTH.TIER_NAMES[st.tier] + '阶</span></div>'
    : '<div class="cell-sub cell-shards">碎片 ' + st.shards + '/' + GD.GROWTH.STAR_COST[0].shards + '</div>';
  html += '</div>';
  return html;
}
function renderCodexControls() {
  var filters = [['all', '全部'], ['tank', '坦克'], ['warrior', '战士'], ['mage', '法师'], ['archer', '射手'], ['assassin', '刺客'], ['priest', '牧师']];
  var ownFilters = [['all', '全部'], ['owned', '已拥有'], ['locked', '未拥有']];
  var sorts = [['quality', '品质'], ['level', '等级'], ['power', '战力']];
  $('codex-controls').innerHTML =
    '<div class="codex-chips">' + filters.map(function (f) {
      return '<button class="chip' + (codexFilter === f[0] ? ' on' : '') + '" data-cfilter="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="codex-chips sort"><span class="sort-label">拥有</span>' + ownFilters.map(function (f) {
      return '<button class="chip' + (codexOwnFilter === f[0] ? ' on' : '') + '" data-cown="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="codex-chips sort"><span class="sort-label">排序</span>' + sorts.map(function (s) {
      return '<button class="chip' + (codexSort === s[0] ? ' on' : '') + '" data-csort="' + s[0] + '">' + s[1] + '</button>';
    }).join('') + '</div>';
  document.querySelectorAll('[data-cfilter]').forEach(function (el) {
    el.addEventListener('click', function () { codexFilter = el.getAttribute('data-cfilter'); renderHeroes(); });
  });
  document.querySelectorAll('[data-cown]').forEach(function (el) {
    el.addEventListener('click', function () { codexOwnFilter = el.getAttribute('data-cown'); renderHeroes(); });
  });
  document.querySelectorAll('[data-csort]').forEach(function (el) {
    el.addEventListener('click', function () { codexSort = el.getAttribute('data-csort'); renderHeroes(); });
  });
}
function renderHeroes() {
  renderCodexControls();
  var list = HEROES.filter(function (h) {
    if (codexFilter !== 'all' && h.cls !== codexFilter) return false;
    if (codexOwnFilter === 'owned' && !isUnlocked(h.id)) return false;
    if (codexOwnFilter === 'locked' && isUnlocked(h.id)) return false;
    return true;
  });
  list.sort(function (a, b) {
    if (codexSort === 'level') {
      var d = heroState(b.id).lv - heroState(a.id).lv;
      if (d) return d;
    } else if (codexSort === 'quality') {
      var q = GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality];
      if (q) return q;
    }
    return heroPower(b) - heroPower(a);
  });
  $('hero-grid').innerHTML = list.map(codexCellHTML).join('') || '<p class="hint">' +
    (codexOwnFilter === 'owned' ? '还没有已拥有的英雄，去召唤神殿召唤吧' : (codexOwnFilter === 'locked' ? '全部英雄已拥有，太厉害了' : '该职业暂无英雄')) + '</p>';
  document.querySelectorAll('#hero-grid .codex-cell').forEach(function (el) {
    el.addEventListener('click', function () { openHeroDetail(el.getAttribute('data-hero')); });
  });
}

// ---------- 布阵组件（闪烁之光同屏范式：上方英雄列表 + 下方 3×3 阵型格，组队/战前布阵共用）----------
var ROW_LABELS = ['前排', '中排', '后排'];
function formationGridHTML(team, selSlot, attr) {
  var html = '';
  for (var r = 0; r < 3; r++) {
    html += '<div class="row-label">' + ROW_LABELS[r] + '</div><div class="slots">';
    for (var c = 0; c < 3; c++) {
      var pos = r * 3 + c;
      var id = team[pos];
      var sel = selSlot === pos ? ' selected' : '';
      if (id && HERO_MAP[id]) {
        html += '<div class="slot filled q-' + HERO_MAP[id].quality + sel + '" ' + attr + '="' + pos + '">' + spriteImg(HERO_MAP[id]) + '<div class="sname">' + shortName(HERO_MAP[id].name) + ' Lv.' + heroLv(id) + '</div></div>';
      } else {
        html += '<div class="slot' + sel + '" ' + attr + '="' + pos + '"><span class="sempty">空位</span></div>';
      }
    }
    html += '</div>';
  }
  return html;
}
function formationPoolHTML(team, attr, showLocked) {
  var sorted = HEROES.slice().sort(function (a, b) {
    var d = GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality];
    return d !== 0 ? d : heroPower(b) - heroPower(a);
  });
  var html = sorted.map(function (h) {
    var unlocked = isUnlocked(h.id);
    if (!unlocked && !showLocked) return '';
    var inTeam = team.indexOf(h.id) >= 0;
    return '<div class="pb-hero' + (inTeam ? ' in-team' : '') + (unlocked ? '' : ' locked') + ' q-' + h.quality + '" ' + attr + '="' + h.id + '">' +
      (inTeam ? '<span class="pb-check">✓</span>' : '') + spriteImg(h) +
      '<div class="pb-h-name">' + shortName(h.name) + '</div>' +
      '<div class="pb-h-meta">' + (unlocked ? 'Lv.' + heroLv(h.id) + ' · 战力 ' + heroPower(h) : '未解锁') + '</div></div>';
  }).join('');
  return html || '<p class="hint">还没有英雄，先去召唤神殿召唤吧。</p>';
}
// 按职业偏好找空位：坦克/战士→前排，刺客→中排，其余→后排
function preferredSlot(team, hero) {
  var order = (hero.cls === 'tank' || hero.cls === 'warrior') ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
    : hero.cls === 'assassin' ? [3, 4, 5, 0, 1, 2, 6, 7, 8]
    : [6, 7, 8, 3, 4, 5, 0, 1, 2];
  for (var i = 0; i < 9; i++) if (!team[order[i]]) return order[i];
  return -1;
}
// 点英雄：已上阵→下阵（选中了其他槽位则移动/交换）；未上阵→放入选中槽位或职业偏好空位
function formationClickHero(team, selSlot, id) {
  var cur = team.indexOf(id);
  if (cur >= 0) {
    if (selSlot >= 0 && selSlot !== cur) { team[cur] = team[selSlot]; team[selSlot] = id; }
    else team[cur] = null;
    return true;
  }
  // 上阵上限 5 人：放入空位会超限时拦截（放入有人格子=替换，不增人数，放行）
  var full = team.filter(Boolean).length >= B.MAX_DEPLOY;
  if (selSlot >= 0) {
    if (full && !team[selSlot]) { alert('阵容已满（' + B.MAX_DEPLOY + ' 人），先点已上阵英雄下阵'); return false; }
    team[selSlot] = id; return true;
  }
  if (full) { alert('阵容已满（' + B.MAX_DEPLOY + ' 人），先点已上阵英雄下阵'); return false; }
  var slot = preferredSlot(team, HERO_MAP[id]);
  if (slot < 0) { alert('阵容已满，先点已上阵英雄下阵'); return false; }
  team[slot] = id;
  return true;
}
// 一键上阵：已解锁最强 5 人，按职业顺位布入三排（前2 / 中1 / 后2）
var CLASS_RANK = { tank: 0, warrior: 1, assassin: 2, mage: 3, priest: 4, archer: 5 };
var AUTO_SLOTS = [0, 1, 3, 6, 7];
function autoTeam9() {
  var pool = HEROES.filter(function (h) { return isUnlocked(h.id); });
  pool.sort(function (a, b) {
    var d = GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality];
    return d !== 0 ? d : b.hp - a.hp;
  });
  var picked = pool.slice(0, B.MAX_DEPLOY).sort(function (a, b) { return CLASS_RANK[a.cls] - CLASS_RANK[b.cls]; });
  var team = [null, null, null, null, null, null, null, null, null];
  picked.forEach(function (h, i) { team[AUTO_SLOTS[i]] = h.id; });
  return team;
}

// 一键推荐阵容：按 坦克/输出/治疗 配比组队（优先 1 坦 + 1 治疗 + 3 输出），同职业按战力取最强
function recommendTeam() {
  var pool = HEROES.filter(function (h) { return isUnlocked(h.id); });
  if (!pool.length) return [null, null, null, null, null, null, null, null, null];
  var byPower = function (a, b) { return heroPower(b) - heroPower(a); };
  var byCls = function (cls) { return pool.filter(function (h) { return h.cls === cls; }).sort(byPower); };
  var picked = [];
  var take = function (list) {
    for (var i = 0; i < list.length; i++) {
      if (picked.indexOf(list[i].id) < 0 && picked.length < B.MAX_DEPLOY) { picked.push(list[i].id); return true; }
    }
    return false;
  };
  take(byCls('tank'));      // 1 坦克扛前排
  take(byCls('priest'));    // 1 治疗保续航
  // 输出位：战士/刺客/法师/射手混排按战力补满
  var dps = pool.filter(function (h) { return ['warrior', 'assassin', 'mage', 'archer'].indexOf(h.cls) >= 0; }).sort(byPower);
  dps.forEach(function (h) { if (picked.length < B.MAX_DEPLOY && picked.indexOf(h.id) < 0) picked.push(h.id); });
  // 还不满 5 人（职业池不够）时按总战力补
  pool.slice().sort(byPower).forEach(function (h) { if (picked.length < B.MAX_DEPLOY && picked.indexOf(h.id) < 0) picked.push(h.id); });
  // 布位：坦克前排0、战士前排1、刺客中排3、法师中排4、射手后排6、治疗后排7（同职业多人顺延空位）
  var pref = { tank: [0, 1, 2], warrior: [1, 0, 2, 4], assassin: [3, 4, 5], mage: [4, 3, 5, 7], archer: [6, 8, 7], priest: [7, 8, 6] };
  var team = [null, null, null, null, null, null, null, null, null];
  picked.map(function (id) { return HERO_MAP[id]; })
    .sort(function (a, b) { return CLASS_RANK[a.cls] - CLASS_RANK[b.cls]; })
    .forEach(function (h) {
      var slots = pref[h.cls] || [0, 1, 2, 3, 4, 5, 6, 7, 8];
      for (var i = 0; i < slots.length; i++) { if (!team[slots[i]]) { team[slots[i]] = h.id; return; } }
      for (var j = 0; j < 9; j++) { if (!team[j]) { team[j] = h.id; return; } }
    });
  return team;
}
// 克制提示：按敌方职业构成生成一句针对性建议
function counterTipText(enemyIds) {
  var cnt = {};
  (enemyIds || []).forEach(function (id) { if (id && HERO_MAP[id]) cnt[HERO_MAP[id].cls] = (cnt[HERO_MAP[id].cls] || 0) + 1; });
  var tips = [];
  if ((cnt.mage || 0) >= 2) tips.push('对方多法师：上刺客切后排，或坦克顶前排扛法伤');
  if ((cnt.archer || 0) >= 2) tips.push('对方多射手：刺客/战士切后排，别让射手安稳输出');
  if ((cnt.priest || 0) >= 1) tips.push('对方有治疗：优先集火治疗，刺客切后排效果最好');
  if ((cnt.tank || 0) >= 2) tips.push('对方双坦克很肉：法师/射手打后排，输出别全砸坦克身上');
  if ((cnt.assassin || 0) >= 1) tips.push('对方有刺客：治疗和脆皮放后排角落，坦克贴身保护');
  if ((cnt.warrior || 0) >= 2) tips.push('对方战士多：前排放坦克扛，远程在后排输出');
  if (!tips.length) tips.push('阵容均衡：坦克前排、输出治疗后排的常规站位即可');
  return tips.slice(0, 2).join('；');
}
// 移动超过 8px 才算拖动（区分点击）；拖动时半透明形象跟随、目标格高亮、松手落位动画；
// 拖动结束抑制随后触发的 click，避免误触发点击上/下阵。
var suppressClickUntil = 0;
document.addEventListener('click', function (e) {
  if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
}, true);
function attachFormationDrag(cfg) {
  var gridEl = $(cfg.gridId), poolEl = $(cfg.poolId);
  if (!gridEl || !poolEl || gridEl._dragWired) return;
  gridEl._dragWired = true;
  var drag = null;
  function slotAt(x, y) {
    var el = document.elementFromPoint(x, y);
    var slotEl = el && el.closest ? el.closest('[' + cfg.slotAttr + ']') : null;
    if (!slotEl || !gridEl.contains(slotEl)) return -1;
    return Number(slotEl.getAttribute(cfg.slotAttr));
  }
  function highlight(slot) {
    gridEl.querySelectorAll('.slot').forEach(function (s) {
      s.classList.toggle('drag-over', Number(s.getAttribute(cfg.slotAttr)) === slot);
    });
  }
  function endDrag() {
    if (drag && drag.ghost) drag.ghost.remove();
    drag = null;
    highlight(-1);
    document.body.classList.remove('dragging');
  }
  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var team = cfg.getTeam();
    var heroId = null, fromSlot = -1;
    var heroEl = e.target.closest ? e.target.closest('[' + cfg.heroAttr + ']') : null;
    var slotEl = e.target.closest ? e.target.closest('[' + cfg.slotAttr + ']') : null;
    if (heroEl && poolEl.contains(heroEl)) {
      heroId = heroEl.getAttribute(cfg.heroAttr);
      if (!isUnlocked(heroId)) return; // 未解锁不可拖
      fromSlot = team.indexOf(heroId);
    } else if (slotEl && gridEl.contains(slotEl)) {
      fromSlot = Number(slotEl.getAttribute(cfg.slotAttr));
      heroId = team[fromSlot];
      if (!heroId) return; // 空格不拖
    } else return;
    drag = { heroId: heroId, fromSlot: fromSlot, startX: e.clientX, startY: e.clientY, active: false, ghost: null, pointerId: e.pointerId };
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.sqrt(dx * dx + dy * dy) < 8) return;
      drag.active = true;
      var g = document.createElement('div');
      g.className = 'drag-ghost';
      g.innerHTML = spriteImg(HERO_MAP[drag.heroId]);
      document.body.appendChild(g);
      drag.ghost = g;
      document.body.classList.add('dragging');
    }
    e.preventDefault();
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
    highlight(slotAt(e.clientX, e.clientY));
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    var d = drag;
    var wasActive = d.active;
    endDrag();
    if (!wasActive) return; // 点击：交给原 click 处理（兜底）
    suppressClickUntil = Date.now() + 350;
    var team = cfg.getTeam();
    var target = slotAt(e.clientX, e.clientY);
    var changed = false;
    if (target >= 0) {
      if (d.fromSlot >= 0) {
        if (target !== d.fromSlot) { team[d.fromSlot] = team[target]; team[target] = d.heroId; changed = true; }
      } else if (team[target]) {
        team[target] = d.heroId; changed = true; // 拖到已有人格子：替换（被换下者回池）
      } else if (team.filter(Boolean).length < B.MAX_DEPLOY) {
        team[target] = d.heroId; changed = true;
      } else {
        alert('阵容已满（' + B.MAX_DEPLOY + ' 人），拖到已有人格子可替换');
      }
    } else if (d.fromSlot >= 0) {
      team[d.fromSlot] = null; changed = true; // 拖出阵型区（或拖回列表区）下阵
    }
    if (changed) {
      cfg.onChange();
      if (target >= 0) {
        var el = gridEl.querySelector('[' + cfg.slotAttr + '="' + target + '"]');
        if (el) el.classList.add('just-dropped');
      }
    }
  }
  gridEl.addEventListener('pointerdown', onDown);
  poolEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', endDrag);
}

// ---------- 组队 ----------
// 预设阵型：6 套独立保存，save.team 始终镜像当前生效预设（全场景开战/上报统一走生效预设）
function activePreset() { return save.formations[save.activeFormation]; }
function presetHeroCount(f) { return f.team.filter(function (id) { return id && HERO_MAP[id]; }).length; }
function setActiveFormation(i) {
  save.activeFormation = GD.clampInt(i, 0, 5);
  save.team = save.formations[save.activeFormation].team.slice();
  persist();
  reportRank();
}
function syncEditTeam() {
  save.formations[save.activeFormation].team = editTeam.slice();
  save.team = editTeam.slice();
  persist();
}
var editTeam = save.team.slice();
var editSelSlot = -1;
var teamReturnTo = 'home';
function openTeamEditor(returnTo) {
  teamReturnTo = returnTo || 'home';
  editTeam = activePreset().team.slice();
  editSelSlot = -1;
  renderTeamEditor();
  showView('team');
}
function renderPresetTabs() {
  $('preset-tabs').innerHTML = save.formations.map(function (f, i) {
    var n = presetHeroCount(f);
    return '<button class="preset-tab' + (i === save.activeFormation ? ' on' : '') + '" data-preset="' + i + '">' +
      '<span class="pt-name">' + f.name + '</span>' +
      '<span class="pt-meta">' + (n ? n + ' 人' : '空') + (i === save.activeFormation ? ' · 生效中' : '') + '</span></button>';
  }).join('') + '<button class="btn small" id="btn-rename-preset">改名</button>';
  document.querySelectorAll('[data-preset]').forEach(function (el) {
    el.addEventListener('click', function () {
      var i = Number(el.getAttribute('data-preset'));
      if (i === save.activeFormation) return;
      syncEditTeam(); // 当前修改即时保存到当前预设
      setActiveFormation(i);
      editTeam = activePreset().team.slice();
      editSelSlot = -1;
      renderTeamEditor();
    });
  });
  $('btn-rename-preset').addEventListener('click', function () {
    var f = activePreset();
    var name = prompt('预设阵型名称（最多 8 字）', f.name);
    if (name === null) return;
    name = name.trim().slice(0, 8);
    if (!name) { alert('名称不能为空'); return; }
    f.name = name;
    persist();
    renderTeamEditor();
  });
}
function renderTeamEditor() {
  renderPresetTabs();
  attachFormationDrag({
    gridId: 'team-grid', poolId: 'pool-grid', slotAttr: 'data-slot', heroAttr: 'data-poolhero',
    getTeam: function () { return editTeam; },
    onChange: function () { editSelSlot = -1; syncEditTeam(); renderTeamEditor(); }
  });
  $('team-grid').innerHTML = formationGridHTML(editTeam, editSelSlot, 'data-slot');
  document.querySelectorAll('[data-slot]').forEach(function (el) {
    el.addEventListener('click', function () {
      var i = Number(el.getAttribute('data-slot'));
      if (editTeam[i]) { editTeam[i] = null; editSelSlot = -1; syncEditTeam(); }
      else editSelSlot = (editSelSlot === i) ? -1 : i;
      renderTeamEditor();
    });
  });
  $('pool-grid').innerHTML = formationPoolHTML(editTeam, 'data-poolhero', true);
  document.querySelectorAll('[data-poolhero]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-poolhero');
      if (!isUnlocked(id)) { alert('该英雄尚未解锁，去召唤神殿召唤获得'); return; }
      if (formationClickHero(editTeam, editSelSlot, id)) { editSelSlot = -1; syncEditTeam(); renderTeamEditor(); }
    });
  });
  $('team-power').textContent = myTeamPower(editTeam);
}
$('btn-auto-team').addEventListener('click', function () {
  if (!save.unlocked.length) {
    alert('你还没有任何英雄，先去召唤神殿召唤吧！');
    renderSummon(); showView('summon');
    return;
  }
  editTeam = autoTeam9();
  editSelSlot = -1;
  syncEditTeam();
  renderTeamEditor();
});
$('btn-recommend-team').addEventListener('click', function () {
  if (!save.unlocked.length) {
    alert('你还没有任何英雄，先去召唤神殿召唤吧！');
    renderSummon(); showView('summon');
    return;
  }
  editTeam = recommendTeam();
  editSelSlot = -1;
  syncEditTeam();
  renderTeamEditor();
});
$('btn-save-team').addEventListener('click', function () {
  if (!B.validTeam(editTeam)) {
    if (save.unlocked.length === 0) {
      alert('你还没有任何英雄，先去召唤神殿召唤吧！');
      renderSummon(); showView('summon');
    } else {
      alert('当前预设至少上阵 1 名英雄（或切换到其他预设）');
    }
    return;
  }
  syncEditTeam();
  reportRank();
  if (teamReturnTo === 'lobby') { renderLobbyTeam(); sendTeam(); showView('lobby'); }
  else if (teamReturnTo === 'prebattle') { renderPrebattle(); showView('prebattle'); }
  else { renderHome(); showView('home'); }
});

// ---------- 战役（出击：章节地图 / 战前布阵 / 扫荡） ----------
function stageStarsHTML(n) {
  var s = '';
  for (var i = 0; i < 3; i++) s += '<span class="' + (i < n ? 'on' : 'off') + '">★</span>';
  return s;
}
// 战役页顶部横版挂机场景：我方阵容（左）对下一关敌方（右），纯表现动画 + 挂机速率/领取入口
function stageOf(i) { return GD.stageAt(i); }
function renderCampaignScene() {
  var p = idlePending();
  var mine = save.team.filter(Boolean).slice(0, B.MAX_DEPLOY);
  var foes = enemyTeamOf(save.stageCleared).filter(Boolean).slice(0, B.MAX_DEPLOY);
  function pos(i, side) {
    var row = i % 2, col = Math.floor(i / 2);
    var off = (side === 'L' ? 'left' : 'right') + ':' + (2 + col * 11 + row * 5) + '%';
    return off + ';bottom:' + (row === 0 ? 42 : 6) + 'px;animation-delay:' + (i * 1.3).toFixed(1) + 's';
  }
  var nextStage = stageOf(save.stageCleared);
  var nextName = nextStage.name;
  var bossHeroId = nextStage.isBoss ? nextStage.team[nextStage.bossSlot] : null;
  $('campaign-scene').innerHTML =
    '<div class="scene-stage">' +
    '<div class="scene-label">下一关 · ' + nextName + (nextStage.isBoss ? ' · BOSS' : '') + '</div>' +
    mine.map(function (id, i) { return '<span class="scene-hero" style="' + pos(i, 'L') + '">' + spriteImg(HERO_MAP[id]) + '</span>'; }).join('') +
    '<div class="scene-vs">VS</div>' +
    foes.map(function (id, i) { return '<span class="scene-hero foe' + (id === bossHeroId ? ' boss' : '') + '" style="' + pos(i, 'R') + '">' + spriteImg(HERO_MAP[id]) + (id === bossHeroId ? '<span class="boss-badge">BOSS</span>' : '') + '</span>'; }).join('') +
    '</div>' +
    '<div class="scene-info">' +
    '<span>挂机速率：金币 <b>' + p.rates.goldPerHour + '</b>/时 · 经验 <b>' + p.rates.expPerHour + '</b>/时</span>' +
    '<span class="scene-pending">可领取：金币 ' + p.gold + ' · 经验 ' + p.exp + '</span>' +
    '<button class="btn small primary" id="btn-scene-claim"' + (p.gold > 0 || p.exp > 0 ? '' : ' disabled') + '>领取</button></div>';
  $('btn-scene-claim').addEventListener('click', function () {
    var r = claimIdleNow();
    if (!r) return;
    renderStages();
    alert('领取成功！金币 +' + r.gold + '，账号经验 +' + r.exp + (r.soulShards ? '，魂器碎片 +' + r.soulShards + '（随机上阵英雄）' : ''));
    if (r.ups.account) setTimeout(function () { showLevelUps(r.ups); }, 300);
  });
}
// 战役页（闪烁之光式）：上方横版挂机场景 + 当前关卡信息卡 + 直接挑战下一关（每十关一个 BOSS 关）
function renderStages() {
  renderTop();
  renderCampaignScene();
  renderStageInfoCard();
  renderChapterStrip();
  renderCampaignSweep();
}
// 当前关卡信息卡：关名/敌方预览/双方战力/胜负预估/首通奖励；BOSS 关带警示样式
function renderStageInfoCard() {
  var i = save.stageCleared, s = stageOf(i);
  var bossHero = s.isBoss ? HERO_MAP[s.team[s.bossSlot]] : null;
  var enP = enemyPowerOf(i);
  var myP = myTeamPower(activePreset().team);
  var v = powerVerdict(myP, enP);
  var foes = enemyTeamOf(i).map(function (id, pos) {
    if (!id || !HERO_MAP[id]) return '';
    var isBoss = s.isBoss && pos === s.bossSlot;
    return '<span class="si-foe' + (isBoss ? ' boss' : '') + '">' + spriteImg(HERO_MAP[id]) +
      (isBoss ? '<span class="boss-badge">BOSS</span>' : '') +
      '<span class="si-foe-name">' + shortName(HERO_MAP[id].name) + '</span></span>';
  }).join('');
  var expR = GD.EXP_REWARDS.stageFirstWin(i);
  $('stage-info-card').className = 'panel stage-info-card' + (s.isBoss ? ' boss-stage' : '');
  $('stage-info-card').innerHTML =
    '<div class="si-head"><span class="si-title">' + s.name + '</span>' +
    (s.isBoss ? '<span class="boss-badge big">BOSS 关</span>' : '') +
    '<span class="si-progress">已通关 ' + save.stageCleared + ' 关</span></div>' +
    (s.isBoss ? '<p class="si-boss-warn">⚠ BOSS「' + shortName(bossHero.name) + '」坐镇，属性大幅强化；首通奖励翻倍（钻石 ' + s.reward.gem + ' · 材料尖峰）</p>' : '') +
    '<div class="si-foes">' + foes + '</div>' +
    '<p class="si-counter">💡 ' + counterTipText(enemyTeamOf(i)) + '</p>' +
    '<div class="si-powers"><span>敌方战力 <b>' + enP + '</b></span><span>我方预设战力 <b>' + myP + '</b></span>' +
    '<span class="si-verdict ' + v.cls + '">' + v.text + '</span></div>' +
    '<p class="hint">首通奖励：金币 ' + Math.round(s.reward.gold * GD.goldMult(save.account.lv)) + ' · 钻石 ' + s.reward.gem + ' · 账号经验 ' + (expR.hero + expR.account) + '　掉落：进阶石 · 强化石 · 技能书 · 装备</p>';
  $('btn-challenge-next').textContent = s.isBoss ? '挑战 BOSS 关' : '挑战下一关';
}
// 章节宝箱紧凑条：当前章星数进度 + 宝箱（旧章节未领的可领宝箱一并展示，避免错过）
function renderChapterStrip() {
  var curCh = GD.chapterOf(save.stageCleared);
  var total = GD.chapterStars(save.stageStars, curCh);
  var btns = [];
  for (var ch = 0; ch <= curCh; ch++) {
    var chTotal = GD.chapterStars(save.stageStars, ch);
    GD.CAMPAIGN.CHESTS.forEach(function (c, ci) {
      var claimed = !!save.chapterChests[ch * 10 + ci];
      var canClaim = !claimed && chTotal >= c.stars;
      if (ch !== curCh && !canClaim) return;
      var cls = 'chest-btn' + (claimed ? ' claimed' : (canClaim ? ' claimable' : ' locked'));
      var label = claimed ? '已领取' : (canClaim ? '领取' : c.stars + ' 星');
      var chLabel = ch !== curCh ? '第' + (ch + 1) + '章 · ' : '';
      btns.push('<button class="' + cls + '" data-chest="' + (ch * 10 + ci) + '"><span class="chest-ico"></span><span class="chest-stars">' + chLabel + '★ ' + c.stars + '</span><span class="chest-label">' + label + '</span><span class="chest-reward">' + rewardText(GD.chapterChestReward(ch, ci)) + '</span></button>');
    });
  }
  $('chapter-strip').innerHTML =
    '<div class="cs-head"><span class="cs-chapter">' + GD.chapterName(curCh) + '</span>' +
    '<span class="cs-stars">本章星数 <b>' + total + '</b> / 30</span></div>' +
    '<div class="cs-progress"><div class="cs-progress-fill" style="width:' + Math.min(100, total / 30 * 100) + '%"></div></div>' +
    '<div class="chapter-chests">' + btns.join('') + '</div>' +
    '<p class="hint chapter-rule">星级规则：通关 1 星 · 存活率 ≥ 2/3 得 2 星 · 全员存活 3 星。星级在推进到下一关后锁定。</p>';
  document.querySelectorAll('[data-chest]').forEach(function (el) {
    el.addEventListener('click', function () {
      var key = Number(el.getAttribute('data-chest'));
      var ch = Math.floor(key / 10), ci = key % 10;
      var c = GD.CAMPAIGN.CHESTS[ci];
      if (save.chapterChests[key]) return;
      if (GD.chapterStars(save.stageStars, ch) < c.stars) {
        alert('还差 ' + (c.stars - GD.chapterStars(save.stageStars, ch)) + ' 颗星，继续挑战关卡提升星级吧！');
        return;
      }
      save.chapterChests[key] = true;
      var reward = GD.chapterChestReward(ch, ci);
      grantReward(reward);
      persist();
      renderStages();
      alert('章节宝箱开启！获得 ' + rewardText(reward));
    });
  });
}
// 扫荡面板：扫荡最高已通关关卡（需 3 星）；未达 3 星时提供重打提升星级入口
function renderCampaignSweep() {
  var idx = save.stageCleared - 1;
  $('cs-ticket-count').textContent = save.sweepTickets;
  $('cs-sweep-result').classList.add('hidden');
  var hint = $('cs-sweep-hint'), replay = $('cs-replay');
  if (idx < 0) {
    hint.textContent = '通关第 1 关后可扫荡：扫荡最高已通关关卡（需 3 星），每次消耗 1 张扫荡券，直接获得重复通关奖励（金币/经验/掉落）。';
    $('cs-sweep-1').disabled = true;
    $('cs-sweep-5').disabled = true;
    replay.style.display = 'none';
    return;
  }
  var stars = save.stageStars[idx] || 0;
  var canSweep = stars >= GD.CAMPAIGN.SWEEP.requireStars;
  hint.textContent = canSweep
    ? '最高已通关：第 ' + (idx + 1) + ' 关（3 星），可扫荡：每次消耗 1 张扫荡券，直接获得重复通关奖励（金币/经验/掉落）。'
    : '最高已通关：第 ' + (idx + 1) + ' 关（' + stars + ' 星）。扫荡需要该关 3 星，可先重打提升星级（推进到下一关后星级锁定）。';
  $('cs-sweep-1').disabled = !canSweep || save.sweepTickets < 1;
  $('cs-sweep-5').disabled = !canSweep || save.sweepTickets < 1;
  $('cs-sweep-5').textContent = '扫荡 ' + Math.min(5, save.sweepTickets) + ' 次';
  replay.style.display = canSweep ? 'none' : '';
  replay.textContent = '重打第 ' + (idx + 1) + ' 关提升星级';
}

// 战力计算（与战斗共用 calcStats；公式与英雄战力榜一致：生命/10 + 攻击×2 + 防御 + 速度/2 + 魂器战力）
function unitPowerOf(st) { return st.hp / 10 + st.atk * 2 + st.def + st.spd / 2 + (st.soulPower || 0); }
function enemyTeamOf(i) {
  var enemy = stageOf(i).team.slice();
  while (enemy.length < 9) enemy.push(null);
  return enemy.slice(0, 9);
}
function enemyStatsOf(i, id, slot) {
  var s = stageOf(i);
  var m = (s.isBoss && slot === s.bossSlot) ? s.bossMult : s.mult;
  return GD.calcStats(HERO_MAP[id], { lv: s.enemyLv || 1, mult: m, growth: { star: s.enemyStar || 1, tier: s.enemyTier || 0, skillLv: s.enemySkillLv || 1 } });
}
function enemyPowerOf(i) {
  var total = 0;
  enemyTeamOf(i).forEach(function (id, slot) {
    if (id && HERO_MAP[id]) total += unitPowerOf(enemyStatsOf(i, id, slot));
  });
  return Math.round(total);
}
function myTeamPower(team) {
  var total = 0;
  (team || []).forEach(function (id) {
    if (id && HERO_MAP[id]) {
      total += unitPowerOf(GD.calcStats(HERO_MAP[id], { lv: heroLv(id), accountLv: save.account.lv, growth: heroGrowth(id) }));
    }
  });
  return Math.round(total);
}
// 战力对比提示（阈值由 4 组养成 × 10 关 × 60 种子模拟校准：比 ≥1.15 基本必胜，<0.95 基本必败）
function powerVerdict(myPower, enemyPower) {
  if (!enemyPower) return { text: '', cls: '' };
  var ratio = myPower / enemyPower;
  if (ratio >= 1.15) return { text: '战力碾压，稳操胜券', cls: 'v-good' };
  if (ratio >= 0.95) return { text: '势均力敌，胜负看阵容搭配', cls: 'v-mid' };
  return { text: '敌方战力更高，建议先养成再挑战', cls: 'v-bad' };
}

var pbStageIdx = 0;
var pbTeam = null;
var pbSelSlot = -1;
function openPrebattle(i) {
  pbStageIdx = i;
  pbTeam = activePreset().team.slice();
  pbSelSlot = -1;
  renderPrebattle();
  showView('prebattle');
}
function renderPrebattle() {
  renderTop();
  var i = pbStageIdx, s = stageOf(i);
  $('pb-title').textContent = s.name + (s.isBoss ? ' · BOSS 关' : '');
  $('pb-enemy-power').textContent = enemyPowerOf(i);
  // 敌方网格上下镜像（UI v2）：后排在上、前排在下，与我方前排隔对比带相对
  var enemyCards = enemyTeamOf(i).map(function (id, pos) {
    if (!id || !HERO_MAP[id]) return '<div class="pb-enemy-card empty"><span>空</span></div>';
    var h = HERO_MAP[id];
    var st = enemyStatsOf(i, id, pos);
    var isBossUnit = s.isBoss && pos === s.bossSlot;
    return '<div class="pb-enemy-card q-' + h.quality + (isBossUnit ? ' boss' : '') + '" data-enemy-pos="' + pos + '">' + spriteImg(h) +
      (isBossUnit ? '<span class="boss-badge">BOSS</span>' : '') +
      '<div class="pb-e-name">' + shortName(h.name) + '</div>' +
      '<div class="pb-e-meta">' + CLS_NAME[h.cls] + ' · ' + ROW_LABELS[Math.floor(pos / 3)] + ' · Lv.' + (s.enemyLv || 1) + ' ★' + (s.enemyStar || 1) + '</div>' +
      '<div class="pb-e-stats">生命 ' + st.hp + '<br>攻击 ' + st.atk + ' · 防御 ' + st.def + '<br>速度 ' + st.spd + '</div></div>';
  });
  $('pb-enemy').innerHTML = [6, 7, 8, 3, 4, 5, 0, 1, 2].map(function (p) { return enemyCards[p]; }).join('');
  var isFirst = i === save.stageCleared;
  $('pb-stage-reward').textContent = (isFirst
    ? '首通奖励：金币 ' + Math.round(s.reward.gold * GD.goldMult(save.account.lv)) + ' · 钻石 ' + s.reward.gem + ' · 账号经验 ' + (GD.EXP_REWARDS.stageFirstWin(i).hero + GD.EXP_REWARDS.stageFirstWin(i).account)
    : '重复通关：金币 ' + GD.ECONOMY.CURRENCY.stageRepeatWin(i, save.account.lv).gold + ' · 账号经验 ' + (GD.EXP_REWARDS.stageRepeatWin(i).hero + GD.EXP_REWARDS.stageRepeatWin(i).account)) +
    '　掉落：进阶石 · 强化石 · 技能书 · 装备' +
    (i < save.stageCleared ? '　当前星级：' + '★'.repeat(save.stageStars[i]) + '☆'.repeat(3 - save.stageStars[i]) : '');
  // 我方阵型：只能切换预设（编辑在阵容页），阵型格只读展示
  pbTeam = activePreset().team.slice();
  $('pb-presets').innerHTML = save.formations.map(function (f, fi) {
    var n = presetHeroCount(f);
    var heads = f.team.filter(Boolean).map(function (id) { return '<span class="pb-preset-head">' + headImgHTML(id) + '</span>'; }).join('');
    return '<button class="pb-preset' + (fi === save.activeFormation ? ' on' : '') + (n === 0 ? ' empty' : '') + '" data-pbpreset="' + fi + '">' +
      '<span class="pb-preset-name">' + f.name + (fi === save.activeFormation ? ' · 生效中' : '') + '</span>' +
      '<span class="pb-preset-heads">' + (heads || '<span class="pb-preset-empty">空阵型 · 去阵容页编辑</span>') + '</span>' +
      '<span class="pb-preset-meta">' + (n ? n + ' 人 · 战力 ' + myTeamPower(f.team) : '') + '</span></button>';
  }).join('');
  document.querySelectorAll('[data-pbpreset]').forEach(function (el) {
    el.addEventListener('click', function () {
      var fi = Number(el.getAttribute('data-pbpreset'));
      if (presetHeroCount(save.formations[fi]) === 0) { alert('该预设为空阵型，先去阵容页编辑后再使用。'); return; }
      setActiveFormation(fi);
      renderPrebattle();
    });
  });
  $('pb-grid').innerHTML = formationGridHTML(pbTeam, -1, 'data-pbslot');
  var myP = myTeamPower(pbTeam), enP = enemyPowerOf(i);
  $('pb-my-power').textContent = myP;
  var v = powerVerdict(myP, enP);
  var vEl = $('pb-verdict');
  vEl.textContent = v.text;
  vEl.className = 'pb-verdict ' + v.cls;
  // 敌方紧凑卡：点按看属性详情
  document.querySelectorAll('[data-enemy-pos]').forEach(function (el) {
    el.addEventListener('click', function () {
      var pos = Number(el.getAttribute('data-enemy-pos'));
      var id = enemyTeamOf(pbStageIdx)[pos];
      if (!id || !HERO_MAP[id]) return;
      var h = HERO_MAP[id];
      var st2 = enemyStatsOf(pbStageIdx, id, pos);
      var s2 = stageOf(pbStageIdx);
      $('ed-name').textContent = h.name;
      $('ed-body').innerHTML =
        '<p class="hint">' + QUALITY_NAME[h.quality] + ' · ' + CLS_NAME[h.cls] + ' · ' + ROW_LABELS[Math.floor(pos / 3)] + ' · Lv.' + (s2.enemyLv || 1) + ' ★' + (s2.enemyStar || 1) + '</p>' +
        '<div class="enemy-detail-stats">' +
        '<span>生命 <b>' + st2.hp + '</b></span><span>攻击 <b>' + st2.atk + '</b></span>' +
        '<span>防御 <b>' + st2.def + '</b></span><span>速度 <b>' + st2.spd + '</b></span>' +
        (st2.crit ? '<span>暴击 <b>' + st2.crit + '%</b></span>' : '') +
        '</div>' +
        '<p class="hint">技能：' + h.skill.name + ' — ' + h.skill.desc + '</p>';
      $('enemy-detail-modal').classList.remove('hidden');
    });
  });
}
$('ed-close').addEventListener('click', function () { $('enemy-detail-modal').classList.add('hidden'); });
$('enemy-detail-modal').addEventListener('click', function (e) { if (e.target === this) this.classList.add('hidden'); });
$('pb-back').addEventListener('click', function () { renderStages(); showView('stages'); });
$('btn-challenge-next').addEventListener('click', function () { openPrebattle(save.stageCleared); });
$('cs-replay').addEventListener('click', function () { if (save.stageCleared > 0) openPrebattle(save.stageCleared - 1); });
$('cs-sweep-1').addEventListener('click', function () { doSweepStage(save.stageCleared - 1, 1); });
$('cs-sweep-5').addEventListener('click', function () { doSweepStage(save.stageCleared - 1, 5); });
$('pb-edit-preset').addEventListener('click', function () { openTeamEditor('prebattle'); });
$('pb-start').addEventListener('click', function () {
  var n = pbTeam.filter(function (id) { return id && HERO_MAP[id]; }).length;
  if (n === 0) {
    if (save.unlocked.length === 0) { alert('你还没有任何英雄！先去召唤神殿召唤英雄，再回来战斗。'); renderSummon(); showView('summon'); }
    else alert('当前预设阵型为空，先去阵容页编辑或切换其他预设。');
    return;
  }
  if (n < B.MAX_DEPLOY && !confirm('当前阵容只有 ' + n + '/' + B.MAX_DEPLOY + ' 人，未满编战斗会比较吃力。\n点「确定」直接开战，点「取消」去编辑阵型。')) return;
  save.team = pbTeam.slice();
  persist();
  startStageBattle(pbStageIdx);
});
function startStageBattle(i) {
  var s = stageOf(i);
  var isFirstClear = (i === save.stageCleared);
  startLocalBattle(save.team, enemyTeamOf(i), {
    title: s.name,
    enemyLabel: '敌军',
    multB: GD.stageMultB(s),
    bossB: s.isBoss ? s.bossSlot : undefined,
    starB: s.enemyStar || 1,
    lvB: s.enemyLv || 1,
    tierB: s.enemyTier || 0,
    skillLvB: s.enemySkillLv || 1,
    kind: 'stage',
    stageIdx: i,
    isFirstClear: isFirstClear,
    expFor: function (winner) {
      if (winner !== 'A') return GD.EXP_REWARDS.stageLoss;
      return isFirstClear ? GD.EXP_REWARDS.stageFirstWin(i) : GD.EXP_REWARDS.stageRepeatWin(i);
    },
    onEnd: function (winner) {
      if (winner === 'A') {
        var first = i === save.stageCleared;
        if (first) {
          save.stageCleared = i + 1;
          var firstGold = Math.round(s.reward.gold * GD.goldMult(save.account.lv));
          save.gold += firstGold;
          save.gem += s.reward.gem;
          var ticketText = '';
          if (Math.random() < GD.CAMPAIGN.FIRST_CLEAR_TICKET_CHANCE) {
            save.sweepTickets += 1;
            ticketText = '，扫荡券 +1';
          }
          persist(); renderTop();
          return '首通奖励：金币 +' + firstGold + '，钻石 +' + s.reward.gem + ticketText;
        }
        var rc = GD.ECONOMY.CURRENCY.stageRepeatWin(i, save.account.lv);
        save.gold += rc.gold; save.gem += rc.gem;
        persist(); renderTop();
        return '重复通关奖励：' + currencyText(rc);
      }
      var lc = GD.ECONOMY.CURRENCY.stageLoss;
      save.gold += lc.gold; save.gem += lc.gem;
      persist(); renderTop();
      return '安慰奖励：' + currencyText(lc);
    }
  });
}
// 扫荡：消耗扫荡券，直接结算重复通关奖励（金币/经验/掉落与手动重复通关一致）；战役页扫最高已通关关卡
function doSweepStage(i, times) {
  if (i < 0) return;
  times = Math.min(times, save.sweepTickets);
  if (times < 1) { alert('扫荡券不足。每日任务、签到、首通掉落与章节宝箱可获得扫荡券。'); return; }
  if (i >= save.stageCleared || (save.stageStars[i] || 0) < GD.CAMPAIGN.SWEEP.requireStars) return;
  save.sweepTickets -= times * GD.CAMPAIGN.SWEEP.ticketPer;
  var rc = GD.ECONOMY.CURRENCY.stageRepeatWin(i, save.account.lv);
  var expR = GD.EXP_REWARDS.stageRepeatWin(i);
  var agg = { breakStone: 0, enhanceStone: 0, skillBook: 0, refineStone: 0, equips: [] };
  for (var t = 0; t < times; t++) {
    var d = GD.rollDrops('stage', i, false);
    agg.breakStone += d.breakStone; agg.enhanceStone += d.enhanceStone; agg.skillBook += d.skillBook; agg.refineStone += d.refineStone || 0;
    if (d.equip) agg.equips.push(d.equip);
  }
  save.gold += rc.gold * times;
  var ups = grantExp(save.team, { hero: expR.hero * times, account: expR.account * times });
  ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) { save.materials[k] += agg[k]; });
  agg.equips.forEach(function (e) {
    save.equipment.push({ uid: ++save.equipSeq, slot: e.slot, quality: e.quality, lv: 0, hero: null, set: e.set || null, subs: e.subs || [] });
  });
  bumpDaily('stage');
  persist();
  var lines = ['扫荡 ' + times + ' 次完成！金币 +' + (rc.gold * times) + ' · 账号经验 +' + ((expR.hero + expR.account) * times)];
  var mt = materialsText(agg);
  if (mt) lines.push(mt);
  agg.equips.forEach(function (e) { lines.push('装备「' + equipName(e) + '」（' + QUALITY_NAME[e.quality] + '）'); });
  renderStages();
  var box = $('cs-sweep-result');
  box.innerHTML = lines.map(function (l) { return '<div>' + l + '</div>'; }).join('');
  box.classList.remove('hidden');
  if (ups.account || ups.heroes.length) setTimeout(function () { showLevelUps(ups); }, 350);
}

// ---------- 战斗播放 ----------
var battleState = null;
function startLocalBattle(teamA, teamB, opts) {
  var levelsB = null, growthB = null;
  if (opts.lvB || opts.tierB || opts.skillLvB) {
    levelsB = {}; growthB = {};
    (teamB || []).forEach(function (id) {
      if (!id) return;
      levelsB[id] = opts.lvB || 1;
      growthB[id] = { star: opts.starB || 1, tier: opts.tierB || 0, skillLv: opts.skillLvB || 1 };
    });
  }
  var result = B.simulate(teamA, teamB, {
    seed: Math.floor(Math.random() * 1e9) + 1, multB: opts.multB, starB: opts.starB, bossB: opts.bossB,
    levelsA: teamLevels(teamA), accountLvA: save.account.lv,
    growthA: teamGrowth(teamA),
    levelsB: levelsB, growthB: growthB
  });
  opts.myTeam = teamA;
  playBattle(result, 'A', opts);
}
function playBattle(result, youAre, opts) {
  opts = opts || {};
  showView('battle');
  document.body.classList.add('in-battle'); // 战斗中隐藏底部导航，防止切走看不到战斗
  // 章节主题背景：每 10 关一章，10 种场景循环（PK/练手用默认主题）
  var themeN = (typeof opts.stageIdx === 'number') ? (Math.floor(opts.stageIdx / 10) % 10) : 0;
  $('battlefield').className = 'bf-land bf-theme-' + themeN;
  $('battle-result').classList.add('hidden');
  $('skill-banner').classList.add('hidden');
  $('combo-counter').classList.add('hidden');
  $('round-banner').classList.add('hidden');
  $('boss-banner').classList.add('hidden');
  $('battle-title').textContent = opts.title || '战斗';
  $('battle-round').textContent = '';
  $('battle-log').innerHTML = '';
  $('enemy-label').textContent = opts.enemyLabel || '敌方';
  $('player-label').textContent = opts.playerLabel || '我方';

  var startEv = result.events[0];
  var foeSide = youAre === 'A' ? 'B' : 'A';
  var unitEls = {};
  var unitData = {};
  var chipEls = {};
  var curRound = 0;
  ['enemy-back', 'enemy-mid', 'enemy-front', 'player-front', 'player-mid', 'player-back'].forEach(function (id) { $(id).innerHTML = ''; });
  // 阵容状态条（战场下方）：双方各一行头像+血条+怒气
  var tsBox = $('team-status');
  tsBox.innerHTML = '<div class="ts-row ts-foe"></div><div class="ts-row ts-me"></div>';
  // BOSS 专属血条（战场上方）：仅 BOSS 关显示
  var bossUnit = null;
  startEv.units.forEach(function (u) { if (u.boss) bossUnit = u; });
  var bossUid = bossUnit ? bossUnit.uid : null;
  if (bossUnit) {
    $('boss-bar').classList.remove('hidden');
    $('boss-bar').classList.remove('dead');
    $('boss-bar-name').textContent = shortName(bossUnit.name);
    $('boss-bar-fill').style.width = '100%';
    $('boss-bar-hp').textContent = bossUnit.maxHp + ' / ' + bossUnit.maxHp;
  } else {
    $('boss-bar').classList.add('hidden');
  }

  startEv.units.forEach(function (u) {
    unitData[u.uid] = JSON.parse(JSON.stringify(u));
    unitData[u.uid].buffs = [];
    unitData[u.uid].dots = [];
    var rowId = (u.side === foeSide ? 'enemy-' : 'player-') + u.row;
    var div = document.createElement('div');
    div.className = 'unit q-' + u.quality + ' row-' + u.row + (u.boss ? ' boss' : '');
    div.innerHTML = '<div class="status-icons"></div>' +
      '<div class="unit-top"><span class="lv-badge">' + (u.level || 1) + '</span><div class="unit-bars">' +
      '<div class="bar hp"><div class="shield-fill"></div><div class="fill"></div></div>' +
      '<div class="bar energy"><div class="fill"></div></div></div></div>' +
      '<div class="sprite-wrap">' + (u.boss ? '<span class="boss-badge">BOSS</span>' : '') + spriteImg(HERO_MAP[u.heroId]) + '</div>' +
      '<div class="uname">' + (u.soul ? '<span class="soul-badge" title="专属魂器 ' + u.soul.name + ' Lv.' + u.soul.lv + '">魂' + u.soul.lv + '</span> ' : '') + shortName(u.name) + (u.star > 1 ? ' ★' + u.star : '') + '</div>' +
      '<div class="hp-num"></div>';
    // 预加载动作姿势帧（攻击/技能/受击），缺失时自动兜底站立图
    ['attack', 'skill', 'hit'].forEach(function (p) { var im = new Image(); im.src = 'art2d/' + u.heroId + '-' + p + '.png?v=' + ART_V; if (im.decode) im.decode().catch(function () {}); });
    $(rowId).appendChild(div);
    unitEls[u.uid] = div;
    var chip = document.createElement('div');
    chip.className = 'ts-chip q-' + u.quality;
    chip.innerHTML = spriteImg(HERO_MAP[u.heroId]) +
      '<div class="ts-bars"><div class="bar hp"><div class="shield-fill"></div><div class="fill"></div></div>' +
      '<div class="bar energy"><div class="fill"></div></div></div>';
    tsBox.querySelector(u.side === foeSide ? '.ts-foe' : '.ts-me').appendChild(chip);
    chipEls[u.uid] = chip;
    updateUnitUI(u.uid);
  });

  function updateUnitUI(uid) {
    var u = unitData[uid], el = unitEls[uid];
    if (!el) return;
    el.querySelector('.bar.hp .fill').style.width = (u.hp / u.maxHp * 100) + '%';
    el.querySelector('.shield-fill').style.width = Math.min(100, u.shield / u.maxHp * 100) + '%';
    el.querySelector('.hp-num').textContent = u.hp + (u.shield ? ' (+' + u.shield + ')' : '');
    el.querySelector('.bar.energy .fill').style.width = u.energy + '%';
    el.classList.toggle('dead', u.hp <= 0);
    el.classList.toggle('stunned', !!u.stunned && u.hp > 0);
    el.classList.toggle('rage-full', u.energy >= 100 && u.hp > 0);
    el.classList.toggle('shielded', u.shield > 0 && u.hp > 0);
    // 护盾 0→有 时闪一次护盾纹理
    var prevShield = parseFloat(el.dataset.shield || '0');
    if (u.shield > 0 && prevShield <= 0 && u.hp > 0 && window.FX && FX.shieldFlash) FX.shieldFlash(el);
    el.dataset.shield = u.shield;
    // 状态图标：增益▲ 减益▼ 持续伤害●（带剩余回合）
    var icons = '';
    (u.buffs || []).forEach(function (b) { icons += '<span class="st-ico ' + (b.pct >= 0 ? 'buff' : 'debuff') + '" title="' + b.name + '">' + (b.pct >= 0 ? '▲' : '▼') + b.turns + '</span>'; });
    (u.dots || []).forEach(function (d) { icons += '<span class="st-ico dot" title="' + d.name + '">' + d.name.charAt(0) + d.turns + '</span>'; });
    el.querySelector('.status-icons').innerHTML = icons;
    var chip = chipEls[uid];
    if (chip) {
      chip.querySelector('.bar.hp .fill').style.width = (u.hp / u.maxHp * 100) + '%';
      chip.querySelector('.shield-fill').style.width = Math.min(100, u.shield / u.maxHp * 100) + '%';
      chip.querySelector('.bar.energy .fill').style.width = u.energy + '%';
      chip.classList.toggle('dead', u.hp <= 0);
    }
    if (uid === bossUid) {
      $('boss-bar-fill').style.width = (u.hp / u.maxHp * 100) + '%';
      $('boss-bar-hp').textContent = u.hp + ' / ' + u.maxHp + (u.shield ? ' (+' + u.shield + ')' : '');
      $('boss-bar').classList.toggle('dead', u.hp <= 0);
    }
  }
  // 回合推进时递减状态剩余回合（与引擎回合末递减对齐：新回合事件到达时先递减）
  function advanceRound(r) {
    if (r <= curRound) return;
    var firstRound = curRound === 0;
    curRound = r;
    if (!firstRound) {
      // 回合切换提示（第 2 回合起）
      var rb = $('round-banner');
      $('round-banner-text').textContent = '第 ' + r + ' 回合';
      rb.classList.remove('hidden');
      var rbT = $('round-banner-text');
      rbT.style.animation = 'none'; void rbT.offsetWidth; rbT.style.animation = '';
      setTimeout(function () { rb.classList.add('hidden'); }, 720 / (battleState ? battleState.speed : 1));
      hideCombo();
    }
    Object.keys(unitData).forEach(function (uid) {
      var u = unitData[uid];
      u.buffs = (u.buffs || []).filter(function (b) { b.turns--; return b.turns > 0; });
      u.dots = (u.dots || []).filter(function (d) { d.turns--; return d.turns > 0; });
      updateUnitUI(uid);
    });
  }
  // 连击计数：同阵营连续造成伤害的行动次数（≥3 显示）
  var combo = { side: null, count: 0 };
  function hideCombo() { combo.side = null; combo.count = 0; $('combo-counter').classList.add('hidden'); }
  function bumpCombo(side) {
    if (combo.side === side) combo.count++;
    else { combo.side = side; combo.count = 1; }
    if (combo.count >= 3) {
      var cc = $('combo-counter'), ct = $('combo-text');
      ct.textContent = '连击 ×' + combo.count;
      cc.classList.remove('hidden');
      ct.style.animation = 'none'; void ct.offsetWidth; ct.style.animation = '';
    } else {
      $('combo-counter').classList.add('hidden');
    }
  }
  function floatText(uid, text, cls) {
    var el = unitEls[uid];
    if (!el) return;
    var s = document.createElement('span');
    s.className = 'float-num ' + (cls || '');
    s.textContent = text;
    s.style.marginLeft = (Math.floor(Math.random() * 17) - 8) + 'px';
    el.appendChild(s);
    setTimeout(function () { s.remove(); }, 1050);
  }
  function log(html, cls) {
    var logEl = $('battle-log');
    var d = document.createElement('div');
    if (cls) d.className = cls;
    d.innerHTML = html;
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function showSkillBanner(heroName, skillName, skillLv, heroId) {
    var banner = $('skill-banner');
    $('sb-hero').textContent = shortName(heroName);
    $('sb-name').textContent = skillName + (skillLv ? ' Lv.' + skillLv : '');
    var thumb = $('sb-thumb');
    if (thumb && heroId) {
      thumb.onerror = function () { thumb.onerror = null; thumb.src = 'art2d/' + heroId + '.png?v=' + ART_V; };
      thumb.src = 'art2d/' + heroId + '-skill.png?v=' + ART_V;
    }
    banner.classList.remove('hidden');
    banner.style.animation = 'none';
    void banner.offsetWidth;
    banner.style.animation = '';
    var spd = battleState ? battleState.speed : 1;
    setTimeout(function () { banner.classList.add('hidden'); }, 960 / spd);
  }
  // ===== 动作帧切换（attack/skill/hit），缺失自动兜底站立图 =====
  var poseBad = {};
  function setPose(uid, pose) {
    var el = unitEls[uid];
    if (!el || !unitData[uid]) return;
    var img = el.querySelector('img.avatar.sprite');
    if (!img) return;
    var heroId = unitData[uid].heroId;
    var key = heroId + ':' + pose;
    if (poseBad[key]) return;
    var stand = 'art2d/' + heroId + '.png?v=' + ART_V;
    img.onerror = function () {
      poseBad[key] = 1;
      img.onerror = function () { window.__spriteFallback(img); };
      img.src = stand;
    };
    img.src = pose === 'stand' ? stand : 'art2d/' + heroId + '-' + pose + '.png?v=' + ART_V;
  }
  function poseBack(uid, ms) {
    setTimeout(function () { if (unitData[uid] && unitData[uid].hp > 0) setPose(uid, 'stand'); }, ms);
  }
  // 近战前冲：冲到目标面前挥击再返回（WAAPI，时长随倍速）
  function dashTo(uid, targetUid, speed) {
    var el = unitEls[uid], tEl = unitEls[targetUid];
    if (!el || !tEl) return;
    var ar = el.getBoundingClientRect(), tr = tEl.getBoundingClientRect();
    var dx = (tr.left + tr.width / 2) - (ar.left + ar.width / 2);
    var dy = (tr.top + tr.height / 2) - (ar.top + ar.height / 2);
    var dir = dx >= 0 ? 1 : -1;
    var tx = dx - dir * tr.width * 0.5;
    var ty = dy * 0.85;
    var dur = 510 / speed;
    el.classList.add('dashing');
    setPose(uid, 'attack');
    if (el.animate) {
      var anim = el.animate([
        { transform: 'translate(0,0)' },
        { transform: 'translate(' + tx + 'px,' + ty + 'px) scale(1.05)', offset: 0.4 },
        { transform: 'translate(' + tx + 'px,' + ty + 'px) scale(1.12) rotate(' + (dir * -4) + 'deg)', offset: 0.6 },
        { transform: 'translate(0,0)' }
      ], { duration: dur, easing: 'ease-in-out' });
      anim.onfinish = function () { el.classList.remove('dashing'); setPose(uid, 'stand'); };
    } else {
      poseBack(uid, dur);
    }
    setTimeout(function () { el.classList.remove('dashing'); }, dur + 80);
  }
  // 受击击退：朝远离攻击者方向小位移
  function knockback(uid, fromUid, speed) {
    var el = unitEls[uid], fEl = unitEls[fromUid];
    if (!el || !fEl) return;
    var wrap = el.querySelector('.sprite-wrap') || el;
    if (!wrap.animate) return;
    var ar = el.getBoundingClientRect(), fr = fEl.getBoundingClientRect();
    var dir = (ar.left + ar.width / 2) >= (fr.left + fr.width / 2) ? 1 : -1;
    wrap.animate([
      { transform: 'translate(0,0)' },
      { transform: 'translate(' + (dir * 8) + 'px,1px)', offset: 0.35 },
      { transform: 'translate(0,0)' }
    ], { duration: 200 / speed, easing: 'ease-out' });
  }
  // 技能特写：施法者姿势图居中放大闪现
  function showCloseup(actor, speed) {
    var box = $('skill-closeup'), img = $('sc-img');
    if (!box || !img) return;
    img.onerror = function () { img.onerror = null; img.src = 'art2d/' + actor.heroId + '.png?v=' + ART_V; };
    img.src = 'art2d/' + actor.heroId + '-skill.png?v=' + ART_V;
    box.classList.toggle('flip', actor.side === foeSide);
    box.classList.remove('hidden');
    img.style.animation = 'none'; void img.offsetWidth; img.style.animation = '';
    setTimeout(function () { box.classList.add('hidden'); }, 560 / speed);
  }

  battleState = {
    events: result.events, idx: 1, winner: result.winner, youAre: youAre,
    speed: (save.settings && save.settings.battleSpeed) || 1, timer: null, done: false, onEnd: opts.onEnd, isPk: !!opts.isPk,
    expFor: opts.expFor, currencyFor: opts.currencyFor, kind: opts.kind || (opts.isPk ? 'pk' : null),
    stageIdx: opts.stageIdx, isFirstClear: !!opts.isFirstClear,
    seed: opts.seed,
    myTeam: opts.myTeam || save.team
  };
  $('btn-speed').textContent = '速度 ' + battleState.speed + 'x';
  if (window.FX && FX.setSpeed) FX.setSpeed(battleState.speed);
  syncMuteBtn();

  function applyEvent(ev, animate) {
    if (ev.round) advanceRound(ev.round);
    if (ev.type === 'stun_skip') {
      var su = unitData[ev.uid];
      if (su) su.stunned = false;
      updateUnitUI(ev.uid);
      if (animate) { floatText(ev.uid, '眩晕中', 'shield'); log(shortName(su.name) + ' 眩晕中，跳过行动'); }
      return;
    }
    if (ev.type === 'status_tick') {
      ev.results.forEach(function (r) {
        var t = unitData[r.uid];
        t.hp = r.hpAfter; t.shield = r.shieldAfter; t.energy = r.energyAfter;
        if (animate) {
          if (r.dotTick) {
            floatText(r.uid, '-' + r.dmg, 'dot');
            log(shortName(t.name) + ' 受到' + r.dotTick + '伤害 ' + r.dmg + ' 点');
          } else if (r.regen) {
            floatText(r.uid, '+' + r.heal, 'heal');
          }
          if (r.revived) { floatText(r.uid, '复活！', 'revive'); log(shortName(t.name) + ' 复活了！', 'lg-skill'); }
          if (r.died) { if (window.FX && FX.soulBurst) FX.soulBurst(unitEls[r.uid]); log(shortName(t.name) + ' 倒下了', 'lg-die'); }
        }
        updateUnitUI(r.uid);
      });
      return;
    }
    if (ev.type !== 'action') return;
    var actor = unitData[ev.uid];
    actor.energy = ev.energyAfter;
    if (animate) {
      $('battle-round').textContent = '第 ' + ev.round + ' 回合';
      var aEl = unitEls[ev.uid];
      Object.keys(unitEls).forEach(function (k) { unitEls[k].classList.remove('acting'); });
      aEl.classList.add('acting');
      var spd = battleState.speed;
      var aCls = HERO_MAP[actor.heroId] ? HERO_MAP[actor.heroId].cls : 'warrior';
      var firstDmg = ev.results.filter(function (r) { return r.dmg !== undefined; })[0];
      if (firstDmg) bumpCombo(actor.side);
      if (ev.action === 'skill') {
        aEl.classList.remove('skill-flash'); void aEl.offsetWidth; aEl.classList.add('skill-flash');
        setPose(ev.uid, 'skill');
        poseBack(ev.uid, 720 / spd);
        showSkillBanner(actor.name, ev.skillName, actor.skillLv, actor.heroId);
        showCloseup(actor, spd);
        var bfEl = $('battlefield');
        bfEl.classList.remove('bf-shake'); void bfEl.offsetWidth; bfEl.classList.add('bf-shake');
        bfEl.classList.add('skill-dim');
        bfEl.classList.add('skill-zoom'); // 技能镜头轻微缩放
        setTimeout(function () { bfEl.classList.remove('skill-dim'); bfEl.classList.remove('bf-shake'); bfEl.classList.remove('skill-zoom'); }, 660 / spd);
        log(shortName(actor.name) + ' 释放技能「' + ev.skillName + '」', 'lg-skill');
        if (window.FX) {
          FX.playSkill(actor.heroId);
          FX.castSkillFx(actor.heroId, aEl, ev.results.map(function (r) { return unitEls[r.uid]; }).filter(Boolean), spd);
        }
      } else {
        if (window.FX) FX.playAttack(actor.heroId, aCls);
        if ((aCls === 'tank' || aCls === 'warrior' || aCls === 'assassin') && firstDmg) {
          dashTo(ev.uid, firstDmg.uid, spd);
        } else {
          setPose(ev.uid, 'attack');
          poseBack(ev.uid, 340 / spd);
          if (firstDmg && (aCls === 'archer' || aCls === 'mage' || aCls === 'priest') && window.FX) {
            FX.projectile(aEl, unitEls[firstDmg.uid], aCls === 'archer' ? 'arrow' : (aCls === 'mage' ? 'fire' : 'light'), spd);
          }
        }
      }
    }
    updateUnitUI(ev.uid);
    ev.results.forEach(function (r) {
      var t = unitData[r.uid];
      t.hp = r.hpAfter; t.shield = r.shieldAfter; t.energy = r.energyAfter;
      if (r.stunned) t.stunned = true;
      if (r.dot) {
        var ex = (t.dots || []).filter(function (d) { return d.name === r.dot.name; })[0];
        if (ex) ex.turns = r.dot.turns; else t.dots.push({ name: r.dot.name, turns: r.dot.turns });
      }
      if (r.buff) {
        var bx = (t.buffs || []).filter(function (b) { return b.stat === r.buff.stat && b.pct === r.buff.pct; })[0];
        if (bx) bx.turns = r.buff.turns; else t.buffs.push({ stat: r.buff.stat, pct: r.buff.pct, turns: r.buff.turns, name: '增益' });
      }
      if (r.debuff) {
        var dx = (t.buffs || []).filter(function (b) { return b.stat === r.debuff.stat && b.pct === -r.debuff.pct; })[0];
        if (dx) dx.turns = r.debuff.turns; else t.buffs.push({ stat: r.debuff.stat, pct: -r.debuff.pct, turns: r.debuff.turns, name: '减益' });
      }
      if (r.lifesteal) {
        var lt = unitData[r.lifesteal.uid];
        lt.hp = r.lifesteal.hpAfter;
        if (animate) floatText(r.lifesteal.uid, '+' + r.lifesteal.heal, 'heal');
        updateUnitUI(r.lifesteal.uid);
      }
      if (r.reflect) {
        var rt = unitData[r.reflect.uid];
        rt.hp = r.reflect.hpAfter; rt.shield = r.reflect.shieldAfter;
        if (animate) {
          floatText(r.reflect.uid, '反伤 -' + (r.reflect.dmg + (r.reflect.absorbed || 0)), 'dot');
          if (r.reflect.revived) floatText(r.reflect.uid, '复活！', 'revive');
          if (r.reflect.died) log(shortName(rt.name) + ' 被反伤倒下了', 'lg-die');
        }
        updateUnitUI(r.reflect.uid);
      }
      if (r.cleansed) {
        t.buffs = (t.buffs || []).filter(function (b) { return b.pct >= 0; });
        t.dots = [];
        if (animate) floatText(r.uid, '净化', 'shield');
      }
      if (r.taunt && animate) floatText(r.uid, '嘲讽！', 'shield');
      if (r.soulRefund && animate) floatText(r.uid, '魂器回怒 +' + r.soulRefund, 'shield');
      if (r.soulDot) {
        t.dots = (t.dots || []).filter(function (d) { return d.name !== r.soulDot.name; });
        t.dots.push({ name: r.soulDot.name, turns: r.soulDot.turns });
        if (animate) floatText(r.uid, '魂器·' + r.soulDot.name, 'dot');
      }
      if (r.soulStun) {
        t.stunned = true;
        if (animate) floatText(r.uid, '魂器眩晕！', 'dot');
      }
      if (animate) {
        var tEl = unitEls[r.uid];
        if (r.dodged) {
          floatText(r.uid, '闪避', 'shield');
          log(shortName(t.name) + ' 闪避了 ' + shortName(actor.name) + ' 的攻击');
        } else if (r.dmg !== undefined) {
          if (window.FX) {
            FX.playHit();
            if (FX.hitSpark) FX.hitSpark(tEl, r.crit === true);
            var aCls2 = HERO_MAP[actor.heroId] ? HERO_MAP[actor.heroId].cls : 'warrior';
            if ((aCls2 === 'tank' || aCls2 === 'warrior' || aCls2 === 'assassin') && FX.slashAt) FX.slashAt(tEl, aCls2);
          }
          tEl.classList.remove('hit'); void tEl.offsetWidth; tEl.classList.add('hit');
          setPose(r.uid, 'hit');
          poseBack(r.uid, 320 / battleState.speed);
          knockback(r.uid, ev.uid, battleState.speed);
          var total = r.dmg + (r.absorbed || 0);
          var isCrit = r.crit === true || (r.crit === undefined && total >= t.maxHp * 0.22);
          floatText(r.uid, (r.doubleStrike ? '连击 ' : '') + (isCrit ? '暴击 ' : '') + '-' + total, isCrit ? 'crit' : '');
          if (r.absorbed) setTimeout(function () { floatText(r.uid, '吸收 ' + r.absorbed, 'shield'); }, 130);
          log(shortName(actor.name) + ' 攻击 ' + shortName(t.name) + '，造成 ' + total + ' 点伤害' + (r.absorbed ? '（护盾吸收 ' + r.absorbed + '）' : ''));
          if (r.dot) log(shortName(t.name) + ' 陷入' + r.dot.name + '（' + r.dot.turns + ' 回合）');
          if (r.stunned) log(shortName(t.name) + ' 被眩晕了');
          if (r.selfShield) floatText(r.uid, '护盾+' + r.selfShield, 'shield');
        } else if (r.heal !== undefined) {
          if (window.FX) FX.playHeal();
          var beam = document.createElement('span');
          beam.className = 'heal-beam';
          tEl.appendChild(beam);
          setTimeout(function () { beam.remove(); }, 520);
          floatText(r.uid, (r.soul ? '魂器 ' : '') + '+' + r.heal, 'heal');
          if (r.shieldGain) setTimeout(function () { floatText(r.uid, '护盾+' + r.shieldGain, 'shield'); }, 130);
          log(shortName(t.name) + ' 回复 ' + r.heal + ' 点生命' + (r.shieldGain ? '，溢疗转护盾 +' + r.shieldGain : ''));
        } else if (r.shieldGain !== undefined) {
          floatText(r.uid, (r.soul ? '魂器护盾+' : '护盾+') + r.shieldGain, 'shield');
          log(shortName(t.name) + ' 获得 ' + r.shieldGain + ' 点护盾');
        } else if (r.buff) {
          floatText(r.uid, (r.soul ? '魂器 ' : '') + statLabel(r.buff.stat) + '+' + r.buff.pct + '%', 'shield');
          log(shortName(t.name) + ' 获得增益（' + r.buff.turns + ' 回合）');
        } else if (r.debuff) {
          floatText(r.uid, (r.soul ? '魂器 ' : '') + statLabel(r.debuff.stat) + '-' + r.debuff.pct + '%', 'dot');
          log(shortName(t.name) + ' ' + statLabel(r.debuff.stat) + '降低（' + r.debuff.turns + ' 回合）');
        }
        if (r.revived) { floatText(r.uid, '复活！', 'revive'); log(shortName(t.name) + ' 复活了！', 'lg-skill'); }
        if (r.died) { setPose(r.uid, 'stand'); if (window.FX) { FX.playDeath(); if (FX.soulBurst) FX.soulBurst(tEl); } log(shortName(t.name) + ' 倒下了', 'lg-die'); }
      }
      updateUnitUI(r.uid);
    });
  }

  function finish() {
    if (battleState.done) return;
    battleState.done = true;
    document.body.classList.remove('in-battle');
    $('combo-counter').classList.add('hidden');
    $('round-banner').classList.add('hidden');
    $('boss-banner').classList.add('hidden');
    $('battlefield').classList.remove('skill-zoom');
    if (battleState.timer) clearTimeout(battleState.timer);
    var win = battleState.winner === youAre;
    var draw = battleState.winner === 'draw';
    var extra = '';
    if (battleState.onEnd) extra = battleState.onEnd(battleState.winner) || '';
    if (battleState.isPk && !draw) {
      if (win) save.pkWin++; else save.pkLose++;
      persist();
    }
    // 发放经验（出战英雄 + 账号）
    var reward = null;
    if (battleState.expFor) reward = battleState.expFor(battleState.winner);
    else if (battleState.isPk) reward = draw ? GD.EXP_REWARDS.pkDraw : (win ? GD.EXP_REWARDS.pkWin : GD.EXP_REWARDS.pkLoss);
    var ups = grantExp(battleState.myTeam, reward);
    // 发放货币（推图首通/重复/安慰已在 onEnd 处理；这里处理 PK 与练手）
    var cur = null;
    if (battleState.currencyFor) cur = battleState.currencyFor(battleState.winner);
    else if (battleState.isPk) cur = draw ? GD.ECONOMY.CURRENCY.pkDraw : (win ? GD.ECONOMY.CURRENCY.pkWin : GD.ECONOMY.CURRENCY.pkLoss);
    if (cur && (cur.gold || cur.gem)) { save.gold += cur.gold || 0; save.gem += cur.gem || 0; persist(); }
    // 养成材料/装备掉落
    var drops = null;
    if (battleState.kind === 'stage') {
      if (win) drops = GD.rollDrops('stage', battleState.stageIdx || 0, battleState.isFirstClear);
      else if (Math.random() < 0.3) drops = { breakStone: 0, enhanceStone: 1, skillBook: 0, equip: null };
    } else if (battleState.isPk) {
      if (win) drops = GD.rollDrops('pk');
      else if (!draw && Math.random() < 0.3) drops = { breakStone: 0, enhanceStone: 1, skillBook: 0, equip: null };
    } else if (battleState.kind === 'ai' && win) {
      drops = GD.rollDrops('ai');
    }
    if (drops) applyDrops(drops);
    // 每日任务计数
    if (battleState.kind) bumpDaily(battleState.kind);
    // 战役星级评定（胜利时按存活率：全员存活 3 星，存活率 ≥2/3 得 2 星，否则 1 星）
    var earnedStars = 0;
    if (battleState.kind === 'stage' && win) {
      var myUnits = Object.keys(unitData).map(function (k) { return unitData[k]; }).filter(function (u) { return u.side === youAre; });
      var survivors = myUnits.filter(function (u) { return u.hp > 0; }).length;
      earnedStars = GD.starRating(survivors, myUnits.length);
      var si = battleState.stageIdx || 0;
      if (earnedStars > (save.stageStars[si] || 0)) {
        save.stageStars[si] = earnedStars;
        persist();
      }
    }
    renderTop();
    reportRank(); // 战斗结算后同步排行榜快照（PK 战绩/推图进度/战力）
    $('vs-intro').classList.add('hidden');
    if (window.FX && !draw) { if (win) { FX.playVictory(); if (FX.celebrate) FX.celebrate(); } else FX.playDefeat(); }
    if (battleState.kind === 'boss') {
      $('result-title').textContent = '挑战结束';
      $('result-title').className = 'win';
    } else {
      $('result-title').textContent = draw ? '平局' : (win ? '胜利！' : '败北');
      $('result-title').className = win ? 'win' : 'lose';
    }
    // 星级展示（仅战役胜利）
    var starsEl = $('result-stars');
    if (battleState.kind === 'stage' && win) {
      starsEl.innerHTML = [1, 2, 3].map(function (n) {
        return '<span class="rstar' + (n <= earnedStars ? ' lit' : '') + '" style="animation-delay:' + (0.25 * n) + 's">★</span>';
      }).join('');
      starsEl.classList.remove('hidden');
    } else {
      starsEl.classList.add('hidden');
      starsEl.innerHTML = '';
    }
    var desc = extra || (win ? '漂亮的一战！' : '阵容再调一调，下次赢回来。');
    if (cur && (cur.gold || cur.gem)) desc += '　' + currencyText(cur);
    if (reward) desc += '　账号经验 +' + ((reward.hero || 0) + (reward.account || 0));
    if (battleState.isPk && battleState.seed) desc += '　战斗种子 #' + battleState.seed + '（可复现）';
    $('result-desc').textContent = desc;
    // 掉落列表（芯片形式）
    var dropsEl = $('result-drops');
    var dropChips = [];
    if (drops) {
      ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
        if (drops[k]) dropChips.push(GD.GROWTH.MATERIALS[k] + ' ×' + drops[k]);
      });
      if (drops.soulShards) dropChips.push('魂器碎片 ×' + drops.soulShards);
      if (drops.heroShards && drops.heroShardsAmt) dropChips.push('「' + shortName(HERO_MAP[drops.heroShardsHero].name) + '」碎片 ×' + drops.heroShardsAmt);
      if (drops.heroShardsUni) dropChips.push('星辉尘 ×' + drops.heroShardsUni);
      if (drops.equip) {
        var setName = (drops.equip.set && GD.GROWTH.EQUIP.SETS[drops.equip.set]) ? ' · ' + GD.GROWTH.EQUIP.SETS[drops.equip.set].name : '';
        dropChips.push('装备「' + equipName(drops.equip) + '」（' + QUALITY_NAME[drops.equip.quality] + setName + '）');
      }
    }
    if (dropChips.length) {
      dropsEl.innerHTML = '<div class="rd-title">战利品</div>' + dropChips.map(function (c, ci) { return '<span class="rd-chip" style="animation-delay:' + (0.15 + ci * 0.12) + 's">' + c + '</span>'; }).join('');
      dropsEl.classList.remove('hidden');
    } else {
      dropsEl.classList.add('hidden');
      dropsEl.innerHTML = '';
    }
    // 战役失败引导
    $('result-guide').classList.toggle('hidden', !(battleState.kind === 'stage' && !win && !draw));
    if (battleState.kind === 'stage') {
      var hasNext = win; // 无限关卡：永远有下一关
      $('btn-result-again').textContent = hasNext ? '下一关' : '再战一次';
      $('btn-result-home').textContent = '返回战役';
    } else if (battleState.kind === 'boss') {
      $('btn-result-again').textContent = '再战一次';
      $('btn-result-home').textContent = '返回BOSS页';
    } else {
      $('btn-result-again').textContent = battleState.isPk ? '再来一局' : '再战一次';
      $('btn-result-home').textContent = '返回主页';
    }
    $('battle-result').classList.remove('hidden');
    if (ups.account || ups.heroes.length) {
      setTimeout(function () { showLevelUps(ups); }, 450);
    }
    // 战斗中到达的云端存档：结算后重新比较再决定采用/上传
    if (typeof pendingServerSave !== 'undefined' && pendingServerSave) {
      var ps = pendingServerSave;
      pendingServerSave = null;
      if (decideSync(ps.save, ps.at) === 'server') applyServerSave(ps.save);
      else uploadSave();
    }
  }

  function step() {
    if (!battleState || battleState.done) return;
    if (battleState.idx >= battleState.events.length) { finish(); return; }
    var ev = battleState.events[battleState.idx++];
    if (ev.type === 'end') { finish(); return; }
    try { applyEvent(ev, true); }
    catch (e) { finish(); return; } // 表现层异常兜底：直接结算，绝不卡死战斗画面
    var delay = (ev.action === 'skill' ? 1050 : (ev.type === 'status_tick' ? 460 : 640)) / battleState.speed;
    battleState.timer = setTimeout(step, delay);
  }
  battleState.step = step;
  battleState.skip = function () {
    if (battleState.timer) clearTimeout(battleState.timer);
    $('vs-intro').classList.add('hidden');
    $('skill-closeup').classList.add('hidden');
    $('combo-counter').classList.add('hidden');
    $('round-banner').classList.add('hidden');
    $('boss-banner').classList.add('hidden');
    while (battleState.idx < battleState.events.length) {
      var ev = battleState.events[battleState.idx++];
      if (ev.type !== 'end') applyEvent(ev, false);
    }
    finish();
  };
  // VS 开场演出（约 0.85s 后开始第一步）；BOSS 关在 VS 后接 BOSS 登场演出
  var vsEl = $('vs-intro');
  $('vs-me').textContent = opts.playerLabel || '我方';
  $('vs-foe').textContent = opts.enemyLabel || '敌方';
  vsEl.classList.remove('hidden');
  vsEl.style.animation = 'none'; void vsEl.offsetWidth; vsEl.style.animation = '';
  battleState.timer = setTimeout(function () {
    vsEl.classList.add('hidden');
    if (bossUnit) {
      $('bb-name').textContent = shortName(bossUnit.name);
      var bb = $('boss-banner');
      bb.classList.remove('hidden');
      var bbInner = bb.querySelector('.bb-inner');
      bbInner.style.animation = 'none'; void bbInner.offsetWidth; bbInner.style.animation = '';
      var bEl = unitEls[bossUnit.uid];
      if (bEl) { bEl.classList.remove('boss-intro'); void bEl.offsetWidth; bEl.classList.add('boss-intro'); }
      setTimeout(function () { bb.classList.add('hidden'); }, 920);
    }
    step();
  }, 850);
}
$('btn-speed').addEventListener('click', function () {
  if (!battleState) return;
  battleState.speed = battleState.speed === 1 ? 2 : (battleState.speed === 2 ? 4 : 1);
  this.textContent = '速度 ' + battleState.speed + 'x';
  save.settings.battleSpeed = battleState.speed; // 倍速记忆：下次进战斗自动沿用
  persist();
  if (window.FX) FX.setSpeed(battleState.speed);
});
function syncMuteBtn() {
  var b = $('btn-mute');
  if (b && window.FX) b.textContent = FX.isMuted() ? '音效关' : '音效开';
}
$('btn-mute').addEventListener('click', function () {
  if (window.FX) { FX.setMuted(!FX.isMuted()); syncMuteBtn(); }
});
$('btn-levelup-close').addEventListener('click', function () {
  $('levelup-modal').classList.add('hidden');
});
$('btn-skip').addEventListener('click', function () { if (battleState) battleState.skip(); });
$('btn-result-home').addEventListener('click', function () {
  $('battle-result').classList.add('hidden');
  $('levelup-modal').classList.add('hidden');
  if (battleState && battleState.isPk) { leavePk(); }
  if (battleState && battleState.kind === 'stage') { renderStages(); showView('stages'); return; }
  if (battleState && battleState.kind === 'boss') { renderBoss(); showView('boss'); return; }
  renderHome(); showView('home');
});
$('btn-result-again').addEventListener('click', function () {
  $('battle-result').classList.add('hidden');
  $('levelup-modal').classList.add('hidden');
  if (battleState && battleState.kind === 'boss') {
    if (bossClient.state && bossClient.state.attemptsLeft > 0 && bossClient.state.remainingHp > 0) challengeBoss();
    else { renderBoss(); showView('boss'); }
    return;
  }
  if (battleState && battleState.isPk) {
    wsSend({ type: 'rematch' });
    myReady = false;
    $('btn-ready').disabled = false;
    $('btn-ready').textContent = '准备开战';
    $('ready-hint').textContent = '已请求再来一局，点准备后等待对手';
    showView('lobby');
  } else if (battleState && battleState.kind === 'stage') {
    var idx = battleState.stageIdx || 0;
    var won = battleState.winner === 'A';
    openPrebattle(won ? idx + 1 : idx);
  } else {
    showView('home'); renderHome();
  }
});
// 战役失败引导快捷入口
$('guide-grow').addEventListener('click', function () {
  $('battle-result').classList.add('hidden');
  $('levelup-modal').classList.add('hidden');
  renderHeroes(); showView('heroes');
});
$('guide-summon').addEventListener('click', function () {
  $('battle-result').classList.add('hidden');
  $('levelup-modal').classList.add('hidden');
  renderSummon(); showView('summon');
});
$('guide-team').addEventListener('click', function () {
  $('battle-result').classList.add('hidden');
  $('levelup-modal').classList.add('hidden');
  openPrebattle(battleState && battleState.stageIdx ? battleState.stageIdx : 0);
});

// ---------- 联机 PK ----------
var ws = null;
var inRoom = false;
var myReady = false;
function wsSend(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function setLobbyStatus(t) { $('lobby-status').textContent = t; }
function renderLobbyTeam() { $('lobby-team').innerHTML = teamPreviewHTML(save.team); }
function sendTeam() {
  wsSend({ type: 'set_team', team: save.team, levels: teamLevels(save.team), accountLv: save.account.lv, growth: teamGrowth(save.team) });
}

function openLobby() {
  showView('lobby');
  renderLobbyTeam();
  $('room-info').classList.add('hidden');
  $('btn-ready').classList.add('hidden');
  $('ready-hint').textContent = '';
  myReady = false;
  connectWs();
}
function connectWs() {
  if (ws && ws.readyState <= 1) { setLobbyStatus('已连接，创建房间或输入房间码加入'); return; }
  setLobbyStatus('连接中…');
  var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(proto + '//' + location.host);
  ws.onopen = function () {
    setLobbyStatus('已连接，创建房间或输入房间码加入');
    sendRegister();
  };
  ws.onclose = function () {
    setLobbyStatus('连接已断开');
    inRoom = false;
    social.ready = false;
    setTimeout(function () { if (!ws || ws.readyState > 1) connectWs(); }, 5000);
  };
  ws.onerror = function () { setLobbyStatus('连接出错，请刷新重试'); };
  ws.onmessage = function (e) {
    var msg;
    try { msg = JSON.parse(e.data); } catch (err) { return; }
    switch (msg.type) {
      case 'room_created':
        inRoom = true;
        $('room-info').classList.remove('hidden');
        $('room-code').textContent = msg.code;
        $('opponent-info').textContent = '把房间码发给好友，等他加入…';
        $('btn-ready').classList.remove('hidden');
        sendTeam();
        break;
      case 'room_joined':
        inRoom = true;
        $('room-info').classList.remove('hidden');
        $('room-code').textContent = msg.code;
        $('opponent-info').textContent = '对手：' + msg.opponentName + '，点准备开战';
        $('btn-ready').classList.remove('hidden');
        sendTeam();
        break;
      case 'opponent_joined':
        $('opponent-info').textContent = '对手 ' + msg.name + ' 已加入，点准备开战';
        break;
      case 'matched':
        inRoom = true;
        $('room-info').classList.remove('hidden');
        $('room-code').textContent = msg.code;
        $('opponent-info').textContent = '已匹配到对手：' + msg.opponentName + '，点准备开战';
        $('btn-ready').classList.remove('hidden');
        sendTeam();
        break;
      case 'waiting':
        setLobbyStatus('正在匹配对手…');
        break;
      case 'match_cancelled':
        setLobbyStatus('已取消匹配');
        break;
      case 'opponent_ready':
        $('ready-hint').textContent = '对手已准备！';
        break;
      case 'opponent_rematch':
        $('ready-hint').textContent = '对手想再来一局，点准备应战';
        break;
      case 'battle':
        playBattle({ events: msg.events, winner: msg.winner }, msg.youAre, {
          title: '联机 PK',
          enemyLabel: '对手',
          playerLabel: '我方',
          isPk: true,
          seed: msg.seed,
          myTeam: save.team
        });
        break;
      case 'boss_info':
        bossClient.state = msg.state;
        checkBossNewWeek(msg.state);
        if (!$('view-boss').classList.contains('hidden')) renderBoss();
        refreshDots();
        break;
      case 'boss_battle':
        onBossBattle(msg);
        break;
      case 'boss_error':
        alert(msg.msg || '挑战失败');
        if (!$('view-boss').classList.contains('hidden')) wsSend({ type: 'boss_info' });
        break;
      case 'opponent_left':
        inRoom = false;
        $('ready-hint').textContent = '对手已离开';
        $('opponent-info').textContent = '对手已离开，可重新创建房间或匹配';
        break;
      case 'error':
        setLobbyStatus(msg.msg);
        break;
      // ---------- 好友系统 ----------
      case 'auth_expired':
        if (typeof onAuthExpired === 'function') onAuthExpired();
        break;
      case 'registered':
        if (msg.code && msg.code !== save.friendCode) { save.friendCode = msg.code; persist(); }
        applySocialSnapshot(msg);
        wsSend({ type: 'claim_grants' }); // 拉取 GM 待领取发放
        wsSend({ type: 'boss_info' }); // 拉取每周 BOSS 状态（主城红点/入口进度）
        if (!$('view-rank').classList.contains('hidden')) requestRank(rankState.board); // 内含重新订阅（重连恢复）
        break;
      case 'rank_list':
        rankState.data = msg;
        rankState.moved = null;
        renderRank();
        break;
      case 'rank_update':
        if (!$('view-rank').classList.contains('hidden') && msg.board === rankState.board) {
          var prevRanks = {};
          if (rankState.data && rankState.data.top) rankState.data.top.forEach(function (e) { prevRanks[e.code] = e.rank; });
          var prevMeRank = (rankState.data && rankState.data.me) ? rankState.data.me.rank : null;
          rankState.data = msg;
          rankState.moved = prevRanks;
          renderRank();
          if (msg.me && prevMeRank !== null && msg.me.rank !== prevMeRank) showRankToast(msg.board, msg.me.rank, prevMeRank);
        }
        break;
      case 'grants':
        applyGrants(msg.grants);
        break;
      case 'save_refresh':
        // GM 直接改了云存档（如一键满星）：拉取最新云存档并采用（战斗中则战斗结束后再采用）
        if (auth.token) {
          apiCall('/api/save', 'GET').then(function (r) {
            if (r.status === 401) { onAuthExpired(); return; }
            if (r.body && r.body.ok && r.body.save) adoptServerSave(r.body.save, r.body.saveAt);
          }).catch(function () {});
        }
        break;
      case 'friend_list':
        applySocialSnapshot(msg);
        break;
      // ---------- 世界聊天 ----------
      case 'chat_history':
        chatState.messages = msg.messages || [];
        chatState.online = msg.online || 0;
        renderChatList(true);
        // 重连拉历史：面板开着视为已读；关着则按已读位点算未读（修复离线消息不亮红点）
        if (chatState.open) markChatSeen();
        else { chatState.unread = countChatUnread(); syncChatDot(); }
        updateChatOnline();
        break;
      case 'chat_msg':
        if (msg.msg) onChatMessage(msg.msg);
        break;
      case 'chat_online':
        chatState.online = msg.online || 0;
        updateChatOnline();
        break;
      case 'chat_error':
        $('chat-hint').textContent = msg.msg || '';
        break;
      case 'friend_request':
        if (msg.from && !social.requests.some(function (r) { return r.from.code === msg.from.code; })) {
          social.requests.push({ from: msg.from, ts: Date.now() });
        }
        refreshDots();
        if (!$('view-friends').classList.contains('hidden')) renderFriends();
        break;
      case 'friend_added':
        if (msg.friend) {
          social.requests = social.requests.filter(function (r) { return r.from.code !== msg.friend.code; });
          if (!social.friends.some(function (f) { return f.code === msg.friend.code; })) social.friends.push(msg.friend);
          setFriendStatus('已与 ' + msg.friend.name + ' 成为好友');
        }
        refreshDots();
        if (!$('view-friends').classList.contains('hidden')) renderFriends();
        break;
      case 'friend_removed':
        social.friends = social.friends.filter(function (f) { return f.code !== msg.code; });
        if (!$('view-friends').classList.contains('hidden')) renderFriends();
        break;
      case 'friend_presence':
        social.friends.forEach(function (f) { if (f.code === msg.code) f.online = !!msg.online; });
        if (!$('view-friends').classList.contains('hidden')) renderFriends();
        break;
      case 'friend_result':
        setFriendStatus(msg.msg || '');
        if (!msg.ok && $('view-friends').classList.contains('hidden')) alert(msg.msg);
        break;
      case 'gift_received':
        social.gifts.push({ from: msg.from, gold: msg.gold, ts: Date.now() });
        refreshDots();
        if (!$('view-friends').classList.contains('hidden')) renderFriends();
        break;
      case 'gifts_claimed':
        if (msg.gold > 0) {
          save.gold += msg.gold;
          persist();
          renderTop();
          setFriendStatus('已领取赠礼 +' + msg.gold + ' 金币');
        } else {
          setFriendStatus('没有可领取的赠礼');
        }
        break;
      case 'pk_invite':
        pendingPkInvite = { room: msg.room, from: msg.from };
        $('pk-invite-text').textContent = (msg.from ? msg.from.name : '好友') + '（Lv.' + (msg.from ? msg.from.accountLv : 1) + '）向你发起 PK 挑战！';
        $('pk-invite-modal').classList.remove('hidden');
        break;
      case 'pk_invite_sent':
        openLobby();
        inRoom = true;
        $('room-info').classList.remove('hidden');
        $('room-code').textContent = msg.room;
        $('opponent-info').textContent = '已邀请 ' + (msg.to ? msg.to.name : '好友') + '，等待对方接受…';
        $('btn-ready').classList.remove('hidden');
        sendTeam();
        break;
      case 'pk_declined':
        inRoom = false;
        $('room-info').classList.add('hidden');
        $('btn-ready').classList.add('hidden');
        setLobbyStatus('对方拒绝了挑战');
        break;
      case 'pk_invite_timeout':
        inRoom = false;
        $('room-info').classList.add('hidden');
        $('btn-ready').classList.add('hidden');
        setLobbyStatus('邀请超时，对方未响应');
        break;
    }
  };
}
function leavePk() {
  wsSend({ type: 'leave' });
  inRoom = false;
  myReady = false;
}
$('btn-create-room').addEventListener('click', function () {
  if (!ensureTeamForBattle()) return;
  connectWs();
  wsSend({ type: 'create_room', name: save.name });
});
$('btn-join-room').addEventListener('click', function () {
  var code = $('input-code').value.trim().toUpperCase();
  if (code.length !== 4) { setLobbyStatus('房间码是 4 位'); return; }
  if (!ensureTeamForBattle()) return;
  connectWs();
  wsSend({ type: 'join_room', code: code, name: save.name });
});
$('btn-quick-match').addEventListener('click', function () {
  if (!ensureTeamForBattle()) return;
  connectWs();
  wsSend({ type: 'quick_match', name: save.name });
});
$('btn-copy-code').addEventListener('click', function () {
  var code = $('room-code').textContent;
  var btn = this;
  function done() { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(done, function () { fallbackCopy(); });
  } else fallbackCopy();
  function fallbackCopy() {
    var ta = document.createElement('textarea');
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }
});
$('btn-lobby-team').addEventListener('click', function () { openTeamEditor('lobby'); });
$('btn-ready').addEventListener('click', function () {
  if (!inRoom) { setLobbyStatus('先创建或加入房间'); return; }
  if (!B.validTeam(save.team)) { setLobbyStatus('阵容为空，先去召唤英雄并布阵'); ensureTeamForBattle(); return; }
  sendTeam();
  myReady = true;
  this.disabled = true;
  this.textContent = '已准备，等待对手…';
  setTimeout(function () { wsSend({ type: 'ready' }); }, 150);
});

// ---------- 好友系统 ----------
var social = { ready: false, friends: [], requests: [], gifts: [], giftSentToday: [] };
var pendingPkInvite = null;

function sendRegister() {
  wsSend({
    type: 'register', code: save.friendCode, uid: save.uid, name: save.name, accountLv: save.account.lv,
    token: auth.token || undefined,
    // 物资快照（GM 后台定位玩家用，可选字段）
    snapshot: { gold: save.gold, gem: save.gem, stageCleared: save.stageCleared },
    // 排行榜快照（服务器真榜聚合用）
    rank: rankSnapshot()
  });
}
// 排行榜上报快照：账号经验/推图/星数/阵容战力/PK 战绩/收集数/阵容与等级/头像英雄
function rankSnapshot() {
  var avatarHero = null;
  save.team.forEach(function (id) { if (!avatarHero && id && HERO_MAP[id]) avatarHero = id; });
  return {
    accountExp: save.account.exp,
    stageCleared: save.stageCleared,
    totalStars: GD.totalStars(save.stageStars),
    teamPower: myTeamPower(save.team),
    pkWin: save.pkWin,
    pkTotal: save.pkWin + save.pkLose,
    heroCount: save.unlocked.length,
    team: save.team.slice(),
    teamLevels: teamLevels(save.team),
    avatarHero: avatarHero
  };
}
function reportRank() {
  wsSend({ type: 'report_rank', accountLv: save.account.lv, rank: rankSnapshot() });
}
var rankReportTimer = null;
function reportRankSoon() {
  if (rankReportTimer) clearTimeout(rankReportTimer);
  rankReportTimer = setTimeout(function () { rankReportTimer = null; reportRank(); }, 2500);
}
// ---------- GM 待领取发放 ----------
function applyGrants(list) {
  if (!Array.isArray(list) || !list.length) return;
  var appliedIds = [];
  var lines = [];
  var ups = { account: null, heroes: [] };
  list.forEach(function (g) {
    if (!g || !g.id) return;
    appliedIds.push(g.id);
    if (save.appliedGrants.indexOf(g.id) >= 0) return; // 已应用过（回执丢失重发），跳过但仍回执
    save.appliedGrants.push(g.id);
    var it = g.items || {};
    var parts = [];
    function addNum(field, label, cur) {
      if (!it[field]) return cur;
      var next = Math.max(0, cur + it[field]);
      parts.push(label + ' ' + (it[field] > 0 ? '+' : '') + it[field]);
      return next;
    }
    save.gold = addNum('gold', '金币', save.gold);
    save.gem = addNum('gem', '钻石', save.gem);
    ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
      save.materials[k] = addNum(k, GD.GROWTH.MATERIALS[k], save.materials[k]);
    });
    save.sweepTickets = addNum('sweepTicket', '扫荡券', save.sweepTickets);
    if (it.equip && GD.GROWTH.EQUIP.SLOTS[it.equip.slot] && GD.QUALITY_ORDER[it.equip.quality]) {
      save.equipment.push({
        uid: ++save.equipSeq, slot: it.equip.slot, quality: it.equip.quality, lv: 0, hero: null,
        set: GD.rollSet(it.equip.quality), subs: GD.rollSubs(it.equip.quality)
      });
      parts.push('装备「' + equipName(it.equip) + '」（' + QUALITY_NAME[it.equip.quality] + '）');
    }
    if (it.unlockHero && HERO_MAP[it.unlockHero]) {
      if (!isUnlocked(it.unlockHero)) {
        save.unlocked.push(it.unlockHero);
        parts.push('解锁英雄「' + HERO_MAP[it.unlockHero].name + '」');
      } else {
        parts.push('英雄「' + HERO_MAP[it.unlockHero].name + '」已解锁');
      }
    }
    if (it.accountExp) {
      if (it.accountExp > 0) {
        var accFrom = save.account.lv;
        if (GD.addExp(save.account, it.accountExp, GD.accountExpNeed, GD.LEVELS.MAX_ACCOUNT_LV) > 0 && !ups.account) {
          ups.account = { from: accFrom, to: save.account.lv };
        }
      } else {
        save.account.exp = Math.max(0, save.account.exp + it.accountExp);
      }
      parts.push('账号经验 ' + (it.accountExp > 0 ? '+' : '') + it.accountExp);
    }
    if (it.heroLv && HERO_MAP[it.heroLv.heroId] && it.heroLv.amount) {
      // GM 英雄等级发放（特权：最高 20 级，不受账号等级上限限制）
      var st = save.heroes[it.heroLv.heroId];
      if (st) {
        var from = st.lv;
        st.lv = Math.min(GD.LEVELS.MAX_HERO_LV, st.lv + it.heroLv.amount);
        parts.push('英雄「' + shortName(HERO_MAP[it.heroLv.heroId].name) + '」等级 Lv.' + from + ' → Lv.' + st.lv);
      }
    }
    if (it.heroExp && HERO_MAP[it.heroExp.heroId] && it.heroExp.amount) {
      // 旧版 GM 英雄经验发放兼容：按 1 经验 = 2 金币折算
      var goldBack = Math.max(0, it.heroExp.amount) * 2;
      save.gold += goldBack;
      parts.push('英雄「' + shortName(HERO_MAP[it.heroExp.heroId].name) + '」经验折算金币 +' + goldBack);
    }
    if (it.soulShards && HERO_MAP[it.soulShards.heroId] && it.soulShards.amount) {
      // 专属魂器碎片（每周 BOSS 里程碑/结算奖励）
      var conv = addSoulShards(it.soulShards.heroId, Math.max(0, it.soulShards.amount));
      if (conv.shards) parts.push('「' + shortName(HERO_MAP[it.soulShards.heroId].name) + '」魂器碎片 +' + conv.shards);
      if (conv.gold) parts.push('「' + shortName(HERO_MAP[it.soulShards.heroId].name) + '」魂器已满级，碎片折金币 +' + conv.gold);
    }
    if (parts.length) lines.push(parts.join(' · ') + (g.note ? '（' + g.note + '）' : ''));
  });
  if (save.appliedGrants.length > 200) save.appliedGrants = save.appliedGrants.slice(-200);
  persist();
  renderTop();
  renderHome();
  refreshDots();
  // 回执服务端删除已应用发放（含去重跳过的，防队列堆积）
  wsSend({ type: 'grants_done', ids: appliedIds });
  if (lines.length) {
    alert('GM 发放已到账：\n' + lines.join('\n'));
    if (ups.account || ups.heroes.length) setTimeout(function () { showLevelUps(ups); }, 350);
  }
}
function applySocialSnapshot(msg) {
  social.ready = true;
  if (Array.isArray(msg.friends)) social.friends = msg.friends;
  if (Array.isArray(msg.requests)) social.requests = msg.requests;
  if (Array.isArray(msg.gifts)) social.gifts = msg.gifts;
  if (Array.isArray(msg.giftSentToday)) social.giftSentToday = msg.giftSentToday;
  refreshDots();
  if (!$('view-friends').classList.contains('hidden')) renderFriends();
}
function setFriendStatus(t) {
  var el = $('friend-status');
  if (el) el.textContent = t;
}
function openFriends() {
  renderFriends();
  showView('friends');
  connectWs();
  if (social.ready) wsSend({ type: 'friend_list' });
}
function friendRowHTML(f) {
  var sent = social.giftSentToday.indexOf(f.code) >= 0;
  return '<div class="friend-row">' +
    '<div class="friend-avatar">' + (f.name || '旅').charAt(0) + (f.avatarHero && HERO_MAP[f.avatarHero] ? headImgHTML(f.avatarHero) : '') + '<span class="online-dot' + (f.online ? ' on' : '') + '"></span></div>' +
    '<div class="friend-meta"><div class="friend-name">' + f.name + '</div>' +
    '<div class="friend-sub">Lv.' + f.accountLv + ' · ' + (f.online ? '<span class="cost-ok">在线</span>' : '离线') + ' · ' + f.code + '</div></div>' +
    '<div class="friend-btns">' +
    '<button class="btn small primary" data-challenge="' + f.code + '"' + (f.online ? '' : ' disabled') + '>挑战</button>' +
    '<button class="btn small" data-gift="' + f.code + '"' + (sent ? ' disabled' : '') + '>' + (sent ? '已赠礼' : '赠礼') + '</button>' +
    '<button class="btn small" data-remove-friend="' + f.code + '">删除</button>' +
    '</div></div>';
}
function renderFriends() {
  renderTop();
  $('friend-my-code').textContent = save.friendCode;
  $('friend-my-info').textContent = save.name + ' · Lv.' + save.account.lv + (social.ready ? '' : ' · 连接中…');

  var reqPanel = $('friend-requests-panel');
  if (social.requests.length) {
    reqPanel.classList.remove('hidden');
    $('friend-requests').innerHTML = social.requests.map(function (r) {
      return '<div class="friend-row">' +
        '<div class="friend-avatar">' + (r.from.name || '旅').charAt(0) + (r.from.avatarHero && HERO_MAP[r.from.avatarHero] ? headImgHTML(r.from.avatarHero) : '') + '</div>' +
        '<div class="friend-meta"><div class="friend-name">' + r.from.name + '</div>' +
        '<div class="friend-sub">Lv.' + r.from.accountLv + ' · ' + r.from.code + ' 想加你为好友</div></div>' +
        '<div class="friend-btns">' +
        '<button class="btn small primary" data-req-accept="' + r.from.code + '">同意</button>' +
        '<button class="btn small" data-req-decline="' + r.from.code + '">拒绝</button>' +
        '</div></div>';
    }).join('');
  } else {
    reqPanel.classList.add('hidden');
    $('friend-requests').innerHTML = '';
  }

  var giftPanel = $('friend-gifts-panel');
  if (social.gifts.length) {
    giftPanel.classList.remove('hidden');
    var total = social.gifts.reduce(function (s, g) { return s + (g.gold || 0); }, 0);
    $('friend-gifts').innerHTML = social.gifts.map(function (g) {
      return '<div class="friend-row"><div class="friend-meta"><div class="friend-name">' + g.from.name + ' 的赠礼</div>' +
        '<div class="friend-sub">金币 +' + g.gold + '</div></div></div>';
    }).join('') + '<p class="hint">共 ' + social.gifts.length + ' 份，合计 ' + total + ' 金币</p>';
  } else {
    giftPanel.classList.add('hidden');
    $('friend-gifts').innerHTML = '';
  }

  var onlineCount = social.friends.filter(function (f) { return f.online; }).length;
  $('friend-count').textContent = social.friends.length + ' 位好友 · ' + onlineCount + ' 人在线';
  $('friend-list').innerHTML = social.friends.length
    ? social.friends.slice().sort(function (a, b) { return (b.online ? 1 : 0) - (a.online ? 1 : 0) || b.accountLv - a.accountLv; }).map(friendRowHTML).join('')
    : '<p class="hint">暂无好友。把你的好友码发给朋友，或输入对方的好友码发送申请。</p>';

  document.querySelectorAll('[data-req-accept]').forEach(function (el) {
    el.addEventListener('click', function () { wsSend({ type: 'respond_friend', from: el.getAttribute('data-req-accept'), accept: true }); });
  });
  document.querySelectorAll('[data-req-decline]').forEach(function (el) {
    el.addEventListener('click', function () { wsSend({ type: 'respond_friend', from: el.getAttribute('data-req-decline'), accept: false }); });
  });
  document.querySelectorAll('[data-challenge]').forEach(function (el) {
    el.addEventListener('click', function () {
      if (!ensureTeamForBattle()) return;
      connectWs();
      wsSend({ type: 'invite_pk', code: el.getAttribute('data-challenge') });
      setFriendStatus('挑战邀请已发送，等待对方接受…');
    });
  });
  document.querySelectorAll('[data-gift]').forEach(function (el) {
    el.addEventListener('click', function () { wsSend({ type: 'send_gift', code: el.getAttribute('data-gift') }); });
  });
  document.querySelectorAll('[data-remove-friend]').forEach(function (el) {
    el.addEventListener('click', function () {
      if (confirm('确定删除这位好友吗？')) wsSend({ type: 'remove_friend', code: el.getAttribute('data-remove-friend') });
    });
  });
}
$('act-friends').addEventListener('click', openFriends);
$('btn-copy-friend-code').addEventListener('click', function () {
  var btn = this;
  function done() { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制好友码'; }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(save.friendCode).then(done, function () { fallbackCopy(); });
  } else fallbackCopy();
  function fallbackCopy() {
    var ta = document.createElement('textarea');
    ta.value = save.friendCode;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }
});
$('btn-add-friend').addEventListener('click', function () {
  var code = $('input-friend-code').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) { setFriendStatus('好友码是 6 位字母数字'); return; }
  connectWs();
  wsSend({ type: 'add_friend', code: code });
  setFriendStatus('申请发送中…');
});
$('btn-claim-gifts').addEventListener('click', function () { wsSend({ type: 'claim_gifts' }); });
$('btn-pk-accept').addEventListener('click', function () {
  $('pk-invite-modal').classList.add('hidden');
  if (!pendingPkInvite) return;
  if (!ensureTeamForBattle()) {
    wsSend({ type: 'decline_pk', room: pendingPkInvite.room });
    pendingPkInvite = null;
    return;
  }
  openLobby();
  wsSend({ type: 'accept_pk', room: pendingPkInvite.room });
  pendingPkInvite = null;
});
$('btn-pk-decline').addEventListener('click', function () {
  $('pk-invite-modal').classList.add('hidden');
  if (pendingPkInvite) wsSend({ type: 'decline_pk', room: pendingPkInvite.room });
  pendingPkInvite = null;
});

// ---------- 召唤 ----------
function ratesText(pool) {
  var r = GD.ECONOMY.SUMMON[pool].rates;
  return '概率：普通 ' + r.common + '% · 稀有 ' + r.rare + '% · 史诗 ' + r.epic + '% · 传说 ' + r.legend + '%';
}
function renderSummon() {
  renderTop();
  $('rates-gold').textContent = ratesText('gold') + '　十连必出稀有以上';
  $('rates-gem').textContent = ratesText('gem') + '　十连必出史诗以上';
  $('pity-text').textContent = '保底进度：钻石史诗 ' + save.gemPity + '/' + GD.ECONOMY.GEM_PITY + ' · 钻石传说 ' + save.gemLegendPity + '/' + (GD.ECONOMY.SUMMON.gem.pityLegend || 80) + ' · 金币史诗 ' + save.goldPity + '/' + (GD.ECONOMY.SUMMON.gold.pityEpic || 50);
  var pityFill = $('pity-fill');
  if (pityFill) pityFill.style.width = Math.min(100, Math.round(save.gemPity / GD.ECONOMY.GEM_PITY * 100)) + '%';
  var g = GD.ECONOMY.SUMMON.gold, m = GD.ECONOMY.SUMMON.gem;
  $('summon-gold-1').textContent = '召唤1次 · ' + g.cost1 + '金币';
  $('summon-gold-10').textContent = '召唤10次 · ' + g.cost10 + '金币' + (save.firstTenDone ? '' : '（首十连必出5名新英雄）');
  $('summon-gem-1').textContent = '召唤1次 · ' + m.cost1 + '钻石';
  $('summon-gem-10').textContent = '召唤10次 · ' + m.cost10 + '钻石' + (save.firstTenDone ? '' : '（首十连必出5名新英雄）');
  $('summon-gold-1').disabled = save.gold < g.cost1;
  $('summon-gold-10').disabled = save.gold < g.cost10;
  $('summon-gem-1').disabled = save.gem < m.cost1;
  $('summon-gem-10').disabled = save.gem < m.cost10;
  $('summon-owned').textContent = '已解锁英雄 ' + save.unlocked.length + ' / ' + HEROES.length + '，累计召唤 ' + save.summonCount + ' 次。重复英雄自动转化为该英雄碎片，可在英雄详情中升星。';
}
function rollQuality(pool, forceMin) {
  var rates = GD.ECONOMY.SUMMON[pool].rates;
  var order = ['common', 'rare', 'epic', 'legend'];
  var roll = Math.random() * 100;
  var q = 'legend';
  var acc = 0;
  for (var i = 0; i < order.length; i++) {
    acc += rates[order[i]];
    if (roll < acc) { q = order[i]; break; }
  }
  if (forceMin && GD.QUALITY_ORDER[q] < GD.QUALITY_ORDER[forceMin]) q = forceMin;
  return q;
}
function pickHeroByQuality(q) {
  var pool = HEROES.filter(function (h) { return h.quality === q; });
  return pool[Math.floor(Math.random() * pool.length)];
}
// ---------- 首十连保底（任一池的第一次十连） ----------
// 保证：至少 5 名不同新英雄（未解锁不足 5 时全给）+ 史诗坦克 + 一名治疗，新手抽完就能组队打前 3 关
function resultHas(results, id) { return results.some(function (h) { return h.id === id; }); }
function distinctNewCount(results) {
  var seen = {}, n = 0;
  results.forEach(function (h) { if (!isUnlocked(h.id) && !seen[h.id]) { seen[h.id] = 1; n++; } });
  return n;
}
function replaceableSlot(results, protectedIds) {
  var i, counts = {};
  results.forEach(function (h) { counts[h.id] = (counts[h.id] || 0) + 1; });
  for (i = 0; i < results.length; i++) {
    if (counts[results[i].id] >= 2 && protectedIds.indexOf(results[i].id) < 0) return i;
  }
  for (i = 0; i < results.length; i++) {
    if (isUnlocked(results[i].id) && protectedIds.indexOf(results[i].id) < 0) return i;
  }
  for (i = results.length - 1; i >= 0; i--) {
    if (protectedIds.indexOf(results[i].id) < 0) return i;
  }
  return results.length - 1;
}
function forceHeroInto(results, hero, protectedIds) {
  if (resultHas(results, hero.id)) return;
  results[replaceableSlot(results, protectedIds)] = hero;
}
function applyFirstTenGuarantee(results) {
  var locked = HEROES.filter(function (h) { return !isUnlocked(h.id); });
  if (!locked.length) return;
  var protectedIds = [];
  // 1) 史诗坦克，保证前排站得住
  var epicTank = locked.filter(function (h) {
    return h.cls === 'tank' && GD.QUALITY_ORDER[h.quality] >= GD.QUALITY_ORDER.epic;
  })[0];
  if (epicTank) { forceHeroInto(results, epicTank, protectedIds); protectedIds.push(epicTank.id); }
  // 2) 一名新治疗
  var hasNewPriest = results.some(function (h) { return h.cls === 'priest' && !isUnlocked(h.id); });
  if (!hasNewPriest) {
    var priest = locked.filter(function (h) { return h.cls === 'priest' && !resultHas(results, h.id); })
      .sort(function (a, b) { return GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality]; })[0];
    if (priest) { forceHeroInto(results, priest, protectedIds); protectedIds.push(priest.id); }
  }
  // 3) 不同新英雄至少 5 名
  var target = Math.min(5, locked.length);
  var guard = 0;
  while (distinctNewCount(results) < target && guard++ < 12) {
    var cand = locked.filter(function (h) { return !resultHas(results, h.id); })
      .sort(function (a, b) { return GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality]; })[0];
    if (!cand) break;
    forceHeroInto(results, cand, protectedIds);
    protectedIds.push(cand.id);
  }
}
function doSummon(pool, count) {
  lastSummon = { pool: pool, count: count };
  var cfg = GD.ECONOMY.SUMMON[pool];
  var cost = count === 10 ? cfg.cost10 : cfg.cost1;
  if (pool === 'gold') {
    if (save.gold < cost) { alert('金币不足，去推图、挂机宝箱或每日任务获取'); return; }
    save.gold -= cost;
  } else {
    if (save.gem < cost) { alert('钻石不足，去推图首通、签到或每日任务获取'); return; }
    save.gem -= cost;
  }
  var results = [];
  for (var i = 0; i < count; i++) {
    var forceMin = null;
    if (pool === 'gem' && save.gemPity >= GD.ECONOMY.GEM_PITY) forceMin = 'epic';
    if (pool === 'gem' && cfg.pityLegend && save.gemLegendPity >= cfg.pityLegend) forceMin = 'legend';
    if (pool === 'gold' && cfg.pityEpic && save.goldPity >= cfg.pityEpic) forceMin = 'epic';
    var q = rollQuality(pool, forceMin);
    if (pool === 'gem') {
      if (GD.QUALITY_ORDER[q] >= GD.QUALITY_ORDER.epic) save.gemPity = 0;
      else save.gemPity++;
      if (q === 'legend') save.gemLegendPity = 0;
      else save.gemLegendPity++;
    } else {
      if (GD.QUALITY_ORDER[q] >= GD.QUALITY_ORDER.epic) save.goldPity = 0;
      else save.goldPity++;
    }
    results.push(pickHeroByQuality(q));
  }
  // 十连保底
  if (count === 10) {
    var need = cfg.tenGuarantee;
    var has = results.some(function (h) { return GD.QUALITY_ORDER[h.quality] >= GD.QUALITY_ORDER[need]; });
    if (!has) results[9] = pickHeroByQuality(need);
    // 首个十连（任一池）强化保底：≥5 名不同新英雄 + 史诗坦克 + 治疗
    if (!save.firstTenDone) {
      applyFirstTenGuarantee(results);
      save.firstTenDone = true;
    }
  }
  // 结算：新英雄解锁，重复转该英雄碎片（升星材料）+ 该英雄魂器碎片
  var settled = results.map(function (h) {
    if (!isUnlocked(h.id)) {
      save.unlocked.push(h.id);
      return { hero: h, isNew: true, shards: 0, soulShards: 0 };
    }
    var shards = GD.GROWTH.DUP_SHARDS[h.quality];
    save.heroes[h.id].shards += shards;
    var soulShards = GD.SOUL.DUP_SHARDS[h.quality] || 0;
    var soulGold = 0;
    if (soulShards) { var conv = addSoulShards(h.id, soulShards); soulShards = conv.shards; soulGold = conv.gold; }
    return { hero: h, isNew: false, shards: shards, soulShards: soulShards, soulGold: soulGold };
  });
  save.summonCount += count;
  bumpDaily('summon');
  persist();
  renderTop();
  renderSummon();
  showSummonResult(settled);
}
function showSummonResult(settled) {
  var html = settled.map(function (r, i) {
    var h = r.hero;
    var tag = r.isNew ? '<span class="summon-tag new">NEW</span>'
      : '<span class="summon-tag dup">碎片 +' + r.shards + (r.soulShards ? ' · 魂器碎片 +' + r.soulShards : '') + '</span>';
    return '<div class="summon-cell q-' + h.quality + '" style="animation-delay:' + (i * 0.12) + 's">' +
      spriteImg(h) + '<div class="sc-name">' + shortName(h.name) + '</div>' +
      '<div class="sc-q qtext-' + h.quality + '">' + QUALITY_NAME[h.quality] + '</div>' + tag + '</div>';
  }).join('');
  var grid = $('summon-result-grid');
  grid.innerHTML = html;
  grid.className = settled.length > 1 ? 'grid-10' : 'grid-1';
  var again = $('btn-summon-again');
  again.textContent = settled.length > 1 ? '再来十连' : '再来一抽';
  again.classList.remove('hidden');
  $('summon-result').classList.remove('hidden');
}
/* 召唤卡池分段切换（UI v2） */
document.querySelectorAll('#summon-seg .seg-btn').forEach(function (btn) {
  btn.addEventListener('click', function () {
    document.querySelectorAll('#summon-seg .seg-btn').forEach(function (b) { b.classList.toggle('on', b === btn); });
    var pool = btn.getAttribute('data-pool');
    $('banner-gold').classList.toggle('hidden', pool !== 'gold');
    $('banner-gem').classList.toggle('hidden', pool !== 'gem');
  });
});
$('summon-gold-1').addEventListener('click', function () { doSummon('gold', 1); });
$('summon-gold-10').addEventListener('click', function () { doSummon('gold', 10); });
$('summon-gem-1').addEventListener('click', function () { doSummon('gem', 1); });
$('summon-gem-10').addEventListener('click', function () { doSummon('gem', 10); });
$('btn-summon-close').addEventListener('click', function () {
  $('summon-result').classList.add('hidden');
  renderSummon();
});
var lastSummon = null;
$('btn-summon-again').addEventListener('click', function () {
  if (!lastSummon) return;
  $('summon-result').classList.add('hidden');
  doSummon(lastSummon.pool, lastSummon.count);
});

// ---------- 每日任务 ----------
function renderTasks() {
  refreshDaily();
  renderTop();
  $('task-list').innerHTML = GD.ECONOMY.DAILY_TASKS.map(function (t) {
    var cur = Math.min(save.daily[t.key] || 0, t.target);
    var done = cur >= t.target;
    var claimed = !!save.daily.claimed[t.key];
    var btn = claimed ? '<span class="stag claimed">已领取</span>'
      : (done ? '<button class="btn small primary" data-claim="' + t.key + '">领取</button>'
        : '<span class="stag todo">' + cur + '/' + t.target + '</span>');
    return '<div class="task-item"><div><div class="tname">' + t.name + '</div>' +
      '<div class="treward">奖励：' + rewardText(t.reward) + '</div></div>' + btn + '</div>';
  }).join('');
  document.querySelectorAll('[data-claim]').forEach(function (el) {
    el.addEventListener('click', function () {
      var key = el.getAttribute('data-claim');
      var t = GD.ECONOMY.DAILY_TASKS.filter(function (x) { return x.key === key; })[0];
      if (!t || save.daily.claimed[key]) return;
      save.daily.claimed[key] = true;
      grantReward(t.reward);
      // 全部任务完成额外奖励：星辉尘 +30（每日一次，Opus 定稿）
      var allClaimed = GD.ECONOMY.DAILY_TASKS.every(function (x) { return save.daily.claimed[x.key]; });
      if (allClaimed && !save.daily.allBonus) {
        save.daily.allBonus = true;
        save.uniShards = (save.uniShards || 0) + GD.SHOP.UNI_ALL_BONUS;
        persist();
        setTimeout(function () { alert('每日任务全部完成！额外奖励：星辉尘 +' + GD.SHOP.UNI_ALL_BONUS); }, 50);
      }
      renderTasks();
      refreshDots();
    });
  });
}

// ---------- 碎片商店（反馈10条第 9 项，Opus 定稿：碎片包 + 按品质共享限购 + 只上架已拥有英雄） ----------
function refreshShopDay() {
  if (!save.shop.buys || typeof save.shop.buys !== 'object') save.shop.buys = {};
  if (!save.shop.buys.gold) save.shop.buys.gold = {};
  if (!save.shop.buys.gem) save.shop.buys.gem = {};
  if (save.shop.date !== todayStr()) { save.shop.date = todayStr(); save.shop.buys = { gold: {}, gem: {} }; }
}
function shopPacksLeft(quality, zone) {
  refreshShopDay();
  var pack = GD.SHOP.PACKS[quality];
  var limit = zone === 'gold' ? pack.goldLimit : pack.gemLimit;
  return Math.max(0, limit - (save.shop.buys[zone][quality] || 0));
}
function renderShop() {
  renderTop();
  refreshShopDay();
  var S = GD.SHOP;
  var html = '<div class="uni-shard-bar"><span>星辉尘 <b>' + (save.uniShards || 0) + '</b></span>' +
    '<span class="hint" style="flex:1">每日任务获得（每项 15，全部完成额外 30），可兑换任意已拥有英雄碎片（普通 1 尘=2 片 / 稀有 1:1 / 史诗 2:1 / 传说 5:1）</span></div>';
  var list = HEROES.filter(function (h) { return isUnlocked(h.id); }).sort(function (a, b) {
    var q = GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality];
    return q !== 0 ? q : heroPower(b) - heroPower(a);
  });
  if (!list.length) {
    html += '<p class="hint">还没有已拥有的英雄。先去召唤神殿召唤，碎片商店只出售已拥有英雄的碎片。</p>';
    $('shop-body').innerHTML = html;
    return;
  }
  html += list.map(function (h) {
    var st = heroState(h.id);
    var pack = S.PACKS[h.quality];
    var goldLeft = shopPacksLeft(h.quality, 'gold');
    var gemLeft = shopPacksLeft(h.quality, 'gem');
    var nextCost = st.star < GD.GROWTH.MAX_STAR ? GD.GROWTH.STAR_COST[st.star - 1].shards : 0;
    var uniPer = S.UNI_PER_SHARD[h.quality];
    var uniGain = uniPer < 1 ? Math.round(1 / uniPer) : 1;
    var uniCost = uniPer < 1 ? 1 : uniPer;
    var canUni = (save.uniShards || 0) >= uniCost;
    return '<div class="shop-hero-row q-' + h.quality + '">' +
      '<span class="sh-art">' + spriteImg(h) + '</span>' +
      '<span class="sh-meta"><span class="sh-name">' + h.name + '</span>' +
      '<span class="sh-sub">' + QUALITY_NAME[h.quality] + ' · ' + CLS_NAME[h.cls] + ' · 碎片 ' + st.shards + (nextCost ? ' / ' + nextCost : '（已满星）') +
      ' · ' + QUALITY_NAME[h.quality] + '包今日剩 金币区 ' + goldLeft + ' / 钻石区 ' + gemLeft + '</span></span>' +
      '<span class="sh-btns">' +
      '<button class="btn small" data-buy-gold="' + h.id + '"' + (goldLeft > 0 && save.gold >= pack.gold ? '' : ' disabled') + '>金币 ' + pack.gold + '（×' + pack.size + '片）</button>' +
      (pack.gemLimit > 0 ? '<button class="btn small" data-buy-gem="' + h.id + '"' + (gemLeft > 0 && save.gem >= pack.gem ? '' : ' disabled') + '>钻石 ' + pack.gem + '（×' + pack.size + '片）</button>' : '') +
      '<button class="btn small" data-buy-uni="' + h.id + '"' + (canUni ? '' : ' disabled') + '>星辉尘 ' + uniCost + '（×' + uniGain + '片）</button>' +
      '</span></div>';
  }).join('');
  $('shop-body').innerHTML = html;
  function buy(id, kind) {
    var h = HERO_MAP[id];
    var pack = S.PACKS[h.quality];
    if (kind === 'uni') {
      var uniPer = S.UNI_PER_SHARD[h.quality];
      var gain = uniPer < 1 ? Math.round(1 / uniPer) : 1;
      var cost = uniPer < 1 ? 1 : uniPer;
      if ((save.uniShards || 0) < cost) { alert('星辉尘不足'); return; }
      save.uniShards -= cost;
      save.heroes[id].shards += gain;
    } else {
      if (shopPacksLeft(h.quality, kind) <= 0) { alert('今日该品质碎片包已达限购'); return; }
      if (kind === 'gold') { if (save.gold < pack.gold) { alert('金币不足'); return; } save.gold -= pack.gold; }
      else { if (save.gem < pack.gem) { alert('钻石不足'); return; } save.gem -= pack.gem; }
      save.shop.buys[kind][h.quality] = (save.shop.buys[kind][h.quality] || 0) + 1;
      save.heroes[id].shards += pack.size;
    }
    persist();
    renderShop();
  }
  document.querySelectorAll('[data-buy-gold]').forEach(function (el) { el.addEventListener('click', function () { buy(el.getAttribute('data-buy-gold'), 'gold'); }); });
  document.querySelectorAll('[data-buy-gem]').forEach(function (el) { el.addEventListener('click', function () { buy(el.getAttribute('data-buy-gem'), 'gem'); }); });
  document.querySelectorAll('[data-buy-uni]').forEach(function (el) { el.addEventListener('click', function () { buy(el.getAttribute('data-buy-uni'), 'uni'); }); });
}

// ---------- 签到 ----------
function renderSignin() {
  renderTop();
  var canSign = save.signin.lastDate !== todayStr();
  $('signin-grid').innerHTML = GD.ECONOMY.SIGNIN.map(function (r, i) {
    var cls = 'signin-cell';
    if (i < save.signin.day % 7 || (save.signin.day > 0 && save.signin.day % 7 === 0 && i < 7 && !canSign && save.signin.day >= 7)) cls += ' done';
    var isNext = (i === save.signin.day % 7) && canSign;
    if (isNext) cls += ' next';
    var reward = rewardText(r).replace(/ \+/g, ' ');
    return '<div class="' + cls + '"><div class="sd-day">第' + (i + 1) + '天</div><div class="sd-reward">' + reward + '</div></div>';
  }).join('');
  var btn = $('btn-signin');
  btn.disabled = !canSign;
  btn.textContent = canSign ? '今日签到（第 ' + (save.signin.day % 7 + 1) + ' 天）' : '今日已签到';
}
$('btn-signin').addEventListener('click', function () {
  if (save.signin.lastDate === todayStr()) return;
  var idx = save.signin.day % 7;
  var r = GD.ECONOMY.SIGNIN[idx];
  save.signin.lastDate = todayStr();
  save.signin.day++;
  grantReward(r);
  renderSignin();
  refreshDots();
  alert('签到成功！获得 ' + rewardText(r));
});

// ---------- 挂机宝箱 ----------
var idleTimer = null;
function idleFullText(p, cap) {
  if (p.hours >= cap) return '（已存满！领取后继续累积）';
  var remain = cap - p.hours;
  if (remain >= 1) return '（已累积 ' + p.hours.toFixed(1) + ' 小时，预计约 ' + remain.toFixed(1) + ' 小时后存满）';
  return '（已累积 ' + p.hours.toFixed(1) + ' 小时，预计约 ' + Math.max(1, Math.round(remain * 60)) + ' 分钟后存满）';
}
function renderIdle() {
  renderTop();
  var p = idlePending();
  var cap = GD.ECONOMY.IDLE.capHours;
  $('idle-amount').innerHTML = '可领取：<b>金币 ' + p.gold + '</b> · <b>账号经验 ' + p.exp + '</b>' + idleFullText(p, cap);
  $('idle-bar-fill').style.width = Math.round(p.hours / cap * 100) + '%';
  var nextHint = '通关第 ' + (save.stageCleared + 1) + ' 关后提升至金币 ' + GD.idleRates(save.stageCleared + 1, save.account.lv).goldPerHour + '/时。';
  $('idle-rate').textContent = '当前速率（已通关 ' + save.stageCleared + ' 关）：每小时金币 +' + p.rates.goldPerHour + '、账号经验 +' + p.rates.expPerHour + '，最多储存 ' + cap + ' 小时。' + nextHint;
  $('idle-chest').classList.toggle('full', p.hours >= cap);
  $('btn-idle-claim').disabled = p.gold <= 0 && p.exp <= 0;
  if (!idleTimer) {
    idleTimer = setInterval(function () {
      if (!$('view-idle').classList.contains('hidden')) renderIdle();
      if (!$('view-home').classList.contains('hidden')) refreshDots();
    }, 30000);
  }
}
function claimIdleNow() {
  var p = idlePending();
  if (p.gold <= 0 && p.exp <= 0) return null;
  save.idle.lastClaim = Date.now();
  var accFrom = save.account.lv;
  var ups = { account: null, heroes: [] };
  if (GD.addExp(save.account, p.exp, GD.accountExpNeed, GD.LEVELS.MAX_ACCOUNT_LV) > 0) {
    ups.account = { from: accFrom, to: save.account.lv };
  }
  addCurrency(p.gold, 0);
  // 挂机魂器碎片（Opus 定稿）：每小时 1 片，按结算时上阵阵容分配给未满级者，每日上限 12 片
  refreshDaily();
  var soulN = Math.min(Math.floor(p.hours) * (GD.SOUL.DROP.idlePerHour || 1), Math.max(0, (GD.SOUL.DROP.idleCap || 12) - (save.daily.soulIdle || 0)));
  var soulGot = 0;
  if (soulN > 0) {
    var pool = save.team.filter(function (id) { return id && HERO_MAP[id] && soulState(id).lv < GD.SOUL.MAX_LV; });
    if (!pool.length) pool = save.team.filter(function (id) { return id && HERO_MAP[id]; });
    if (pool.length) {
      for (var i = 0; i < soulN; i++) addSoulShards(pool[Math.floor(Math.random() * pool.length)], 1);
      save.daily.soulIdle = (save.daily.soulIdle || 0) + soulN;
      soulGot = soulN;
    }
  }
  persist();
  return { gold: p.gold, exp: p.exp, ups: ups, soulShards: soulGot };
}
$('btn-idle-claim').addEventListener('click', function () {
  var r = claimIdleNow();
  if (!r) return;
  renderIdle();
  refreshDots();
  alert('领取成功！金币 +' + r.gold + '，账号经验 +' + r.exp + (r.soulShards ? '，魂器碎片 +' + r.soulShards + '（随机上阵英雄）' : ''));
  if (r.ups.account) setTimeout(function () { showLevelUps(r.ups); }, 300);
});

// ---------- 快速战斗（闪烁之光模式：立即获得 120 分钟挂机收益，每日 3 次：免费/20钻/40钻）----------
function refreshQuickBattle() {
  if (save.quickBattle.date !== todayStr()) { save.quickBattle.date = todayStr(); save.quickBattle.used = 0; }
}
function quickBattleRewards() {
  var rates = GD.idleRates(save.stageCleared, save.account.lv);
  var hours = GD.QUICK_BATTLE.minutes / 60;
  var agg = { breakStone: 0, enhanceStone: 0, skillBook: 0, refineStone: 0, equip: null };
  for (var t = 0; t < 2; t++) {
    var d = GD.rollDrops('stage', Math.max(0, save.stageCleared - 1), false);
    agg.breakStone += d.breakStone; agg.enhanceStone += d.enhanceStone; agg.skillBook += d.skillBook; agg.refineStone += d.refineStone || 0;
    if (!agg.equip && d.equip) agg.equip = d.equip;
  }
  return { gold: Math.floor(rates.goldPerHour * hours), exp: Math.floor(rates.expPerHour * hours), drops: agg, rates: rates };
}
var qbPending = null;
function openQuickBattle() {
  refreshQuickBattle();
  qbPending = quickBattleRewards();
  $('qb-result').classList.add('hidden');
  renderQuickBattle();
  $('quickbattle-modal').classList.remove('hidden');
}
function renderQuickBattle() {
  refreshQuickBattle();
  var qb = GD.QUICK_BATTLE;
  var used = save.quickBattle.used;
  var left = qb.dailyMax - used;
  var cost = used < qb.dailyMax ? qb.costs[used] : 0;
  var r = qbPending || quickBattleRewards();
  $('qb-desc').innerHTML = '立即获得 <b>' + qb.minutes + ' 分钟</b>挂机收益（按当前已通关 ' + save.stageCleared + ' 关速率：金币 ' + r.rates.goldPerHour + '/时）';
  var lines = ['金币 +' + r.gold, '账号经验 +' + r.exp];
  var mt = materialsText(r.drops); if (mt) lines.push(mt);
  if (r.drops.equip) lines.push('装备「' + equipName(r.drops.equip) + '」（' + QUALITY_NAME[r.drops.equip.quality] + '）');
  $('qb-rewards').innerHTML = lines.map(function (l) { return '<div>' + l + '</div>'; }).join('');
  $('qb-left').textContent = '今日剩余 ' + left + ' / ' + qb.dailyMax + ' 次';
  var btn = $('btn-qb-confirm');
  if (left <= 0) { btn.disabled = true; btn.textContent = '今日次数已用完'; }
  else if (cost > 0 && save.gem < cost) { btn.disabled = true; btn.textContent = '钻石不足（需 ' + cost + '）'; }
  else { btn.disabled = false; btn.textContent = cost > 0 ? '快速战斗（' + cost + ' 钻石）' : '快速战斗（免费）'; }
}
$('btn-qb-confirm').addEventListener('click', function () {
  refreshQuickBattle();
  var qb = GD.QUICK_BATTLE;
  if (save.quickBattle.used >= qb.dailyMax) return;
  var cost = qb.costs[save.quickBattle.used] || 0;
  if (save.gem < cost) { alert('钻石不足'); return; }
  var r = qbPending || quickBattleRewards();
  save.gem -= cost;
  save.quickBattle.used++;
  var ups = grantExp(save.team, { hero: 0, account: r.exp });
  save.gold += r.gold;
  applyDrops(r.drops);
  persist(); renderTop();
  var res = '快速战斗完成！金币 +' + r.gold + ' · 账号经验 +' + r.exp;
  var mt2 = materialsText(r.drops); if (mt2) res += ' · ' + mt2;
  if (r.drops.equip) res += ' · 装备「' + equipName(r.drops.equip) + '」（' + QUALITY_NAME[r.drops.equip.quality] + '）';
  $('qb-result').textContent = res;
  $('qb-result').classList.remove('hidden');
  qbPending = quickBattleRewards();
  renderQuickBattle();
  if (ups.account) setTimeout(function () { showLevelUps(ups); }, 350);
});
$('btn-qb-close').addEventListener('click', function () { $('quickbattle-modal').classList.add('hidden'); });
$('act-quick').addEventListener('click', openQuickBattle);
$('btn-quick-stages').addEventListener('click', openQuickBattle);

// ---------- 排行榜 / 战绩 ----------
function heroPower(h) {
  var ls = leveledStats(h);
  return Math.round(ls.hp / 10 + ls.atk * 2 + ls.def + ls.spd / 2 + (ls.soulPower || 0));
}
function renderRecord() {
  renderTop();
  var totalPower = 0;
  save.team.forEach(function (id) { if (id && HERO_MAP[id]) totalPower += heroPower(HERO_MAP[id]); });
  var rows = [
    ['玩家', save.name],
    ['账号等级', 'Lv.' + save.account.lv],
    ['阵容总战力', totalPower],
    ['推图进度', '第 ' + save.stageCleared + ' 关'],
    ['联机 PK', save.pkWin + ' 胜 / ' + save.pkLose + ' 负'],
    ['试炼场', save.aiWin + ' 胜 / ' + save.aiLose + ' 负'],
    ['已解锁英雄', save.unlocked.length + ' / ' + HEROES.length],
    ['累计召唤', save.summonCount + ' 次']
  ];
  $('record-stats').innerHTML = rows.map(function (r) {
    return '<div class="record-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
  }).join('');
  var unlocked = HEROES.filter(function (h) { return isUnlocked(h.id); })
    .sort(function (a, b) { return heroPower(b) - heroPower(a); });
  $('record-power').innerHTML = unlocked.map(function (h, i) {
    return '<div class="record-row"><span>' + (i + 1) + '. ' + h.name + ' Lv.' + heroLv(h.id) + '</span><b>' + heroPower(h) + '</b></div>';
  }).join('');
}

// ---------- 存档导出 / 导入 / 重置（借鉴 bartimaeus 的存档管理思路） ----------
function exportSaveText() {
  return 'XH1:' + btoa(unescape(encodeURIComponent(JSON.stringify(save))));
}
function importSaveText(text) {
  text = (text || '').trim();
  if (text.indexOf('XH1:') === 0) text = text.slice(4);
  var obj = JSON.parse(decodeURIComponent(escape(atob(text))));
  if (!obj || !Array.isArray(obj.team)) throw new Error('存档格式不正确');
  migrateSave(obj);
  return obj;
}
$('btn-export-save').addEventListener('click', function () {
  var text = exportSaveText();
  function done() { alert('存档已复制到剪贴板，请妥善保存（换设备/清缓存时可导入恢复）'); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { prompt('复制下面的存档文本保存：', text); });
  } else {
    prompt('复制下面的存档文本保存：', text);
  }
});
$('btn-import-save').addEventListener('click', function () {
  var text = prompt('粘贴存档文本（导入将覆盖当前进度）：');
  if (!text) return;
  try {
    var obj = importSaveText(text);
    if (!confirm('确定导入存档「' + (obj.name || '旅者') + '」并覆盖当前进度吗？')) return;
    save = obj;
    persist();
    alert('导入成功！');
    renderRecord();
    renderHome();
  } catch (e) {
    alert('导入失败：存档文本不正确');
  }
});
$('btn-reset-save').addEventListener('click', function () {
  if (!confirm('确定要重置存档吗？所有进度（英雄、等级、装备）将清空，且无法恢复！')) return;
  if (!confirm('再次确认：真的要清空存档重新开始吗？')) return;
  localStorage.removeItem(SAVE_KEY);
  location.reload();
});

// ---------- 排行榜（服务器真榜：战力/等级/推图/竞技） ----------
var rankState = { board: 'power', data: null };
var RANK_BOARDS = [
  { key: 'power', name: '战力榜' },
  { key: 'level', name: '等级榜' },
  { key: 'stage', name: '推图榜' },
  { key: 'pk', name: '竞技榜' },
  { key: 'boss', name: '周BOSS榜' }
];
function escHTML(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtNum(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function rankValueText(board, e) {
  if (board === 'power') return '战力 ' + fmtNum(e.teamPower);
  if (board === 'level') return 'Lv.' + e.accountLv;
  if (board === 'stage') return '通关 ' + e.stageCleared + '/10 · ★' + e.totalStars;
  if (board === 'boss') return '伤害 ' + fmtNum(e.bossDamage || 0);
  return e.pkWin + ' 胜 · 胜率 ' + (e.pkTotal ? Math.round(e.pkWin / e.pkTotal * 100) : 0) + '%';
}
function rankAvatarHTML(e) {
  var letter = escHTML((e.name || '?').charAt(0));
  var img = '';
  if (e.avatarHero && HERO_MAP[e.avatarHero]) {
    img = headImgHTML(e.avatarHero);
  }
  return '<span class="rank-av"><span class="rank-av-letter">' + letter + '</span>' + img +
    '<span class="online-dot' + (e.online ? ' on' : '') + '"></span></span>';
}
function openRank() {
  showView('rank');
  renderRankTabs();
  $('rank-body').innerHTML = '<p class="hint">加载中…</p>';
  $('rank-me').innerHTML = '';
  connectWs();
  if (ws && ws.readyState === 1) { reportRank(); requestRank(rankState.board); }
}
function renderRankTabs() {
  $('rank-tabs').innerHTML = RANK_BOARDS.map(function (b) {
    return '<button class="rank-tab' + (rankState.board === b.key ? ' active' : '') + '" data-board="' + b.key + '">' + b.name + '</button>';
  }).join('');
  $('rank-tabs').querySelectorAll('.rank-tab').forEach(function (el) {
    el.addEventListener('click', function () {
      $('rank-body').innerHTML = '<p class="hint">加载中…</p>';
      requestRank(el.getAttribute('data-board'));
    });
  });
}
function requestRank(board) {
  rankState.board = board;
  renderRankTabs();
  wsSend({ type: 'get_rank', board: board });
  wsSend({ type: 'rank_subscribe', board: board }); // 切榜同步更新订阅
}
var rankSubscribed = false;
var rankToastTimer = null;
function showRankToast(board, newRank, oldRank) {
  var el = $('rank-toast');
  if (!el) return;
  var bname = (RANK_BOARDS.filter(function (b) { return b.key === board; })[0] || {}).name || '排行榜';
  el.textContent = bname + (newRank < oldRank ? '升至第 ' : '降至第 ') + newRank + ' 名';
  el.classList.remove('hidden');
  if (rankToastTimer) clearTimeout(rankToastTimer);
  rankToastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
}
function rankArrowHTML(e, moved) {
  if (!moved || moved[e.code] === undefined || moved[e.code] === e.rank) return '';
  var up = e.rank < moved[e.code];
  return '<span class="rank-arrow ' + (up ? 'up' : 'down') + '">' + (up ? '▲' : '▼') + '</span>';
}
function podiumHTML(entries, board, moved) {
  // 领奖台视觉顺序：亚军 / 冠军 / 季军
  var order = [entries[1], entries[0], entries[2]];
  var medals = ['silver', 'gold', 'bronze'];
  var nums = ['2', '1', '3'];
  return '<div class="rank-podium">' + order.map(function (e, i) {
    if (!e) return '<div class="rank-podium-item empty"></div>';
    var movedCls = (moved && moved[e.code] !== undefined && moved[e.code] !== e.rank) ? ' rank-moved' : '';
    return '<div class="rank-podium-item ' + medals[i] + movedCls + '" data-rank-code="' + escHTML(e.code) + '">' +
      '<div class="rank-crown">' + (medals[i] === 'gold' ? '♛' : '') + '</div>' +
      rankAvatarHTML(e) +
      '<div class="rank-podium-name">' + escHTML(e.name) + rankArrowHTML(e, moved) + (e.isFriend ? '<span class="rank-friend-tag">好友</span>' : '') + '</div>' +
      '<div class="rank-podium-val">' + rankValueText(board, e) + '</div>' +
      '<div class="rank-podium-base"><span>' + nums[i] + '</span></div>' +
      '</div>';
  }).join('') + '</div>';
}
function rankRowHTML(e, board, isMe, moved) {
  var movedCls = (moved && moved[e.code] !== undefined && moved[e.code] !== e.rank) ? ' rank-moved' : '';
  return '<div class="rank-row' + (isMe ? ' me' : '') + movedCls + '" data-rank-code="' + escHTML(e.code) + '">' +
    '<span class="rank-no">' + e.rank + '</span>' +
    rankAvatarHTML(e) +
    '<span class="rank-meta"><span class="rank-name">' + escHTML(e.name) + rankArrowHTML(e, moved) +
    (e.isFriend ? '<span class="rank-friend-tag">好友</span>' : '') + (isMe ? '<span class="rank-me-tag">我</span>' : '') + '</span>' +
    '<span class="rank-sub">Lv.' + e.accountLv + ' · 英雄 ' + e.heroCount + '/12 · 好友码 ' + escHTML(e.code) + '</span></span>' +
    '<span class="rank-val">' + rankValueText(board, e) + '</span>' +
    '</div>';
}
function renderRank() {
  var data = rankState.data;
  if (!data || data.board !== rankState.board) return;
  var board = data.board;
  var moved = rankState.moved || null;
  var entries = data.top || data.entries || [];
  if (!entries.length) {
    $('rank-body').innerHTML = '<p class="hint">暂无上榜玩家，成为第一个吧！</p>';
  } else {
    var html = podiumHTML(entries.slice(0, 3), board, moved);
    var rest = entries.slice(3);
    if (rest.length) {
      html += '<div class="panel rank-list">' + rest.map(function (e) {
        return rankRowHTML(e, board, e.code === save.friendCode, moved);
      }).join('') + '</div>';
    }
    $('rank-body').innerHTML = html;
  }
  // 自己的一行固定底部（不在前 50 也显示名次）
  if (data.me) {
    $('rank-me').innerHTML = '<div class="rank-me-bar">' + rankRowHTML(data.me, board, true) +
      '<span class="rank-me-note">共 ' + data.total + ' 人上榜</span></div>';
  } else {
    $('rank-me').innerHTML = '';
  }
  document.querySelectorAll('[data-rank-code]').forEach(function (el) {
    el.addEventListener('click', function () {
      var code = el.getAttribute('data-rank-code');
      var entry = entries.filter(function (e) { return e.code === code; })[0] ||
        (data.me && data.me.code === code ? data.me : null);
      if (entry) openRankPlayer(entry);
    });
  });
}
function openRankPlayer(e) {
  var isSelf = e.code === save.friendCode;
  var rowNames = ['前排', '中排', '后排'];
  var teamHTML = '';
  for (var r = 0; r < 3; r++) {
    var cells = '';
    for (var c = 0; c < 3; c++) {
      var idx = r * 3 + c;
      var id = e.team && e.team[idx];
      if (id && HERO_MAP[id]) {
        var lv = (e.teamLevels && e.teamLevels[id]) || 1;
        cells += '<div class="rank-team-cell q-' + HERO_MAP[id].quality + '">' +
          '<span class="rank-av"><span class="rank-av-letter">' + escHTML(HERO_MAP[id].name.charAt(0)) + '</span>' +
          headImgHTML(id) + '</span>' +
          '<span class="rank-team-name">' + escHTML(shortName(HERO_MAP[id].name)) + '</span>' +
          '<span class="rank-team-lv">Lv.' + lv + '</span></div>';
      } else {
        cells += '<div class="rank-team-cell empty"><span class="rank-team-empty">空</span></div>';
      }
    }
    teamHTML += '<div class="rank-team-row"><span class="rank-team-label">' + rowNames[r] + '</span>' + cells + '</div>';
  }
  var btns = '';
  if (isSelf) {
    btns = '<button class="btn" id="rp-close">关闭</button>';
  } else if (e.isFriend) {
    btns = '<button class="btn primary" id="rp-challenge"' + (e.online ? '' : ' disabled') + '>挑战' + (e.online ? '' : '（离线）') + '</button>' +
      '<button class="btn" id="rp-close">关闭</button>';
  } else {
    btns = '<button class="btn primary" id="rp-add">加好友</button>' +
      '<button class="btn" id="rp-close">关闭</button>';
  }
  $('rank-player-body').innerHTML =
    '<div class="rank-player-head">' + rankAvatarHTML(e) +
    '<div class="rank-player-meta"><div class="rank-player-name">' + escHTML(e.name) +
    (e.isFriend ? '<span class="rank-friend-tag">好友</span>' : '') + '</div>' +
    '<div class="rank-sub">Lv.' + e.accountLv + ' · 战力 ' + fmtNum(e.teamPower) + ' · 推图 ' + e.stageCleared + '/10 · 竞技 ' + e.pkWin + ' 胜</div>' +
    '<div class="rank-sub">好友码 ' + escHTML(e.code) + ' · ' + (e.online ? '在线' : '离线') + '</div></div></div>' +
    '<div class="rank-team">' + teamHTML + '</div>' +
    '<div class="result-btns">' + btns + '</div>';
  $('rank-player-modal').classList.remove('hidden');
  var bClose = $('rp-close');
  if (bClose) bClose.addEventListener('click', function () { $('rank-player-modal').classList.add('hidden'); });
  var bAdd = $('rp-add');
  if (bAdd) bAdd.addEventListener('click', function () {
    wsSend({ type: 'add_friend', code: e.code });
    bAdd.disabled = true;
    bAdd.textContent = '已发送申请';
  });
  var bCh = $('rp-challenge');
  if (bCh) bCh.addEventListener('click', function () {
    if (!ensureTeamForBattle()) return;
    $('rank-player-modal').classList.add('hidden');
    wsSend({ type: 'invite_pk', code: e.code });
  });
}
$('rank-player-modal').addEventListener('click', function (ev) {
  if (ev.target === $('rank-player-modal')) $('rank-player-modal').classList.add('hidden');
});

// ---------- 顶栏 "+" 获取途径 ----------
$('add-gold').addEventListener('click', function () {
  alert('金币获取途径：\n· 推图通关（首通奖励最高）\n· 挂机宝箱（离线累积）\n· 每日任务、签到\n· PK 与试炼场胜利');
});
$('add-gem').addEventListener('click', function () {
  alert('钻石获取途径：\n· 推图首通奖励\n· 每日任务（PK 任务）\n· 7 日签到\n· PK 胜利/平局');
});

// ---------- 每周 BOSS（客户端） ----------
var bossClient = { state: null, timer: null };
// 新一周 BOSS 开启提醒：weekKey 变化且非首次记录时弹窗（挑战次数恢复靠主城红点，见 refreshDots）
function checkBossNewWeek(s) {
  if (!s || !s.weekKey) return;
  if (s.weekKey === save.bossSeenWeek) return;
  var firstEver = !save.bossSeenWeek;
  save.bossSeenWeek = s.weekKey;
  persist();
  if (firstEver || !s.boss || s.remainingHp <= 0) return;
  if (!$('view-boss').classList.contains('hidden')) return; // 正在 BOSS 页不用弹
  $('boss-notice-text').textContent = '「' + s.boss.name + '」已降临！全服共享血量一起打，按伤害拿里程碑奖励，本周日 24:00 结算。';
  $('boss-notice-modal').classList.remove('hidden');
}
$('boss-notice-go').addEventListener('click', function () { $('boss-notice-modal').classList.add('hidden'); openBoss(); });
$('boss-notice-close').addEventListener('click', function () { $('boss-notice-modal').classList.add('hidden'); });
function openBoss() {
  showView('boss');
  $('boss-body').innerHTML = '<p class="hint">加载中…</p>';
  connectWs();
  if (ws && ws.readyState === 1) wsSend({ type: 'boss_info' });
}
function bossCountdownText(endsAt) {
  var ms = Math.max(0, endsAt - Date.now());
  var d = Math.floor(ms / 86400000);
  var h = Math.floor(ms % 86400000 / 3600000);
  var m = Math.floor(ms % 3600000 / 60000);
  return (d > 0 ? d + ' 天 ' : '') + h + ' 小时 ' + m + ' 分';
}
function bossRewardText(r) {
  if (!r) return '';
  var parts = [];
  var names = { gold: '金币', gem: '钻石', breakStone: '进阶石', enhanceStone: '强化石', skillBook: '技能书', refineStone: '洗练石', sweepTicket: '扫荡券' };
  Object.keys(names).forEach(function (k) { if (r[k]) parts.push(names[k] + ' ×' + r[k]); });
  if (r.soulShards) parts.push('魂器碎片 ×' + r.soulShards.amount);
  if (r.equip) parts.push('装备「' + GD.GROWTH.EQUIP.NAMES[r.equip.slot][r.equip.quality] + '」');
  return parts.join(' · ');
}
function renderBoss() {
  var s = bossClient.state;
  var box = $('boss-body');
  if (!s || !s.boss) { box.innerHTML = '<p class="hint">本周 BOSS 尚未开启。</p>'; return; }
  var hero = HERO_MAP[s.boss.heroId];
  var pct = s.totalHp > 0 ? Math.max(0, Math.min(100, s.remainingHp / s.totalHp * 100)) : 0;
  var dead = s.remainingHp <= 0;
  var teamCount = save.team.filter(function (id) { return id && HERO_MAP[id]; }).length;
  var canFight = !dead && s.attemptsLeft > 0 && teamCount > 0;
  var html = '<div class="panel boss-panel">' +
    '<div class="boss-head">' +
    '<div class="boss-art">' + (hero ? heroArtFull(hero) : '') + '<span class="boss-badge big">BOSS</span></div>' +
    '<div class="boss-meta"><div class="boss-name">' + escHTML(s.boss.name) + '</div>' +
    '<div class="boss-sub">' + escHTML(s.boss.heroName) + ' · ' + escHTML(s.boss.desc || '') + '</div>' +
    '<div class="boss-sub">剩余时间 <span id="boss-countdown">' + bossCountdownText(s.endsAt) + '</span>（周日 24:00 结算）</div>' +
    '<div class="boss-sub">全服进度：已打掉 ' + fmtNum(s.dealtHp) + ' / ' + fmtNum(s.totalHp) + '</div>' +
    '</div></div>' +
    '<div class="boss-hpbar"><i style="width:' + pct + '%"></i><span>' + fmtNum(s.remainingHp) + ' / ' + fmtNum(s.totalHp) + '</span></div>' +
    (dead ? '<p class="hint boss-dead">本周 BOSS 已被「' + escHTML(s.killer || '') + '」击杀！周结算奖励将自动发放，下周一刷新新 BOSS。</p>' : '') +
    '<div class="boss-my">我的累计伤害 <b>' + fmtNum(s.myDamage) + '</b> · 单次最高 ' + fmtNum(s.myBest) +
    ' · 排名 ' + (s.myRank ? '第 ' + s.myRank + ' 名' : '未上榜') +
    ' · 剩余次数 ' + s.attemptsLeft + '（每日 +3，上限 6）</div>' +
    '<div class="boss-team">' + teamPreviewHTML(save.team) + '</div>' +
    '<button class="btn primary big" id="btn-boss-fight"' + (canFight ? '' : ' disabled') + '>' +
    (dead ? '已被击杀' : (s.attemptsLeft <= 0 ? '今日次数已用完' : (teamCount === 0 ? '先去布阵' : '挑战 BOSS'))) + '</button>' +
    '<p class="hint">用当前预设阵容挑战，按单次伤害计分；BOSS 不回血，全服累计伤害打掉总血量。伤害由服务器复算。</p>' +
    '</div>';
  // 里程碑
  html += '<div class="panel"><div class="panel-head"><h3>累计伤害里程碑</h3><span class="hint">达成自动发放</span></div>' +
    (s.milestones || []).map(function (m) {
      return '<div class="boss-ms' + (m.claimed ? ' done' : (m.reached ? ' reached' : '')) + '">' +
        '<span class="boss-ms-dmg">' + fmtNum(m.dmg) + ' 伤害</span>' +
        '<span class="boss-ms-reward">' + bossRewardText(m.reward) + '</span>' +
        '<span class="boss-ms-state">' + (m.claimed ? '已发放' : (m.reached ? '已达成' : '未达成')) + '</span></div>';
    }).join('') + '</div>';
  // 伤害榜 Top10
  html += '<div class="panel"><div class="panel-head"><h3>本周伤害榜</h3><button class="btn small" id="btn-boss-rank">完整榜单</button></div>' +
    ((s.top && s.top.length) ? s.top.map(function (e) {
      return '<div class="boss-top-row' + (e.code === save.friendCode ? ' me' : '') + '"><span class="rank-no">' + e.rank + '</span>' +
        '<span class="boss-top-name">' + escHTML(e.name) + '</span><b>' + fmtNum(e.damage) + '</b></div>';
    }).join('') : '<p class="hint">暂无挑战记录，成为第一个吧！</p>') + '</div>';
  box.innerHTML = html;
  // 倒计时实时跳动（每 30 秒刷新一次，离开页面自动停）
  if (bossClient.timer) clearInterval(bossClient.timer);
  bossClient.timer = setInterval(function () {
    var el = $('boss-countdown');
    if (!el || $('view-boss').classList.contains('hidden')) { clearInterval(bossClient.timer); bossClient.timer = null; return; }
    el.textContent = bossCountdownText(s.endsAt);
  }, 30000);
  var bf = $('btn-boss-fight');
  if (bf) bf.addEventListener('click', challengeBoss);
  var br = $('btn-boss-rank');
  if (br) br.addEventListener('click', function () { rankState.board = 'boss'; openRank(); });
}
function challengeBoss() {
  if (!ws || ws.readyState !== 1) { alert('连接未就绪，请稍后再试'); connectWs(); return; }
  wsSend({
    type: 'boss_challenge', team: save.team,
    levels: teamLevels(save.team), accountLv: save.account.lv, growth: teamGrowth(save.team)
  });
}
function onBossBattle(msg) {
  bossClient.state = msg.state;
  playBattle({ events: msg.events, winner: msg.winner }, 'A', {
    title: '每周BOSS · ' + (msg.state && msg.state.boss ? msg.state.boss.name : ''),
    enemyLabel: 'BOSS',
    playerLabel: '我方',
    kind: 'boss',
    seed: msg.seed,
    myTeam: save.team,
    expFor: function () { return null; },
    currencyFor: function () { return null; },
    onEnd: function () {
      var s = msg.state;
      var txt = '本次造成伤害 ' + fmtNum(msg.damage) + '（计入 ' + fmtNum(msg.counted) + '）';
      if (s) txt += ' · 累计 ' + fmtNum(s.myDamage) + ' · 排名 ' + (s.myRank ? '第 ' + s.myRank + ' 名' : '未上榜') + ' · 剩余次数 ' + s.attemptsLeft;
      if (msg.killed) txt += ' · 你击杀了本周 BOSS！';
      if (msg.newMilestones && msg.newMilestones.length) txt += ' · 新达成 ' + msg.newMilestones.length + ' 个里程碑（奖励已发放）';
      return txt;
    }
  });
}

// ---------- 英雄详情与养成 ----------
var detailHeroId = null;
var detailReturnTo = 'heroes';
var detailSlotPicker = null;
var bagReturnTo = 'heroes';

function detailOrder() {
  return HEROES.slice().sort(function (a, b) { return GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality]; }).map(function (h) { return h.id; });
}
function openHeroDetail(id, returnTo) {
  if (!HERO_MAP[id]) return;
  detailHeroId = id;
  detailReturnTo = returnTo || 'heroes';
  detailSlotPicker = null;
  renderHeroDetail();
  showView('hero');
}
function skillDescEffective(h, skillLv) {
  var eff = Math.round(h.skill.mult * GD.skillMultOf(skillLv) * 100);
  return h.skill.desc.replace(/(\d+(?:\.\d+)?)%/, eff + '%');
}
function costText(cost, matKey) {
  var parts = [];
  if (matKey) {
    var amt = cost.stone !== undefined ? cost.stone : cost.book;
    if (amt) parts.push(GD.GROWTH.MATERIALS[matKey] + ' ' + amt);
  }
  if (cost.shards) parts.push('碎片 ' + cost.shards);
  if (cost.gold) parts.push('金币 ' + cost.gold);
  return parts.join(' + ');
}
var detailTab = 'attr'; // attr | skill | star | tier
var detailNotice = '';

function slotIconHTML(slot) {
  return '<span class="hds-ico slot-' + slot + '"></span>';
}
function costSpan(label, have, need) {
  return '<span class="' + (have >= need ? 'cost-ok' : 'cost-lack') + '">' + label + ' ' + have + '/' + need + '</span>';
}
function pieceScore(p) {
  var s = GD.equipPieceStats(p);
  return (s.hp || 0) / 10 + (s.atk || 0) * 2 + (s.def || 0) + (s.spd || 0) * 2;
}
function autoEquipBest(heroId) {
  var G = GD.GROWTH;
  var changed = 0;
  G.EQUIP.SLOT_ORDER.forEach(function (slot) {
    var current = save.equipment.filter(function (p) { return p.hero === heroId && p.slot === slot; })[0];
    var pool = save.equipment.filter(function (p) { return p.slot === slot && (!p.hero || p === current); });
    if (!pool.length) return;
    pool.sort(function (a, b) {
      return pieceScore(b) - pieceScore(a) || GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality] || b.lv - a.lv;
    });
    var best = pool[0];
    if (best !== current) {
      if (current) current.hero = null;
      best.hero = heroId;
      changed++;
    }
  });
  // 专属魂器：一键穿戴自动带上已拥有的专属魂器
  var so = soulState(heroId);
  var soulNote = '';
  if (so.lv > 0 && !so.on) { so.on = true; soulNote = '，专属魂器已装备'; }
  persist();
  detailNotice = (changed ? '一键穿戴完成，更新了 ' + changed + ' 件装备' : '当前已是最佳搭配') + soulNote;
  renderHeroDetail();
}

function renderHeroDetail() {
  var h = HERO_MAP[detailHeroId];
  if (!h) return;
  renderTop();
  $('hero-detail-name').textContent = h.name;
  var st = heroState(h.id);
  var locked = !isUnlocked(h.id);
  var cs = GD.calcStats(h, { lv: st.lv, accountLv: save.account.lv, growth: heroGrowth(h.id) });
  var G = GD.GROWTH;
  var notice = detailNotice;
  detailNotice = '';

  function statLine(label, key, cls) {
    var base = h[key];
    var total = cs[key];
    var eqPart = cs.eq[key] || 0;
    var multPart = total - eqPart;
    var parts = '基础 ' + base;
    if (multPart !== base) parts += ' · 倍率加成 +' + (multPart - base);
    if (eqPart) parts += ' · 装备 +' + eqPart;
    return '<div class="dstat"><span class="ds-label">' + label + '</span>' +
      '<span class="ds-bar ' + cls + '"><i style="width:' + Math.max(4, Math.round(total / STAT_MAX[key] * 100)) + '%"></i></span>' +
      '<span class="ds-total">' + total + '</span><span class="ds-parts">' + parts + '</span></div>';
  }
  function attrHTML() {
    return statLine('生命', 'hp', 'hp') + statLine('攻击', 'atk', 'atk') + statLine('防御', 'def', 'def') + statLine('速度', 'spd', 'spd');
  }

  // ---- 等级区（闪烁之光模式：金币升级，上限 = 账号等级）----
  var expHTML;
  var lvCap = Math.min(GD.LEVELS.MAX_HERO_LV, save.account.lv);
  if (st.lv >= GD.LEVELS.MAX_HERO_LV) {
    expHTML = '<div class="hero-exp-bar"><i style="width:100%"></i></div><div class="hero-exp-text">已满级 Lv.' + st.lv + '</div>';
  } else if (st.lv >= lvCap) {
    expHTML = '<div class="hero-exp-bar"><i style="width:100%"></i></div>' +
      '<div class="hero-exp-text">已达账号等级上限 Lv.' + lvCap + ' · 提升账号等级后可继续升级</div>';
  } else if (locked) {
    expHTML = '<div class="hero-exp-bar"><i style="width:' + Math.round(st.lv / lvCap * 100) + '%"></i></div>' +
      '<div class="hero-exp-text">Lv.' + st.lv + ' / 上限 Lv.' + lvCap + ' · 升级需 ' + GD.heroLvCost(st.lv) + ' 金币</div>';
  } else {
    var cost1 = GD.heroLvCost(st.lv);
    var maxAfford = st.lv, spendAll = 0;
    while (maxAfford < lvCap && spendAll + GD.heroLvCost(maxAfford) <= save.gold) { spendAll += GD.heroLvCost(maxAfford); maxAfford++; }
    var nextCs = GD.calcStats(h, { lv: st.lv + 1, accountLv: save.account.lv, growth: heroGrowth(h.id) });
    expHTML = '<div class="hero-exp-bar"><i style="width:' + Math.round(st.lv / lvCap * 100) + '%"></i></div>' +
      '<div class="hero-exp-text">Lv.' + st.lv + ' / 上限 Lv.' + lvCap + '（=账号等级）</div>' +
      '<div class="lvup-preview">下一级：生命 ' + cs.hp + '→' + nextCs.hp + ' · 攻击 ' + cs.atk + '→' + nextCs.atk + ' · 防御 ' + cs.def + '→' + nextCs.def + '</div>' +
      '<div class="lvup-btns">' +
      '<button class="btn primary" id="btn-lv-up"' + (save.gold >= cost1 ? '' : ' disabled') + '>升级（' + cost1 + ' 金币）</button>' +
      '<button class="btn" id="btn-lv-up-max"' + (maxAfford > st.lv ? '' : ' disabled') + '>一键升级' + (maxAfford > st.lv ? '到 Lv.' + maxAfford + '（' + spendAll + ' 金币）' : '') + '</button>' +
      '</div>' +
      (save.gold < cost1 ? '<p class="hint">金币不足（' + save.gold + '/' + cost1 + '），推图/挂机/扫荡可获得金币</p>' : '');
  }

  function slotHTML(slot) {
    var label = G.EQUIP.SLOTS[slot];
    var piece = save.equipment.filter(function (p) { return p.hero === h.id && p.slot === slot; })[0];
    if (locked) {
      return '<div class="hd-slot locked">' + slotIconHTML(slot) + '<span class="hds-slot">' + label + '</span></div>';
    }
    if (piece) {
      return '<button class="hd-slot filled q-' + piece.quality + (detailSlotPicker === slot ? ' picking' : '') + '" data-slot="' + slot + '">' +
        slotIconHTML(slot) +
        '<span class="hds-name qtext-' + piece.quality + '">' + equipName(piece) + '</span>' +
        '<span class="hds-lv">强化 +' + piece.lv + '</span></button>';
    }
    return '<button class="hd-slot empty' + (detailSlotPicker === slot ? ' picking' : '') + '" data-slot="' + slot + '">' +
      slotIconHTML(slot) + '<span class="hds-slot">' + label + '</span><span class="hds-empty">空 · 点选</span></button>';
  }
  var leftSlots = ['weapon', 'helmet', 'armor'];
  var rightSlots = ['boots', 'accessory', 'treasure'];

  // ---- 专属魂器面板（详情页）----
  function soulPanelHTML(h) {
    var art = GD.soulOf(h.id);
    if (!art) return '';
    var so = soulState(h.id);
    var lv = so.lv;
    var fxNow = GD.soulFxAt(h.id, Math.max(1, lv));
    var lines = '';
    if (fxNow) {
      lines += '<div class="soul-fx">主效果：' + GD.soulFxText(fxNow.fx) + '</div>';
      if (fxNow.minor) lines += '<div class="soul-fx minor">副效果：' + GD.soulFxText(fxNow.minor) + '</div>';
      if (fxNow.extra) lines += '<div class="soul-fx minor">附加效果：' + GD.soulFxText(fxNow.extra) + '</div>';
    }
    var nextLine = '';
    if (lv >= 1 && lv < GD.SOUL.MAX_LV) {
      var fxNext = GD.soulFxAt(h.id, lv + 1);
      nextLine = '<div class="soul-next">下一级：' + GD.soulFxText(fxNext.fx) + (fxNext.minor ? ' · ' + GD.soulFxText(fxNext.minor) : '') + (fxNext.extra ? ' · ' + GD.soulFxText(fxNext.extra) : '') + '</div>';
    }
    var btn;
    if (lv === 0) {
      var cost = GD.SOUL.SYNTH_COST[h.quality];
      btn = '<button class="btn primary" id="btn-soul-synth"' + (so.shards >= cost && !locked ? '' : ' disabled') + '>合成（魂器碎片 ' + cost + '）</button>';
    } else if (lv < GD.SOUL.MAX_LV) {
      var uc = GD.soulUpgradeCost(h.id, lv);
      btn = '<button class="btn primary" id="btn-soul-up"' + (so.shards >= uc.shards && save.gold >= uc.gold ? '' : ' disabled') + '>升级（碎片 ' + uc.shards + ' + 金币 ' + uc.gold + '）</button>';
    } else btn = '<span class="soul-max">已满级</span>';
    var toggle = lv > 0 ? '<button class="btn small" id="btn-soul-toggle">' + (so.on ? '已装备 · 点击卸下' : '未装备 · 点击装备') + '</button>' : '';
    var needShards = lv === 0 ? GD.SOUL.SYNTH_COST[h.quality] : (lv < GD.SOUL.MAX_LV ? GD.soulUpgradeCost(h.id, lv).shards : 0);
    return '<div class="panel soul-panel" id="soul-panel">' +
      '<div class="panel-head"><h3>专属魂器</h3><span class="hint">仅' + shortName(h.name) + '可装备 · 战力 +' + GD.soulPowerOf(h.id, lv) + '</span></div>' +
      '<div class="soul-row">' + soulIconHTML(h, lv, 'big') +
      '<div class="soul-meta"><div class="soul-name">' + art.name + (lv ? ' <span class="soul-lv">Lv.' + lv + '</span>' : ' <span class="soul-lv locked">未合成</span>') + '</div>' +
      lines + nextLine +
      '<div class="soul-shards">魂器碎片 ' + so.shards + (needShards ? ' / ' + needShards : '') + '（召唤重复英雄、推图、BOSS 关掉落）</div>' +
      '<div class="soul-desc">' + (art.desc || '') + '</div>' +
      '<div class="soul-btns">' + btn + toggle + '</div></div></div></div>';
  }
  function wireSoulButtons(h) {
    var bSynth = $('btn-soul-synth');
    if (bSynth) bSynth.addEventListener('click', function () {
      var so = soulState(h.id);
      var cost = GD.SOUL.SYNTH_COST[h.quality];
      if (so.lv !== 0 || so.shards < cost) return;
      so.shards -= cost; so.lv = 1; so.on = true;
      persist();
      detailNotice = '魂器「' + GD.soulOf(h.id).name + '」合成成功并已装备';
      renderHeroDetail();
    });
    var bUp = $('btn-soul-up');
    if (bUp) bUp.addEventListener('click', function () {
      var so = soulState(h.id);
      if (so.lv < 1 || so.lv >= GD.SOUL.MAX_LV) return;
      var uc = GD.soulUpgradeCost(h.id, so.lv);
      if (so.shards < uc.shards || save.gold < uc.gold) return;
      so.shards -= uc.shards; save.gold -= uc.gold; so.lv++;
      persist();
      detailNotice = '魂器「' + GD.soulOf(h.id).name + '」升至 Lv.' + so.lv;
      renderHeroDetail();
    });
    var bToggle = $('btn-soul-toggle');
    if (bToggle) bToggle.addEventListener('click', function () {
      var so = soulState(h.id);
      so.on = !so.on;
      persist();
      renderHeroDetail();
    });
  }

  // ---- 立绘区：装备槽环绕立绘（闪烁之光式）----
  var html = '<div class="hd-stage q-' + h.quality + '">' +
    '<button class="hd-arrow hd-arrow-l" id="hd-prev" aria-label="上一位英雄">‹</button>' +
    '<button class="hd-arrow hd-arrow-r" id="hd-next" aria-label="下一位英雄">›</button>' +
    '<div class="hd-title-row"><span class="hd-hero-name">' + h.name + '</span>' +
    '<span class="stars hd-title-stars">' + starsHTML(locked ? STAR_COUNT[h.quality] : st.star) + '</span></div>' +
    '<div class="hd-stage-grid">' +
    '<div class="hd-slots">' + leftSlots.map(slotHTML).join('') + '</div>' +
    '<div class="hd-portrait">' + heroArtFull(h) +
    '<span class="cls-badge cls-' + h.cls + '">' + CLS_NAME[h.cls] + '</span>' +
    (locked ? '<div class="lock-veil"><span class="lock-ico"></span><span>未解锁</span></div>' : '') +
    '</div>' +
    '<div class="hd-slots">' + rightSlots.map(slotHTML).join('') + '</div>' +
    '</div>' +
    (function () {
      var art = GD.soulOf(h.id);
      if (!art) return '';
      var so = soulState(h.id);
      var canAct = soulActionable(h.id);
      return '<button class="hd-soul-slot' + (so.lv ? ' filled' : ' empty') + (canAct ? ' can-act' : '') + '" id="hd-soul-slot">' +
        (canAct ? '<span class="red-dot cell-dot"></span>' : '') +
        soulIconHTML(h, so.lv) +
        '<span class="hds-soul-meta"><span class="hds-soul-name">' + art.name + '</span>' +
        '<span class="hds-soul-sub">' + (so.lv ? '专属魂器 Lv.' + so.lv + (so.on ? '' : '（未装备）') : '专属魂器 · 未合成（碎片 ' + so.shards + '/' + GD.SOUL.SYNTH_COST[h.quality] + '）') + (canAct ? (so.lv ? ' · 可升级' : ' · 可合成') : '') + '</span></span></button>';
    })() +
    '<div class="hd-star-row"><span class="stars hd-stars">' + starsHTML(locked ? STAR_COUNT[h.quality] : st.star) + '</span>' +
    (!locked && st.star < G.MAX_STAR ? '<button class="btn small hd-star-btn" id="hd-goto-star">升星</button>' : '') +
    '</div>' +
    '<div class="hd-power"><span class="hd-power-ico"></span>战力 <b>' + heroPower(h) + '</b></div>' +
    (locked ? '' :
      '<div class="hd-stage-btns"><button class="btn primary" id="btn-auto-equip">一键穿戴</button>' +
      '<button class="btn" id="btn-open-bag">装备背包</button></div>') +
    '</div>';

  html += '<div id="slot-picker"></div>';
  if (notice) html += '<p class="hd-notice">' + notice + '</p>';

  // ---- 信息区 ----
  html += '<div class="panel hd-info">' +
    '<div class="detail-badges"><span class="qtext-' + h.quality + '">' + QUALITY_NAME[h.quality] + '</span>' +
    '<span class="d-badge">' + CLS_NAME[h.cls] + '</span><span class="d-badge">' + h.faction + '阵营</span>' +
    tierBadgeHTML(st.tier) + '</div>' +
    '<div class="detail-lv">Lv.' + st.lv + '</div>' + expHTML +
    (locked ? '' : setBonusLines(h.id).join('')) +
    '</div>' + soulPanelHTML(h);

  if (locked) {
    html += '<div class="panel"><div class="panel-head"><h3>属性</h3><span class="hint">召唤获得后可养成</span></div>' +
      attrHTML() +
      '<div class="detail-desc">' + h.desc + '</div>' +
      '<p class="hint">该英雄尚未解锁，去召唤神殿召唤获得后即可升星、进阶、穿装备。</p>' +
      '<button class="btn primary big" id="btn-detail-summon">去召唤</button></div>';
    $('hero-detail').innerHTML = html;
    wireDetailArrows();
    wireSoulButtons(h);
    var bSoulSlotL = $('hd-soul-slot');
    if (bSoulSlotL) bSoulSlotL.addEventListener('click', function () {
      var panel = $('soul-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    $('btn-detail-summon').addEventListener('click', function () { renderSummon(); showView('summon'); });
    return;
  }

  // ---- 页签 ----
  var tabs = [['attr', '属性'], ['skill', '技能'], ['star', '升星'], ['tier', '进阶']];
  html += '<div class="hd-tabs">' + tabs.map(function (t) {
    return '<button class="hd-tab' + (detailTab === t[0] ? ' active' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>';
  }).join('') + '</div><div class="panel hd-tab-body">';

  if (detailTab === 'attr') {
    html += attrHTML() +
      '<div class="skill-chip detail-skill"><span class="skill-ico"></span><span>' +
      '<span class="sk-name">' + h.skill.name + ' <span class="sk-lv">Lv.' + st.skillLv + '</span></span>' +
      '<div class="sk-desc">' + skillDescEffective(h, st.skillLv) + '</div></span></div>' +
      '<div class="detail-desc">' + h.desc + '</div>';
  } else if (detailTab === 'skill') {
    var skillMax = GD.skillMaxLv(st.tier, st.star);
    html += '<div class="panel-head"><h3>怒气技能</h3><span class="hint">上限 Lv.' + skillMax + '（进阶提升' + (st.star >= 8 ? '，8星+1' : '') + '）</span></div>' +
      '<div class="skill-chip detail-skill"><span class="skill-ico"></span><span>' +
      '<span class="sk-name">' + h.skill.name + ' <span class="sk-lv">Lv.' + st.skillLv + '</span></span>' +
      '<div class="sk-desc">' + skillDescEffective(h, st.skillLv) + '</div></span></div>';
    // 被动技能（3星/5星解锁，数值随技能等级提升）
    html += '<div class="panel-head"><h3>被动技能</h3><span class="hint">升星解锁 · 随技能等级增强</span></div>';
    (h.passives || []).forEach(function (p, pi) {
      var need = pi === 0 ? 3 : 5;
      var unlocked = st.star >= need;
      html += '<div class="skill-chip detail-skill passive' + (unlocked ? '' : ' locked') + '"><span class="skill-ico passive-ico"></span><span>' +
        '<span class="sk-name">' + p.name + (unlocked ? ' <span class="sk-lv">已解锁</span>' : ' <span class="sk-lock">' + need + '星解锁</span>') + '</span>' +
        '<div class="sk-desc">' + p.desc + '</div></span></div>';
    });
    if (st.skillLv >= G.MAX_SKILL_LV) {
      html += '<p class="hint">技能已满级</p>';
    } else if (st.skillLv >= skillMax) {
      html += '<p class="hint">技能已达当前阶位上限，进阶到「' + G.TIER_NAMES[st.tier + 1] + '阶」后可升至 Lv.' + (skillMax + 1) + '</p>';
    } else {
      var sc = G.SKILL_COST[st.skillLv - 1];
      var canSkill = save.materials.skillBook >= sc.book && save.gold >= sc.gold;
      html += '<p class="hint cost-line">' + costSpan(G.MATERIALS.skillBook, save.materials.skillBook, sc.book) + ' · ' + costSpan('金币', save.gold, sc.gold) + '</p>' +
        '<button class="btn primary big grow-btn" id="btn-skill-up"' + (canSkill ? '' : ' disabled') + '>技能升级（' + costText(sc, 'skillBook') + '）· 倍率 +' + Math.round(G.SKILL_BONUS * 100) + '%</button>';
    }
  } else if (detailTab === 'star') {
    html += '<div class="panel-head"><h3>升星</h3><span class="hint">升星全属性大幅提升（10星共 +67%）· 3星被动1 · 5星被动2 · 8星技能上限+1</span></div>' +
      '<div class="stars detail-stars-big">' + starsHTML(st.star) + '</div>';
    if (st.star >= G.MAX_STAR) {
      html += '<p class="hint">已满星（10星）</p>';
    } else {
      var starCost = G.STAR_COST[st.star - 1];
      var pct = Math.min(100, Math.round(st.shards / starCost.shards * 100));
      var canStar = st.shards >= starCost.shards && save.gold >= starCost.gold;
      var nextStarNote = (st.star + 1 === 3 ? '，解锁被动技能「' + h.passives[0].name + '」' : '') +
        (st.star + 1 === 5 ? '，解锁被动技能「' + h.passives[1].name + '」' : '') +
        (st.star + 1 === 8 ? '，技能等级上限 +1' : '');
      var nextGain = Math.round((G.STAR_MULT[st.star] / G.STAR_MULT[st.star - 1] - 1) * 1000) / 10;
      html += '<p class="hint">升到 ' + (st.star + 1) + ' 星：全属性 +' + nextGain + '%' + nextStarNote + '</p>' +
        '<div class="shard-bar"><i style="width:' + pct + '%"></i></div>' +
        '<p class="hint cost-line">' + costSpan('碎片', st.shards, starCost.shards) + ' · ' + costSpan('金币', save.gold, starCost.gold) + '（碎片由召唤重复英雄获得）</p>' +
        '<button class="btn primary big grow-btn" id="btn-star-up"' + (canStar ? '' : ' disabled') + '>升星（' + costText(starCost) + '）</button>';
    }
  } else if (detailTab === 'tier') {
    html += '<div class="panel-head"><h3>进阶</h3><span class="hint">每阶全属性 +' + (G.TIER_BONUS * 100) + '%，解锁技能上限</span></div>' +
      '<div class="tier-track">' + G.TIER_NAMES.map(function (n, i) {
        return '<span class="tier-node' + (i <= st.tier ? ' on' : '') + '" style="' + (i <= st.tier ? 'color:' + G.TIER_COLORS[i] + ';border-color:' + G.TIER_COLORS[i] : '') + '">' + n + '</span>';
      }).join('<span class="tier-arrow">›</span>') + '</div>';
    if (st.tier >= G.MAX_TIER) {
      html += '<p class="hint">已达最高阶位「' + G.TIER_NAMES[G.MAX_TIER] + '阶」</p>';
    } else {
      var tierCost = G.TIER_COST[st.tier];
      var canTier = save.materials.breakStone >= tierCost.stone && save.gold >= tierCost.gold;
      html += '<p class="hint">进阶到「' + G.TIER_NAMES[st.tier + 1] + '阶」：全属性 +' + (G.TIER_BONUS * 100) + '%，技能等级上限提升到 Lv.' + GD.skillMaxLv(st.tier + 1, st.star) + '</p>' +
        '<p class="hint cost-line">' + costSpan(G.MATERIALS.breakStone, save.materials.breakStone, tierCost.stone) + ' · ' + costSpan('金币', save.gold, tierCost.gold) + '（推图/PK/任务掉落）</p>' +
        '<button class="btn primary big grow-btn" id="btn-tier-up"' + (canTier ? '' : ' disabled') + '>进阶到「' + G.TIER_NAMES[st.tier + 1] + '阶」（' + costText(tierCost, 'breakStone') + '）</button>';
    }
  }
  html += '</div>';

  $('hero-detail').innerHTML = html;

  wireDetailArrows();
  wireSoulButtons(h);
  var bSoulSlot = $('hd-soul-slot');
  if (bSoulSlot) bSoulSlot.addEventListener('click', function () {
    var panel = $('soul-panel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  var bGotoStar = $('hd-goto-star');
  if (bGotoStar) bGotoStar.addEventListener('click', function () { detailTab = 'star'; renderHeroDetail(); });
  var bAuto = $('btn-auto-equip');
  if (bAuto) bAuto.addEventListener('click', function () { autoEquipBest(h.id); });
  var bBag = $('btn-open-bag');
  if (bBag) bBag.addEventListener('click', function () { openBag('hero'); });
  document.querySelectorAll('.hd-tab').forEach(function (el) {
    el.addEventListener('click', function () {
      detailTab = el.getAttribute('data-tab');
      renderHeroDetail();
    });
  });
  var bLvUp = $('btn-lv-up');
  if (bLvUp) bLvUp.addEventListener('click', function () { doLvUp(h.id, false); });
  var bLvUpMax = $('btn-lv-up-max');
  if (bLvUpMax) bLvUpMax.addEventListener('click', function () { doLvUp(h.id, true); });
  var bSkill = $('btn-skill-up');
  if (bSkill) bSkill.addEventListener('click', function () { doSkillUp(h.id); });
  var bStar = $('btn-star-up');
  if (bStar) bStar.addEventListener('click', function () { doStarUp(h.id); });
  var bTier = $('btn-tier-up');
  if (bTier) bTier.addEventListener('click', function () { doTierUp(h.id); });
  document.querySelectorAll('.hd-slot[data-slot]').forEach(function (el) {
    el.addEventListener('click', function () {
      var slot = el.getAttribute('data-slot');
      detailSlotPicker = detailSlotPicker === slot ? null : slot;
      renderHeroDetail();
    });
  });
  renderSlotPicker(h.id);
}

function wireDetailArrows() {
  var prev = $('hd-prev'), next = $('hd-next');
  if (prev) prev.addEventListener('click', function () {
    var order = detailOrder();
    var i = order.indexOf(detailHeroId);
    openHeroDetail(order[(i - 1 + order.length) % order.length], detailReturnTo);
  });
  if (next) next.addEventListener('click', function () {
    var order = detailOrder();
    var i = order.indexOf(detailHeroId);
    openHeroDetail(order[(i + 1) % order.length], detailReturnTo);
  });
}

function renderSlotPicker(heroId) {
  var box = $('slot-picker');
  if (!box) return;
  if (!detailSlotPicker) { box.innerHTML = ''; return; }
  var slot = detailSlotPicker;
  var G = GD.GROWTH;
  var current = save.equipment.filter(function (p) { return p.hero === heroId && p.slot === slot; })[0];
  var candidates = save.equipment.filter(function (p) { return p.slot === slot && !p.hero; })
    .sort(function (a, b) { return GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality] || b.lv - a.lv; });
  var html = '<div class="slot-picker"><div class="sp-head"><span>' + G.EQUIP.SLOTS[slot] + ' · 选择装备</span>' +
    '<button class="btn small sp-close" id="sp-close">关闭</button></div>';
  if (current) {
    var ec = current.lv < GD.equipMaxLv(current) ? G.EQUIP.ENHANCE_COST[current.lv] : null;
    var canEnh = ec && save.materials.enhanceStone >= ec.stone && save.gold >= ec.gold;
    html += '<div class="sp-row current"><div><span class="qtext-' + current.quality + '">' + equipName(current) + '</span> +' + current.lv + equipSetTag(current) +
      '<div class="sp-stats">' + equipStatsText(current) + '（已装备）</div></div>' +
      '<span class="sp-btns">' +
      (ec ? '<button class="btn small primary" data-enhance="' + current.uid + '"' + (canEnh ? '' : ' disabled') + '>强化（' + costText(ec, 'enhanceStone') + '）</button>' : '<span class="stag claimed">已满强化</span>') +
      '<button class="btn small" data-unequip="' + current.uid + '">卸下</button></span></div>';
  }
  if (!candidates.length) {
    html += '<p class="hint">背包里没有未装备的' + G.EQUIP.SLOTS[slot] + '，推图/PK/练手可掉落装备。</p>';
  } else {
    html += candidates.map(function (p) {
      return '<div class="sp-row"><div><span class="qtext-' + p.quality + '">' + equipName(p) + '</span> +' + p.lv + equipSetTag(p) +
        '<div class="sp-stats">' + equipStatsText(p) + '</div></div>' +
        '<button class="btn small primary" data-equip="' + p.uid + '">装备</button></div>';
    }).join('');
  }
  html += '<p class="hint">强化石 ' + save.materials.enhanceStone + ' · 金币 ' + save.gold + '</p></div>';
  box.innerHTML = html;
  var closeBtn = $('sp-close');
  if (closeBtn) closeBtn.addEventListener('click', function () { detailSlotPicker = null; renderHeroDetail(); });
  box.querySelectorAll('[data-equip]').forEach(function (el) {
    el.addEventListener('click', function () { equipPiece(heroId, Number(el.getAttribute('data-equip'))); });
  });
  box.querySelectorAll('[data-unequip]').forEach(function (el) {
    el.addEventListener('click', function () { unequipPiece(Number(el.getAttribute('data-unequip'))); });
  });
  box.querySelectorAll('[data-enhance]').forEach(function (el) {
    el.addEventListener('click', function () { enhancePiece(Number(el.getAttribute('data-enhance'))); });
  });
}

// 英雄金币升级（闪烁之光模式）：上限 = min(20, 账号等级)；toMax=true 时升到金币能负担的最高级
function doLvUp(id, toMax) {
  var st = heroState(id);
  var cap = Math.min(GD.LEVELS.MAX_HERO_LV, save.account.lv);
  if (st.lv >= GD.LEVELS.MAX_HERO_LV) { alert('已满级'); return; }
  if (st.lv >= cap) { alert('已达账号等级上限 Lv.' + cap + '，提升账号等级后可继续升级'); return; }
  var target = st.lv, spend = 0;
  if (toMax) {
    while (target < cap && spend + GD.heroLvCost(target) <= save.gold) { spend += GD.heroLvCost(target); target++; }
  } else if (save.gold >= GD.heroLvCost(st.lv)) {
    spend = GD.heroLvCost(st.lv); target = st.lv + 1;
  }
  if (target <= st.lv) { alert('金币不足（升级需 ' + GD.heroLvCost(st.lv) + ' 金币，当前 ' + save.gold + '）'); return; }
  var from = st.lv;
  save.gold -= spend;
  st.lv = target;
  persist();
  detailNotice = '升级成功！Lv.' + from + ' → Lv.' + target + '（消耗 ' + spend + ' 金币）';
  renderHeroDetail();
  reportRank();
}
function doStarUp(id) {
  var st = heroState(id), G = GD.GROWTH;
  if (st.star >= G.MAX_STAR) return;
  var cost = G.STAR_COST[st.star - 1];
  if (st.shards < cost.shards) { alert('碎片不足（' + st.shards + '/' + cost.shards + '），召唤重复英雄可获得碎片'); return; }
  if (save.gold < cost.gold) { alert('金币不足'); return; }
  st.shards -= cost.shards;
  save.gold -= cost.gold;
  st.star++;
  persist();
  renderHeroDetail();
}
function doTierUp(id) {
  var st = heroState(id), G = GD.GROWTH;
  if (st.tier >= G.MAX_TIER) return;
  var cost = G.TIER_COST[st.tier];
  if (save.materials.breakStone < cost.stone) { alert('进阶石不足（' + save.materials.breakStone + '/' + cost.stone + '），推图可掉落'); return; }
  if (save.gold < cost.gold) { alert('金币不足'); return; }
  save.materials.breakStone -= cost.stone;
  save.gold -= cost.gold;
  st.tier++;
  persist();
  renderHeroDetail();
}
function doSkillUp(id) {
  var st = heroState(id), G = GD.GROWTH;
  if (st.skillLv >= GD.skillMaxLv(st.tier, st.star) || st.skillLv >= G.MAX_SKILL_LV) return;
  var cost = G.SKILL_COST[st.skillLv - 1];
  if (save.materials.skillBook < cost.book) { alert('技能书不足（' + save.materials.skillBook + '/' + cost.book + '），推图可掉落'); return; }
  if (save.gold < cost.gold) { alert('金币不足'); return; }
  save.materials.skillBook -= cost.book;
  save.gold -= cost.gold;
  st.skillLv++;
  persist();
  renderHeroDetail();
}
function equipPiece(heroId, uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece) return;
  save.equipment.forEach(function (p) {
    if (p.hero === heroId && p.slot === piece.slot) p.hero = null;
  });
  piece.hero = heroId;
  persist();
  renderHeroDetail();
}
function unequipPiece(uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece) return;
  piece.hero = null;
  persist();
  renderHeroDetail();
}
function enhancePiece(uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece || piece.lv >= GD.equipMaxLv(piece)) return;
  var cost = GD.GROWTH.EQUIP.ENHANCE_COST[piece.lv];
  if (save.materials.enhanceStone < cost.stone) { alert('强化石不足（' + save.materials.enhanceStone + '/' + cost.stone + '），推图/PK 可掉落'); return; }
  if (save.gold < cost.gold) { alert('金币不足'); return; }
  save.materials.enhanceStone -= cost.stone;
  save.gold -= cost.gold;
  piece.lv++;
  persist();
  if (!$('view-bag').classList.contains('hidden')) renderBag();
  else renderHeroDetail();
}

// ---------- 装备背包 ----------
function openBag(returnTo) {
  bagReturnTo = returnTo || 'heroes';
  renderBag();
  showView('bag');
}
function sellPrice(p) {
  return GD.EQUIP_ECONOMY.SELL_PRICE[p.quality] + p.lv * GD.EQUIP_ECONOMY.SELL_PER_LV;
}
function sellPiece(uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece || piece.hero) return;
  save.equipment = save.equipment.filter(function (p) { return p.uid !== uid; });
  save.gold += sellPrice(piece);
  persist();
  renderBag();
}
// 批量出售/分解：按品质勾选弹窗（预计获得实时预览，二次确认；已穿戴装备永远排除）
var bulkState = { mode: 'sell', quals: { common: true, rare: true, epic: false, legend: false } };
function bulkTargets() {
  return save.equipment.filter(function (p) { return !p.hero && bulkState.quals[p.quality]; });
}
function bulkPreviewText() {
  var targets = bulkTargets();
  if (!targets.length) return '没有符合条件的未装备装备';
  if (bulkState.mode === 'sell') {
    var total = targets.reduce(function (s, p) { return s + sellPrice(p); }, 0);
    return '将出售 ' + targets.length + ' 件，预计获得金币 ' + total;
  }
  var tot = { enhanceStone: 0, refineStone: 0 };
  targets.forEach(function (p) { var y = salvageYield(p); tot.enhanceStone += y.enhanceStone; tot.refineStone += y.refineStone; });
  return '将分解 ' + targets.length + ' 件，预计获得强化石 +' + tot.enhanceStone + (tot.refineStone ? '、洗练石 +' + tot.refineStone : '');
}
function renderBulkModal() {
  var qs = ['common', 'rare', 'epic', 'legend'];
  var counts = {};
  qs.forEach(function (q) { counts[q] = save.equipment.filter(function (p) { return !p.hero && p.quality === q; }).length; });
  $('bulk-title').textContent = bulkState.mode === 'sell' ? '批量出售' : '批量分解';
  $('bulk-body').innerHTML =
    '<p class="hint">勾选要' + (bulkState.mode === 'sell' ? '出售' : '分解') + '的品质（仅未装备的装备，已穿戴自动排除）：</p>' +
    '<div class="bulk-quals">' + qs.map(function (q) {
      return '<label class="bulk-q q-' + q + '"><input type="checkbox" data-bulkq="' + q + '"' + (bulkState.quals[q] ? ' checked' : '') + '> ' +
        QUALITY_NAME[q] + '（' + counts[q] + ' 件）</label>';
    }).join('') + '</div>' +
    (bulkState.quals.legend ? '<p class="hint bulk-warn">⚠ 已勾选传说装备，请确认不是误勾！</p>' : '') +
    '<p class="bulk-preview" id="bulk-preview">' + bulkPreviewText() + '</p>';
  document.querySelectorAll('[data-bulkq]').forEach(function (el) {
    el.addEventListener('change', function () {
      bulkState.quals[el.getAttribute('data-bulkq')] = el.checked;
      renderBulkModal();
    });
  });
  $('bulk-confirm').disabled = !bulkTargets().length;
}
function openBulk(mode) {
  bulkState.mode = mode;
  renderBulkModal();
  $('bulk-modal').classList.remove('hidden');
}
function doBulk() {
  var targets = bulkTargets();
  if (!targets.length) return;
  var uids = {};
  targets.forEach(function (p) { uids[p.uid] = true; });
  save.equipment = save.equipment.filter(function (p) { return !uids[p.uid]; });
  if (bulkState.mode === 'sell') {
    var total = targets.reduce(function (s, p) { return s + sellPrice(p); }, 0);
    save.gold += total;
    persist();
    $('bulk-modal').classList.add('hidden');
    renderBag();
    alert('出售成功！' + targets.length + ' 件装备，金币 +' + total);
  } else {
    var tot = { enhanceStone: 0, refineStone: 0 };
    targets.forEach(function (p) { var y = salvageYield(p); tot.enhanceStone += y.enhanceStone; tot.refineStone += y.refineStone; });
    save.materials.enhanceStone += tot.enhanceStone;
    save.materials.refineStone += tot.refineStone;
    persist();
    $('bulk-modal').classList.add('hidden');
    renderBag();
    alert('分解成功！' + targets.length + ' 件装备，强化石 +' + tot.enhanceStone + (tot.refineStone ? '、洗练石 +' + tot.refineStone : ''));
  }
}
function bulkSell() { openBulk('sell'); }
function craftEquip(quality) {
  var order = ['common', 'rare', 'epic', 'legend'];
  var nextQ = order[order.indexOf(quality) + 1];
  if (!nextQ) return;
  var pool = save.equipment.filter(function (p) { return !p.hero && p.quality === quality; })
    .sort(function (a, b) { return a.lv - b.lv; });
  if (pool.length < GD.EQUIP_ECONOMY.CRAFT_COUNT) return;
  if (save.gold < GD.EQUIP_ECONOMY.CRAFT_GOLD) { alert('金币不足（合成需 ' + GD.EQUIP_ECONOMY.CRAFT_GOLD + '）'); return; }
  var used = pool.slice(0, GD.EQUIP_ECONOMY.CRAFT_COUNT);
  var uids = {};
  used.forEach(function (p) { uids[p.uid] = true; });
  save.equipment = save.equipment.filter(function (p) { return !uids[p.uid]; });
  save.gold -= GD.EQUIP_ECONOMY.CRAFT_GOLD;
  var weights = { common: 0, rare: 0, epic: 0, legend: 0 };
  weights[nextQ] = 1;
  var rolled = GD.rollEquip(weights);
  var newPiece = {
    uid: ++save.equipSeq, slot: rolled.slot, quality: nextQ, lv: 0, hero: null,
    set: rolled.set, subs: rolled.subs
  };
  save.equipment.push(newPiece);
  persist();
  renderBag();
  alert('合成成功！获得「' + equipName(newPiece) + '」（' + QUALITY_NAME[nextQ] + ' · ' + GD.GROWTH.EQUIP.SLOTS[newPiece.slot] + '）');
}
// ---------- 装备分解 / 洗练 ----------
function salvageYield(p) {
  var s = GD.GROWTH.EQUIP.SALVAGE[p.quality];
  return {
    enhanceStone: s.enhanceStone + p.lv * GD.GROWTH.EQUIP.SALVAGE_PER_LV,
    refineStone: s.refineStone
  };
}
function salvagePiece(uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece || piece.hero) return;
  var y = salvageYield(piece);
  if (!confirm('分解「' + equipName(piece) + ' +' + piece.lv + '」？获得强化石 +' + y.enhanceStone +
    (y.refineStone ? '、洗练石 +' + y.refineStone : '') + '。')) return;
  save.equipment = save.equipment.filter(function (p) { return p.uid !== uid; });
  save.materials.enhanceStone += y.enhanceStone;
  save.materials.refineStone += y.refineStone;
  persist();
  renderBag();
}
function bulkSalvage() { openBulk('salvage'); }
$('bulk-confirm').addEventListener('click', doBulk);
$('bulk-close').addEventListener('click', function () { $('bulk-modal').classList.add('hidden'); });
$('bulk-modal').addEventListener('click', function (e) { if (e.target === this) this.classList.add('hidden'); });

var refineState = { uid: null, lockedIdx: -1 };
function refineCostOf(piece) {
  var base = GD.GROWTH.EQUIP.REFINE_COST[piece.quality];
  var cost = { stone: base.stone, gold: base.gold };
  if (refineState.lockedIdx >= 0) {
    cost.stone += GD.GROWTH.EQUIP.REFINE_LOCK_COST.stone;
    cost.gold += GD.GROWTH.EQUIP.REFINE_LOCK_COST.gold;
  }
  return cost;
}
function openRefine(uid) {
  refineState = { uid: uid, lockedIdx: -1 };
  renderRefine();
  $('refine-modal').classList.remove('hidden');
}
function renderRefine() {
  var piece = save.equipment.filter(function (p) { return p.uid === refineState.uid; })[0];
  if (!piece) { $('refine-modal').classList.add('hidden'); return; }
  var subs = piece.subs || [];
  var cost = refineCostOf(piece);
  var canAfford = save.materials.refineStone >= cost.stone && save.gold >= cost.gold;
  var subsHTML = subs.length ? subs.map(function (s, i) {
    var locked = refineState.lockedIdx === i;
    return '<div class="refine-sub' + (locked ? ' locked' : '') + '"><span>' + subText(s) + '</span>' +
      (subs.length >= 2
        ? '<button class="btn small" data-refine-lock="' + i + '">' + (locked ? '已锁定' : '锁定') + '</button>'
        : '') + '</div>';
  }).join('') : '<p class="hint">暂无副属性，洗练后按品质生成 ' + GD.GROWTH.EQUIP.SUBS.RANGES[piece.quality].lines + ' 条</p>';
  $('refine-body').innerHTML =
    '<div class="refine-title">洗练 · <span class="qtext-' + piece.quality + '">' + equipName(piece) + ' +' + piece.lv + '</span>' + equipSetTag(piece) + '</div>' +
    '<div class="bi-meta">' + GD.GROWTH.EQUIP.SLOTS[piece.slot] + ' · ' + QUALITY_NAME[piece.quality] + ' · ' + equipStatsText(piece) + '</div>' +
    '<div class="refine-subs">' + subsHTML + '</div>' +
    '<p class="hint">洗练石 ' + save.materials.refineStone + ' · 金币 ' + save.gold +
    (subs.length >= 2 ? ' · 锁定一条额外消耗 ' + GD.GROWTH.EQUIP.REFINE_LOCK_COST.stone + ' 洗练石 + ' + GD.GROWTH.EQUIP.REFINE_LOCK_COST.gold + ' 金币' : '') + '</p>' +
    '<div class="result-btns">' +
    '<button class="btn primary" id="btn-do-refine"' + (canAfford ? '' : ' disabled') + '>洗练（' + cost.stone + ' 洗练石 + ' + cost.gold + ' 金币）</button>' +
    '<button class="btn" id="btn-refine-close">关闭</button></div>';
  $('btn-refine-close').addEventListener('click', function () { $('refine-modal').classList.add('hidden'); });
  var bDo = $('btn-do-refine');
  if (bDo) bDo.addEventListener('click', doRefine);
  $('refine-body').querySelectorAll('[data-refine-lock]').forEach(function (el) {
    el.addEventListener('click', function () {
      var i = Number(el.getAttribute('data-refine-lock'));
      refineState.lockedIdx = refineState.lockedIdx === i ? -1 : i;
      renderRefine();
    });
  });
}
function doRefine() {
  var piece = save.equipment.filter(function (p) { return p.uid === refineState.uid; })[0];
  if (!piece) return;
  var cost = refineCostOf(piece);
  if (save.materials.refineStone < cost.stone) { alert('洗练石不足（推图/PK 掉落或分解装备可获得）'); return; }
  if (save.gold < cost.gold) { alert('金币不足'); return; }
  var lines = GD.GROWTH.EQUIP.SUBS.RANGES[piece.quality].lines;
  var locked = (refineState.lockedIdx >= 0 && piece.subs && piece.subs[refineState.lockedIdx])
    ? [piece.subs[refineState.lockedIdx]] : [];
  save.materials.refineStone -= cost.stone;
  save.gold -= cost.gold;
  piece.subs = locked.concat(GD.rollSubs(piece.quality, null, locked, lines - locked.length));
  refineState.lockedIdx = -1;
  persist();
  renderRefine();
  if (!$('view-bag').classList.contains('hidden')) renderBag();
  if (!$('view-hero').classList.contains('hidden')) renderHeroDetail();
  if (equipDetailUid === piece.uid && !$('equip-modal').classList.contains('hidden')) renderEquipDetail(piece.uid);
}
// ---------- 背包（闪烁之光式：页签 + 网格 + 装备详情层）----------
var bagTab = 'equip', bagFilterQ = 'all', bagFilterSlot = 'all', bagSort = 'quality';
var equipDetailUid = null;
function equipPower(p) {
  var s = GD.equipPieceStats(p);
  var v = (s.hp || 0) / 10 + (s.atk || 0) * 2 + (s.def || 0) + (s.spd || 0) / 2 + (s.crit || 0) * 3;
  (p.subs || []).forEach(function (sub) { v += (sub.v || 0) * 1.5; });
  return Math.round(v * 10) / 10;
}
function setBonusText(b) {
  var bits = [];
  if (b.atkPct) bits.push('攻击+' + b.atkPct + '%');
  if (b.hpPct) bits.push('生命+' + b.hpPct + '%');
  if (b.defPct) bits.push('防御+' + b.defPct + '%');
  if (b.spd) bits.push('速度+' + b.spd);
  if (b.crit) bits.push('暴击率+' + b.crit + '%');
  if (b.skillPct) bits.push('技能伤害+' + b.skillPct + '%');
  if (b.startEnergy) bits.push('开局怒气+' + b.startEnergy);
  return bits.join(' ');
}
function renderBag() {
  renderTop();
  var tabs = [['equip', '装备'], ['soul', '魂器'], ['material', '材料'], ['shards', '碎片']];
  $('bag-tabs').innerHTML = '<div class="bag-tab-row">' + tabs.map(function (t) {
    var cnt = t[0] === 'equip' ? ' (' + save.equipment.length + ')'
      : (t[0] === 'soul' ? ' (' + HEROES.filter(function (h) { return soulState(h.id).lv > 0; }).length + '/' + HEROES.length + ')' : '');
    var dot = (t[0] === 'soul' && anySoulActionable()) ? '<span class="red-dot tab-dot"></span>' : '';
    return '<button class="bag-tab' + (bagTab === t[0] ? ' on' : '') + '" data-bagtab="' + t[0] + '">' + t[1] + cnt + dot + '</button>';
  }).join('') + '</div>';
  document.querySelectorAll('[data-bagtab]').forEach(function (el) {
    el.addEventListener('click', function () { bagTab = el.getAttribute('data-bagtab'); renderBag(); });
  });
  if (bagTab === 'equip') renderBagEquip();
  else if (bagTab === 'soul') renderBagSouls();
  else if (bagTab === 'material') renderBagMaterials();
  else renderBagShards();
}
function renderBagSouls() {
  $('bag-tools').innerHTML = '<p class="hint">每位英雄一件专属魂器，效果与其技能/被动绑定。魂器碎片来自召唤重复英雄、推图与 BOSS 关；点击进入英雄详情合成/升级。</p>';
  var list = HEROES.slice().sort(function (a, b) {
    var sa = soulState(a.id), sb = soulState(b.id);
    return (sb.lv - sa.lv) || (sb.shards - sa.shards) || (GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality]);
  });
  $('bag-grid').innerHTML = '<div class="bag-grid shard-grid">' + list.map(function (h) {
    var art = GD.soulOf(h.id);
    if (!art) return '';
    var so = soulState(h.id);
    var unlocked = isUnlocked(h.id);
    var prog, pct;
    if (so.lv >= GD.SOUL.MAX_LV) { prog = 'Lv.' + so.lv + ' 已满级'; pct = 100; }
    else if (so.lv > 0) {
      var need = GD.soulUpgradeCost(h.id, so.lv).shards;
      prog = 'Lv.' + so.lv + ' · 碎片 ' + so.shards + '/' + need;
      pct = Math.min(100, Math.round(so.shards / need * 100));
    } else {
      var sc = GD.SOUL.SYNTH_COST[h.quality];
      prog = '未合成 · 碎片 ' + so.shards + '/' + sc;
      pct = Math.min(100, Math.round(so.shards / sc * 100));
    }
    return '<div class="shard-cell soul-cell q-' + h.quality + (unlocked ? '' : ' locked') + '" data-soulhero="' + h.id + '">' +
      (soulActionable(h.id) ? '<span class="red-dot cell-dot"></span>' : '') +
      soulIconHTML(h, so.lv) + '<div class="shard-name">' + art.name + '</div>' +
      '<div class="shard-count">' + shortName(h.name) + '专属</div>' +
      '<div class="shard-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="shard-prog">' + prog + '</div></div>';
  }).join('') + '</div>';
  document.querySelectorAll('[data-soulhero]').forEach(function (el) {
    el.addEventListener('click', function () { openHeroDetail(el.getAttribute('data-soulhero'), 'bag'); });
  });
}
function bagEquipCellHTML(p) {
  return '<div class="bag-cell q-' + p.quality + (p.hero ? ' equipped' : '') + '" data-bagequip="' + p.uid + '">' +
    '<span class="hds-ico slot-' + p.slot + '"></span>' +
    (p.lv > 0 ? '<span class="bag-lv">+' + p.lv + '</span>' : '') +
    (p.set ? '<span class="bag-set-dot set-' + p.set + '"></span>' : '') +
    (p.hero ? '<span class="bag-wearer">' + headImgHTML(p.hero) + '</span>' : '') +
    '<div class="bag-cell-name">' + equipName(p) + '</div></div>';
}
function renderBagEquip() {
  var G = GD.GROWTH;
  // 工具行：品质/部位筛选 + 排序 + 合成/批量（小按钮，不占大块版面）
  var qFilters = [['all', '全部'], ['common', '普通'], ['rare', '稀有'], ['epic', '史诗'], ['legend', '传说']];
  var slotFilters = [['all', '全部部位']].concat(G.EQUIP.SLOT_ORDER.map(function (s) { return [s, G.EQUIP.SLOTS[s]]; }));
  var sorts = [['quality', '品质'], ['power', '战力'], ['lv', '强化']];
  var order = ['common', 'rare', 'epic'];
  var craftBtns = order.map(function (q) {
    var n = save.equipment.filter(function (p) { return !p.hero && p.quality === q; }).length;
    var nextQ = ['common', 'rare', 'epic', 'legend'][['common', 'rare', 'epic', 'legend'].indexOf(q) + 1];
    var can = n >= GD.EQUIP_ECONOMY.CRAFT_COUNT && save.gold >= GD.EQUIP_ECONOMY.CRAFT_GOLD;
    return '<button class="btn small" data-craft="' + q + '"' + (can ? '' : ' disabled') + '>合成' + QUALITY_NAME[nextQ] + '（' + n + '/' + GD.EQUIP_ECONOMY.CRAFT_COUNT + '）</button>';
  }).join('');
  $('bag-tools').innerHTML =
    '<div class="codex-chips">' + qFilters.map(function (f) {
      return '<button class="chip' + (bagFilterQ === f[0] ? ' on' : '') + '" data-bfq="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="codex-chips">' + slotFilters.map(function (f) {
      return '<button class="chip' + (bagFilterSlot === f[0] ? ' on' : '') + '" data-bfs="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="codex-chips sort"><span class="sort-label">排序</span>' + sorts.map(function (s) {
      return '<button class="chip' + (bagSort === s[0] ? ' on' : '') + '" data-bsort="' + s[0] + '">' + s[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="bag-tool-btns">' + craftBtns +
    '<button class="btn small" id="btn-bulk-sell">一键出售</button>' +
    '<button class="btn small" id="btn-bulk-salvage">批量分解</button></div>' +
    '<p class="hint bag-craft-hint">合成：3 件同品质未装备 → 1 件高一品质（' + GD.EQUIP_ECONOMY.CRAFT_GOLD + ' 金币）；批量出售/分解可按品质勾选，已穿戴装备自动排除。</p>';
  document.querySelectorAll('[data-bfq]').forEach(function (el) {
    el.addEventListener('click', function () { bagFilterQ = el.getAttribute('data-bfq'); renderBag(); });
  });
  document.querySelectorAll('[data-bfs]').forEach(function (el) {
    el.addEventListener('click', function () { bagFilterSlot = el.getAttribute('data-bfs'); renderBag(); });
  });
  document.querySelectorAll('[data-bsort]').forEach(function (el) {
    el.addEventListener('click', function () { bagSort = el.getAttribute('data-bsort'); renderBag(); });
  });
  document.querySelectorAll('[data-craft]').forEach(function (el) {
    el.addEventListener('click', function () { craftEquip(el.getAttribute('data-craft')); });
  });
  $('btn-bulk-sell').addEventListener('click', bulkSell);
  $('btn-bulk-salvage').addEventListener('click', bulkSalvage);
  var list = save.equipment.filter(function (p) {
    return (bagFilterQ === 'all' || p.quality === bagFilterQ) && (bagFilterSlot === 'all' || p.slot === bagFilterSlot);
  });
  list.sort(function (a, b) {
    if (bagSort === 'power') return equipPower(b) - equipPower(a);
    if (bagSort === 'lv') return b.lv - a.lv || GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality];
    return GD.QUALITY_ORDER[b.quality] - GD.QUALITY_ORDER[a.quality] || b.lv - a.lv ||
      G.EQUIP.SLOT_ORDER.indexOf(a.slot) - G.EQUIP.SLOT_ORDER.indexOf(b.slot);
  });
  $('bag-grid').innerHTML = list.length
    ? '<div class="bag-grid">' + list.map(bagEquipCellHTML).join('') + '</div>'
    : '<p class="hint">没有符合条件的装备。推图、PK、练手胜利可掉落装备。</p>';
  document.querySelectorAll('[data-bagequip]').forEach(function (el) {
    el.addEventListener('click', function () { openEquipDetail(Number(el.getAttribute('data-bagequip'))); });
  });
}
function renderBagMaterials() {
  $('bag-tools').innerHTML = '';
  var G = GD.GROWTH;
  var items = [
    { ico: '进', name: G.MATERIALS.breakStone, n: save.materials.breakStone, desc: '英雄进阶' },
    { ico: '强', name: G.MATERIALS.enhanceStone, n: save.materials.enhanceStone, desc: '装备强化' },
    { ico: '技', name: G.MATERIALS.skillBook, n: save.materials.skillBook, desc: '技能升级' },
    { ico: '洗', name: G.MATERIALS.refineStone, n: save.materials.refineStone, desc: '装备洗练' },
    { ico: '券', name: '扫荡券', n: save.sweepTickets, desc: '3 星关卡扫荡' },
    { ico: '金', name: '金币', n: save.gold, desc: '升级/召唤/养成' },
    { ico: '钻', name: '钻石', n: save.gem, desc: '钻石召唤/快速战斗' }
  ];
  $('bag-grid').innerHTML = '<div class="bag-grid mat-grid">' + items.map(function (it) {
    return '<div class="mat-cell"><span class="mat-ico">' + it.ico + '</span>' +
      '<div class="mat-name">' + it.name + '</div><div class="mat-count">' + it.n + '</div>' +
      '<div class="mat-desc">' + it.desc + '</div></div>';
  }).join('') + '</div>';
}
function renderBagShards() {
  $('bag-tools').innerHTML = '';
  var list = HEROES.slice().sort(function (a, b) { return heroState(b.id).shards - heroState(a.id).shards; });
  $('bag-grid').innerHTML = '<div class="bag-grid shard-grid">' + list.map(function (h) {
    var st = heroState(h.id);
    var unlocked = isUnlocked(h.id);
    var prog;
    if (!unlocked) prog = '未解锁 · 碎片 ' + st.shards + '/' + GD.GROWTH.STAR_COST[0].shards;
    else if (st.star >= GD.GROWTH.MAX_STAR) prog = '已满星 ★' + st.star;
    else {
      var need = GD.GROWTH.STAR_COST[st.star - 1].shards;
      prog = '★' + st.star + ' · ' + st.shards + '/' + need;
    }
    var pct = (!unlocked || st.star >= GD.GROWTH.MAX_STAR) ? 100
      : Math.min(100, Math.round(st.shards / GD.GROWTH.STAR_COST[st.star - 1].shards * 100));
    return '<div class="shard-cell q-' + h.quality + (unlocked ? '' : ' locked') + '" data-shardhero="' + h.id + '">' +
      spriteImg(h) + '<div class="shard-name">' + shortName(h.name) + '</div>' +
      '<div class="shard-count">碎片 ' + st.shards + '</div>' +
      '<div class="shard-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="shard-prog">' + prog + '</div></div>';
  }).join('') + '</div>';
  document.querySelectorAll('[data-shardhero]').forEach(function (el) {
    el.addEventListener('click', function () { openHeroDetail(el.getAttribute('data-shardhero'), 'bag'); });
  });
}
// 装备详情层：主/副属性、套装效果、强化预览、已装备者；操作：强化/洗练/出售/分解/去穿戴
function openEquipDetail(uid) {
  equipDetailUid = uid;
  renderEquipDetail(uid);
  $('equip-modal').classList.remove('hidden');
}
function closeEquipDetail() {
  equipDetailUid = null;
  $('equip-modal').classList.add('hidden');
}
function renderEquipDetail(uid) {
  var piece = save.equipment.filter(function (p) { return p.uid === uid; })[0];
  if (!piece) { closeEquipDetail(); return; }
  var G = GD.GROWTH;
  var maxLv = GD.equipMaxLv(piece);
  var stats = GD.equipPieceStats(piece);
  var nextStats = piece.lv < maxLv
    ? GD.equipPieceStats({ slot: piece.slot, quality: piece.quality, lv: piece.lv + 1 }) : null;
  var ec = piece.lv < maxLv ? G.EQUIP.ENHANCE_COST[piece.lv] : null;
  var canEnh = ec && save.materials.enhanceStone >= ec.stone && save.gold >= ec.gold;
  function statLine(label, cur, next) {
    if (!cur && !next) return '';
    return '<div class="eq-stat"><span>' + label + '</span><b>' + (cur || 0) + '</b>' +
      (next !== null && next !== undefined && next !== cur ? '<span class="eq-next">→ ' + next + '</span>' : '') + '</div>';
  }
  var subs = piece.subs || [];
  var set = piece.set && G.EQUIP.SETS[piece.set];
  $('equip-body').innerHTML =
    '<div class="eq-head"><span class="hds-ico slot-' + piece.slot + ' eq-ico"></span>' +
    '<div><div class="eq-name qtext-' + piece.quality + '">' + equipName(piece) + ' +' + piece.lv + '</div>' +
    '<div class="eq-meta">' + G.EQUIP.SLOTS[piece.slot] + ' · ' + QUALITY_NAME[piece.quality] + ' · 强化 ' + piece.lv + '/' + maxLv + '</div></div></div>' +
    '<div class="eq-wearer">' + (piece.hero ? '已装备：' + HERO_MAP[piece.hero].name : '未装备') + '</div>' +
    '<div class="eq-stats">' +
    statLine('生命', stats.hp, nextStats && nextStats.hp) +
    statLine('攻击', stats.atk, nextStats && nextStats.atk) +
    statLine('防御', stats.def, nextStats && nextStats.def) +
    statLine('速度', stats.spd, nextStats && nextStats.spd) +
    statLine('暴击率', stats.crit ? stats.crit + '%' : 0, nextStats && nextStats.crit ? nextStats.crit + '%' : null) +
    '</div>' +
    (subs.length
      ? '<div class="eq-subs">' + subs.map(function (s) { return '<div class="eq-sub">' + subText(s) + '</div>'; }).join('') + '</div>'
      : '<p class="hint">暂无副属性，可洗练生成</p>') +
    (set ? '<div class="eq-set"><span class="set-tag set-' + piece.set + '">' + set.name + '</span>' +
      set.bonuses.map(function (b) { return '<div class="eq-set-line">' + b.n + ' 件：' + setBonusText(b) + '</div>'; }).join('') + '</div>' : '') +
    '<div class="result-btns eq-btns">' +
    (ec ? '<button class="btn primary" id="eq-enhance"' + (canEnh ? '' : ' disabled') + '>强化（' + costText(ec, 'enhanceStone') + '）</button>'
      : '<span class="stag claimed">已满强化</span>') +
    '<button class="btn" id="eq-refine">洗练</button>' +
    '<button class="btn" id="eq-sell"' + (piece.hero ? ' disabled title="已装备不可出售"' : '') + '>出售 +' + sellPrice(piece) + '金</button>' +
    '<button class="btn" id="eq-salvage"' + (piece.hero ? ' disabled title="已装备不可分解"' : '') + '>分解</button>' +
    '<button class="btn" id="eq-wear">去穿戴</button>' +
    '<button class="btn" id="eq-close">关闭</button></div>' +
    (piece.hero ? '<p class="hint">已装备的装备不可出售/分解，先在英雄详情卸下。</p>' : '');
  $('eq-close').addEventListener('click', closeEquipDetail);
  var bEnh = $('eq-enhance');
  if (bEnh) bEnh.addEventListener('click', function () { enhancePiece(uid); renderEquipDetail(uid); });
  $('eq-refine').addEventListener('click', function () { openRefine(uid); });
  var bSell = $('eq-sell');
  if (bSell && !piece.hero) bSell.addEventListener('click', function () { closeEquipDetail(); sellPiece(uid); });
  var bSal = $('eq-salvage');
  if (bSal && !piece.hero) bSal.addEventListener('click', function () {
    salvagePiece(uid);
    if (!save.equipment.some(function (p) { return p.uid === uid; })) closeEquipDetail();
  });
  $('eq-wear').addEventListener('click', function () {
    closeEquipDetail();
    if (piece.hero) openHeroDetail(piece.hero, 'bag');
    else { renderHeroes(); showView('heroes'); }
  });
}

// ---------- 成就 ----------
function achStats() {
  var maxStar = 1, maxTier = 0, maxSkillLv = 1;
  HEROES.forEach(function (h) {
    var st = heroState(h.id);
    if (st.star > maxStar) maxStar = st.star;
    if (st.tier > maxTier) maxTier = st.tier;
    if (st.skillLv > maxSkillLv) maxSkillLv = st.skillLv;
  });
  return {
    stageCleared: save.stageCleared,
    unlockedCount: save.unlocked.length,
    maxStar: maxStar, maxTier: maxTier, maxSkillLv: maxSkillLv,
    equipCount: save.equipment.length,
    legendEquipCount: save.equipment.filter(function (p) { return p.quality === 'legend'; }).length,
    summonCount: save.summonCount,
    pkWin: save.pkWin, aiWin: save.aiWin,
    accountLv: save.account.lv,
    signinDays: save.signin.day
  };
}
function achStatus(a, stats) {
  var cur = stats[a.stat] || 0;
  return { cur: cur, done: cur >= a.target, claimed: !!save.achievements.claimed[a.id] };
}
function claimableAchCount() {
  var stats = achStats();
  return GD.ACHIEVEMENTS.filter(function (a) {
    var s = achStatus(a, stats);
    return s.done && !s.claimed;
  }).length;
}
function renderAchievements() {
  renderTop();
  var stats = achStats();
  var claimedCount = GD.ACHIEVEMENTS.filter(function (a) { return save.achievements.claimed[a.id]; }).length;
  $('ach-summary').textContent = '已完成 ' + claimedCount + ' / ' + GD.ACHIEVEMENTS.length + ' 个成就';
  $('ach-list').innerHTML = GD.ACH_CATEGORIES.map(function (cat) {
    var items = GD.ACHIEVEMENTS.filter(function (a) { return a.cat === cat.id; });
    return '<h3 class="sub-title">' + cat.name + '</h3>' + items.map(function (a) {
      var s = achStatus(a, stats);
      var btn = s.claimed ? '<span class="stag claimed">已领取</span>'
        : (s.done ? '<button class="btn small primary" data-ach-claim="' + a.id + '">领取</button>'
          : '<span class="stag todo">' + Math.min(s.cur, a.target) + '/' + a.target + '</span>');
      return '<div class="task-item' + (s.claimed ? ' ach-done' : '') + '"><div><div class="tname">' + a.name + '</div>' +
        '<div class="treward">' + a.desc + ' · 奖励：' + rewardText(a.reward) + '</div></div>' + btn + '</div>';
    }).join('');
  }).join('');
  document.querySelectorAll('[data-ach-claim]').forEach(function (el) {
    el.addEventListener('click', function () {
      var id = el.getAttribute('data-ach-claim');
      var a = GD.ACHIEVEMENTS.filter(function (x) { return x.id === id; })[0];
      if (!a || save.achievements.claimed[id]) return;
      if ((achStats()[a.stat] || 0) < a.target) return;
      save.achievements.claimed[id] = true;
      ['breakStone', 'enhanceStone', 'skillBook', 'refineStone'].forEach(function (k) {
        if (a.reward[k]) save.materials[k] += a.reward[k];
      });
      addCurrency(a.reward.gold, a.reward.gem);
      persist();
      renderAchievements();
      refreshDots();
    });
  });
}
$('act-ach').addEventListener('click', function () { renderAchievements(); showView('achievements'); });

$('hero-back').addEventListener('click', function () {
  if (detailReturnTo === 'home') { renderHome(); showView('home'); }
  else if (detailReturnTo === 'bag') { renderBag(); showView('bag'); }
  else { renderHeroes(); showView('heroes'); }
});
$('hero-prev').addEventListener('click', function () {
  var order = detailOrder();
  var i = order.indexOf(detailHeroId);
  openHeroDetail(order[(i - 1 + order.length) % order.length], detailReturnTo);
});
$('hero-next').addEventListener('click', function () {
  var order = detailOrder();
  var i = order.indexOf(detailHeroId);
  openHeroDetail(order[(i + 1) % order.length], detailReturnTo);
});
$('bag-back').addEventListener('click', function () {
  if (bagReturnTo === 'hero' && detailHeroId) { renderHeroDetail(); showView('hero'); }
  else { renderHeroes(); showView('heroes'); }
});
$('btn-heroes-bag').addEventListener('click', function () { openBag('heroes'); });
$('equip-modal').addEventListener('click', function (e) { if (e.target === this) closeEquipDetail(); });

// ---------- 世界聊天 ----------
var CHAT_SEEN_KEY = 'xinghui-chat-seen';
var chatState = { messages: [], online: 0, open: false, unread: 0, lastId: 0 };
try { chatState.lastId = Math.max(0, Math.floor(Number(localStorage.getItem(CHAT_SEEN_KEY))) || 0); } catch (e) {}
// 红点唯一数据源：未读数 > 0 才亮（修复「读完还亮/有新消息不亮」：所有路径都走这里同步）
function syncChatDot() {
  var el = $('dot-chat');
  if (el) el.classList.toggle('hidden', !(chatState.unread > 0));
}
// 标记已读：已读位点推进到当前最大消息 id 并持久化（重连/重进不丢）
function markChatSeen() {
  chatState.messages.forEach(function (m) { if (m.id && m.id > chatState.lastId) chatState.lastId = m.id; });
  chatState.unread = 0;
  try { localStorage.setItem(CHAT_SEEN_KEY, String(chatState.lastId)); } catch (e) {}
  syncChatDot();
}
function countChatUnread() {
  return chatState.messages.filter(function (m) {
    return m.id && m.id > chatState.lastId && m.code !== save.friendCode && !m.sys;
  }).length;
}
function chatTimeStr(ts) {
  var d = new Date(ts);
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function chatMsgHTML(m) {
  if (m.sys) return '<div class="chat-msg sys"><span class="chat-sys">' + escHTML(m.text) + '</span></div>';
  var isMe = m.code === save.friendCode;
  var isFriend = social.friends.some(function (f) { return f.code === m.code; });
  var av = (m.avatarHero && HERO_MAP[m.avatarHero]) ? '<span class="chat-av">' + headImgHTML(m.avatarHero) + '</span>' : '';
  return '<div class="chat-msg' + (isMe ? ' me' : '') + '">' +
    '<div class="chat-meta">' + av + '<span class="chat-name" data-chat-code="' + escHTML(m.code) + '">' + escHTML(m.name) + '</span>' +
    '<span class="chat-lv">Lv.' + (m.accountLv || 1) + '</span>' +
    (isFriend ? '<span class="rank-friend-tag">好友</span>' : '') +
    '<span class="chat-time">' + chatTimeStr(m.ts) + '</span></div>' +
    '<div class="chat-text">' + escHTML(m.text) + '</div></div>';
}
function renderChatList(scrollBottom) {
  var list = $('chat-list');
  list.innerHTML = chatState.messages.map(chatMsgHTML).join('');
  wireChatNames(list);
  if (scrollBottom) list.scrollTop = list.scrollHeight;
}
function wireChatNames(root) {
  root.querySelectorAll('[data-chat-code]').forEach(function (el) {
    el.addEventListener('click', function () {
      var code = el.getAttribute('data-chat-code');
      if (!code) return;
      var entry = null;
      if (rankState.data && rankState.data.top) {
        entry = rankState.data.top.filter(function (e) { return e.code === code; })[0] || null;
      }
      if (!entry) {
        var m = chatState.messages.filter(function (x) { return x.code === code; })[0] || {};
        entry = {
          code: code, name: m.name || '无名旅者', accountLv: m.accountLv || 1,
          teamPower: 0, stageCleared: 0, pkWin: 0, online: true,
          isFriend: social.friends.some(function (f) { return f.code === code; }), team: null, teamLevels: {}
        };
      }
      openRankPlayer(entry);
    });
  });
}
function onChatMessage(m) {
  chatState.messages.push(m);
  if (chatState.messages.length > 100) chatState.messages.splice(0, chatState.messages.length - 100);
  var list = $('chat-list');
  var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  var div = document.createElement('div');
  div.innerHTML = chatMsgHTML(m);
  while (div.firstChild) list.appendChild(div.firstChild);
  wireChatNames(list);
  if (chatState.open) {
    if (nearBottom || m.code === save.friendCode) { list.scrollTop = list.scrollHeight; $('chat-new-pill').classList.add('hidden'); markChatSeen(); }
    else { $('chat-new-pill').classList.remove('hidden'); if (m.code !== save.friendCode) chatState.unread++; syncChatDot(); }
  } else if (m.code !== save.friendCode) {
    chatState.unread++;
    syncChatDot();
  }
}
function updateChatOnline() { $('chat-online').textContent = '在线 ' + chatState.online; }
function openChat() {
  chatState.open = true;
  $('chat-panel').classList.remove('hidden');
  $('chat-new-pill').classList.add('hidden');
  renderChatList(true);
  markChatSeen(); // 点开面板即清未读
  updateChatOnline();
  if (!ws || ws.readyState !== 1) $('chat-hint').textContent = '连接中…';
}
function closeChat() {
  chatState.open = false;
  $('chat-panel').classList.add('hidden');
}
function sendChat() {
  var input = $('chat-input');
  var text = input.value.trim();
  if (!text) return;
  if (!ws || ws.readyState !== 1) { $('chat-hint').textContent = '尚未连接服务器'; return; }
  wsSend({ type: 'chat_send', text: text });
  input.value = '';
  $('chat-hint').textContent = '';
}
$('act-chat').addEventListener('click', openChat);
$('chat-close').addEventListener('click', closeChat);
$('chat-send').addEventListener('click', sendChat);
$('chat-input').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') sendChat(); });
$('chat-new-pill').addEventListener('click', function () {
  var list = $('chat-list');
  list.scrollTop = list.scrollHeight;
  $('chat-new-pill').classList.add('hidden');
  markChatSeen();
});
$('chat-list').addEventListener('scroll', function () {
  var list = $('chat-list');
  if (list.scrollHeight - list.scrollTop - list.clientHeight < 40) { $('chat-new-pill').classList.add('hidden'); markChatSeen(); }
});

// ---------- 账号系统（登录/注册/云存档同步） ----------
// 冲突策略：进度评分（推图/等级/星数/英雄等级/收集/PK胜场，单调不减）取高者，相同取 updatedAt 较新者。
var cloudTimer = null;
var lastSyncAt = 0;
var pendingServerSave = null;
var suppressUpload = false;
function loadAuth() {
  try { var a = JSON.parse(localStorage.getItem(AUTH_KEY)); if (a && a.token) return a; } catch (e) {}
  return { token: null, username: null, friendCode: null };
}
function saveAuth() { localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); }
function apiCall(path, method, body) {
  var opts = { method: method || 'GET', headers: { 'Content-Type': 'application/json' } };
  if (auth.token) opts.headers.Authorization = 'Bearer ' + auth.token;
  if (body !== undefined) opts.body = JSON.stringify(body);
  return fetch(path, opts).then(function (r) {
    return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: {} }; });
  });
}
function progressScore(s) {
  if (!s || typeof s !== 'object') return -1;
  var heroLvSum = 0, heroStarSum = 0;
  if (s.heroes) Object.keys(s.heroes).forEach(function (id) {
    var h = s.heroes[id];
    heroLvSum += Math.max(0, Math.floor(Number(h && h.lv)) || 0);
    heroStarSum += Math.max(0, Math.min(10, Math.floor(Number(h && h.star)) || 0));
  });
  var stars = 0;
  if (Array.isArray(s.stageStars)) s.stageStars.forEach(function (v) { stars += Math.max(0, Math.min(3, Math.floor(Number(v)) || 0)); });
  return (Math.max(0, Math.floor(Number(s.stageCleared)) || 0)) * 100000
    + (Math.max(0, Math.floor(Number(s.account && s.account.lv)) || 0)) * 1000
    + stars * 100 + heroLvSum * 10 + heroStarSum * 10
    + (Array.isArray(s.unlocked) ? s.unlocked.length : 0) * 50
    + (Math.max(0, Math.floor(Number(s.pkWin)) || 0));
}
function scheduleCloudUpload() {
  if (!auth.token || suppressUpload) return;
  if (cloudTimer) clearTimeout(cloudTimer);
  cloudTimer = setTimeout(uploadSave, 3000);
}
function uploadSave() {
  if (!auth.token) return Promise.resolve();
  return apiCall('/api/save', 'POST', { save: save, saveAt: save.updatedAt || Date.now() }).then(function (r) {
    if (r.status === 401) { onAuthExpired(); return; }
    if (r.body && r.body.ok) {
      lastSyncAt = Date.now();
      if (!r.body.accepted && r.body.save) adoptServerSave(r.body.save, r.body.saveAt);
    }
  }).catch(function () {});
}
function adoptServerSave(serverSave, serverAt) {
  if (!serverSave || !Array.isArray(serverSave.team)) return;
  if (battleState && !battleState.done) { pendingServerSave = { save: serverSave, at: serverAt }; return; }
  applyServerSave(serverSave);
}
function applyServerSave(serverSave) {
  migrateSave(serverSave);
  if (auth.friendCode) serverSave.friendCode = auth.friendCode;
  try { localStorage.setItem(SAVE_KEY + '-backup', JSON.stringify(save)); } catch (e) {} // 采用云档前备份本地档
  save = serverSave;
  suppressUpload = true;
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  suppressUpload = false;
  renderTop();
  renderHome();
  sendRegister();
  maybeShowDeployTrimNotice();
}
// 上阵上限 5 人迁移提示（一次性）：存量 6 人预设已自动保留前 5 人
function maybeShowDeployTrimNotice() {
  if (!save.deployTrimNotice) return;
  save.deployTrimNotice = 0; save.deployTrimNoticeShown = 1; persist();
  setTimeout(function () {
    alert('上阵人数已对齐官方改为 5 人。\n你的预设阵型中超出 5 人的英雄已自动下阵（英雄与养成数据不受影响），请到阵容页重新调整布阵。');
  }, 600);
}
function decideSync(serverSave, serverAt) {
  if (!serverSave) return 'local';
  var ls = progressScore(save), ss = progressScore(serverSave);
  if (ss > ls) return 'server';
  if (ls > ss) return 'local';
  return (serverAt || 0) >= (save.updatedAt || 0) ? 'server' : 'local';
}
function afterAuth(resp) {
  auth = { token: resp.token, username: resp.username, friendCode: resp.friendCode };
  saveAuth();
  localStorage.removeItem(GUEST_ACK_KEY);
  if (resp.friendCode && save.friendCode !== resp.friendCode) save.friendCode = resp.friendCode;
  if (decideSync(resp.save, resp.saveAt) === 'server') applyServerSave(resp.save);
  else { persist(); uploadSave(); }
  updateAccountChip();
  sendRegister();
}
function onAuthExpired() {
  auth = { token: null, username: null, friendCode: null };
  saveAuth();
  updateAccountChip();
  if ($('view-battle').classList.contains('hidden')) {
    alert('登录已过期，请重新登录（本地存档不受影响）');
    showAuthScreen('login');
  }
}
function updateAccountChip() {
  var chip = $('btn-account');
  if (!chip) return;
  if (auth.token && auth.username) { chip.textContent = auth.username; chip.classList.add('logged'); }
  else { chip.textContent = '游客'; chip.classList.remove('logged'); }
}
function escHtml(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// 登录页
var authMode = 'login';
function setAuthMode(m) {
  authMode = m;
  $('auth-tab-login').classList.toggle('on', m === 'login');
  $('auth-tab-register').classList.toggle('on', m === 'register');
  $('auth-submit').textContent = m === 'login' ? '登录' : '注册';
  $('auth-err').textContent = '';
}
function showAuthScreen(mode) {
  setAuthMode(mode || 'login');
  $('auth-recovery').classList.add('hidden');
  $('auth-recovery-show').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
}
function hideAuthScreen() { $('auth-screen').classList.add('hidden'); renderHome(); }
function authErr(t) { $('auth-err').textContent = t || ''; }
function submitAuth() {
  var u = $('auth-username').value.trim();
  var p = $('auth-password').value;
  if (!u || !p) { authErr('请输入用户名和密码'); return; }
  authErr('');
  $('auth-submit').disabled = true;
  var body = { username: u, password: p };
  if (authMode === 'register') { body.friendCode = save.friendCode; body.uid = save.uid; }
  apiCall(authMode === 'login' ? '/api/login' : '/api/register', 'POST', body).then(function (r) {
    $('auth-submit').disabled = false;
    if (!r.body || !r.body.ok) { authErr((r.body && r.body.msg) || '请求失败，请重试'); return; }
    if (authMode === 'register') {
      $('auth-recovery-code').textContent = r.body.recoveryCode || '';
      $('auth-recovery-show').classList.remove('hidden');
      window.__pendingAuth = r.body;
    } else {
      afterAuth(r.body);
      hideAuthScreen();
    }
  }).catch(function () { $('auth-submit').disabled = false; authErr('网络错误，请重试'); });
}
function submitRecovery() {
  var u = $('auth-username').value.trim();
  var code = $('auth-rec-code').value.trim();
  var np = $('auth-rec-newpw').value;
  if (!u || !code || !np) { authErr('请填写用户名、恢复码和新密码'); return; }
  apiCall('/api/reset-password', 'POST', { username: u, recoveryCode: code, newPassword: np }).then(function (r) {
    if (r.body && r.body.ok) {
      authErr('');
      alert('密码已重置，请用新密码登录。\n新恢复码（旧码已失效，请保存）：\n' + (r.body.recoveryCode || ''));
      $('auth-recovery').classList.add('hidden');
      setAuthMode('login');
    } else authErr((r.body && r.body.msg) || '重置失败');
  }).catch(function () { authErr('网络错误，请重试'); });
}
// 开源素材致谢（均为 CC0，署名非强制，列名致谢；详见仓库 ref/vfx/LICENSES.md）
var CREDITS_HTML = '<div class="account-note" style="margin-top:10px">特效与音效素材（CC0 开源）：Kenney（粒子纹理/界面音效）· BenHickling（爆炸序列帧）· StumpyStrust（爆炸序列帧）· Cethiel（斩击序列帧）· GameProgrammingSlave（护盾/爆发）· wreaderror（闪电）。英雄形象为 AI 生成原创形象。</div>';
// 账号弹窗
// ---------- 设置（默认战斗倍速等，随存档云同步） ----------
function settingsHTML() {
  var cur = (save.settings && save.settings.battleSpeed) || 1;
  var chips = [1, 2, 4].map(function (v) {
    return '<button class="chip' + (cur === v ? ' on' : '') + '" data-speed-set="' + v + '">' + v + 'x</button>';
  }).join('');
  return '<div class="settings-box"><div class="settings-title">设置</div>' +
    '<div class="account-row"><span class="k">默认战斗倍速</span><span class="v settings-chips">' + chips + '</span></div>' +
    '<div class="account-note">战斗中点「速度」按钮切换也会自动记住。</div></div>';
}
function wireSettings() {
  document.querySelectorAll('[data-speed-set]').forEach(function (el) {
    el.addEventListener('click', function () {
      save.settings.battleSpeed = Number(el.getAttribute('data-speed-set'));
      persist();
      renderAccount();
    });
  });
}
function openAccount() { renderAccount(); $('account-modal').classList.remove('hidden'); }
function renderAccount() {
  var body = $('account-body');
  if (!auth.token) {
    body.innerHTML =
      '<div class="account-row"><span class="k">状态</span><span class="v">游客（本地存档）</span></div>' +
      '<div class="account-row"><span class="k">好友码</span><span class="v">' + save.friendCode + '</span></div>' +
      '<div class="account-note">注册账号后，当前进度与好友码会绑定到账号并云端同步，换设备登录即可恢复，好友关系不变。</div>' +
      '<div class="account-btns"><button class="btn primary" id="acc-login">登录 / 注册（绑定当前进度）</button></div>' + settingsHTML() + CREDITS_HTML;
    $('acc-login').addEventListener('click', function () { $('account-modal').classList.add('hidden'); showAuthScreen('register'); });
    wireSettings();
    return;
  }
  var syncTxt = lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : '尚未同步';
  body.innerHTML =
    '<div class="account-row"><span class="k">账号</span><span class="v">' + escHtml(auth.username) + '</span></div>' +
    '<div class="account-row"><span class="k">好友码</span><span class="v">' + save.friendCode + '</span></div>' +
    '<div class="account-row"><span class="k">云存档</span><span class="v">已开启 · ' + syncTxt + '</span></div>' +
    '<div class="account-btns">' +
    '<button class="btn primary" id="acc-sync">立即同步</button>' +
    '<button class="btn" id="acc-chpw">修改密码</button>' +
    '<button class="btn" id="acc-rec">重新生成恢复码</button>' +
    '<button class="btn" id="acc-logout">退出登录</button></div>' +
    '<div class="account-note">存档变更会自动上传；多设备冲突时取进度较高的一方。</div>' + settingsHTML() + CREDITS_HTML;
  wireSettings();
  $('acc-sync').addEventListener('click', function () {
    apiCall('/api/save', 'GET').then(function (r) {
      if (r.status === 401) { onAuthExpired(); return; }
      if (r.body && r.body.ok) {
        if (decideSync(r.body.save, r.body.saveAt) === 'server') { adoptServerSave(r.body.save, r.body.saveAt); alert('已同步云端存档'); }
        else uploadSave().then(function () { alert('本地存档已上传'); });
        renderAccount();
      }
    }).catch(function () { alert('网络错误'); });
  });
  $('acc-chpw').addEventListener('click', function () {
    var old = prompt('输入旧密码'); if (!old) return;
    var np = prompt('输入新密码（至少 6 位）'); if (!np) return;
    apiCall('/api/change-password', 'POST', { oldPassword: old, newPassword: np }).then(function (r) {
      alert(r.body && r.body.ok ? '密码已修改（其他设备已下线）' : ((r.body && r.body.msg) || '修改失败'));
    }).catch(function () { alert('网络错误'); });
  });
  $('acc-rec').addEventListener('click', function () {
    var pw = prompt('输入当前密码以生成新恢复码'); if (!pw) return;
    apiCall('/api/recovery/regenerate', 'POST', { password: pw }).then(function (r) {
      if (r.body && r.body.ok) alert('新恢复码（请保存，旧恢复码失效）：\n' + r.body.recoveryCode);
      else alert((r.body && r.body.msg) || '生成失败');
    }).catch(function () { alert('网络错误'); });
  });
  $('acc-logout').addEventListener('click', function () {
    apiCall('/api/logout', 'POST', {}).catch(function () {});
    auth = { token: null, username: null, friendCode: null };
    saveAuth();
    updateAccountChip();
    sendRegister();
    renderAccount();
    alert('已退出登录，本地存档保留，可继续游客游玩');
  });
}
function authBoot() {
  updateAccountChip();
  if (auth.token) {
    apiCall('/api/save', 'GET').then(function (r) {
      if (r.status === 401) {
        auth = { token: null, username: null, friendCode: null };
        saveAuth();
        updateAccountChip();
        showAuthScreen('login');
        return;
      }
      if (r.body && r.body.ok) {
        auth.username = r.body.username;
        auth.friendCode = r.body.friendCode;
        saveAuth();
        if (save.friendCode !== r.body.friendCode) save.friendCode = r.body.friendCode;
        if (decideSync(r.body.save, r.body.saveAt) === 'server') applyServerSave(r.body.save);
        else uploadSave();
        updateAccountChip();
        sendRegister();
      }
    }).catch(function () {});
  } else if (!localStorage.getItem(GUEST_ACK_KEY)) {
    showAuthScreen('login');
  }
}
$('auth-tab-login').addEventListener('click', function () { setAuthMode('login'); });
$('auth-tab-register').addEventListener('click', function () { setAuthMode('register'); });
$('auth-submit').addEventListener('click', submitAuth);
$('auth-guest').addEventListener('click', function () { localStorage.setItem(GUEST_ACK_KEY, '1'); hideAuthScreen(); });
$('auth-forgot').addEventListener('click', function () { $('auth-recovery').classList.toggle('hidden'); });
$('auth-rec-submit').addEventListener('click', submitRecovery);
$('auth-recovery-ok').addEventListener('click', function () {
  if (window.__pendingAuth) { afterAuth(window.__pendingAuth); window.__pendingAuth = null; }
  hideAuthScreen();
});
$('auth-password').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitAuth(); });
$('btn-account').addEventListener('click', openAccount);
$('act-account').addEventListener('click', openAccount);

// ---------- 意见反馈 ----------
var fbCategory = 'bug';
$('act-feedback').addEventListener('click', function () {
  $('fb-tip').textContent = '';
  $('feedback-modal').classList.remove('hidden');
});
$('fb-close').addEventListener('click', function () { $('feedback-modal').classList.add('hidden'); });
$('fb-cats').addEventListener('click', function (e) {
  var b = e.target.closest('.fb-cat');
  if (!b) return;
  fbCategory = b.getAttribute('data-cat');
  Array.prototype.forEach.call(this.querySelectorAll('.fb-cat'), function (x) { x.classList.toggle('sel', x === b); });
});
$('fb-content').addEventListener('input', function () { $('fb-count').textContent = this.value.length; });
$('fb-submit').addEventListener('click', function () {
  var content = $('fb-content').value.trim();
  if (!content) { $('fb-tip').textContent = '请先写点内容再提交'; return; }
  var btn = this;
  btn.disabled = true;
  $('fb-tip').textContent = '提交中…';
  apiCall('/api/feedback', 'POST', {
    category: fbCategory,
    content: content,
    contact: $('fb-contact').value.trim(),
    friendCode: save.friendCode || '',
    nickname: save.name || '',
    clientVersion: ART_V
  }).then(function (r) {
    btn.disabled = false;
    if (r.body && r.body.ok) {
      $('fb-tip').textContent = '已收到，感谢反馈！我们会定期查看并改进。';
      $('fb-content').value = '';
      $('fb-count').textContent = '0';
      setTimeout(function () { $('feedback-modal').classList.add('hidden'); }, 1200);
    } else {
      $('fb-tip').textContent = (r.body && r.body.msg) || '提交失败，请稍后再试';
    }
  }).catch(function () {
    btn.disabled = false;
    $('fb-tip').textContent = '网络异常，提交失败，请稍后再试';
  });
});
$('account-close').addEventListener('click', function () { $('account-modal').classList.add('hidden'); });
// 关页面前立即 flush 云存档（防抖窗口内最后操作不丢）
window.addEventListener('pagehide', function () {
  if (!auth.token) return;
  try {
    fetch('/api/save', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token },
      body: JSON.stringify({ save: save, saveAt: save.updatedAt || Date.now() })
    });
  } catch (e) {}
});

// ---------- 初始化 ----------
renderHome();
showView('home');
// 上阵上限 5 人迁移提示（一次性）：存量 6 人预设已自动保留前 5 人
maybeShowDeployTrimNotice();
connectWs(); // 好友系统常驻连接（注册好友码 + 在线状态 + 申请/邀请推送）
authBoot();
})();
