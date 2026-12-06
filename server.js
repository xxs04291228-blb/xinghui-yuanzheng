'use strict';
// 星辉远征 - 放置回合制卡牌 RPG 服务器
// 静态页面 + WebSocket 联机 PK（房间码 / 快速匹配），战斗由服务器统一模拟
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Battle = require('./shared/battle.js');
const GameData = require('./shared/heroes.js');

const PORT = process.env.PORT || 8788;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SOCIAL_FILE = path.join(DATA_DIR, 'social.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  // GM 后台路由（独立于游戏静态资源；页面本身无密钥，接口全部验 session token）
  if (urlPath === '/gm' || urlPath.startsWith('/gm/')) { handleGm(req, res, urlPath); return; }
  // 账号系统 API（注册/登录/云存档）
  if (urlPath.startsWith('/api/')) { handleApi(req, res, urlPath); return; }
  if (urlPath === '/') urlPath = '/index.html';
  let base = PUBLIC_DIR;
  let rel = urlPath;
  if (urlPath.startsWith('/shared/')) {
    base = SHARED_DIR;
    rel = urlPath.slice('/shared/'.length);
  }
  const filePath = path.normalize(path.join(base, rel));
  if (!filePath.startsWith(base)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(filePath);
    const cc = ext === '.html' ? 'no-store, no-cache, must-revalidate' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cc });
    res.end(data);
  });
});

// ---------- 好友系统（JSON 落盘） ----------
// 存储结构：players {code: {code, uid, name, accountLv, createdAt, lastSeen}}
// friends {code: [code...]}（双向）、requests {code: [{from, ts}]}（待处理申请）
// gifts {code: [{from, gold, ts, claimed}]}、giftSent {code: {date: [code...]}}
const GIFT_GOLD = 20;            // 每份赠礼金币（系统出资）
const GIFT_DAILY_SEND_MAX = 10;  // 每人每日最多赠送份数（且每位好友每日 1 份）

function emptySocial() {
  return { players: {}, friends: {}, requests: {}, gifts: {}, giftSent: {} };
}
function loadSocial() {
  try {
    const raw = JSON.parse(fs.readFileSync(SOCIAL_FILE, 'utf8'));
    const s = emptySocial();
    if (raw && typeof raw === 'object') {
      ['players', 'friends', 'requests', 'gifts', 'giftSent'].forEach(k => {
        if (raw[k] && typeof raw[k] === 'object') s[k] = raw[k];
      });
    }
    return s;
  } catch (e) {
    return emptySocial();
  }
}
const social = loadSocial();
let socialSaveTimer = null;
function saveSocial() {
  if (socialSaveTimer) return;
  socialSaveTimer = setTimeout(() => {
    socialSaveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = SOCIAL_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(social));
      fs.renameSync(tmp, SOCIAL_FILE);
    } catch (e) {
      console.error('social save failed:', e.message);
    }
  }, 250);
}
function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function friendListOf(code) {
  if (!Array.isArray(social.friends[code])) social.friends[code] = [];
  return social.friends[code];
}
function requestListOf(code) {
  if (!Array.isArray(social.requests[code])) social.requests[code] = [];
  return social.requests[code];
}
function giftListOf(code) {
  if (!Array.isArray(social.gifts[code])) social.gifts[code] = [];
  return social.gifts[code];
}
function giftSentTodayOf(code) {
  const rec = social.giftSent[code];
  if (!rec || typeof rec !== 'object') return [];
  const list = rec[todayStr()];
  return Array.isArray(list) ? list : [];
}
function pubPlayer(code) {
  const p = social.players[code];
  if (!p) return { code, name: '无名旅者', accountLv: 1, online: false, avatarHero: null };
  return {
    code, name: p.name, accountLv: p.accountLv || 1, online: onlineByCode.has(code),
    avatarHero: (p.rank && p.rank.avatarHero) || null
  };
}
function socialSnapshot(code) {
  return {
    friends: friendListOf(code).filter(c => social.players[c]).map(pubPlayer),
    requests: requestListOf(code).filter(r => social.players[r.from]).map(r => ({ from: pubPlayer(r.from), ts: r.ts })),
    gifts: giftListOf(code).filter(g => !g.claimed).map(g => ({ from: pubPlayer(g.from), gold: g.gold, ts: g.ts })),
    giftSentToday: giftSentTodayOf(code).slice()
  };
}
function pushSnapshot(code) {
  const p = onlineByCode.get(code);
  if (p) send(p.ws, Object.assign({ type: 'friend_list' }, socialSnapshot(code)));
}
function notifyPresence(code, online) {
  friendListOf(code).forEach(fc => {
    const fp = onlineByCode.get(fc);
    if (fp) send(fp.ws, { type: 'friend_presence', code, online });
  });
}
function addFriendPair(a, b) {
  const la = friendListOf(a), lb = friendListOf(b);
  if (!la.includes(b)) la.push(b);
  if (!lb.includes(a)) lb.push(a);
}
function removeFriendPair(a, b) {
  social.friends[a] = friendListOf(a).filter(c => c !== b);
  social.friends[b] = friendListOf(b).filter(c => c !== a);
}

// ---------- 账号等级动态钳制（等级无上限改版，Opus 评审）----------
// 按注册天数估算满额玩家可达等级：上限 = max(20, L(1.5 × 日经验 × (天数+1) + 一次性宽限))，绝对安全上限 999。
// 固定上限（如 200）对新号形同虚设；动态上限在注册 100 天时约 Lv67，同期满额玩家约 Lv59，作弊空间约 8 级。
const ACCOUNT_EXP_PER_DAY = 1087;   // 满通关玩家日账号经验估算
const ACCOUNT_EXP_BONUS = 5000;     // 一次性经验来源（活动/GM 发放）宽限
const CUM_EXP_TABLE = (() => {
  const t = [0]; // t[lv-1] = 升到 lv 级所需累计经验
  let sum = 0;
  for (let lv = 1; lv < 999; lv++) { sum += GameData.accountExpNeed(lv); t.push(sum); }
  return t;
})();
function levelForCumExp(e) {
  let lo = 1, hi = CUM_EXP_TABLE.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (CUM_EXP_TABLE[mid - 1] <= e) lo = mid; else hi = mid - 1;
  }
  return lo;
}
function accountLvCapFor(rec) {
  const created = (rec && rec.createdAt) || Date.now();
  const days = Math.max(0, Math.floor((Date.now() - created) / 86400000));
  const budget = 1.5 * ACCOUNT_EXP_PER_DAY * (days + 1) + ACCOUNT_EXP_BONUS;
  return Math.max(20, Math.min(999, levelForCumExp(budget)));
}

// ---------- 排行榜（客户端上报快照，服务端聚合排序） ----------
// 玩家档案扩展字段 rec.rank：{ accountExp, stageCleared, totalStars, teamPower,
//   pkWin, pkTotal, heroCount, team(9格), teamLevels, avatarHero, clamped }
// 防作弊：所有数值钳制到合法上限；战力上限按「该玩家有效等级下满养成最强 5 人」公式计算
// （有效等级 = min(上报账号等级, 动态钳制上限)），超限截断并标记 clamped。
// 2026-12-02 上阵上限 6→5 后钳制同步改 5 人（老玩家上报战力自然按 5 人队计算，无需过渡）。
function maxTeamPowerAt(effLv) {
  // 上限估算含满配副属性与力量套装（战力公式对攻击权重最高）；取两种副属性组合的最大值
  const subSets = [
    [{ k: 'atkPct', v: 6 }, { k: 'hpPct', v: 6 }, { k: 'defPct', v: 6 }],
    [{ k: 'atkPct', v: 6 }, { k: 'crit', v: 6 }, { k: 'critDmg', v: 12 }]
  ];
  let best = 0;
  for (const maxSubs of subSets) {
    const maxGrowth = {
      star: GameData.GROWTH.MAX_STAR, tier: GameData.GROWTH.MAX_TIER, skillLv: GameData.GROWTH.MAX_SKILL_LV,
      soulLv: GameData.SOUL.MAX_LV, soulOn: true, // 满级专属魂器战力计入钳制上限
      equip: GameData.GROWTH.EQUIP.SLOT_ORDER.map(slot => ({
        slot, quality: 'legend', lv: GameData.GROWTH.EQUIP.MAX_LV, set: 'might', subs: maxSubs
      }))
    };
    const powers = GameData.HEROES.map(h => GameData.unitPowerOf(GameData.calcStats(h, {
      lv: effLv, accountLv: effLv, growth: maxGrowth
    }))).sort((a, b) => b - a);
    best = Math.max(best, Math.ceil(powers.slice(0, Battle.MAX_DEPLOY).reduce((s, v) => s + v, 0)));
  }
  // 更高等级加 2% 浮点容差
  return effLv > 20 ? Math.ceil(best * 1.02) : best;
}
const RANK_BOARDS = ['power', 'level', 'stage', 'pk', 'boss'];
function rankClampInt(v, min, max, flag) {
  const n = Math.floor(Number(v));
  if (!isFinite(n)) { flag.clamped = true; return min; }
  if (n < min || n > max) flag.clamped = true;
  return Math.max(min, Math.min(max, n));
}
function sanitizeRank(raw, effLv) {
  if (!raw || typeof raw !== 'object') return null;
  effLv = Math.max(1, Math.floor(Number(effLv)) || 1);
  const flag = { clamped: false };
  const stageCleared = rankClampInt(raw.stageCleared, 0, 1000, flag); // 无限关卡：推图榜上限 1000
  const pkWin = rankClampInt(raw.pkWin, 0, 100000, flag);
  let pkTotal = rankClampInt(raw.pkTotal, 0, 100000, flag);
  if (pkTotal < pkWin) { pkTotal = pkWin; flag.clamped = true; }
  const team9 = Battle.normalizeTeam(Array.isArray(raw.team) ? raw.team : []) ||
    [null, null, null, null, null, null, null, null, null];
  const seen = {};
  let teamCount = 0;
  const team = team9.map(id => {
    if (!id || !GameData.HERO_MAP[id] || seen[id]) return null;
    if (teamCount >= Battle.MAX_DEPLOY) { flag.clamped = true; return null; } // 老客户端 6 人上报按格位截断
    seen[id] = true; teamCount++;
    return id;
  });
  return {
    accountExp: rankClampInt(raw.accountExp, 0, 2000000, flag),
    stageCleared,
    totalStars: rankClampInt(raw.totalStars, 0, stageCleared * 3, flag),
    teamPower: rankClampInt(raw.teamPower, 0, maxTeamPowerAt(effLv), flag),
    pkWin, pkTotal,
    heroCount: rankClampInt(raw.heroCount, 0, GameData.HEROES.length, flag),
    team,
    teamLevels: sanitizeLevels(team, raw.teamLevels, effLv),
    avatarHero: (raw.avatarHero && GameData.HERO_MAP[raw.avatarHero]) ? raw.avatarHero : null,
    clamped: flag.clamped
  };
}
function applyRank(rec, raw) {
  const effLv = Math.min(rec.accountLv || 1, accountLvCapFor(rec));
  const r = sanitizeRank(raw, effLv);
  if (!r) return;
  rec.rank = r;
  rec.rankAt = Date.now();
}
function pubRank(code, requesterCode) {
  const p = social.players[code];
  const r = p.rank || {};
  const bp = (typeof bossState !== 'undefined' && bossState && bossState.players[code]) || null;
  return {
    code, name: p.name || '无名旅者', accountLv: p.accountLv || 1, online: onlineByCode.has(code),
    accountExp: r.accountExp || 0, stageCleared: r.stageCleared || 0, totalStars: r.totalStars || 0,
    teamPower: r.teamPower || 0, pkWin: r.pkWin || 0, pkTotal: r.pkTotal || 0, heroCount: r.heroCount || 0,
    team: r.team || [], teamLevels: r.teamLevels || {}, avatarHero: r.avatarHero || null,
    bossDamage: bp ? bp.damage || 0 : 0, bossBest: bp ? bp.best || 0 : 0,
    isFriend: requesterCode ? friendListOf(requesterCode).includes(code) : false,
    clamped: !!r.clamped
  };
}
function rankEntries(board) {
  if (board === 'boss') {
    // 周BOSS 榜：按本周累计伤害排序（数据来自 weekly-boss.json 状态）
    if (typeof bossState === 'undefined' || !bossState) return [];
    return Object.keys(bossState.players)
      .filter(code => social.players[code] && (bossState.players[code].damage || 0) > 0)
      .map(code => ({ code, rec: social.players[code] }))
      .sort((a, b) => (bossState.players[b.code].damage - bossState.players[a.code].damage) ||
        ((bossState.players[b.code].best || 0) - (bossState.players[a.code].best || 0)) ||
        ((a.rec.createdAt || 0) - (b.rec.createdAt || 0)));
  }
  const list = Object.keys(social.players)
    .filter(code => social.players[code].rank)
    .map(code => ({ code, rec: social.players[code] }));
  const byCreated = (a, b) => ((a.rec.createdAt || 0) - (b.rec.createdAt || 0)) || (a.code < b.code ? -1 : 1);
  const cmp = {
    power: (a, b) => (b.rec.rank.teamPower - a.rec.rank.teamPower) ||
      (b.rec.rank.stageCleared - a.rec.rank.stageCleared) || byCreated(a, b),
    level: (a, b) => ((b.rec.accountLv || 1) - (a.rec.accountLv || 1)) ||
      (b.rec.rank.accountExp - a.rec.rank.accountExp) || byCreated(a, b),
    stage: (a, b) => (b.rec.rank.stageCleared - a.rec.rank.stageCleared) ||
      (b.rec.rank.totalStars - a.rec.rank.totalStars) || byCreated(a, b),
    pk: (a, b) => {
      const wr = r => (r.pkTotal > 0 ? r.pkWin / r.pkTotal : 0);
      return (b.rec.rank.pkWin - a.rec.rank.pkWin) || (wr(b.rec.rank) - wr(a.rec.rank)) || byCreated(a, b);
    }
  }[board] || (() => 0);
  return list.sort(cmp);
}

// ---------- 每周 BOSS（2026-12-02 新增，Opus 5.5 设计）----------
// 状态存 data/weekly-boss.json（新文件，不动既有 data）；伤害由服务端按阵容+种子复算（与 PK 同口径）；
// 里程碑/结算奖励走既有 grants 待领取队列发放（客户端上线自动领取，id 去重防重复）。
const BOSS_FILE = path.join(DATA_DIR, 'weekly-boss.json');
var bossState = loadJsonFile(BOSS_FILE, null);
function saveBossState() { if (bossState) saveJsonFile(BOSS_FILE, bossState); }
function bossActivePlayers() {
  const since = Date.now() - 7 * 86400000;
  return Object.keys(social.players).filter(c => (social.players[c].lastSeen || 0) >= since).length;
}
// 新玩家单次伤害估算：按阵容战力在三档锚点间线性插值（Opus 5.5 定稿）
function bossEstimateDmg(teamPower) {
  const A = GameData.WEEKLY_BOSS.POWER_ANCHORS;
  if (!A || !A.length) return 0;
  if (teamPower <= A[0].power) return Math.round(A[0].dmg * Math.max(0.2, teamPower / A[0].power));
  for (let i = 1; i < A.length; i++) {
    if (teamPower <= A[i].power) {
      const t = (teamPower - A[i - 1].power) / (A[i].power - A[i - 1].power);
      return Math.round(A[i - 1].dmg + (A[i].dmg - A[i - 1].dmg) * t);
    }
  }
  return A[A.length - 1].dmg;
}
// 全服血池：HP_w = max(HP_FLOOR, K × ΣD_i)。D_i = 上周单次平均计分伤害，无上周数据按战力插值估算。
function bossTotalHp(prevAvg) {
  const cfg = GameData.WEEKLY_BOSS;
  const K = (bossState && bossState.K) || cfg.K_INIT;
  const since = Date.now() - 7 * 86400000;
  let sum = 0;
  Object.keys(social.players).forEach(code => {
    const rec = social.players[code];
    const active = (rec.lastSeen || 0) >= since || (prevAvg && prevAvg[code] != null);
    if (!active) return;
    if (prevAvg && prevAvg[code] != null) sum += prevAvg[code];
    else sum += bossEstimateDmg((rec.rank && rec.rank.teamPower) || 0);
  });
  return Math.max(cfg.HP_FLOOR, Math.round(K * sum));
}
function bossDef() { return bossState ? GameData.weeklyBossAt(bossState.weekKey) : null; }
function bossInitWeek(weekKey, prev) {
  const def = GameData.weeklyBossAt(weekKey);
  const cfg = GameData.WEEKLY_BOSS;
  bossState = {
    weekKey, bossId: def ? def.id : null,
    K: prev && prev.K ? prev.K : cfg.K_INIT,
    totalHp: 0, dealtHp: 0, killer: null, killAt: 0, settled: false, players: {}
  };
  bossState.totalHp = def ? bossTotalHp(prev && prev.avgByCode) : 0;
  saveBossState();
}
function bossGrant(code, items, note) {
  const clean = sanitizeGrantItems(items);
  if (!Object.keys(clean).length) return;
  if (!grants[code]) grants[code] = [];
  grants[code].push({
    id: 'wb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9),
    items: clean, note: note || '每周BOSS奖励'
  });
  saveJsonFile(GRANTS_FILE, grants);
  const p = onlineByCode.get(code);
  if (p) send(p.ws, { type: 'grants', grants: grantListOf(code).slice() });
}
// 奖励中的魂器碎片未指定英雄时，按玩家上报阵容轮换分配（salt 决定轮换位，保证各里程碑不全给同一英雄）
function bossResolveReward(code, reward, salt) {
  if (!reward || typeof reward !== 'object') return reward;
  const out = Object.assign({}, reward);
  if (out.soulShards && typeof out.soulShards === 'object' && !out.soulShards.heroId) {
    const rec = social.players[code];
    const team = (rec && rec.rank && Array.isArray(rec.rank.team)) ? rec.rank.team.filter(id => id && GameData.HERO_MAP[id]) : [];
    const pool = team.length ? team : GameData.HEROES.map(h => h.id);
    out.soulShards = { heroId: pool[Math.abs(salt || 0) % pool.length], amount: out.soulShards.amount };
  }
  return out;
}
function bossStandings() {
  if (!bossState) return [];
  return Object.keys(bossState.players)
    .map(code => ({ code, damage: bossState.players[code].damage || 0, best: bossState.players[code].best || 0 }))
    .filter(e => e.damage > 0)
    .sort((a, b) => b.damage - a.damage || b.best - a.best);
}
function bossSettleWeek() {
  if (!bossState || bossState.settled) return { K: GameData.WEEKLY_BOSS.K_INIT, avgByCode: {} };
  const cfg = GameData.WEEKLY_BOSS;
  const standings = bossStandings();
  // 周榜奖励（累计伤害需达门槛）
  standings.forEach((e, i) => {
    if (e.damage < (cfg.RANK_MIN_DAMAGE || 0)) return;
    const rank = i + 1;
    const tier = (cfg.RANK_REWARDS || []).find(t => rank >= t.from && rank <= t.to);
    if (tier) bossGrant(e.code, bossResolveReward(e.code, tier.reward, rank), '每周BOSS伤害榜第 ' + rank + ' 名奖励');
  });
  // 全服进度奖（本周挑战 ≥1 次的玩家，按最终进度各档累计发放）
  const progress = bossState.totalHp > 0 ? bossState.dealtHp / bossState.totalHp * 100 : 0;
  (cfg.PROGRESS_REWARDS || []).forEach((pr, pi) => {
    if (progress >= pr.pct) {
      standings.forEach((e, i) => bossGrant(e.code, bossResolveReward(e.code, pr.reward, pi * 7 + i), '每周BOSS全服进度 ' + pr.pct + '% 奖励'));
    }
  });
  if (bossState.killer) {
    bossGrant(bossState.killer, bossResolveReward(bossState.killer, cfg.KILL_REWARD, 0), '每周BOSS击杀奖励');
  }
  bossState.settled = true;
  saveBossState();
  // K 周间校准：目标击杀时点 t* = 0.79 周；K ∈ [K_MIN, K_MAX]，单周最多调 25%
  let K = bossState.K || cfg.K_INIT;
  if (bossState.killer && bossState.killAt) {
    const weekStart = GameData.weekEndTs(bossState.weekKey) - 7 * 86400000;
    const t = Math.max(0.01, Math.min(1, (bossState.killAt - weekStart) / (7 * 86400000)));
    K = K * Math.max(0.9, Math.min(1.25, 0.79 / t));
  } else {
    const p = bossState.totalHp > 0 ? bossState.dealtHp / bossState.totalHp : 0;
    K = K * Math.max(0.7, Math.min(0.95, p || 0.7));
  }
  K = Math.max(cfg.K_MIN, Math.min(cfg.K_MAX, Math.round(K * 100) / 100));
  // 上周单次平均计分伤害（供下周血池 ΣD）
  const avgByCode = {};
  Object.keys(bossState.players).forEach(code => {
    const rec = bossState.players[code];
    if (rec.tries > 0) avgByCode[code] = Math.round(rec.damage / rec.tries);
  });
  return { K, avgByCode };
}
function bossWeekCheck() {
  const wk = GameData.weekKeyOf();
  if (!bossState) { bossInitWeek(wk, null); return; }
  if (bossState.weekKey !== wk) { const prev = bossSettleWeek(); bossInitWeek(wk, prev); }
}
function bossPlayerRec(code) {
  if (!bossState.players[code]) bossState.players[code] = { damage: 0, best: 0, tries: 0, bank: GameData.WEEKLY_BOSS.ATTEMPTS_PER_DAY, bankDate: GameData.shanghaiTodayStr(), milestones: [], lastAt: 0 };
  const rec = bossState.players[code];
  // 次数累积：每过一个上海日 +ATTEMPTS_PER_DAY，上限 ATTEMPT_BANK_CAP
  const today = GameData.shanghaiTodayStr();
  if (rec.bankDate !== today) {
    const days = Math.max(1, Math.round((Date.parse(today) - Date.parse(rec.bankDate || today)) / 86400000));
    rec.bank = Math.min(GameData.WEEKLY_BOSS.ATTEMPT_BANK_CAP, (rec.bank || 0) + days * GameData.WEEKLY_BOSS.ATTEMPTS_PER_DAY);
    rec.bankDate = today;
  }
  return rec;
}
function bossAttemptsLeft(code) {
  const rec = bossState.players[code];
  if (!rec) return GameData.WEEKLY_BOSS.ATTEMPTS_PER_DAY;
  return bossPlayerRec(code).bank || 0; // 触发生日累积刷新
}
function bossPublicState(code) {
  const def = bossDef();
  const hero = def ? GameData.HERO_MAP[def.heroId] : null;
  const standings = bossStandings();
  const myIdx = code ? standings.findIndex(e => e.code === code) : -1;
  const rec = code ? bossState.players[code] : null;
  return {
    weekKey: bossState.weekKey,
    boss: def ? {
      id: def.id, name: def.name, heroId: def.heroId, heroName: hero ? hero.name : '',
      desc: def.desc || '', hpMult: def.hpMult, atkMult: def.atkMult, defMult: def.defMult
    } : null,
    totalHp: bossState.totalHp,
    dealtHp: bossState.dealtHp,
    remainingHp: Math.max(0, bossState.totalHp - bossState.dealtHp),
    killer: bossState.killer ? ((social.players[bossState.killer] && social.players[bossState.killer].name) || bossState.killer) : null,
    endsAt: GameData.weekEndTs(bossState.weekKey),
    attemptsPerDay: GameData.WEEKLY_BOSS.ATTEMPTS_PER_DAY,
    attemptsLeft: code ? bossAttemptsLeft(code) : GameData.WEEKLY_BOSS.ATTEMPTS_PER_DAY,
    myDamage: rec ? rec.damage : 0,
    myBest: rec ? rec.best : 0,
    myRank: myIdx >= 0 ? myIdx + 1 : 0,
    milestones: (GameData.WEEKLY_BOSS.MILESTONES || []).map((m, i) => ({
      dmg: m.dmg, reward: m.reward,
      claimed: rec ? rec.milestones.includes(i) : false,
      reached: rec ? rec.damage >= m.dmg : false
    })),
    top: standings.slice(0, 10).map((e, i) => ({
      rank: i + 1, code: e.code,
      name: (social.players[e.code] && social.players[e.code].name) || '无名旅者',
      damage: e.damage, best: e.best
    }))
  };
}

// ---------- GM 后台（待领取发放模式） ----------
// 玩家存档在浏览器 localStorage，服务器不存全量存档；GM 发放写入待领取队列，
// 客户端上线拉取并应用后回执删除（发放 id 去重，防重复领取）。
// 口令：data/gm.json 存 {salt, hash}（sha256(salt + ':' + 口令)），明文只在运维侧保管。
const GM_FILE = path.join(DATA_DIR, 'gm.json');
const GRANTS_FILE = path.join(DATA_DIR, 'grants.json');
const AUDIT_FILE = path.join(DATA_DIR, 'gm-audit.json');
const GM_HTML_FILE = path.join(__dirname, 'gm.html');
const GM_SESSION_MS = 12 * 3600 * 1000;
const gmSessions = new Map();   // token -> 过期时间戳
const gmLoginFails = new Map(); // ip -> {count, resetAt}

function loadJsonFile(file, fallback) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (v && typeof v === 'object') ? v : fallback;
  } catch (e) { return fallback; }
}
function saveJsonFile(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, JSON.stringify(obj));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch (e) {}
    fs.renameSync(tmp, file);
  } catch (e) { console.error('json save failed:', file, e.message); }
}
const grants = loadJsonFile(GRANTS_FILE, {});       // {code: [grant...]}
let gmAudit = loadJsonFile(AUDIT_FILE, []);          // [{ts, code, name, summary, note}]
// 玩家反馈：data/feedback.json {v:1, items:[{id, at, friendCode, username, nickname, category, content, contact, clientVersion, status}]}
// category: bug|suggestion|balance|other；status: unread|read|done。Muse 通过 SSH 读取此文件汇总处理。
const FEEDBACK_FILE = path.join(DATA_DIR, 'feedback.json');
const feedback = loadJsonFile(FEEDBACK_FILE, { v: 1, items: [] });
if (!Array.isArray(feedback.items)) feedback.items = [];
const FEEDBACK_CATS = ['bug', 'suggestion', 'balance', 'other'];
const feedbackLastAt = new Map(); // 限速：好友码（或 IP）-> 上次提交时间

// ---------- 世界聊天 ----------
// 历史保留最近 50 条，落盘 data/chat.json（独立文件，不动 social/grants）
const CHAT_FILE = path.join(DATA_DIR, 'chat.json');
let chatHistory = loadJsonFile(CHAT_FILE, []);
if (!Array.isArray(chatHistory)) chatHistory = [];
chatHistory = chatHistory.filter(m => m && typeof m.text === 'string').slice(-50);
let chatSeq = chatHistory.reduce((mx, m) => Math.max(mx, m.id || 0), 0);
let chatSaveTimer = null;
function saveChat() {
  if (chatSaveTimer) return;
  chatSaveTimer = setTimeout(() => {
    chatSaveTimer = null;
    try { saveJsonFile(CHAT_FILE, chatHistory); } catch (e) { console.error('chat save failed:', e.message); }
  }, 800);
}
const CHAT_MAX_LEN = 60;
const CHAT_MIN_GAP_MS = 5000;   // 发言间隔 ≥5 秒（Opus 评审）
const CHAT_PER_MIN = 6;         // 滑动窗口：每分钟 ≤6 条
const CHAT_FILTER_WORDS = ['加微信', '加QQ', '代充', '刷钻', '外挂', '私服', '赌博', '博彩', '贷款', '兼职刷单', 'http://', 'https://', 'www.'];
// 联系方式/链接整条拦截：连续 ≥6 位数字、QQ/VX 变体、URL
const CHAT_CONTACT_RE = /(\d{6,}|q{2}|vx|v信|微\s*信|qq号|q号|加\s*q|加\s*v|\.com|\.cn|\.net|\.xyz|\.top|http|www)/i;
const MUTE_STEPS = [10 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000]; // 禁言 10分钟→1小时→24小时
const CHAT_LOG_FILE = path.join(DATA_DIR, 'chat-log.jsonl');
function chatLog(entry) {
  try { fs.appendFileSync(CHAT_LOG_FILE, JSON.stringify(entry) + '\n'); } catch (e) {}
}
function filterChatText(text) {
  let out = String(text).replace(/<[^>]*>/g, ''); // 服务端剥离富文本标签
  for (const w of CHAT_FILTER_WORDS) out = out.split(w).join('***');
  return out;
}
function chatBlock(player, rec, reason) {
  const now = Date.now();
  rec.chatBlocks = (rec.chatBlocks || []).filter(t => now - t < 10 * 60 * 1000);
  rec.chatBlocks.push(now);
  let muted = false;
  if (rec.chatBlocks.length >= 3) {
    const lvl = Math.min(2, rec.muteLevel || 0);
    rec.muteUntil = now + MUTE_STEPS[lvl];
    rec.muteLevel = lvl + 1;
    rec.chatBlocks = [];
    muted = true;
    saveSocial();
  }
  send(player.ws, { type: 'chat_error', msg: muted ? '违规次数过多，已禁言' : reason });
}
function broadcastChat(obj) {
  onlineByCode.forEach(p => send(p.ws, obj));
}
function broadcastOnlineCount() {
  broadcastChat({ type: 'chat_online', online: onlineByCode.size });
}
function pushChatMessage(m) {
  m.id = ++chatSeq;
  chatHistory.push(m);
  if (chatHistory.length > 50) chatHistory.splice(0, chatHistory.length - 50);
  saveChat();
  chatLog(m);
  broadcastChat({ type: 'chat_msg', msg: m });
}
if (!Array.isArray(gmAudit)) gmAudit = [];
function grantListOf(code) {
  if (!Array.isArray(grants[code])) grants[code] = [];
  return grants[code];
}
function gmConfigured() {
  const cfg = loadJsonFile(GM_FILE, null);
  return !!(cfg && cfg.salt && cfg.hash);
}
function gmCheckPassword(password) {
  const cfg = loadJsonFile(GM_FILE, null);
  if (!cfg || !cfg.salt || !cfg.hash) return false;
  const calc = crypto.createHash('sha256').update(cfg.salt + ':' + String(password || '')).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(String(cfg.hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function gmNewSession() {
  const token = crypto.randomBytes(32).toString('hex');
  gmSessions.set(token, Date.now() + GM_SESSION_MS);
  return token;
}
function gmAuthed(req) {
  let token = '';
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7);
  if (!token) {
    const cookie = req.headers.cookie || '';
    cookie.split(';').forEach(part => {
      const kv = part.trim().split('=');
      if (kv[0] === 'gm_token') token = kv.slice(1).join('=');
    });
  }
  if (!token) return false;
  const exp = gmSessions.get(token);
  if (!exp || exp < Date.now()) { gmSessions.delete(token); return false; }
  return true;
}
function gmJson(res, status, obj, extraHeaders) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders || {}));
  res.end(JSON.stringify(obj));
}
function readBody(req, cb) {
  let size = 0;
  const chunks = [];
  req.on('data', c => {
    size += c.length;
    if (size > 64 * 1024) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try { cb(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
    catch (e) { cb(null); }
  });
  req.on('error', () => cb(null));
}
function gmClampNum(v) {
  v = Math.floor(Number(v));
  if (!isFinite(v)) return 0;
  return Math.max(-1000000, Math.min(1000000, v));
}
// 清洗 GM 发放内容：只保留合法字段，装备/英雄必须真实存在
function sanitizeGrantItems(raw) {
  const items = {};
  if (!raw || typeof raw !== 'object') return items;
  ['gold', 'gem', 'breakStone', 'enhanceStone', 'skillBook', 'refineStone', 'sweepTicket', 'accountExp'].forEach(k => {
    const v = gmClampNum(raw[k]);
    if (v !== 0) items[k] = v;
  });
  if (raw.equip && typeof raw.equip === 'object' &&
      GameData.GROWTH.EQUIP.SLOTS[raw.equip.slot] && GameData.QUALITY_ORDER[raw.equip.quality]) {
    items.equip = { slot: raw.equip.slot, quality: raw.equip.quality };
  }
  if (raw.unlockHero && GameData.HERO_MAP[raw.unlockHero]) items.unlockHero = raw.unlockHero;
  // 英雄升级已改金币消耗：GM 发放改为「英雄等级 +N」（GM 特权，不受账号等级上限限制，安全上限 999）
  if (raw.heroLv && typeof raw.heroLv === 'object' && GameData.HERO_MAP[raw.heroLv.heroId]) {
    const amt = Math.max(0, Math.min(GameData.LEVELS.MAX_HERO_LV - 1, Math.floor(Number(raw.heroLv.amount)) || 0));
    if (amt !== 0) items.heroLv = { heroId: raw.heroLv.heroId, amount: amt };
  }
  // 专属魂器碎片（每周 BOSS 里程碑/结算奖励用；heroId 必须真实存在）
  if (raw.soulShards && typeof raw.soulShards === 'object' && GameData.HERO_MAP[raw.soulShards.heroId]) {
    const amt = Math.max(0, Math.min(10000, Math.floor(Number(raw.soulShards.amount)) || 0));
    if (amt !== 0) items.soulShards = { heroId: raw.soulShards.heroId, amount: amt };
  }
  return items;
}
function grantSummary(items) {
  const parts = [];
  const names = { gold: '金币', gem: '钻石', breakStone: '进阶石', enhanceStone: '强化石', skillBook: '技能书', refineStone: '洗练石', sweepTicket: '扫荡券', accountExp: '账号经验' };
  Object.keys(names).forEach(k => { if (items[k]) parts.push(names[k] + ' ' + (items[k] > 0 ? '+' : '') + items[k]); });
  if (items.equip) parts.push('装备「' + GameData.GROWTH.EQUIP.NAMES[items.equip.slot][items.equip.quality] + '」（' + GameData.QUALITY_NAME[items.equip.quality] + '）');
  if (items.unlockHero) parts.push('解锁英雄「' + GameData.HERO_MAP[items.unlockHero].name + '」');
  if (items.heroLv) parts.push('英雄「' + GameData.HERO_MAP[items.heroLv.heroId].name + '」等级 +' + items.heroLv.amount);
  if (items.soulShards) parts.push('「' + GameData.HERO_MAP[items.soulShards.heroId].name + '」魂器碎片 +' + items.soulShards.amount);
  return parts.join(' · ');
}
function handleGm(req, res, urlPath) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  if (urlPath === '/gm' && req.method === 'GET') {
    fs.readFile(GM_HTML_FILE, (err, data) => {
      if (err) { res.writeHead(404); res.end('GM page not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }
  if (urlPath === '/gm/login' && req.method === 'POST') {
    const now = Date.now();
    const rec = gmLoginFails.get(ip);
    if (rec && rec.count >= 5 && rec.resetAt > now) {
      gmJson(res, 429, { ok: false, msg: '尝试次数过多，请 5 分钟后再试' });
      return;
    }
    readBody(req, body => {
      if (!body) { gmJson(res, 400, { ok: false, msg: '请求格式错误' }); return; }
      if (!gmConfigured()) { gmJson(res, 503, { ok: false, msg: 'GM 口令未配置（data/gm.json 缺失）' }); return; }
      if (!gmCheckPassword(body.password)) {
        const r = gmLoginFails.get(ip) || { count: 0, resetAt: now + 5 * 60 * 1000 };
        if (r.resetAt <= now) { r.count = 0; r.resetAt = now + 5 * 60 * 1000; }
        r.count++;
        gmLoginFails.set(ip, r);
        gmJson(res, 401, { ok: false, msg: '口令错误' });
        return;
      }
      gmLoginFails.delete(ip);
      const token = gmNewSession();
      const secure = (req.headers['x-forwarded-proto'] || '') === 'https' ? '; Secure' : '';
      gmJson(res, 200, { ok: true, token }, { 'Set-Cookie': 'gm_token=' + token + '; HttpOnly; Path=/gm; SameSite=Strict; Max-Age=' + (GM_SESSION_MS / 1000) + secure });
    });
    return;
  }
  if (urlPath === '/gm/logout' && req.method === 'POST') {
    gmJson(res, 200, { ok: true }, { 'Set-Cookie': 'gm_token=; HttpOnly; Path=/gm; SameSite=Strict; Max-Age=0' });
    return;
  }
  if (urlPath.startsWith('/gm/api/')) {
    if (!gmAuthed(req)) { gmJson(res, 401, { ok: false, msg: '未登录或会话已过期' }); return; }
    if (urlPath === '/gm/api/players' && req.method === 'GET') {
      const list = Object.keys(social.players).map(code => {
        const p = social.players[code];
        const acc = accountByCode(code);
        return {
          code, name: p.name || '无名旅者', accountLv: p.accountLv || 1,
          username: acc ? acc.username : '',
          createdAt: p.createdAt || 0, lastSeen: p.lastSeen || 0,
          online: onlineByCode.has(code),
          snapshot: p.snapshot || null, snapshotAt: p.snapshotAt || 0,
          pendingGrants: grantListOf(code).length
        };
      }).sort((a, b) => (b.online - a.online) || (b.lastSeen - a.lastSeen));
      gmJson(res, 200, { ok: true, players: list });
      return;
    }
    if (urlPath === '/gm/api/accounts' && req.method === 'GET') {
      const list = Object.keys(accounts.users).map(k => {
        const u = accounts.users[k];
        const cs = loadCloudSave(k);
        return {
          username: u.username, friendCode: u.friendCode,
          createdAt: u.createdAt || 0, saveAt: cs.saveAt || 0, saveRev: cs.saveRev || 0,
          hasSave: !!cs.save, online: onlineByCode.has(u.friendCode)
        };
      }).sort((a, b) => (b.online - a.online) || (b.saveAt - a.saveAt));
      gmJson(res, 200, { ok: true, accounts: list });
      return;
    }
    if (urlPath === '/gm/api/meta' && req.method === 'GET') {
      gmJson(res, 200, {
        ok: true,
        heroes: GameData.HEROES.map(h => ({ id: h.id, name: h.name, quality: h.quality })),
        equipSlots: GameData.GROWTH.EQUIP.SLOT_ORDER.map(s => ({ slot: s, name: GameData.GROWTH.EQUIP.SLOTS[s] })),
        qualities: Object.keys(GameData.QUALITY_NAME).map(q => ({ q, name: GameData.QUALITY_NAME[q] }))
      });
      return;
    }
    if (urlPath === '/gm/api/audit' && req.method === 'GET') {
      gmJson(res, 200, { ok: true, audit: gmAudit.slice(-100).reverse() });
      return;
    }
    if (urlPath === '/gm/api/feedback' && req.method === 'GET') {
      const items = feedback.items.slice().sort((a, b) => b.at - a.at);
      gmJson(res, 200, { ok: true, items, unread: items.filter(i => i.status === 'unread').length });
      return;
    }
    if (urlPath === '/gm/api/feedback/status' && req.method === 'POST') {
      readBody(req, body => {
        if (!body) { gmJson(res, 400, { ok: false, msg: '请求格式错误' }); return; }
        const item = feedback.items.find(i => i.id === String(body.id || ''));
        if (!item) { gmJson(res, 404, { ok: false, msg: '反馈不存在' }); return; }
        const st = String(body.status || '');
        if (['unread', 'read', 'done'].indexOf(st) < 0) { gmJson(res, 400, { ok: false, msg: '状态不合法' }); return; }
        item.status = st;
        saveJsonFile(FEEDBACK_FILE, feedback);
        gmJson(res, 200, { ok: true });
      });
      return;
    }
    if (urlPath === '/gm/api/feedback/delete' && req.method === 'POST') {
      readBody(req, body => {
        if (!body) { gmJson(res, 400, { ok: false, msg: '请求格式错误' }); return; }
        const idx = feedback.items.findIndex(i => i.id === String(body.id || ''));
        if (idx < 0) { gmJson(res, 404, { ok: false, msg: '反馈不存在' }); return; }
        feedback.items.splice(idx, 1);
        saveJsonFile(FEEDBACK_FILE, feedback);
        gmJson(res, 200, { ok: true });
      });
      return;
    }
    if (urlPath === '/gm/api/grant' && req.method === 'POST') {
      readBody(req, body => {
        if (!body) { gmJson(res, 400, { ok: false, msg: '请求格式错误' }); return; }
        const code = String(body.code || '').toUpperCase().trim();
        if (!social.players[code]) { gmJson(res, 404, { ok: false, msg: '玩家不存在（好友码未注册）' }); return; }
        const items = sanitizeGrantItems(body.items);
        if (!Object.keys(items).length) { gmJson(res, 400, { ok: false, msg: '发放内容为空' }); return; }
        const grant = {
          id: 'g' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
          code, ts: Date.now(),
          note: String(body.note || '').slice(0, 100),
          items
        };
        grantListOf(code).push(grant);
        saveJsonFile(GRANTS_FILE, grants);
        gmAudit.push({ ts: grant.ts, code, name: social.players[code].name || '', summary: grantSummary(items), note: grant.note, grantId: grant.id });
        if (gmAudit.length > 500) gmAudit = gmAudit.slice(-500);
        saveJsonFile(AUDIT_FILE, gmAudit);
        // 玩家在线则立即推送
        const p = onlineByCode.get(code);
        if (p) send(p.ws, { type: 'grants', grants: [grant] });
        gmJson(res, 200, { ok: true, grantId: grant.id, summary: grantSummary(items), online: !!p });
      });
      return;
    }
    // 英雄星级查询（仅账号玩家有云存档；游客本地档 GM 看不到也改不了）
    if (urlPath === '/gm/api/player-heroes' && req.method === 'GET') {
      const code = String(new URL(req.url, 'http://x').searchParams.get('code') || '').toUpperCase().trim();
      const acc = accountByCode(code);
      if (!acc) { gmJson(res, 200, { ok: true, hasAccount: false, heroes: [] }); return; }
      const cs = loadCloudSave(acc.username.toLowerCase());
      const save = (cs.save && typeof cs.save === 'object') ? cs.save : null;
      const unlocked = save && Array.isArray(save.unlocked) ? save.unlocked : [];
      const heroes = GameData.HEROES.map(h => {
        const st = save && save.heroes && typeof save.heroes === 'object' ? save.heroes[h.id] : null;
        return {
          id: h.id, name: h.name, quality: h.quality,
          unlocked: unlocked.indexOf(h.id) >= 0,
          lv: st ? Math.max(1, Math.floor(Number(st.lv)) || 1) : 1,
          star: st ? Math.max(0, Math.min(GameData.GROWTH.MAX_STAR, Math.floor(Number(st.star)) || 1)) : 0
        };
      });
      gmJson(res, 200, { ok: true, hasAccount: true, username: acc.username, hasSave: !!save, saveAt: cs.saveAt || 0, heroes });
      return;
    }
    // 一键满星：直接改账号云存档（未解锁英雄先解锁再满星），钳制 MAX_STAR；在线玩家 WS 推 save_refresh 即时刷新
    if (urlPath === '/gm/api/maxstar' && req.method === 'POST') {
      readBody(req, body => {
        if (!body) { gmJson(res, 400, { ok: false, msg: '请求格式错误' }); return; }
        const code = String(body.code || '').toUpperCase().trim();
        const acc = accountByCode(code);
        if (!acc) { gmJson(res, 400, { ok: false, msg: '该玩家是游客（无账号），GM 改不了本地档' }); return; }
        const lower = acc.username.toLowerCase();
        const cs = loadCloudSave(lower);
        if (!cs.save || typeof cs.save !== 'object') { gmJson(res, 400, { ok: false, msg: '该账号暂无云存档（玩家需先登录并上传一次存档）' }); return; }
        const save = cs.save;
        if (!save.heroes || typeof save.heroes !== 'object') save.heroes = {};
        if (!Array.isArray(save.unlocked)) save.unlocked = [];
        const MAX_STAR = GameData.GROWTH.MAX_STAR;
        let targets;
        if (body.all) {
          targets = GameData.HEROES.map(h => h.id);
        } else {
          const heroId = String(body.heroId || '');
          if (!GameData.HERO_MAP[heroId]) { gmJson(res, 400, { ok: false, msg: '英雄不存在' }); return; }
          targets = [heroId];
        }
        const changed = [];
        targets.forEach(id => {
          const wasUnlocked = save.unlocked.indexOf(id) >= 0;
          if (!wasUnlocked) save.unlocked.push(id);
          if (!save.heroes[id] || typeof save.heroes[id] !== 'object') save.heroes[id] = { lv: 1, exp: 0, star: 1, tier: 0, skillLv: 1, shards: 0 };
          const from = Math.max(0, Math.min(MAX_STAR, Math.floor(Number(save.heroes[id].star)) || 1));
          save.heroes[id].star = MAX_STAR;
          if (!wasUnlocked || from !== MAX_STAR) changed.push({ id, name: GameData.HERO_MAP[id].name, from, to: MAX_STAR, unlockedNow: !wasUnlocked });
        });
        const rec = storeCloudSave(lower, save, Date.now());
        const playerName = (social.players[code] && social.players[code].name) || acc.username;
        changed.forEach(c => {
          gmAudit.push({ ts: Date.now(), code, name: playerName, summary: '一键满星：' + c.name + ' ' + c.from + '★→' + c.to + '★' + (c.unlockedNow ? '（含解锁）' : ''), note: 'GM 满星（账号 ' + acc.username + '）' });
        });
        if (gmAudit.length > 500) gmAudit = gmAudit.slice(-500);
        if (changed.length) saveJsonFile(AUDIT_FILE, gmAudit);
        // 玩家在线则推存档刷新通知（客户端拉取云存档并采用；战斗中则战斗结束后再采用）
        const p = onlineByCode.get(code);
        if (p) send(p.ws, { type: 'save_refresh', reason: 'gm_maxstar' });
        gmJson(res, 200, { ok: true, online: !!p, changed, saveRev: rec.saveRev });
      });
      return;
    }
    gmJson(res, 404, { ok: false, msg: '接口不存在' });
    return;
  }
  res.writeHead(404); res.end('Not Found');
}

// ---------- 账号系统（用户名+密码，scrypt 加盐哈希，云存档） ----------
// 存储：data/accounts.json { users: {小写用户名: {username, salt, hash, friendCode, recSalt, recHash, createdAt, save, saveAt, saveRev}}, sessions: {token: {u, exp}} }
// 好友码与账号绑定：注册时可绑定当前游客好友码（uid 校验所有权），social.json 数据按好友码沿用，不迁移。
// 存档冲突策略：进度评分（单调不减字段）取高者，评分相同取 saveAt 较新者；服务端为准，拒绝时回传服务端存档供客户端采用。
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SESSION_MS = 30 * 24 * 3600 * 1000;
const accounts = loadJsonFile(ACCOUNTS_FILE, { users: {}, sessions: {} });
if (!accounts.users || typeof accounts.users !== 'object') accounts.users = {};
if (!accounts.sessions || typeof accounts.sessions !== 'object') accounts.sessions = {};
// v2：sessions 改存 token 的 sha256（防 accounts.json 泄露后会话被直接使用）；旧会话一次性作废
if (accounts.v !== 2) { accounts.sessions = {}; accounts.v = 2; }
(function pruneSessions() {
  const now = Date.now();
  Object.keys(accounts.sessions).forEach(t => { if (!accounts.sessions[t] || accounts.sessions[t].exp < now) delete accounts.sessions[t]; });
})();
function tokenHash(t) { return crypto.createHash('sha256').update(String(t)).digest('hex'); }
// 云存档独立分文件（data/saves/<用户名>.json），避免 accounts.json 整文件写放大；旧内嵌存档自动迁移
const SAVES_DIR = path.join(DATA_DIR, 'saves');
const cloudSaveCache = new Map();
function cloudSavePath(lower) { return path.join(SAVES_DIR, encodeURIComponent(lower) + '.json'); }
function loadCloudSave(lower) {
  if (cloudSaveCache.has(lower)) return cloudSaveCache.get(lower);
  let rec = loadJsonFile(cloudSavePath(lower), null);
  if (!rec || typeof rec !== 'object') rec = { save: null, saveAt: 0, saveRev: 0 };
  cloudSaveCache.set(lower, rec);
  return rec;
}
function storeCloudSave(lower, save, saveAt) {
  const rec = loadCloudSave(lower);
  rec.save = save;
  rec.saveAt = saveAt;
  rec.saveRev = (rec.saveRev || 0) + 1;
  saveJsonFile(cloudSavePath(lower), rec);
  return rec;
}
Object.keys(accounts.users).forEach(k => {
  const u = accounts.users[k];
  if (u && u.save) {
    const rec = loadCloudSave(k);
    if (!rec.save) {
      rec.save = u.save; rec.saveAt = u.saveAt || 0; rec.saveRev = u.saveRev || 0;
      saveJsonFile(cloudSavePath(k), rec);
    }
  }
  if (u) { delete u.save; delete u.saveAt; delete u.saveRev; }
});
let accountsSaveTimer = null;
function saveAccounts(immediate) {
  if (immediate) { saveJsonFile(ACCOUNTS_FILE, accounts); return; }
  if (accountsSaveTimer) return;
  accountsSaveTimer = setTimeout(() => { accountsSaveTimer = null; saveJsonFile(ACCOUNTS_FILE, accounts); }, 800);
}
function hashSecret(secret, salt) { return crypto.scryptSync(String(secret), salt, 64).toString('hex'); }
function newSalt() { return crypto.randomBytes(16).toString('hex'); }
function secretEq(aHex, bHex) {
  const a = Buffer.from(String(aHex || '')), b = Buffer.from(String(bHex || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
function validUsername(u) { return typeof u === 'string' && /^[\w\u4e00-\u9fa5-]{3,20}$/.test(u); }
function newRecoveryCode() {
  const g = () => { let s = ''; for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s; };
  return g() + '-' + g() + '-' + g() + '-' + g();
}
function normRecovery(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function accountByCode(code) {
  for (const k of Object.keys(accounts.users)) if (accounts.users[k].friendCode === code) return accounts.users[k];
  return null;
}
function authTokenOf(req) {
  const a = req.headers.authorization || '';
  return a.startsWith('Bearer ') ? a.slice(7) : '';
}
function authUser(req) {
  const t = authTokenOf(req);
  if (!t) return null;
  const h = tokenHash(t);
  const s = accounts.sessions[h];
  if (!s || s.exp < Date.now()) { if (s) delete accounts.sessions[h]; return null; }
  return accounts.users[s.u] || null;
}
function newSession(lower) {
  const t = crypto.randomBytes(32).toString('hex');
  accounts.sessions[tokenHash(t)] = { u: lower, exp: Date.now() + SESSION_MS };
  return t;
}
function dropSessions(lower, keepToken) {
  const keep = keepToken ? tokenHash(keepToken) : null;
  Object.keys(accounts.sessions).forEach(t => { if (accounts.sessions[t].u === lower && t !== keep) delete accounts.sessions[t]; });
}
// 进度评分：只用单调不减字段（推图/等级/星数/英雄等级/英雄星级/收集/PK胜场），花货币不降分；与客户端同公式
// 英雄星级计入评分：GM 一键满星直接改云存档后评分变高，玩家旧本地档上传会被拒绝并回传新存档，不会把满星覆盖掉
function progressScore(s) {
  if (!s || typeof s !== 'object') return -1;
  let heroLvSum = 0, heroStarSum = 0;
  if (s.heroes && typeof s.heroes === 'object') Object.keys(s.heroes).forEach(id => {
    const h = s.heroes[id];
    heroLvSum += Math.max(0, Math.floor(Number(h && h.lv)) || 0);
    heroStarSum += Math.max(0, Math.min(GameData.GROWTH.MAX_STAR, Math.floor(Number(h && h.star)) || 0));
  });
  let stars = 0;
  if (Array.isArray(s.stageStars)) s.stageStars.forEach(v => { stars += Math.max(0, Math.min(3, Math.floor(Number(v)) || 0)); });
  return (Math.max(0, Math.floor(Number(s.stageCleared)) || 0)) * 100000
    + (Math.max(0, Math.floor(Number(s.account && s.account.lv)) || 0)) * 1000
    + stars * 100 + heroLvSum * 10 + heroStarSum * 10
    + (Array.isArray(s.unlocked) ? s.unlocked.length : 0) * 50
    + (Math.max(0, Math.floor(Number(s.pkWin)) || 0));
}
// 登录/重置失败限速：同 IP+账号 5 次失败锁 5 分钟（登录与恢复码重置分开计数，互不影响）；注册同 IP 每小时 ≤10 次
const authFails = new Map();
function authLocked(scope, ip, lower) { const r = authFails.get(scope + '|' + ip + '|' + lower); return !!(r && r.count >= 5 && r.resetAt > Date.now()); }
function authFail(scope, ip, lower) {
  const k = scope + '|' + ip + '|' + lower, now = Date.now();
  let r = authFails.get(k);
  if (!r || r.resetAt <= now) r = { count: 0, resetAt: now + 5 * 60 * 1000 };
  r.count++; authFails.set(k, r);
}
function authOk(scope, ip, lower) { authFails.delete(scope + '|' + ip + '|' + lower); }
const regHits = new Map();
function regAllowed(ip) {
  const now = Date.now();
  const arr = (regHits.get(ip) || []).filter(t => now - t < 3600 * 1000);
  regHits.set(ip, arr);
  return arr.length < 10;
}
// 大请求体（云存档上传，上限 2MB）
function readBodyBig(req, cb) {
  let size = 0;
  const chunks = [];
  req.on('data', c => {
    size += c.length;
    if (size > 2 * 1024 * 1024) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try { cb(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
    catch (e) { cb(null); }
  });
  req.on('error', () => cb(null));
}
// 校验好友码能否绑定到账号：格式合法、未被其他账号绑定、social 记录 uid 与当前设备一致（或无记录）
function bindableCode(rawCode, uid) {
  const code = String(rawCode || '').toUpperCase().trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  if (accountByCode(code)) return null;
  const sp = social.players[code];
  if (sp && (!uid || !sp.uid || sp.uid !== uid)) return null; // 已有社交记录必须 uid 匹配才可绑定
  return code;
}
function handleApi(req, res, urlPath) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  const json = (status, obj) => gmJson(res, status, obj);

  // 玩家反馈提交（游客/登录均可；同好友码 5 分钟 1 条限速）
  if (urlPath === '/api/feedback' && req.method === 'POST') {
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      const category = String(body.category || '');
      const content = String(body.content || '').trim();
      if (FEEDBACK_CATS.indexOf(category) < 0) { json(400, { ok: false, msg: '请选择反馈分类' }); return; }
      if (!content) { json(400, { ok: false, msg: '反馈内容不能为空' }); return; }
      if (content.length > 300) { json(400, { ok: false, msg: '反馈内容不能超过 300 字' }); return; }
      const code = String(body.friendCode || '').toUpperCase().trim().slice(0, 6);
      const rlKey = code || ('ip:' + ip);
      const last = feedbackLastAt.get(rlKey) || 0;
      if (Date.now() - last < 5 * 60 * 1000) { json(429, { ok: false, msg: '提交太频繁，请 5 分钟后再试' }); return; }
      const user = authUser(req);
      const item = {
        id: 'f' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        at: Date.now(),
        friendCode: code,
        username: user ? user.username : '',
        nickname: String(body.nickname || '').slice(0, 20),
        category,
        content,
        contact: String(body.contact || '').trim().slice(0, 60),
        clientVersion: String(body.clientVersion || '').slice(0, 20),
        status: 'unread'
      };
      feedback.items.push(item);
      if (feedback.items.length > 2000) feedback.items = feedback.items.slice(-2000);
      saveJsonFile(FEEDBACK_FILE, feedback);
      feedbackLastAt.set(rlKey, Date.now());
      json(200, { ok: true, id: item.id });
    });
    return;
  }

  if (urlPath === '/api/register' && req.method === 'POST') {
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      const username = String(body.username || '');
      const password = String(body.password || '');
      if (!validUsername(username)) { json(400, { ok: false, msg: '用户名需 3-20 位（字母/数字/下划线/中文/-）' }); return; }
      if (password.length < 6) { json(400, { ok: false, msg: '密码至少 6 位' }); return; }
      const lower = username.toLowerCase();
      if (accounts.users[lower]) { json(409, { ok: false, msg: '用户名已被注册' }); return; }
      if (!regAllowed(ip)) { json(429, { ok: false, msg: '注册太频繁，请稍后再试' }); return; }
      (regHits.get(ip) || []).push(Date.now());
      const uid = String(body.uid || '').slice(0, 64);
      const code = bindableCode(body.friendCode, uid) || newFriendCode();
      const salt = newSalt();
      const recoveryCode = newRecoveryCode();
      const recSalt = newSalt();
      accounts.users[lower] = {
        username, salt, hash: hashSecret(password, salt),
        friendCode: code, recSalt, recHash: hashSecret(normRecovery(recoveryCode), recSalt),
        createdAt: Date.now()
      };
      const token = newSession(lower);
      saveAccounts(true);
      json(200, { ok: true, token, username, friendCode: code, recoveryCode });
    });
    return;
  }
  if (urlPath === '/api/login' && req.method === 'POST') {
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      const lower = String(body.username || '').toLowerCase();
      if (authLocked('login', ip, lower)) { json(429, { ok: false, msg: '尝试次数过多，请 5 分钟后再试' }); return; }
      const user = accounts.users[lower];
      if (!user || !secretEq(hashSecret(String(body.password || ''), user.salt), user.hash)) {
        authFail('login', ip, lower);
        json(401, { ok: false, msg: '用户名或密码错误' });
        return;
      }
      authOk('login', ip, lower);
      const token = newSession(lower);
      saveAccounts(false);
      const cs = loadCloudSave(lower);
      json(200, { ok: true, token, username: user.username, friendCode: user.friendCode, save: cs.save || null, saveAt: cs.saveAt || 0, saveRev: cs.saveRev || 0 });
    });
    return;
  }
  if (urlPath === '/api/logout' && req.method === 'POST') {
    const t = authTokenOf(req);
    if (t) { delete accounts.sessions[tokenHash(t)]; saveAccounts(false); }
    json(200, { ok: true });
    return;
  }
  if (urlPath === '/api/save' && req.method === 'GET') {
    const user = authUser(req);
    if (!user) { json(401, { ok: false, msg: '未登录或登录已过期' }); return; }
    const cs = loadCloudSave(user.username.toLowerCase());
    json(200, { ok: true, username: user.username, friendCode: user.friendCode, save: cs.save || null, saveAt: cs.saveAt || 0, saveRev: cs.saveRev || 0 });
    return;
  }
  if (urlPath === '/api/save' && req.method === 'POST') {
    const user = authUser(req);
    if (!user) { json(401, { ok: false, msg: '未登录或登录已过期' }); return; }
    readBodyBig(req, body => {
      if (!body || !body.save || typeof body.save !== 'object' || !Array.isArray(body.save.team)) {
        json(400, { ok: false, msg: '存档格式错误' }); return;
      }
      const lower = user.username.toLowerCase();
      const cs = loadCloudSave(lower);
      const inAt = Math.floor(Number(body.saveAt)) || Date.now();
      const inScore = progressScore(body.save);
      const curScore = progressScore(cs.save);
      const accept = !cs.save || inScore > curScore || (inScore === curScore && inAt > (cs.saveAt || 0));
      if (accept) {
        const rec = storeCloudSave(lower, body.save, inAt);
        json(200, { ok: true, accepted: true, saveRev: rec.saveRev, saveAt: rec.saveAt });
      } else {
        json(200, { ok: true, accepted: false, saveRev: cs.saveRev || 0, saveAt: cs.saveAt || 0, save: cs.save });
      }
    });
    return;
  }
  if (urlPath === '/api/change-password' && req.method === 'POST') {
    const user = authUser(req);
    if (!user) { json(401, { ok: false, msg: '未登录或登录已过期' }); return; }
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      if (!secretEq(hashSecret(String(body.oldPassword || ''), user.salt), user.hash)) { json(401, { ok: false, msg: '旧密码错误' }); return; }
      const np = String(body.newPassword || '');
      if (np.length < 6) { json(400, { ok: false, msg: '新密码至少 6 位' }); return; }
      user.salt = newSalt();
      user.hash = hashSecret(np, user.salt);
      dropSessions(user.username.toLowerCase(), authTokenOf(req)); // 其他设备下线
      saveAccounts(true);
      json(200, { ok: true });
    });
    return;
  }
  if (urlPath === '/api/reset-password' && req.method === 'POST') {
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      const lower = String(body.username || '').toLowerCase();
      if (authLocked('reset', ip, lower)) { json(429, { ok: false, msg: '尝试次数过多，请 5 分钟后再试' }); return; }
      const user = accounts.users[lower];
      if (!user || !secretEq(hashSecret(normRecovery(body.recoveryCode), user.recSalt), user.recHash)) {
        authFail('reset', ip, lower);
        json(401, { ok: false, msg: '用户名或恢复码错误' });
        return;
      }
      const np = String(body.newPassword || '');
      if (np.length < 6) { json(400, { ok: false, msg: '新密码至少 6 位' }); return; }
      authOk('reset', ip, lower);
      authOk('login', ip, lower); // 重置成功后解除登录锁，方便立即用新密码登录
      user.salt = newSalt();
      user.hash = hashSecret(np, user.salt);
      // 恢复码一次性使用：重置成功后轮换新恢复码并返回（旧码失效）
      const recoveryCode = newRecoveryCode();
      user.recSalt = newSalt();
      user.recHash = hashSecret(normRecovery(recoveryCode), user.recSalt);
      dropSessions(lower, null); // 全部设备下线
      saveAccounts(true);
      json(200, { ok: true, recoveryCode });
    });
    return;
  }
  if (urlPath === '/api/recovery/regenerate' && req.method === 'POST') {
    const user = authUser(req);
    if (!user) { json(401, { ok: false, msg: '未登录或登录已过期' }); return; }
    readBody(req, body => {
      if (!body || !secretEq(hashSecret(String(body.password || ''), user.salt), user.hash)) { json(401, { ok: false, msg: '密码错误' }); return; }
      const recoveryCode = newRecoveryCode();
      user.recSalt = newSalt();
      user.recHash = hashSecret(normRecovery(recoveryCode), user.recSalt);
      saveAccounts(true);
      json(200, { ok: true, recoveryCode });
    });
    return;
  }
  if (urlPath === '/api/bind-code' && req.method === 'POST') {
    const user = authUser(req);
    if (!user) { json(401, { ok: false, msg: '未登录或登录已过期' }); return; }
    readBody(req, body => {
      if (!body) { json(400, { ok: false, msg: '请求格式错误' }); return; }
      const uid = String(body.uid || '').slice(0, 64);
      const code = bindableCode(body.friendCode, uid);
      if (!code) { json(409, { ok: false, msg: '该好友码已被绑定或不属于当前设备' }); return; }
      user.friendCode = code;
      saveAccounts(true);
      json(200, { ok: true, friendCode: code });
    });
    return;
  }
  json(404, { ok: false, msg: '接口不存在' });
}

// ---------- WebSocket 房间与匹配 ----------
const wss = new WebSocketServer({ server, maxPayload: 2 * 1024 * 1024 });
const rooms = new Map(); // code -> { code, players: [p1, p2|null] }
let matchQueue = null;   // 等待快速匹配的玩家
const onlineByCode = new Map(); // 好友码 -> 已注册的在线连接 player
const rankSubs = new Map(); // 正在看排行榜的连接 player -> 订阅的榜单 board
let rankPushTimer = null;
// 排行榜实时推送：档案变化后 1 秒节流合并，只推给订阅者（各自榜单前 50 + 本人名次）
function markRankDirty() {
  if (rankPushTimer) return;
  rankPushTimer = setTimeout(() => {
    rankPushTimer = null;
    if (!rankSubs.size) return;
    const byBoard = {};
    rankSubs.forEach(board => {
      if (!byBoard[board]) {
        const entries = rankEntries(board);
        byBoard[board] = { entries, top: entries.slice(0, 50) };
      }
    });
    rankSubs.forEach((board, player) => {
      const b = byBoard[board];
      const top = b.top.map((e, i) => Object.assign({ rank: i + 1 }, pubRank(e.code, player.code)));
      let me = null;
      if (player.code) {
        const idx = b.entries.findIndex(e => e.code === player.code);
        if (idx >= 0) me = Object.assign({ rank: idx + 1 }, pubRank(player.code, player.code));
      }
      send(player.ws, { type: 'rank_update', board, top, me, total: b.entries.length });
    });
  }, 1000);
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  } while (rooms.has(code));
  return code;
}
function newFriendCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  } while (social.players[code]);
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function opponentOf(player) {
  if (!player.room) return null;
  const room = rooms.get(player.room);
  if (!room) return null;
  return room.players.find(p => p && p !== player) || null;
}

function leaveRoom(player, notify) {
  if (!player.room) return;
  const room = rooms.get(player.room);
  const opp = opponentOf(player);
  if (notify && opp) send(opp.ws, { type: 'opponent_left' });
  if (opp) opp.room = null;
  if (room && room.inviteTimer) { clearTimeout(room.inviteTimer); room.inviteTimer = null; }
  rooms.delete(player.room);
  player.room = null;
  player.team = null;
  player.levels = null;
  player.growth = null;
  player.accountLv = 1;
  player.ready = false;
}

// 清洗客户端上报的英雄等级：只保留阵容内英雄，钳制到 [1, capLv]（capLv = 玩家有效账号等级，英雄等级 ≤ 账号等级）
function sanitizeLevels(team, levels, capLv) {
  const out = {};
  if (!levels || typeof levels !== 'object') return out;
  const cap = Math.max(1, Math.floor(Number(capLv)) || 20);
  for (const id of team) {
    if (id && levels[id] !== undefined) out[id] = GameData.clampLv(levels[id], cap);
  }
  return out;
}

function startBattle(room) {
  const [p1, p2] = room.players;
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const result = Battle.simulate(p1.team, p2.team, {
    seed,
    levelsA: p1.levels, levelsB: p2.levels,
    accountLvA: p1.accountLv, accountLvB: p2.accountLv,
    growthA: p1.growth, growthB: p2.growth,
    isPvp: true
  });
  // 附带战斗种子：同一种子 + 相同阵容/等级/养成可完整复现本场战斗（确定性模拟）
  send(p1.ws, { type: 'battle', events: result.events, winner: result.winner, youAre: 'A', seed });
  send(p2.ws, { type: 'battle', events: result.events, winner: result.winner, youAre: 'B', seed });
}

wss.on('connection', (ws) => {
  const player = { ws, name: '无名旅者', room: null, team: null, ready: false, code: null, uid: null };

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.name) player.name = String(msg.name).slice(0, 12) || '无名旅者';

    switch (msg.type) {
      case 'create_room': {
        leaveRoom(player, true);
        if (matchQueue === player) matchQueue = null;
        const code = newCode();
        rooms.set(code, { code, players: [player, null] });
        player.room = code;
        send(ws, { type: 'room_created', code });
        break;
      }
      case 'join_room': {
        const code = String(msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) { send(ws, { type: 'error', msg: '房间不存在，请检查房间码' }); break; }
        if (room.players[0] === player) { send(ws, { type: 'error', msg: '不能加入自己的房间' }); break; }
        if (room.players[1]) { send(ws, { type: 'error', msg: '房间已满' }); break; }
        leaveRoom(player, true);
        if (matchQueue === player) matchQueue = null;
        room.players[1] = player;
        player.room = code;
        send(ws, { type: 'room_joined', code, opponentName: room.players[0].name });
        send(room.players[0].ws, { type: 'opponent_joined', name: player.name });
        break;
      }
      case 'quick_match': {
        leaveRoom(player, true);
        if (matchQueue && matchQueue !== player && matchQueue.ws.readyState === 1) {
          const opp = matchQueue;
          matchQueue = null;
          const code = newCode();
          rooms.set(code, { code, players: [opp, player] });
          opp.room = code;
          player.room = code;
          send(opp.ws, { type: 'matched', code, opponentName: player.name });
          send(ws, { type: 'matched', code, opponentName: opp.name });
        } else {
          matchQueue = player;
          send(ws, { type: 'waiting' });
        }
        break;
      }
      case 'cancel_match': {
        if (matchQueue === player) matchQueue = null;
        send(ws, { type: 'match_cancelled' });
        break;
      }
      case 'set_team': {
        // 三排 9 格协议；旧客户端 6 格数组自动转换（前排→前排、后排→后排）
        // 上阵上限 5 人：老客户端上报 6 人阵容时按格位顺序截断前 5 人（战斗按事件流渲染，无不一致）
        const rawTeam = Battle.normalizeTeam(msg.team);
        let team9 = null, wasTrimmed = false;
        if (rawTeam) {
          const ids = rawTeam.filter(Boolean);
          const dup = new Set(ids).size !== ids.length;
          if (!dup && ids.length >= 1) {
            wasTrimmed = ids.length > Battle.MAX_DEPLOY;
            team9 = Battle.trimTeam(rawTeam);
          }
        }
        if (!team9 || !Battle.validTeam(team9)) { send(ws, { type: 'error', msg: '阵容不合法' }); break; }
        player.team = team9;
        // 可选字段：英雄等级与账号等级（旧客户端不带则按 1 级）；账号等级按注册天数动态钳制，英雄等级 ≤ 账号等级
        player.accountLv = GameData.clampLv(msg.accountLv, accountLvCapFor(social.players[player.code]));
        player.levels = sanitizeLevels(team9, msg.levels, player.accountLv);
        // 可选字段：养成数据（升星/进阶/装备/技能等级）；服务器统一清洗钳制到合法上限，防作弊
        player.growth = GameData.sanitizeGrowth(team9, msg.growth);
        player.ready = false;
        send(ws, wasTrimmed
          ? { type: 'team_ok', trimmed: true, notice: '上阵上限已改为 5 人，超出部分已自动下阵，请刷新页面更新客户端' }
          : { type: 'team_ok' });
        break;
      }
      case 'ready': {
        if (!player.room || !player.team) { send(ws, { type: 'error', msg: '请先组队' }); break; }
        player.ready = true;
        const opp = opponentOf(player);
        if (opp) send(opp.ws, { type: 'opponent_ready' });
        if (opp && opp.ready && opp.team) {
          const room = rooms.get(player.room);
          if (room) startBattle(room);
        }
        break;
      }
      case 'rematch': {
        player.ready = false;
        const opp = opponentOf(player);
        if (opp) send(opp.ws, { type: 'opponent_rematch' });
        break;
      }
      case 'leave': {
        if (matchQueue === player) matchQueue = null;
        leaveRoom(player, true);
        send(ws, { type: 'left' });
        break;
      }

      // ---------- 好友系统 ----------
      case 'register': {
        let code = String(msg.code || '').toUpperCase().trim();
        const uid = String(msg.uid || '').slice(0, 64);
        // 账号登录态：token 有效则以账号绑定好友码为准（换设备不变），uid 以当前设备为准
        let accountUser = null;
        if (msg.token) {
          const s = accounts.sessions[tokenHash(String(msg.token))];
          if (s && s.exp > Date.now() && accounts.users[s.u]) accountUser = accounts.users[s.u];
          else send(ws, { type: 'auth_expired' });
        }
        if (accountUser) {
          code = accountUser.friendCode;
        } else {
          // 游客路径：已绑定账号的好友码不接受游客冒领（无 uid 也封堵），另发新码
          if (!/^[A-Z0-9]{6}$/.test(code) || accountByCode(code)) code = newFriendCode();
          const ex0 = social.players[code];
          if (ex0 && uid && ex0.uid && ex0.uid !== uid) {
            code = newFriendCode(); // 好友码被他人占用，服务器另发新码
          }
        }
        const existing = social.players[code];
        const now = Date.now();
        const rec = social.players[code] || { code, createdAt: now };
        rec.uid = uid || rec.uid || '';
        rec.name = player.name;
        rec.accountLv = GameData.clampLv(msg.accountLv, accountLvCapFor(rec));
        // 可选物资快照（GM 后台定位玩家用；旧客户端不带则保留旧快照）
        if (msg.snapshot && typeof msg.snapshot === 'object') {
          rec.snapshot = {
            gold: Math.max(0, Math.floor(Number(msg.snapshot.gold)) || 0),
            gem: Math.max(0, Math.floor(Number(msg.snapshot.gem)) || 0),
            stageCleared: GameData.clampInt(msg.snapshot.stageCleared, 0, 1000)
          };
          rec.snapshotAt = now;
        }
        // 排行榜快照（可选字段；旧客户端不带则保留旧榜单数据）
        if (msg.rank) { applyRank(rec, msg.rank); markRankDirty(); }
        rec.lastSeen = now;
        social.players[code] = rec;
        player.code = code;
        player.uid = rec.uid;
        onlineByCode.set(code, player);
        saveSocial();
        send(ws, Object.assign({ type: 'registered', code, account: accountUser ? accountUser.username : null }, socialSnapshot(code)));
        notifyPresence(code, true);
        // 聊天：推送历史 + 在线人数；新玩家发欢迎系统消息
        send(ws, { type: 'chat_history', messages: chatHistory, online: onlineByCode.size });
        broadcastOnlineCount();
        if (!existing) {
          // 欢迎消息只对本人显示，不广播（Opus 评审：避免刷满世界频道历史）
          send(ws, { type: 'chat_msg', msg: { id: 0, sys: true, code: '', name: '系统', accountLv: 0, text: '欢迎「' + rec.name + '」来到星辉大陆！', ts: Date.now() } });
        }
        break;
      }

      // ---------- 世界聊天 ----------
      case 'chat_send': {
        if (!player.code) { send(ws, { type: 'chat_error', msg: '尚未注册' }); break; }
        const now = Date.now();
        const rec = social.players[player.code] || {};
        if (rec.muteUntil && rec.muteUntil > now) { send(ws, { type: 'chat_error', msg: '你已被禁言' }); break; }
        // 发言门槛：账号 Lv≥3 或累计注册 ≥30 分钟（挡小号广告）
        if ((rec.accountLv || 1) < 3 && now - (rec.createdAt || now) < 30 * 60 * 1000) {
          send(ws, { type: 'chat_error', msg: '账号达到 3 级后才能发言' });
          break;
        }
        let text = String(msg.text || '').replace(/\s+/g, ' ').trim();
        if (!text) break;
        if ([...text].length > CHAT_MAX_LEN) text = [...text].slice(0, CHAT_MAX_LEN).join('');
        // 联系方式/链接整条拦截
        if (CHAT_CONTACT_RE.test(text)) { chatBlock(player, rec, '消息包含联系方式或链接，已拦截'); break; }
        // 重复内容：归一化（去空格符号）后 60 秒内相同拒发
        const norm = text.replace(/[\s\p{P}\p{S}]/gu, '');
        if (norm && rec.lastChatNorm === norm && now - (rec.lastChatAt || 0) < 60000) {
          chatBlock(player, rec, '请不要重复发送相同内容');
          break;
        }
        // 限速：间隔 ≥5 秒 + 每分钟 ≤6 条
        if (rec.lastChatAt && now - rec.lastChatAt < CHAT_MIN_GAP_MS) {
          send(ws, { type: 'chat_error', msg: '发送太快了，稍等一下（间隔≥5秒）' });
          break;
        }
        rec.chatTimes = (rec.chatTimes || []).filter(t => now - t < 60000);
        if (rec.chatTimes.length >= CHAT_PER_MIN) {
          send(ws, { type: 'chat_error', msg: '发言太频繁（每分钟≤6条）' });
          break;
        }
        text = filterChatText(text);
        rec.lastChatAt = now;
        rec.lastChatNorm = norm;
        rec.chatTimes.push(now);
        pushChatMessage({
          sys: false, code: player.code, name: rec.name || player.name || '无名旅者',
          accountLv: rec.accountLv || 1, avatarHero: (rec.rank && rec.rank.avatarHero) || null, text, ts: now
        });
        break;
      }
      case 'chat_report': {
        if (player.code) chatLog({ report: true, by: player.code, msgId: msg.msgId, ts: Date.now() });
        break;
      }
      case 'chat_history': {
        send(ws, { type: 'chat_history', messages: chatHistory, online: onlineByCode.size });
        break;
      }
      case 'friend_list': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        send(ws, Object.assign({ type: 'friend_list' }, socialSnapshot(player.code)));
        break;
      }

      // ---------- 排行榜 ----------
      case 'report_rank': {
        if (!player.code || !social.players[player.code]) break;
        const rec = social.players[player.code];
        if (msg.accountLv !== undefined) rec.accountLv = GameData.clampLv(msg.accountLv, accountLvCapFor(rec));
        if (msg.rank) { applyRank(rec, msg.rank); markRankDirty(); }
        rec.lastSeen = Date.now();
        saveSocial();
        break;
      }
      case 'rank_subscribe': {
        rankSubs.set(player, RANK_BOARDS.includes(msg.board) ? msg.board : 'power');
        break;
      }
      case 'rank_unsubscribe': {
        rankSubs.delete(player);
        break;
      }
      case 'get_rank': {
        const board = RANK_BOARDS.includes(msg.board) ? msg.board : 'power';
        const entries = rankEntries(board);
        const top = entries.slice(0, 50).map((e, i) => Object.assign({ rank: i + 1 }, pubRank(e.code, player.code)));
        let me = null;
        if (player.code) {
          const idx = entries.findIndex(e => e.code === player.code);
          if (idx >= 0) me = Object.assign({ rank: idx + 1 }, pubRank(player.code, player.code));
        }
        send(ws, { type: 'rank_list', board, top, me, total: entries.length });
        break;
      }

      // ---------- 每周 BOSS ----------
      case 'boss_info': {
        bossWeekCheck();
        send(ws, { type: 'boss_info', state: bossPublicState(player.code) });
        break;
      }
      case 'boss_challenge': {
        if (!player.code || !social.players[player.code]) { send(ws, { type: 'boss_error', msg: '尚未注册，请稍后再试' }); break; }
        bossWeekCheck();
        const def = bossDef();
        if (!def) { send(ws, { type: 'boss_error', msg: '本周 BOSS 尚未开启' }); break; }
        // 击杀后仍可挑战（伤害继续计入个人里程碑与排行榜，全服进度封顶）
        if (bossAttemptsLeft(player.code) <= 0) { send(ws, { type: 'boss_error', msg: '挑战次数已用完，明日再来' }); break; }
        // 阵容校验与 PK 同口径（截断/去重/清洗养成，防作弊）
        const rawTeam = Battle.normalizeTeam(msg.team);
        let team9 = null;
        if (rawTeam) {
          const ids = rawTeam.filter(Boolean);
          const dup = new Set(ids).size !== ids.length;
          if (!dup && ids.length >= 1) team9 = Battle.trimTeam(rawTeam);
        }
        if (!team9 || !Battle.validTeam(team9)) { send(ws, { type: 'boss_error', msg: '阵容不合法，请先在布阵场设置阵容' }); break; }
        const accountLv = GameData.clampLv(msg.accountLv, accountLvCapFor(social.players[player.code]));
        const levels = sanitizeLevels(team9, msg.levels, accountLv);
        const growth = GameData.sanitizeGrowth(team9, msg.growth);
        // BOSS 阵容：基体英雄 + 分离倍率（hpMult/atkMult/defMult），可选小怪（def.minions）
        const bossSlot = def.slot == null ? 1 : def.slot;
        const bossTeam = [null, null, null, null, null, null, null, null, null];
        const statMultB = [null, null, null, null, null, null, null, null, null];
        bossTeam[bossSlot] = def.heroId;
        statMultB[bossSlot] = { hpMult: def.hpMult, atkMult: def.atkMult, defMult: def.defMult };
        (def.minions || []).forEach(mn => {
          bossTeam[mn.slot] = mn.heroId;
          statMultB[mn.slot] = { hpMult: mn.hpMult, atkMult: mn.atkMult, defMult: mn.defMult };
        });
        const seed = Math.floor(Math.random() * 1e9) + 1;
        const result = Battle.simulate(team9, bossTeam, {
          seed, levelsA: levels, accountLvA: accountLv, growthA: growth,
          starB: def.star || 5, statMultB, bossB: bossSlot
        });
        // 伤害计分：只统计打在 BOSS 本体上的伤害（含护盾吸收部分）
        const bossUid = 'B' + bossSlot;
        let damage = 0;
        result.events.forEach(e => (e.results || []).forEach(r => {
          if (r.uid === bossUid) damage += (r.dmg || 0) + (r.absorbed || 0);
        }));
        // 单次计分封顶 = 40% × H0（只防异常值/超模阵容，后期模型不触及）
        const capPct = GameData.WEEKLY_BOSS.ATTEMPT_CAP_PCT;
        if (capPct) damage = Math.min(damage, Math.round(GameData.WEEKLY_BOSS.H0 * capPct / 100));
        const remaining = Math.max(0, bossState.totalHp - bossState.dealtHp);
        const counted = Math.min(damage, remaining); // 全服血池扣减封顶于剩余血量
        const rec = bossPlayerRec(player.code);
        rec.bank = Math.max(0, (rec.bank || 0) - 1); // 开战即扣次数（服务端种子，防刷好种子）
        rec.tries = (rec.tries || 0) + 1;
        rec.damage += damage; // 个人累计按计分伤害全额计入（击杀者不吃亏）
        rec.best = Math.max(rec.best, damage);
        rec.lastAt = Date.now();
        bossState.dealtHp += counted;
        let killed = false;
        if (bossState.dealtHp >= bossState.totalHp && !bossState.killer) { bossState.killer = player.code; bossState.killAt = Date.now(); killed = true; }
        // 里程碑：新达成即发放（grants 队列，客户端自动领取）
        const newMilestones = [];
        (GameData.WEEKLY_BOSS.MILESTONES || []).forEach((m, i) => {
          if (rec.damage >= m.dmg && !rec.milestones.includes(i)) {
            rec.milestones.push(i);
            newMilestones.push(i);
            bossGrant(player.code, bossResolveReward(player.code, m.reward, i), '每周BOSS累计伤害里程碑');
          }
        });
        saveBossState();
        markRankDirty();
        send(ws, {
          type: 'boss_battle', events: result.events, winner: result.winner, seed,
          damage, counted, killed, newMilestones, state: bossPublicState(player.code)
        });
        break;
      }

      // ---------- GM 待领取发放 ----------
      case 'claim_grants': {
        if (!player.code) break;
        send(ws, { type: 'grants', grants: grantListOf(player.code).slice() });
        break;
      }
      case 'grants_done': {
        if (!player.code || !Array.isArray(msg.ids)) break;
        const done = new Set(msg.ids.map(String));
        const before = grantListOf(player.code).length;
        grants[player.code] = grantListOf(player.code).filter(g => !done.has(g.id));
        if (grants[player.code].length !== before) saveJsonFile(GRANTS_FILE, grants);
        break;
      }
      case 'add_friend': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        const target = String(msg.code || '').toUpperCase().trim();
        if (!social.players[target]) { send(ws, { type: 'friend_result', ok: false, msg: '好友码不存在，请核对后重试' }); break; }
        if (target === player.code) { send(ws, { type: 'friend_result', ok: false, msg: '不能添加自己' }); break; }
        if (friendListOf(player.code).includes(target)) { send(ws, { type: 'friend_result', ok: false, msg: '你们已经是好友了' }); break; }
        const myReqs = requestListOf(player.code);
        const revIdx = myReqs.findIndex(r => r.from === target);
        if (revIdx >= 0) {
          // 对方已先申请我：直接互加好友
          myReqs.splice(revIdx, 1);
          addFriendPair(player.code, target);
          saveSocial();
          send(ws, { type: 'friend_result', ok: true, msg: '对方已先申请，已直接成为好友' });
          pushSnapshot(player.code);
          const tp = onlineByCode.get(target);
          if (tp) send(tp.ws, { type: 'friend_added', friend: pubPlayer(player.code) });
          pushSnapshot(target);
          break;
        }
        const theirReqs = requestListOf(target);
        if (theirReqs.some(r => r.from === player.code)) { send(ws, { type: 'friend_result', ok: false, msg: '已发送过申请，等待对方确认' }); break; }
        theirReqs.push({ from: player.code, ts: Date.now() });
        saveSocial();
        send(ws, { type: 'friend_result', ok: true, msg: '好友申请已发送' });
        const tp2 = onlineByCode.get(target);
        if (tp2) send(tp2.ws, { type: 'friend_request', from: pubPlayer(player.code) });
        break;
      }
      case 'respond_friend': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        const from = String(msg.from || '').toUpperCase().trim();
        const reqs = requestListOf(player.code);
        const idx = reqs.findIndex(r => r.from === from);
        if (idx < 0) { send(ws, { type: 'friend_result', ok: false, msg: '申请已失效' }); break; }
        reqs.splice(idx, 1);
        if (msg.accept) {
          addFriendPair(player.code, from);
          send(ws, { type: 'friend_result', ok: true, msg: '已成为好友' });
          const fp = onlineByCode.get(from);
          if (fp) send(fp.ws, { type: 'friend_added', friend: pubPlayer(player.code) });
        } else {
          send(ws, { type: 'friend_result', ok: true, msg: '已拒绝申请' });
        }
        saveSocial();
        pushSnapshot(player.code);
        pushSnapshot(from);
        break;
      }
      case 'remove_friend': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        const target = String(msg.code || '').toUpperCase().trim();
        removeFriendPair(player.code, target);
        saveSocial();
        send(ws, { type: 'friend_result', ok: true, msg: '已删除好友' });
        pushSnapshot(player.code);
        const tp = onlineByCode.get(target);
        if (tp) send(tp.ws, { type: 'friend_removed', code: player.code });
        pushSnapshot(target);
        break;
      }
      case 'send_gift': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        const target = String(msg.code || '').toUpperCase().trim();
        if (!friendListOf(player.code).includes(target)) { send(ws, { type: 'friend_result', ok: false, msg: '只能给好友赠礼' }); break; }
        const today = todayStr();
        if (!social.giftSent[player.code] || typeof social.giftSent[player.code] !== 'object') social.giftSent[player.code] = {};
        const sentRec = social.giftSent[player.code];
        // 只保留近两天记录，防止无限增长
        Object.keys(sentRec).forEach(d => { if (d < today) delete sentRec[d]; });
        const sentToday = Array.isArray(sentRec[today]) ? sentRec[today] : (sentRec[today] = []);
        if (sentToday.includes(target)) { send(ws, { type: 'friend_result', ok: false, msg: '今天已经给这位好友送过啦' }); break; }
        if (sentToday.length >= GIFT_DAILY_SEND_MAX) { send(ws, { type: 'friend_result', ok: false, msg: '今日赠礼已达上限（' + GIFT_DAILY_SEND_MAX + ' 份）' }); break; }
        sentToday.push(target);
        giftListOf(target).push({ from: player.code, gold: GIFT_GOLD, ts: Date.now(), claimed: false });
        saveSocial();
        send(ws, { type: 'friend_result', ok: true, msg: '赠礼已送出（' + GIFT_GOLD + ' 金币）' });
        const tp = onlineByCode.get(target);
        if (tp) send(tp.ws, { type: 'gift_received', from: pubPlayer(player.code), gold: GIFT_GOLD });
        pushSnapshot(player.code);
        break;
      }
      case 'claim_gifts': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        let total = 0;
        giftListOf(player.code).forEach(g => { if (!g.claimed) { g.claimed = true; total += g.gold || 0; } });
        // 已领取记录只保留最近 50 条
        const claimed = giftListOf(player.code).filter(g => g.claimed);
        if (claimed.length > 50) {
          const drop = new Set(claimed.slice(0, claimed.length - 50));
          social.gifts[player.code] = giftListOf(player.code).filter(g => !drop.has(g));
        }
        saveSocial();
        send(ws, { type: 'gifts_claimed', gold: total });
        pushSnapshot(player.code);
        break;
      }
      case 'invite_pk': {
        if (!player.code) { send(ws, { type: 'friend_result', ok: false, msg: '尚未注册' }); break; }
        const target = String(msg.code || '').toUpperCase().trim();
        if (!friendListOf(player.code).includes(target)) { send(ws, { type: 'friend_result', ok: false, msg: '只能挑战好友' }); break; }
        const tp = onlineByCode.get(target);
        if (!tp || tp.ws.readyState !== 1) { send(ws, { type: 'friend_result', ok: false, msg: '对方不在线' }); break; }
        if (tp.room) { send(ws, { type: 'friend_result', ok: false, msg: '对方正在对战中' }); break; }
        leaveRoom(player, true);
        if (matchQueue === player) matchQueue = null;
        const code = newCode();
        const room = { code, players: [player, null], inviteTo: target, inviteFrom: player.code };
        rooms.set(code, room);
        player.room = code;
        room.inviteTimer = setTimeout(() => {
          if (rooms.get(code) === room && !room.players[1]) {
            rooms.delete(code);
            if (player.room === code) player.room = null;
            send(player.ws, { type: 'pk_invite_timeout' });
          }
        }, 60000);
        send(ws, { type: 'pk_invite_sent', room: code, to: pubPlayer(target) });
        send(tp.ws, { type: 'pk_invite', room: code, from: pubPlayer(player.code) });
        break;
      }
      case 'accept_pk': {
        const room = rooms.get(String(msg.room || '').toUpperCase().trim());
        if (!room || !player.code || room.inviteTo !== player.code || room.players[1]) {
          send(ws, { type: 'friend_result', ok: false, msg: '邀请已失效' });
          break;
        }
        if (room.inviteTimer) { clearTimeout(room.inviteTimer); room.inviteTimer = null; }
        leaveRoom(player, true);
        if (matchQueue === player) matchQueue = null;
        room.players[1] = player;
        player.room = room.code;
        room.inviteTo = null;
        send(ws, { type: 'room_joined', code: room.code, opponentName: room.players[0].name });
        send(room.players[0].ws, { type: 'opponent_joined', name: player.name });
        break;
      }
      case 'decline_pk': {
        const room = rooms.get(String(msg.room || '').toUpperCase().trim());
        if (room && player.code && room.inviteTo === player.code) {
          if (room.inviteTimer) { clearTimeout(room.inviteTimer); room.inviteTimer = null; }
          const inviter = room.players[0];
          rooms.delete(room.code);
          if (inviter && inviter.room === room.code) inviter.room = null;
          if (inviter) send(inviter.ws, { type: 'pk_declined', from: pubPlayer(player.code) });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    rankSubs.delete(player);
    if (matchQueue === player) matchQueue = null;
    leaveRoom(player, true);
    if (player.code && onlineByCode.get(player.code) === player) {
      onlineByCode.delete(player.code);
      const rec = social.players[player.code];
      if (rec) { rec.lastSeen = Date.now(); saveSocial(); }
      notifyPresence(player.code, false);
      broadcastOnlineCount();
    }
  });
});

try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { console.error('data dir create failed:', e.message); }
try { bossWeekCheck(); } catch (e) { console.error('weekly boss init failed:', e.message); }
server.listen(PORT, () => {
  console.log('idle-rpg server listening on port ' + PORT + ' (social players: ' + Object.keys(social.players).length + ')');
});
