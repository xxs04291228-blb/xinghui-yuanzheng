'use strict';
// 每周 BOSS WS 集成测试（2026-12-02）：boss_info → boss_challenge → 伤害计分/次数/榜单
// 需要先启动 server（TEST_PORT 环境变量，默认 8788；本地测试请用独立端口 + 独立 DATA_DIR）
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8788;
const URL = process.env.TEST_URL || ('ws://127.0.0.1:' + PORT);

const TEAM = ['grum', 'barok', 'vera', null, null, null, 'pyre', 'sera', null];
const LEVELS = { grum: 30, barok: 30, vera: 30, pyre: 30, sera: 30 };
const GROWTH = {};
TEAM.forEach(id => { if (id) GROWTH[id] = { star: 8, tier: 6, skillLv: 6, soulLv: 5, soulOn: true }; });

function client(name) {
  const ws = new WebSocket(URL);
  const c = { ws, name, msgs: [], waiters: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    c.msgs.push(m);
    c.waiters = c.waiters.filter(w => {
      if (w.type === m.type) { w.resolve(m); return false; }
      return true;
    });
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.waitFor = (type, timeout = 10000) => new Promise((resolve, reject) => {
    const found = c.msgs.find(m => m.type === type);
    if (found) return resolve(found);
    const t = setTimeout(() => reject(new Error(name + ' 等待 ' + type + ' 超时，已收到: ' + c.msgs.map(m => m.type).join(','))), timeout);
    c.waiters.push({ type, resolve: (m) => { clearTimeout(t); resolve(m); } });
  });
  c.ready = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  return c;
}

(async () => {
  const a = client('BOSS测试员');
  await a.ready;
  console.log('✓ 客户端已连接');

  a.send({ type: 'register', name: 'BOSS测试员' });
  const reg = await a.waitFor('registered');
  console.log('✓ 注册成功，code:', reg.code);

  a.send({ type: 'boss_info' });
  const info = await a.waitFor('boss_info');
  const s0 = info.state;
  if (!s0.boss) throw new Error('boss_info 未返回 BOSS 定义');
  console.log('✓ 本周 BOSS:', s0.boss.name, '| 总血量:', s0.totalHp, '| 已打掉:', s0.dealtHp, '| 今日次数:', s0.attemptsLeft + '/' + s0.attemptsPerDay);
  if (s0.totalHp <= 0) throw new Error('总血量不为正');

  // 挑战
  a.send({ type: 'boss_challenge', team: TEAM, levels: LEVELS, accountLv: 50, growth: GROWTH });
  const battle = await a.waitFor('boss_battle');
  console.log('✓ 挑战返回：单次伤害', battle.damage, '计入', battle.counted, '事件数', battle.events.length, '新里程碑', JSON.stringify(battle.newMilestones));
  if (!(battle.damage > 0)) throw new Error('伤害应为正');
  if (battle.counted > battle.damage) throw new Error('计入伤害不应超过单次伤害');
  const s1 = battle.state;
  if (s1.myDamage < s0.myDamage + battle.damage) throw new Error('累计伤害未正确累加');
  if (s1.attemptsLeft !== s0.attemptsLeft - 1) throw new Error('挑战次数未扣减');
  console.log('✓ 伤害计分与次数扣减正确，累计伤害:', s1.myDamage, '排名:', s1.myRank);

  // 里程碑一致性：claimed 与 damage 对应
  s1.milestones.forEach((m, i) => {
    if (m.claimed && s1.myDamage < m.dmg) throw new Error('里程碑 ' + i + ' claimed 但伤害未达标');
    if (s1.myDamage >= m.dmg && !m.claimed) throw new Error('里程碑 ' + i + ' 已达标但未发放');
  });
  console.log('✓ 里程碑发放状态一致');

  // 榜单联动
  a.send({ type: 'get_rank', board: 'boss' });
  const rank = await a.waitFor('rank_list');
  if (rank.board !== 'boss') throw new Error('榜单 board 不符');
  const me = rank.top.find(e => e.code === reg.code);
  if (!me || me.bossDamage !== s1.myDamage) throw new Error('周BOSS榜未包含我的伤害');
  console.log('✓ 周BOSS榜联动正确，我在第', me.rank, '名，伤害', me.bossDamage);

  // 伤害复算校验：事件中的 BOSS 本体伤害应与上报一致（防作弊口径）
  let evDmg = 0;
  const startEv = battle.events[0];
  const bossUnit = startEv.units.find(u => u.side === 'B' && u.boss);
  if (!bossUnit) throw new Error('start 事件未标记 BOSS 单位');
  battle.events.forEach(e => (e.results || []).forEach(r => { if (r.uid === bossUnit.uid) evDmg += (r.dmg || 0) + (r.absorbed || 0); }));
  const GD = require('../shared/heroes.js');
  const cap = GD.WEEKLY_BOSS.ATTEMPT_CAP_PCT ? Math.round(GD.WEEKLY_BOSS.H0 * GD.WEEKLY_BOSS.ATTEMPT_CAP_PCT / 100) : Infinity;
  if (Math.min(evDmg, cap) !== battle.damage) throw new Error('事件伤害复算不一致: ' + evDmg + ' vs ' + battle.damage);
  console.log('✓ 伤害复算一致（事件合计', evDmg, '）');

  console.log('\n每周 BOSS 测试全部通过');
  process.exit(0);
})().catch(e => { console.error('✗', e.message); process.exit(1); });
