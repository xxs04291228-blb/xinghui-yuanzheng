'use strict';
// 玩家反馈接口测试：提交/限速/GM 列表/状态标记/删除
const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } console.log('✓', msg); };
const BASE = process.env.TEST_URL || 'http://127.0.0.1:8799';
const GM_PW = process.env.GM_PW || '';

async function call(path, method, body, token) {
  const opts = { method: method || 'GET', headers: { 'Content-Type': 'application/json' } };
  if (token) opts.headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) opts.body = JSON.stringify(body);
  const r = await fetch(BASE + path, opts);
  let j = {};
  try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}

(async () => {
  const code = 'FB' + Math.random().toString(36).slice(2, 6).toUpperCase();
  // 提交
  let r = await call('/api/feedback', 'POST', { category: 'bug', content: '测试反馈：战斗偶尔卡顿', contact: 'QQ123', friendCode: code, nickname: '测试旅者', clientVersion: 'test' });
  assert(r.status === 200 && r.body.ok && r.body.id, '反馈提交成功');
  const fid = r.body.id;
  // 限速：同好友码 5 分钟内第二次 → 429
  r = await call('/api/feedback', 'POST', { category: 'suggestion', content: '再来一条', friendCode: code, nickname: '测试旅者' });
  assert(r.status === 429, '同好友码 5 分钟内重复提交被限速（429）');
  // 参数校验
  r = await call('/api/feedback', 'POST', { category: 'bad', content: 'x', friendCode: 'ZZZZ99' });
  assert(r.status === 400, '非法分类被拒（400）');
  r = await call('/api/feedback', 'POST', { category: 'bug', content: 'x'.repeat(301), friendCode: 'ZZZZ98' });
  assert(r.status === 400, '超 300 字被拒（400）');
  // GM 未登录不可见
  r = await call('/gm/api/feedback');
  assert(r.status === 401, 'GM 未登录访问反馈列表被拒（401）');
  if (GM_PW) {
    r = await call('/gm/login', 'POST', { password: GM_PW });
    assert(r.status === 200 && r.body.token, 'GM 登录成功');
    const token = r.body.token;
    r = await call('/gm/api/feedback', 'GET', undefined, token);
    assert(r.status === 200 && r.body.items.some(i => i.id === fid && i.status === 'unread'), 'GM 列表可见新反馈（未读）');
    assert(r.body.unread >= 1, '未读计数 ≥1');
    r = await call('/gm/api/feedback/status', 'POST', { id: fid, status: 'done' }, token);
    assert(r.status === 200 && r.body.ok, '标记已处理成功');
    r = await call('/gm/api/feedback', 'GET', undefined, token);
    assert(r.body.items.find(i => i.id === fid).status === 'done', '状态已更新为已处理');
    r = await call('/gm/api/feedback/delete', 'POST', { id: fid }, token);
    assert(r.status === 200 && r.body.ok, '删除成功');
    r = await call('/gm/api/feedback', 'GET', undefined, token);
    assert(!r.body.items.some(i => i.id === fid), '删除后列表无此条');
  } else {
    console.log('（未提供 GM_PW，跳过 GM 流程）');
  }
  console.log('全部反馈接口测试通过');
})().catch(e => { console.error('ERR', e); process.exit(1); });
