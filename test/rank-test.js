'use strict';
// 排行榜全流程测试：多客户端上报 → 四榜排序/平局规则 → 钳制 → 自己名次（前 50 外）
// 用法：TEST_PORT=8799 node test/rank-test.js（或 TEST_URL=wss://game.shiguanggift.icu）
const WebSocket = require('ws');
const GD = require('../shared/heroes.js');
const PORT = process.env.TEST_PORT || 8788;
const URL = process.env.TEST_URL || ('ws://127.0.0.1:' + PORT);

// 与 server.js 相同的战力上限估算（满养成最强 5 人，含满配副属性与力量套装）。
// 等级无上限后服务端按玩家有效等级计算；刷子 E 是新注册账号，动态钳制上限 = 20，故按 Lv20 计算。
const MAX_POWER = (() => {
  const maxSubs = [{ k: 'atkPct', v: 6 }, { k: 'hpPct', v: 6 }, { k: 'defPct', v: 6 }];
  const maxGrowth = {
    star: GD.GROWTH.MAX_STAR, tier: GD.GROWTH.MAX_TIER, skillLv: GD.GROWTH.MAX_SKILL_LV,
    soulLv: GD.SOUL.MAX_LV, soulOn: true, // 满级专属魂器战力计入钳制上限（与 server.js 同步）
    equip: GD.GROWTH.EQUIP.SLOT_ORDER.map(slot => ({
      slot, quality: 'legend', lv: GD.GROWTH.EQUIP.MAX_LV, set: 'might', subs: maxSubs
    }))
  };
  const powers = GD.HEROES.map(h => GD.unitPowerOf(GD.calcStats(h, {
    lv: 20, accountLv: 20, growth: maxGrowth
  }))).sort((a, b) => b - a);
  return Math.ceil(powers.slice(0, 5).reduce((s, v) => s + v, 0));
})();

function randCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}

function client(name) {
  const ws = new WebSocket(URL);
  const c = { ws, name, msgs: [], waiters: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    c.msgs.push(m);
    c.waiters = c.waiters.filter(w => {
      if (w.type === m.type && (!w.pred || w.pred(m))) { w.resolve(m); return false; }
      return true;
    });
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.waitFor = (type, pred, timeout = 10000) => new Promise((resolve, reject) => {
    if (typeof pred === 'number') { timeout = pred; pred = null; }
    const found = c.msgs.find(m => m.type === type && (!pred || pred(m)));
    if (found) return resolve(found);
    const t = setTimeout(() => reject(new Error(name + ' 等待 ' + type + ' 超时，已收到: ' + c.msgs.map(m => m.type).join(','))), timeout);
    c.waiters.push({ type, pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
  });
  c.ready = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  return c;
}

function assert(cond, msg) { if (!cond) throw new Error('断言失败: ' + msg); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function rankPayload(o) {
  return Object.assign({
    accountExp: 0, stageCleared: 0, totalStars: 0, teamPower: 100,
    pkWin: 0, pkTotal: 0, heroCount: 1,
    team: ['ron', null, null, null, null, null, null, null, null],
    teamLevels: { ron: 1 }, avatarHero: 'ron'
  }, o || {});
}

async function registerPlayer(name, accountLv, rank) {
  const c = client(name);
  await c.ready;
  const code = randCode();
  c.send({ type: 'register', code, uid: 'rank-test-' + code, name, accountLv, rank: rankPayload(rank) });
  const r = await c.waitFor('registered');
  assert(r.code === code, name + ' 注册好友码不一致');
  c.code = code;
  return c;
}

async function getRank(c, board) {
  c.msgs = c.msgs.filter(m => m.type !== 'rank_list');
  c.send({ type: 'get_rank', board });
  return c.waitFor('rank_list', m => m.board === board);
}

(async () => {
  // ---- 1. 四名玩家不同数值，验证四榜排序 ----
  const A = await registerPlayer('榜甲', 10, { accountExp: 50, stageCleared: 8, totalStars: 20, teamPower: 3000, pkWin: 10, pkTotal: 20, heroCount: 9 });
  const B = await registerPlayer('榜乙', 12, { accountExp: 10, stageCleared: 8, totalStars: 24, teamPower: 2500, pkWin: 10, pkTotal: 12, heroCount: 10 });
  const C = await registerPlayer('榜丙', 12, { accountExp: 90, stageCleared: 6, totalStars: 18, teamPower: 3500, pkWin: 5, pkTotal: 5, heroCount: 8 });
  const D = await registerPlayer('榜丁', 5, { accountExp: 0, stageCleared: 3, totalStars: 9, teamPower: 800, pkWin: 0, pkTotal: 2, heroCount: 4 });
  console.log('✓ 4 名玩家注册并上报');

  // 战力榜：C(3500) > A(3000) > B(2500) > D(800)
  let list = await getRank(A, 'power');
  let codes = list.top.map(e => e.code);
  assert(codes[0] === C.code && codes[1] === A.code && codes[2] === B.code && codes[3] === D.code,
    '战力榜顺序应为 C>A>B>D，实际 ' + codes.join(','));
  assert(list.me && list.me.rank === 2 && list.me.code === A.code, '甲在战力榜应为第 2 名');
  console.log('✓ 战力榜排序 + 自己名次');

  // 等级榜：C(Lv12 exp90) > B(Lv12 exp10) > A(Lv10) > D(Lv5)
  list = await getRank(A, 'level');
  codes = list.top.map(e => e.code);
  assert(codes[0] === C.code && codes[1] === B.code && codes[2] === A.code && codes[3] === D.code,
    '等级榜平局应比经验 C>B>A>D，实际 ' + codes.join(','));
  console.log('✓ 等级榜排序（平局比经验）');

  // 推图榜：B(8关24星) > A(8关20星) > C(6关) > D(3关)
  list = await getRank(A, 'stage');
  codes = list.top.map(e => e.code);
  assert(codes[0] === B.code && codes[1] === A.code && codes[2] === C.code && codes[3] === D.code,
    '推图榜平局应比星数 B>A>C>D，实际 ' + codes.join(','));
  console.log('✓ 推图榜排序（平局比星数）');

  // PK 榜：B(10胜 胜率83%) > A(10胜 50%) > C(5胜) > D(0胜)
  list = await getRank(A, 'pk');
  codes = list.top.map(e => e.code);
  assert(codes[0] === B.code && codes[1] === A.code && codes[2] === C.code && codes[3] === D.code,
    'PK 榜平局应比胜率 B>A>C>D，实际 ' + codes.join(','));
  console.log('✓ PK 榜排序（平局比胜率）');

  // ---- 2. 钳制：上报超限数值 ----
  const E = await registerPlayer('刷子', 99, {
    accountExp: 999999, stageCleared: 99999, totalStars: 99999, teamPower: 999999,
    pkWin: 50, pkTotal: 10, heroCount: 99,
    team: ['ron', 'ron', '不存在', null, null, null, null, null, null],
    teamLevels: { ron: 99 }, avatarHero: '不存在'
  });
  list = await getRank(E, 'power');
  const eEntry = list.top.find(e => e.code === E.code);
  assert(eEntry, '钳制玩家应出现在榜单');
  assert(eEntry.stageCleared === 1000, '关卡应钳制到 1000（无限关卡上限），实际 ' + eEntry.stageCleared);
  assert(eEntry.totalStars === 3000, '星数应钳制到关卡数×3=3000，实际 ' + eEntry.totalStars);
  assert(eEntry.teamPower > 0 && eEntry.teamPower <= MAX_POWER && eEntry.teamPower < 999999, '战力应钳制到上限内，实际 ' + eEntry.teamPower);
  assert(eEntry.heroCount === GD.HEROES.length, '收集数应钳制到 ' + GD.HEROES.length + '，实际 ' + eEntry.heroCount);
  assert(eEntry.pkTotal >= eEntry.pkWin, '总场次不应小于胜场');
  assert(eEntry.accountLv === 20, '新账号等级应动态钳制到 20，实际 ' + eEntry.accountLv);
  assert(eEntry.team.filter(Boolean).length === 1 && eEntry.team[0] === 'ron', '阵容应去重并过滤非法英雄');
  assert(eEntry.teamLevels.ron === 20, '英雄等级应钳制到 20，实际 ' + eEntry.teamLevels.ron);
  assert(eEntry.avatarHero === null, '非法头像英雄应置空');
  assert(eEntry.clamped === true, '超限上报应标记 clamped');
  console.log('✓ 钳制规则（关卡/星数/战力/收集/PK/等级/阵容）');

  // ---- 3. 好友标识 ----
  A.send({ type: 'add_friend', code: B.code });
  await A.waitFor('friend_result', m => m.ok);
  B.send({ type: 'respond_friend', from: A.code, accept: true });
  await B.waitFor('friend_result', m => m.ok);
  list = await getRank(A, 'power');
  const bEntry = list.top.find(e => e.code === B.code);
  assert(bEntry && bEntry.isFriend === true, '好友在榜单中应有标识');
  const cEntry = list.top.find(e => e.code === C.code);
  assert(cEntry && cEntry.isFriend === false, '非好友不应有好友标识');
  console.log('✓ 好友标识');

  // ---- 4. report_rank 更新后榜单变化 ----
  D.send({ type: 'report_rank', accountLv: 15, rank: rankPayload({ teamPower: 4000, stageCleared: 9, totalStars: 27 }) });
  await sleep(300);
  list = await getRank(A, 'power');
  codes = list.top.map(e => e.code);
  // 首位是钳制玩家 E（战力上限 MAX_POWER），丁 4000 应升至第 2（原第 4）
  assert(codes[0] === E.code && codes[1] === D.code, '丁上报新战力 4000 后应升至第 2，实际顺序 ' + codes.slice(0, 3).join(','));
  console.log('✓ report_rank 更新生效');

  // ---- 5. 前 50 截断 + 自己在 50 名外仍返回 ----
  const fillers = [];
  for (let i = 0; i < 52; i++) {
    fillers.push(await registerPlayer('填充' + i, 3, { teamPower: 100 + i }));
  }
  const last = fillers[0]; // 战力 100，最低
  list = await getRank(last, 'power');
  assert(list.top.length === 50, '榜单应只返回前 50，实际 ' + list.top.length);
  assert(list.me && list.me.rank > 50, '自己在 50 名外也应返回名次，实际 ' + (list.me && list.me.rank));
  assert(list.total >= 57, 'total 应为全部上报人数，实际 ' + list.total);
  console.log('✓ 前 50 截断 + 自己名次（第 ' + list.me.rank + ' 名 / 共 ' + list.total + ' 人）');

  [A, B, C, D, E, ...fillers].forEach(c => { try { c.ws.close(); } catch (e) {} });
  console.log('\n排行榜测试全部通过');
  process.exit(0);
})().catch(e => { console.error('\n排行榜测试失败:', e.message); process.exit(1); });
