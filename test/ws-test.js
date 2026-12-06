'use strict';
// 两名 WS 客户端完整 PK 流程测试：创建房间 → 加入 → 组队 → 准备 → 战斗同步
const WebSocket = require('ws');
const PORT = process.env.TEST_PORT || 8788;
const URL = process.env.TEST_URL || ('ws://127.0.0.1:' + PORT);

// 三排 9 格协议（0-2 前排 / 3-5 中排 / 6-8 后排）
const TEAM_A = ['grum', 'barok', 'ron', null, null, null, 'vera', 'sera', null]; // 5 人
const TEAM_B = ['grum', 'kaiser', null, null, null, null, 'elena', 'thorn', 'sera']; // 5 人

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
  c.waitFor = (type, timeout = 8000) => new Promise((resolve, reject) => {
    const found = c.msgs.find(m => m.type === type);
    if (found) return resolve(found);
    const t = setTimeout(() => reject(new Error(name + ' 等待 ' + type + ' 超时，已收到: ' + c.msgs.map(m => m.type).join(','))), timeout);
    c.waiters.push({ type, resolve: (m) => { clearTimeout(t); resolve(m); } });
  });
  c.ready = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  return c;
}

(async () => {
  const a = client('玩家甲');
  const b = client('玩家乙');
  await Promise.all([a.ready, b.ready]);
  console.log('✓ 两名客户端已连接');

  a.send({ type: 'create_room', name: '玩家甲' });
  const created = await a.waitFor('room_created');
  console.log('✓ 房间创建成功，房间码:', created.code);

  b.send({ type: 'join_room', code: created.code, name: '玩家乙' });
  const joined = await b.waitFor('room_joined');
  const oppJoined = await a.waitFor('opponent_joined');
  console.log('✓ 玩家乙加入房间，对手:', joined.opponentName, '| 甲收到通知:', oppJoined.name);

  a.send({ type: 'set_team', team: TEAM_A });
  b.send({ type: 'set_team', team: TEAM_B });
  await Promise.all([a.waitFor('team_ok'), b.waitFor('team_ok')]);
  console.log('✓ 双方阵容已提交');

  a.send({ type: 'ready' });
  await b.waitFor('opponent_ready');
  console.log('✓ 乙收到甲已准备通知');
  b.send({ type: 'ready' });

  const [ba, bb] = await Promise.all([a.waitFor('battle'), b.waitFor('battle')]);
  console.log('✓ 双方收到战斗数据，事件数:', ba.events.length, '| 胜方:', ba.winner, '| 甲视角:', ba.youAre, '乙视角:', bb.youAre);
  if (JSON.stringify(ba.events) !== JSON.stringify(bb.events)) throw new Error('双方战斗事件不一致！');
  if (ba.winner !== bb.winner) throw new Error('双方胜负判定不一致！');
  if (ba.youAre !== 'A' || bb.youAre !== 'B') throw new Error('视角分配错误！');
  console.log('✓ 战斗事件与胜负完全同步');

  // 种子可复现测试：用 battle 消息里的 seed 在本地重跑模拟，事件应逐条一致
  const Battle = require('../shared/battle.js');
  if (!ba.seed) throw new Error('battle 消息缺少 seed');
  const replay = Battle.simulate(TEAM_A, TEAM_B, { seed: ba.seed, isPvp: true });
  if (JSON.stringify(replay.events) !== JSON.stringify(ba.events)) throw new Error('种子复现失败：本地重跑事件与服务器不一致');
  if (replay.winner !== ba.winner) throw new Error('种子复现胜负不一致');
  console.log('✓ 种子可复现（seed=' + ba.seed + '，本地重跑事件逐条一致）');

  // 快速匹配测试
  const c1 = client('丙'); const c2 = client('丁');
  await Promise.all([c1.ready, c2.ready]);
  c1.send({ type: 'quick_match', name: '丙' });
  await c1.waitFor('waiting');
  c2.send({ type: 'quick_match', name: '丁' });
  const [m1, m2] = await Promise.all([c1.waitFor('matched'), c2.waitFor('matched')]);
  console.log('✓ 快速匹配成功，房间:', m1.code, '| 丙的对手:', m1.opponentName, '| 丁的对手:', m2.opponentName);

  // 错误房间码测试
  const d = client('戊');
  await d.ready;
  d.send({ type: 'join_room', code: 'ZZZZ', name: '戊' });
  const err = await d.waitFor('error');
  console.log('✓ 错误房间码被拒绝:', err.msg);

  // 等级字段测试：带 levels/accountLv 的 set_team 应被接受且属性按等级缩放
  const e1 = client('己'); const e2 = client('庚');
  await Promise.all([e1.ready, e2.ready]);
  e1.send({ type: 'create_room', name: '己' });
  const room2 = await e1.waitFor('room_created');
  e2.send({ type: 'join_room', code: room2.code, name: '庚' });
  await e2.waitFor('room_joined');
  const levelsE1 = {}; TEAM_A.forEach(id => levelsE1[id] = 10);
  e1.send({ type: 'set_team', team: TEAM_A, levels: levelsE1, accountLv: 10 });
  e2.send({ type: 'set_team', team: TEAM_B }); // 旧式：不带等级字段
  await Promise.all([e1.waitFor('team_ok'), e2.waitFor('team_ok')]);
  e1.send({ type: 'ready' });
  e2.send({ type: 'ready' });
  const battle2 = await e1.waitFor('battle');
  const startEv = battle2.events[0];
  const unitA = startEv.units.find(u => u.side === 'A' && u.heroId === 'grum');
  const unitB = startEv.units.find(u => u.side === 'B' && u.heroId === 'grum');
  // grum 基础 hp 2100；A 方 L10 英雄(分段成长系数) + 账号 L10(×1.045)；B 方 L1 = 2100
  const GD2 = require('../shared/heroes.js');
  if (unitA.level !== 10 || unitB.level !== 1) throw new Error('等级字段未正确透传: A=' + unitA.level + ' B=' + unitB.level);
  if (unitA.maxHp !== Math.round(2100 * GD2.heroStatMult(10) * 1.045)) throw new Error('A 方属性缩放错误: ' + unitA.maxHp);
  if (unitB.maxHp !== 2100) throw new Error('B 方（无等级字段）属性应为基础值: ' + unitB.maxHp);
  console.log('✓ 等级字段透传与属性缩放正确（A方格鲁姆 hp=' + unitA.maxHp + ' Lv.10，B方 hp=' + unitB.maxHp + ' Lv.1）');

  // 非法等级钳制测试
  const f1 = client('辛'); const f2 = client('壬');
  await Promise.all([f1.ready, f2.ready]);
  f1.send({ type: 'create_room', name: '辛' });
  const room3 = await f1.waitFor('room_created');
  f2.send({ type: 'join_room', code: room3.code, name: '壬' });
  await f2.waitFor('room_joined');
  const badLevels = {}; TEAM_A.forEach(id => badLevels[id] = 999);
  f1.send({ type: 'set_team', team: TEAM_A, levels: badLevels, accountLv: -50 });
  f2.send({ type: 'set_team', team: TEAM_B, levels: 'garbage', accountLv: 'x' });
  await Promise.all([f1.waitFor('team_ok'), f2.waitFor('team_ok')]);
  f1.send({ type: 'ready' });
  f2.send({ type: 'ready' });
  const battle3 = await f1.waitFor('battle');
  const u3 = battle3.events[0].units.find(u => u.side === 'A' && u.heroId === 'grum');
  // 等级无上限后：账号等级 -50 钳制到 1，英雄等级 ≤ 账号等级 → 999 钳制到 1
  if (u3.level !== 1) throw new Error('非法等级未钳制到账号等级 1: ' + u3.level);
  console.log('✓ 非法等级被钳制（英雄 999→账号等级 1，垃圾字段回退 1 级）');

  // 养成字段测试：带 growth 的 set_team 应按 calcStats 缩放属性与技能倍率
  const GD = require('../shared/heroes.js');
  const g1 = client('癸'); const g2 = client('子');
  await Promise.all([g1.ready, g2.ready]);
  g1.send({ type: 'create_room', name: '癸' });
  const room4 = await g1.waitFor('room_created');
  g2.send({ type: 'join_room', code: room4.code, name: '子' });
  await g2.waitFor('room_joined');
  const growthG1 = {};
  TEAM_A.forEach(id => {
    growthG1[id] = {
      star: 3, tier: 2, skillLv: 3,
      equip: [
        { slot: 'weapon', quality: 'rare', lv: 2 },
        { slot: 'helmet', quality: 'epic', lv: 1 },
        { slot: 'boots', quality: 'legend', lv: 5 }
      ]
    };
  });
  g1.send({ type: 'set_team', team: TEAM_A, levels: levelsE1, accountLv: 10, growth: growthG1 });
  g2.send({ type: 'set_team', team: TEAM_B }); // 旧式：不带养成字段
  await Promise.all([g1.waitFor('team_ok'), g2.waitFor('team_ok')]);
  g1.send({ type: 'ready' });
  g2.send({ type: 'ready' });
  const battle4 = await g1.waitFor('battle');
  const gu = battle4.events[0].units.find(u => u.side === 'A' && u.heroId === 'grum');
  const expectUnit = Battle.buildTeam(TEAM_A, 'A', 1, levelsE1, 10, growthG1).find(u => u.heroId === 'grum');
  const expect = { hp: expectUnit.maxHp, atk: expectUnit.atk, def: expectUnit.def, spd: expectUnit.spd };
  if (gu.maxHp !== expect.hp || gu.atk !== expect.atk || gu.def !== expect.def || gu.spd !== expect.spd) {
    throw new Error('养成属性缩放错误: 实际 ' + JSON.stringify({ hp: gu.maxHp, atk: gu.atk, def: gu.def, spd: gu.spd }) + ' 期望 ' + JSON.stringify(expect));
  }
  if (gu.star !== 3 || gu.tier !== 2 || gu.skillLv !== 3) throw new Error('养成字段未透传到快照: ' + JSON.stringify(gu));
  const expectSkillMult = GD.HERO_MAP.grum.skill.mult * GD.skillMultOf(3);
  if (Math.abs(gu.skill.mult - expectSkillMult) > 1e-9) throw new Error('技能倍率未按技能等级缩放: ' + gu.skill.mult + ' 期望 ' + expectSkillMult);
  const guB = battle4.events[0].units.find(u => u.side === 'B' && u.heroId === 'grum');
  if (guB.maxHp !== 2100 || guB.star !== 1 || guB.tier !== 0 || guB.skillLv !== 1) throw new Error('无养成字段应回退基础值: ' + JSON.stringify(guB));
  console.log('✓ 养成字段透传与属性/技能缩放正确（格鲁姆 hp=' + gu.maxHp + ' atk=' + gu.atk + ' spd=' + gu.spd + '，技能倍率 ' + gu.skill.mult.toFixed(3) + '）');

  // 非法养成钳制测试
  const h1 = client('丑'); const h2 = client('寅');
  await Promise.all([h1.ready, h2.ready]);
  h1.send({ type: 'create_room', name: '丑' });
  const room5 = await h1.waitFor('room_created');
  h2.send({ type: 'join_room', code: room5.code, name: '寅' });
  await h2.waitFor('room_joined');
  const badGrowth = {};
  TEAM_A.forEach(id => {
    badGrowth[id] = {
      star: 99, tier: 99, skillLv: 99,
      equip: [
        { slot: 'weapon', quality: 'legend', lv: 999 },
        { slot: 'weapon', quality: 'legend', lv: 5 },   // 重复部位，应被丢弃
        { slot: 'hat', quality: 'legend', lv: 5 },      // 非法部位
        { slot: 'armor', quality: 'mythic', lv: 5 },    // 非法品质
        { slot: 'boots', quality: 'legend', lv: -3 },
        'garbage', null
      ]
    };
  });
  h1.send({ type: 'set_team', team: TEAM_A, growth: badGrowth });
  h2.send({ type: 'set_team', team: TEAM_B, growth: 'garbage' });
  await Promise.all([h1.waitFor('team_ok'), h2.waitFor('team_ok')]);
  h1.send({ type: 'ready' });
  h2.send({ type: 'ready' });
  const battle5 = await h1.waitFor('battle');
  const hu = battle5.events[0].units.find(u => u.side === 'A' && u.heroId === 'grum');
  const clampedGrowth = {};
  TEAM_A.forEach(id => {
    clampedGrowth[id] = { star: 10, tier: 5, skillLv: 6, equip: [{ slot: 'weapon', quality: 'legend', lv: 10 }, { slot: 'boots', quality: 'legend', lv: 0 }] };
  });
  const expectClampedUnit = Battle.buildTeam(TEAM_A, 'A', 1, null, 1, clampedGrowth).find(u => u.heroId === 'grum');
  const expectClamped = { hp: expectClampedUnit.maxHp, atk: expectClampedUnit.atk, spd: expectClampedUnit.spd };
  if (hu.star !== 10 || hu.tier !== 5 || hu.skillLv !== 6) throw new Error('非法养成未钳制: ' + JSON.stringify(hu));
  if (hu.maxHp !== expectClamped.hp || hu.atk !== expectClamped.atk || hu.spd !== expectClamped.spd) {
    throw new Error('钳制后属性错误: 实际 hp' + hu.maxHp + ' atk' + hu.atk + ' spd' + hu.spd + ' 期望 hp' + expectClamped.hp + ' atk' + expectClamped.atk + ' spd' + expectClamped.spd);
  }
  console.log('✓ 非法养成被钳制（星99→10、阶99→5红阶、技能99→6、强化999→10、重复/非法装备丢弃）');

  // 旧客户端 6 格兼容 + 阵容校验测试：6 格数组应被转换（前排→前排、后排→后排）；
  // 超 5 人阵容（老客户端 6/7 人）应按格位截断接受并带 trimmed 标记；重复英雄仍拒绝
  const l1 = client('卯'); const l2 = client('辰');
  await Promise.all([l1.ready, l2.ready]);
  l1.send({ type: 'create_room', name: '卯' });
  const room6 = await l1.waitFor('room_created');
  l2.send({ type: 'join_room', code: room6.code, name: '辰' });
  await l2.waitFor('room_joined');
  l1.send({ type: 'set_team', team: ['grum', 'barok', 'ron', 'vera', 'sera', 'elena', 'karl', null, null] }); // 7 人
  const ok7 = await l1.waitFor('team_ok');
  if (!ok7.trimmed) throw new Error('7 人阵容未标记截断: ' + JSON.stringify(ok7));
  l1.send({ type: 'set_team', team: ['grum', 'grum', null, null, null, null, null, null, null] }); // 重复
  const errDup = await l1.waitFor('error');
  if (!/阵容不合法/.test(errDup.msg)) throw new Error('重复英雄未被拒绝: ' + errDup.msg);
  const LEGACY_A = ['grum', 'barok', 'ron', 'vera', 'sera', null]; // 旧 6 格协议，5 人
  const LEGACY_B = ['grum', 'kaiser', 'yueli', 'elena', 'thorn', null];
  l1.send({ type: 'set_team', team: LEGACY_A });
  l2.send({ type: 'set_team', team: LEGACY_B });
  await Promise.all([l1.waitFor('team_ok'), l2.waitFor('team_ok')]);
  l1.send({ type: 'ready' });
  l2.send({ type: 'ready' });
  const battle6 = await l1.waitFor('battle');
  const units6 = battle6.events[0].units;
  if (units6.filter(u => u.side === 'A').length !== 5) throw new Error('A 方应为 5 人');
  const rowOf = (side, id) => (units6.find(u => u.side === side && u.heroId === id) || {}).row;
  if (rowOf('A', 'grum') !== 'front' || rowOf('A', 'ron') !== 'front') throw new Error('旧 6 格前排映射错误');
  if (rowOf('A', 'vera') !== 'back' || rowOf('A', 'sera') !== 'back') throw new Error('旧 6 格后排映射错误');
  if (units6.some(u => u.row === 'mid')) throw new Error('旧 6 格转换不应出现中排单位');
  const replay6 = Battle.simulate(Battle.normalizeTeam(LEGACY_A), Battle.normalizeTeam(LEGACY_B), { seed: battle6.seed, isPvp: true });
  if (JSON.stringify(replay6.events) !== JSON.stringify(battle6.events)) throw new Error('旧 6 格战斗种子复现失败');
  console.log('✓ 旧 6 格兼容转换正确（前排→前排、后排→后排、中排空），7 人/重复阵容被拒绝');

  [a, b, c1, c2, d, e1, e2, f1, f2, g1, g2, h1, h2, l1, l2].forEach(x => x.ws.close());
  console.log('\n全部测试通过');
  process.exit(0);
})().catch(e => { console.error('测试失败:', e.message); process.exit(1); });
