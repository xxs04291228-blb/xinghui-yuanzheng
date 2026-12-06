'use strict';
// 好友系统全流程测试：注册 → 申请 → 同意 → 列表/在线 → 赠礼/领取 → 好友 PK 邀请 → 战斗同步
// 用法：TEST_PORT=8799 node test/social-test.js（或 TEST_URL=wss://game.shiguanggift.icu）
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8788;
const URL = process.env.TEST_URL || ('ws://127.0.0.1:' + PORT);

const TEAM_A = ['grum', 'barok', 'ron', 'vera', 'sera', null]; // 旧 6 格协议，5 人
const TEAM_B = ['grum', 'kaiser', 'yueli', 'elena', 'thorn', null]; // 旧 6 格协议，5 人

// 每次运行生成新好友码，避免与既有数据冲突
function randCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
const CODE_A = randCode(), CODE_B = randCode();
const UID_A = 'test-a-' + Date.now(), UID_B = 'test-b-' + Date.now();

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
  c.waitFor = (type, pred, timeout = 8000) => new Promise((resolve, reject) => {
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

(async () => {
  const a = client('甲'), b = client('乙');
  await Promise.all([a.ready, b.ready]);

  // 1. 注册
  a.send({ type: 'register', code: CODE_A, uid: UID_A, name: '测试甲', accountLv: 5 });
  const ra = await a.waitFor('registered');
  assert(ra.code === CODE_A, '甲好友码应为 ' + CODE_A + '，实际 ' + ra.code);
  b.send({ type: 'register', code: CODE_B, uid: UID_B, name: '测试乙', accountLv: 7 });
  const rb = await b.waitFor('registered');
  assert(rb.code === CODE_B, '乙好友码应为 ' + CODE_B + '，实际 ' + rb.code);
  console.log('✓ 注册成功，甲码', ra.code, '乙码', rb.code);

  // 2. 申请不存在的好友码应报错
  a.send({ type: 'add_friend', code: 'ZZZZZZ' });
  const bad = await a.waitFor('friend_result', m => m.ok === false);
  console.log('✓ 不存在的好友码被拒绝:', bad.msg);

  // 3. 甲申请乙 → 乙收到推送
  a.send({ type: 'add_friend', code: CODE_B });
  const okA = await a.waitFor('friend_result', m => m.ok === true);
  const reqB = await b.waitFor('friend_request');
  assert(reqB.from.code === CODE_A && reqB.from.name === '测试甲', '乙应收到来自甲的申请');
  console.log('✓ 申请已发送且乙收到推送:', okA.msg);

  // 4. 重复申请去重
  a.send({ type: 'add_friend', code: CODE_B });
  const dup = await a.waitFor('friend_result', m => m.ok === false && /已发送/.test(m.msg));
  console.log('✓ 重复申请被去重:', dup.msg);

  // 5. 乙同意 → 双方好友列表更新
  b.send({ type: 'respond_friend', from: CODE_A, accept: true });
  const addedA = await a.waitFor('friend_added');
  assert(addedA.friend.code === CODE_B, '甲应收到 friend_added（乙）');
  const listB = await b.waitFor('friend_list', m => m.friends && m.friends.some(f => f.code === CODE_A));
  const fa = listB.friends.find(f => f.code === CODE_A);
  assert(fa.online === true && fa.accountLv === 5, '乙列表中甲应在线且 Lv.5');
  console.log('✓ 同意申请，双向好友建立，在线状态与等级正确');

  // 6. 赠礼：甲→乙 20 金，乙收到推送并领取
  a.send({ type: 'send_gift', code: CODE_B });
  const giftPush = await b.waitFor('gift_received');
  assert(giftPush.gold === 20 && giftPush.from.code === CODE_A, '乙应收到 20 金赠礼推送');
  a.send({ type: 'send_gift', code: CODE_B });
  const giftDup = await a.waitFor('friend_result', m => m.ok === false && /今天已经给这位好友送过/.test(m.msg));
  console.log('✓ 同日重复赠礼被拦截:', giftDup.msg);
  b.send({ type: 'claim_gifts' });
  const claimed = await b.waitFor('gifts_claimed');
  assert(claimed.gold === 20, '乙领取应得 20 金，实际 ' + claimed.gold);
  console.log('✓ 赠礼领取成功 +20 金币');

  // 7. 好友 PK：甲邀请乙 → 乙接受 → 组队准备 → 战斗同步
  a.send({ type: 'invite_pk', code: CODE_B });
  const sent = await a.waitFor('pk_invite_sent');
  const invite = await b.waitFor('pk_invite');
  assert(invite.room === sent.room && invite.from.code === CODE_A, '乙应收到甲的 PK 邀请');
  b.send({ type: 'accept_pk', room: invite.room });
  const joinedB = await b.waitFor('room_joined');
  const joinedA = await a.waitFor('opponent_joined');
  console.log('✓ 好友 PK 邀请接受，双方进房:', joinedB.code, '| 甲看到对手:', joinedA.name);
  a.send({ type: 'set_team', team: TEAM_A });
  b.send({ type: 'set_team', team: TEAM_B });
  await Promise.all([a.waitFor('team_ok'), b.waitFor('team_ok')]);
  a.send({ type: 'ready' });
  b.send({ type: 'ready' });
  const [ba, bb] = await Promise.all([a.waitFor('battle'), b.waitFor('battle')]);
  assert(JSON.stringify(ba.events) === JSON.stringify(bb.events), '好友 PK 双方事件应一致');
  console.log('✓ 好友 PK 战斗同步，胜方:', ba.winner);
  a.send({ type: 'leave' }); b.send({ type: 'leave' });

  // 8. 离线邀请应提示对方不在线
  b.ws.close();
  await new Promise(r => setTimeout(r, 600));
  a.send({ type: 'invite_pk', code: CODE_B });
  const offline = await a.waitFor('friend_result', m => m.ok === false && /不在线/.test(m.msg));
  console.log('✓ 离线邀请被提示:', offline.msg);

  // 9. 删除好友
  a.send({ type: 'remove_friend', code: CODE_B });
  const listA = await a.waitFor('friend_list', m => m.friends && !m.friends.some(f => f.code === CODE_B));
  console.log('✓ 删除好友成功，甲好友数:', listA.friends.length);

  a.ws.close();
  console.log('ALL SOCIAL TESTS PASSED');
  process.exit(0);
})().catch(e => { console.error('SOCIAL TEST FAILED:', e.message); process.exit(1); });
