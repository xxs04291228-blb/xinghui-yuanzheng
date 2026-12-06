'use strict';
// 排行榜实时推送测试：B 订阅后 A 上报新快照 → B 收到 rank_update（含自己名次）；退订后不再推送
// 用法：TEST_PORT=8799 node test/rank-realtime-test.js（需干净 DATA_DIR）
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8799;
let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; console.log('✓', name); }
  else { failed++; console.log('✗ FAIL:', name); }
}
function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const inbox = [];
    const waiters = [];
    ws.on('message', m => {
      const msg = JSON.parse(m);
      inbox.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(msg)) { waiters[i].resolve(msg); waiters.splice(i, 1); }
      }
    });
    ws.on('open', () => resolve({
      ws,
      send: o => ws.send(JSON.stringify(o)),
      waitFor: (pred, ms) => new Promise((res, rej) => {
        const found = inbox.find(pred);
        if (found) return res(found);
        const w = { pred, resolve: res };
        waiters.push(w);
        setTimeout(() => rej(new Error('timeout')), ms || 6000);
      }),
      count: pred => inbox.filter(pred).length,
      close: () => ws.close()
    }));
    ws.on('error', reject);
  });
}
function rankSnap(power, stage) {
  return {
    accountExp: 0, stageCleared: stage, totalStars: stage * 3, teamPower: power,
    pkWin: 0, pkTotal: 0, heroCount: 3,
    team: ['ron', null, null, null, null, null, null, null, null],
    teamLevels: { ron: 5 }, avatarHero: 'ron'
  };
}
(async () => {
  const A = await connect();
  const B = await connect();
  A.send({ type: 'register', code: 'RTAAA1', uid: 'u-rt-a', name: '玩家A', accountLv: 5, rank: rankSnap(1000, 3) });
  B.send({ type: 'register', code: 'RTBBB1', uid: 'u-rt-b', name: '玩家B', accountLv: 5, rank: rankSnap(2000, 3) });
  await A.waitFor(m => m.type === 'registered');
  await B.waitFor(m => m.type === 'registered');
  // B 打开排行榜（战力榜）并订阅
  B.send({ type: 'get_rank', board: 'power' });
  const list1 = await B.waitFor(m => m.type === 'rank_list');
  ok(list1.top.length >= 2 && list1.top[0].code === 'RTBBB1', '初始战力榜 B 第一');
  ok(list1.me && list1.me.rank === 1, 'B 自己名次第 1');
  B.send({ type: 'rank_subscribe', board: 'power' });
  // A 战力暴涨上报 → B 应在 ~1-2 秒内收到 rank_update
  A.send({ type: 'report_rank', accountLv: 5, rank: rankSnap(5000, 3) });
  const upd = await B.waitFor(m => m.type === 'rank_update' && m.board === 'power', 6000);
  ok(upd.top[0].code === 'RTAAA1', '推送后 A 登顶战力榜');
  ok(upd.me && upd.me.rank === 2, '推送带 B 自己新名次（第 2）');
  // A 连续上报 3 次（节流合并：1 秒内多次变化只推一波）
  const before = B.count(m => m.type === 'rank_update');
  A.send({ type: 'report_rank', accountLv: 5, rank: rankSnap(6000, 3) });
  A.send({ type: 'report_rank', accountLv: 5, rank: rankSnap(7000, 3) });
  A.send({ type: 'report_rank', accountLv: 5, rank: rankSnap(8000, 3) });
  await new Promise(r => setTimeout(r, 2200));
  const pushed = B.count(m => m.type === 'rank_update') - before;
  ok(pushed >= 1 && pushed <= 2, '节流合并：3 次上报只推 ' + pushed + ' 波');
  // B 退订 → A 再上报，B 不应再收到
  B.send({ type: 'rank_unsubscribe' });
  await new Promise(r => setTimeout(r, 300));
  const before2 = B.count(m => m.type === 'rank_update');
  A.send({ type: 'report_rank', accountLv: 5, rank: rankSnap(9000, 3) });
  await new Promise(r => setTimeout(r, 2200));
  ok(B.count(m => m.type === 'rank_update') === before2, '退订后不再推送');
  // 未订阅的 A 不应收到 rank_update
  ok(A.count(m => m.type === 'rank_update') === 0, '未订阅连接不收推送');
  A.close(); B.close();
  console.log('\n通过 ' + passed + ' / 失败 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('测试异常:', e.message); process.exit(1); });
