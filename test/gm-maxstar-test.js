'use strict';
// GM 一键满星测试：查英雄星级 / 单英雄满星 / 解锁+满星 / 全部满星 / 游客拒绝 / 审计日志 / WS save_refresh 推送 / 旧档上传不覆盖满星
// 用法：TEST_PORT=8799 GM_TEST_PW=<gm口令> node test/gm-maxstar-test.js（服务器需以独立 DATA_DIR 启动，且 DATA_DIR/gm.json 已配置）
const http = require('http');
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8799;
const BASE = 'http://127.0.0.1:' + PORT;
const GM_PW = process.env.GM_TEST_PW || '';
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
function mkSave(code) {
  return {
    name: '满星测试', team: ['ron', null, null, null, null, null, null, null, null],
    stageCleared: 3, stageStars: [3, 3, 0, 0, 0, 0, 0, 0, 0, 0],
    account: { lv: 5, exp: 0 },
    heroes: { ron: { lv: 5, exp: 0, star: 3, tier: 0, skillLv: 1, shards: 0 } },
    unlocked: ['ron'], pkWin: 0, pkLose: 0, gold: 100, gem: 10,
    friendCode: code, uid: 'u-gm-test'
  };
}
(async () => {
  if (!GM_PW) { console.error('需要 GM_TEST_PW 环境变量'); process.exit(1); }
  const U = 'gmstar' + Math.floor(Math.random() * 1e6);
  let CODE = 'GMSTR1';
  // 注册账号并绑定好友码，上传存档（ron 3★ 已解锁，其余未解锁）；绑码被占时以服务端返回码为准
  let r = await req('POST', '/api/register', { username: U, password: 'secret1', friendCode: CODE, uid: 'u-gm-test' });
  ok(r.status === 200 && r.body.token, '注册测试账号');
  if (r.body.friendCode) CODE = r.body.friendCode;
  ok(/^[A-Z0-9]{6}$/.test(CODE), '拿到好友码 ' + CODE);
  const pToken = r.body.token;
  r = await req('POST', '/api/save', { save: mkSave(CODE), saveAt: 1000 }, pToken);
  ok(r.body.ok && r.body.accepted, '上传初始存档');

  // GM 登录
  r = await req('POST', '/gm/login', { password: GM_PW });
  ok(r.status === 200 && r.body.ok && r.body.token, 'GM 登录');
  const gm = r.body.token;

  // 查英雄星级
  r = await req('GET', '/gm/api/player-heroes?code=' + CODE, undefined, gm);
  ok(r.body.ok && r.body.hasAccount && r.body.hasSave, 'player-heroes 返回账号与云存档');
  ok(Array.isArray(r.body.heroes) && r.body.heroes.length === 42, '英雄列表 42 位');
  const ron = r.body.heroes.find(h => h.id === 'ron');
  ok(ron && ron.unlocked && ron.star === 3 && ron.lv === 5, 'ron 已解锁 3★ Lv5');
  const kai = r.body.heroes.find(h => h.id === 'kaiser');
  ok(kai && !kai.unlocked && kai.star === 0, 'kaiser 未解锁');

  // 游客好友码：无账号
  r = await req('GET', '/gm/api/player-heroes?code=ZZZZZZ', undefined, gm);
  ok(r.body.ok && r.body.hasAccount === false, '游客码 hasAccount=false');
  r = await req('POST', '/gm/api/maxstar', { code: 'ZZZZZZ', heroId: 'ron' }, gm);
  ok(r.status === 400 && /游客/.test(r.body.msg || ''), '游客满星被拒绝并说明原因');

  // 单英雄满星（已解锁）
  r = await req('POST', '/gm/api/maxstar', { code: CODE, heroId: 'ron' }, gm);
  ok(r.body.ok && r.body.changed.length === 1 && r.body.changed[0].from === 3 && r.body.changed[0].to === 10 && !r.body.changed[0].unlockedNow, 'ron 单满星 3→10');
  r = await req('GET', '/api/save', undefined, pToken);
  ok(r.body.save.heroes.ron.star === 10, '玩家拉取云存档 ron 已 10★');

  // 重复满星无变化
  r = await req('POST', '/gm/api/maxstar', { code: CODE, heroId: 'ron' }, gm);
  ok(r.body.ok && r.body.changed.length === 0, '重复满星 changed=0');

  // 未解锁英雄：解锁+满星
  r = await req('POST', '/gm/api/maxstar', { code: CODE, heroId: 'kaiser' }, gm);
  ok(r.body.ok && r.body.changed.length === 1 && r.body.changed[0].unlockedNow === true && r.body.changed[0].to === 10, 'kaiser 解锁+满星');
  r = await req('GET', '/api/save', undefined, pToken);
  ok(r.body.save.unlocked.indexOf('kaiser') >= 0 && r.body.save.heroes.kaiser.star === 10, '云存档 kaiser 已解锁 10★');

  // 不存在的英雄拒绝
  r = await req('POST', '/gm/api/maxstar', { code: CODE, heroId: 'nope' }, gm);
  ok(r.status === 400, '不存在的英雄 400');

  // 玩家旧本地档（ron 3★、无 kaiser）上传不应覆盖满星：星级计入进度评分，服务端评分更高 → 拒绝并回传
  r = await req('POST', '/api/save', { save: mkSave(CODE), saveAt: Date.now() + 100000 }, pToken);
  ok(r.body.ok && !r.body.accepted && r.body.save.heroes.ron.star === 10, '旧档上传被拒绝（满星不被覆盖）');

  // WS 在线推送 save_refresh：先连 WS 注册（带 token），再 GM 满星另一英雄
  const wsGot = new Promise(resolve => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const to = setTimeout(() => { ws.close(); resolve(false); }, 8000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'register', code: CODE, uid: 'u-gm-test', name: '满星测试', accountLv: 5, token: pToken })));
    ws.on('message', async m => {
      const msg = JSON.parse(m);
      if (msg.type === 'registered') {
        await req('POST', '/gm/api/maxstar', { code: CODE, heroId: 'vera' }, gm);
      } else if (msg.type === 'save_refresh') {
        clearTimeout(to); ws.close(); resolve(msg.reason === 'gm_maxstar');
      }
    });
    ws.on('error', () => { clearTimeout(to); resolve(false); });
  });
  ok(await wsGot, '在线玩家收到 save_refresh 推送');

  // 全部满星
  r = await req('POST', '/gm/api/maxstar', { code: CODE, all: true }, gm);
  ok(r.body.ok && r.body.changed.length === 39, '全部满星 changed=39（42-已满星3位）');
  r = await req('GET', '/api/save', undefined, pToken);
  const allIds = Object.keys(r.body.save.heroes);
  ok(r.body.save.unlocked.length === 42 && allIds.every(id => r.body.save.heroes[id].star === 10), '云存档 42 位全解锁全 10★');

  // 审计日志含满星记录（原星级→10）
  r = await req('GET', '/gm/api/audit', undefined, gm);
  const audits = (r.body.audit || []).filter(a => /一键满星/.test(a.summary || ''));
  ok(audits.length >= 42, '审计日志含满星记录 ' + audits.length + ' 条');
  ok(audits.some(a => /3★→10★/.test(a.summary)), '审计含原星级→10 记录');
  ok(audits.some(a => /含解锁/.test(a.summary)), '审计含解锁标注');

  // 未登录 GM 接口 401
  r = await req('POST', '/gm/api/maxstar', { code: CODE, all: true });
  ok(r.status === 401, '未登录 maxstar 401');

  console.log('\n通过 ' + passed + ' / 失败 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('测试异常:', e); process.exit(1); });
