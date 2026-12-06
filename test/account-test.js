'use strict';
// 账号系统 API 测试：注册/登录/限速/云存档冲突/改密/恢复码重置/WS token 绑定
// 用法：TEST_PORT=8799 node test/account-test.js（服务器需以独立 DATA_DIR 启动）
const http = require('http');
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8799;
const BASE = 'http://127.0.0.1:' + PORT;
let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; console.log('✓', name); }
  else { failed++; console.log('✗ FAIL:', name); }
}
function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : '';
    const r = http.request(BASE + path, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
        token ? { Authorization: 'Bearer ' + token } : {})
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(buf) }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    r.on('error', reject);
    r.end(data);
  });
}
function mkSave(stage, lv) {
  return {
    name: '测试旅者', team: ['ron', null, null, null, null, null, null, null, null],
    stageCleared: stage, stageStars: [3, 3, 0, 0, 0, 0, 0, 0, 0, 0],
    account: { lv, exp: 0 }, heroes: { ron: { lv: 5, exp: 0, star: 1, tier: 0, skillLv: 1, shards: 0 } },
    unlocked: ['ron'], pkWin: 0, pkLose: 0, gold: 100, gem: 10,
    friendCode: 'AAAAAA', uid: 'u-test-1'
  };
}
(async () => {
  const U = 'tester' + Math.floor(Math.random() * 1e6);
  // 注册
  let r = await req('POST', '/api/register', { username: U, password: 'secret1', friendCode: 'ZZZZ99', uid: 'u-test-1' });
  ok(r.status === 200 && r.body.ok && r.body.token, '注册成功并返回 token');
  ok(r.body.friendCode === 'ZZZZ99', '注册绑定游客好友码 ZZZZ99');
  ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.body.recoveryCode || ''), '返回一次性恢复码（16字符）');
  const recovery = r.body.recoveryCode;
  const token1 = r.body.token;
  // 重复注册
  r = await req('POST', '/api/register', { username: U, password: 'secret1' });
  ok(r.status === 409, '重复用户名 409');
  // 短密码
  r = await req('POST', '/api/register', { username: U + 'x', password: '123' });
  ok(r.status === 400, '密码 <6 位拒绝');
  // 错误登录 + 限速
  for (let i = 0; i < 5; i++) r = await req('POST', '/api/login', { username: U, password: 'wrong' + i });
  ok(r.status === 401, '错误密码 401');
  r = await req('POST', '/api/login', { username: U, password: 'secret1' });
  ok(r.status === 429, '5 次失败后限速 429（正确密码也被锁）');
  // 用已注册 token 做存档测试（绕过登录锁）
  r = await req('POST', '/api/save', { save: mkSave(3, 5), saveAt: 1000 }, token1);
  ok(r.body.ok && r.body.accepted, '首次上传存档接受');
  r = await req('POST', '/api/save', { save: mkSave(2, 4), saveAt: 2000 }, token1);
  ok(r.body.ok && !r.body.accepted && r.body.save && r.body.save.stageCleared === 3, '低进度存档被拒绝并回传服务端存档');
  r = await req('POST', '/api/save', { save: mkSave(3, 5), saveAt: 3000 }, token1);
  ok(r.body.ok && r.body.accepted, '同进度较新时间戳接受');
  r = await req('POST', '/api/save', { save: mkSave(9, 8), saveAt: 500 }, token1);
  ok(r.body.ok && r.body.accepted, '高进度（旧时间戳）接受');
  r = await req('GET', '/api/save', undefined, token1);
  ok(r.body.ok && r.body.save.stageCleared === 9 && r.body.friendCode === 'ZZZZ99', '拉取云存档与好友码');
  r = await req('GET', '/api/save', undefined, 'badtoken');
  ok(r.status === 401, '坏 token 401');
  // 改密（旧 token 保留，其他会话下线）
  r = await req('POST', '/api/change-password', { oldPassword: 'secret1', newPassword: 'secret2' }, token1);
  ok(r.body.ok, '修改密码成功');
  r = await req('GET', '/api/save', undefined, token1);
  ok(r.status === 200, '改密后当前会话仍有效');
  // 恢复码重置（与登录分开计数，成功后轮换新恢复码）
  r = await req('POST', '/api/reset-password', { username: U, recoveryCode: recovery, newPassword: 'secret3' });
  ok(r.body.ok && r.body.recoveryCode && r.body.recoveryCode !== recovery, '恢复码重置密码成功并轮换新恢复码');
  const recovery2 = r.body.recoveryCode;
  r = await req('POST', '/api/reset-password', { username: U, recoveryCode: recovery, newPassword: 'secretX' });
  ok(r.status === 401, '旧恢复码失效（一次性）');
  r = await req('GET', '/api/save', undefined, token1);
  ok(r.status === 401, '重置后旧会话全部下线');
  r = await req('POST', '/api/login', { username: U, password: 'secret3' });
  ok(r.body.ok && r.body.token && r.body.save.stageCleared === 9, '新密码登录并带回云存档');
  const token2 = r.body.token;
  // 恢复码再生成
  r = await req('POST', '/api/recovery/regenerate', { password: 'secret3' }, token2);
  ok(r.body.ok && r.body.recoveryCode && r.body.recoveryCode !== recovery, '重新生成恢复码');
  // 登出
  r = await req('POST', '/api/logout', {}, token2);
  ok(r.body.ok, '登出');
  r = await req('GET', '/api/save', undefined, token2);
  ok(r.status === 401, '登出后 token 失效');
  // WS token 绑定：登录拿新 token，register 带 token 应返回账号好友码（即使客户端传别的码）
  r = await req('POST', '/api/login', { username: U, password: 'secret3' });
  const token3 = r.body.token;
  await new Promise(resolve => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const to = setTimeout(() => { ok(false, 'WS registered 超时'); ws.close(); resolve(); }, 8000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'register', code: 'BBBBBB', uid: 'u-other-device', name: '测试旅者', accountLv: 8, token: token3 })));
    ws.on('message', m => {
      const msg = JSON.parse(m);
      if (msg.type === 'registered') {
        clearTimeout(to);
        ok(msg.code === 'ZZZZ99', 'WS 带 token 注册返回账号好友码（换设备不变）');
        ok(msg.account === U, 'WS registered 带账号名');
        ws.close(); resolve();
      }
    });
    ws.on('error', () => { clearTimeout(to); ok(false, 'WS 连接错误'); resolve(); });
  });
  // 游客 WS 注册不受影响
  await new Promise(resolve => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const to = setTimeout(() => { ok(false, '游客 WS registered 超时'); ws.close(); resolve(); }, 8000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'register', code: 'CCCCCC', uid: 'u-guest-9', name: '游客', accountLv: 1 })));
    ws.on('message', m => {
      const msg = JSON.parse(m);
      if (msg.type === 'registered') {
        clearTimeout(to);
        ok(msg.code === 'CCCCCC' && !msg.account, '游客 WS 注册照常（无账号）');
        ws.close(); resolve();
      }
    });
    ws.on('error', () => { clearTimeout(to); ok(false, '游客 WS 连接错误'); resolve(); });
  });
  // 游客冒领账号好友码被封堵：无 token 用 ZZZZ99（已绑定账号）注册 → 服务器另发新码
  await new Promise(resolve => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const to = setTimeout(() => { ok(false, '冒领测试超时'); ws.close(); resolve(); }, 8000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'register', code: 'ZZZZ99', uid: '', name: '冒领者', accountLv: 1 })));
    ws.on('message', m => {
      const msg = JSON.parse(m);
      if (msg.type === 'registered') {
        clearTimeout(to);
        ok(msg.code !== 'ZZZZ99' && !msg.account, '游客冒领账号好友码被另发新码');
        ws.close(); resolve();
      }
    });
    ws.on('error', () => { clearTimeout(to); ok(false, '冒领测试 WS 错误'); resolve(); });
  });

  console.log('\n通过 ' + passed + ' / 失败 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('测试异常:', e); process.exit(1); });
