'use strict';
// 世界聊天测试：双客户端互发、历史推送、限速、敏感词过滤、在线人数
const WebSocket = require('ws');
const URL = process.env.TEST_URL || 'ws://127.0.0.1:8799';
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } console.log('✓', msg); };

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
  c.send = (o) => ws.send(JSON.stringify(Object.assign({ name }, o)));
  c.waitFor = (type, pred, timeout = 6000) => new Promise((resolve, reject) => {
    const found = c.msgs.find(m => m.type === type && (!pred || pred(m)));
    if (found) return resolve(found);
    const w = { type, pred, resolve };
    c.waiters.push(w);
    setTimeout(() => reject(new Error(name + ' 等待 ' + type + ' 超时')), timeout);
  });
  c.ready = new Promise(res => ws.on('open', res));
  return c;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const a = client('甲'), b = client('乙');
  await Promise.all([a.ready, b.ready]);
  a.send({ type: 'register', code: '', uid: 'chat-test-a', accountLv: 5 });
  b.send({ type: 'register', code: '', uid: 'chat-test-b', accountLv: 7 });
  const ra = await a.waitFor('registered');
  const rb = await b.waitFor('registered');
  assert(ra.code && rb.code && ra.code !== rb.code, '双客户端注册成功');

  // 历史推送 + 在线人数
  const hist = await a.waitFor('chat_history');
  assert(Array.isArray(hist.messages), '上线推送聊天历史');
  const onl = await a.waitFor('chat_online', m => m.online >= 2);
  assert(onl.online >= 2, '在线人数广播 ≥2 (' + onl.online + ')');

  // 互发消息
  a.send({ type: 'chat_send', text: '大家好，我是甲' });
  const got = await b.waitFor('chat_msg', m => m.msg && m.msg.text === '大家好，我是甲');
  assert(got.msg.name === '甲' && got.msg.accountLv === 5, '乙收到甲的消息（昵称+等级）');

  // 限速：2 秒内连发第二条被拒
  a.send({ type: 'chat_send', text: '第二条' });
  const err = await a.waitFor('chat_error');
  assert(!!err.msg, '限速生效并提示客户端: ' + err.msg);

  // 敏感词过滤
  await sleep(5100);
  a.send({ type: 'chat_send', text: '有人代充吗' });
  const filtered = await b.waitFor('chat_msg', m => m.msg && m.msg.text.includes('***'));
  assert(filtered.msg.text === '有人***吗', '敏感词替换为 ***: ' + filtered.msg.text);

  // 超长截断 60 字
  await sleep(5100);
  a.send({ type: 'chat_send', text: '长'.repeat(80) });
  const long = await b.waitFor('chat_msg', m => m.msg && m.msg.text.length === 60);
  assert(long.msg.text.length === 60, '超长消息截断到 60 字');

  // 新玩家上线拿到历史（含之前的消息）
  const c = client('丙');
  await c.ready;
  c.send({ type: 'register', code: '', uid: 'chat-test-c', accountLv: 3 });
  const histC = await c.waitFor('chat_history');
  assert(histC.messages.some(m => m.text === '大家好，我是甲'), '新玩家历史含旧消息');
  assert(histC.messages.length <= 50, '历史至多 50 条 (' + histC.messages.length + ')');

  // 未注册不能发
  const d = client('丁');
  await d.ready;
  d.send({ type: 'chat_send', text: '未注册消息' });
  const errD = await d.waitFor('chat_error');
  assert(!!errD.msg, '未注册发送被拒');

  console.log('\n世界聊天测试全部通过');
  process.exit(0);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
