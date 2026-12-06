'use strict';
// stormstring 排查：技能释放次数 / 阵亡回合 / 与 zhiwu 对比
const B = require('../shared/battle.js');
const GD = require('../shared/heroes.js');
const GROWTH = { star: 5, tier: 4, skillLv: 5, equip: [] };
const growthAll = {}; GD.HEROES.forEach(h => { growthAll[h.id] = GROWTH; });

function diag(teamA, teamB, focusId, n) {
  let casts = 0, deaths = 0, deathRoundSum = 0, wins = 0, actions = 0;
  for (let s = 1; s <= n; s++) {
    const r = B.simulate(teamA, teamB, { seed: s * 104729 + 13, growthA: growthAll, growthB: growthAll });
    if (r.winner === 'A') wins++;
    // 从事件流统计 focus 的技能次数与阵亡回合
    const units = {};
    (r.events || []).forEach(ev => {
      if (ev.type === 'init' && ev.units) ev.units.forEach(u => { units[u.uid] = u; });
      if (ev.type === 'action') {
        const u = units[ev.uid];
        if (u && u.heroId === focusId && u.side === 'A') {
          actions++;
          if (ev.action === 'skill') casts++;
        }
      }
      if (ev.type === 'status_tick') {
        (ev.results || []).forEach(res => {
          const u = units[res.uid];
          if (u && u.heroId === focusId && u.side === 'A' && res.died) { deaths++; deathRoundSum += ev.round || 0; }
        });
      }
      if (ev.type === 'action' && ev.results) {
        ev.results.forEach(res => {
          const u = units[res.uid];
          if (u && u.heroId === focusId && u.side === 'A' && res.died) { deaths++; deathRoundSum += ev.round || 0; }
        });
      }
    });
  }
  return { wins, castsPer: (casts / n).toFixed(2), actionsPer: (actions / n).toFixed(1), deathRate: Math.round(deaths / n * 100), avgDeathRound: deaths ? (deathRoundSum / deaths).toFixed(1) : '-' };
}

const base = ['grum', 'riftcleaver', null, 'thorn', null, null, 'lanyu', 'ailu', null];
const teamStorm = base.slice(); teamStorm[6] = 'stormstring';
const teamElena = base.slice(); teamElena[6] = 'elena';
const teamZhiwu = base.slice(); teamZhiwu[6] = 'zhiwu';
console.log('stormstring vs elena:', JSON.stringify(diag(teamStorm, teamElena, 'stormstring', 100)));
console.log('elena vs stormstring:', JSON.stringify(diag(teamElena, teamStorm, 'elena', 100)));
console.log('zhiwu vs lanyu:', JSON.stringify(diag(teamZhiwu, base, 'zhiwu', 100)));
console.log('lanyu vs zhiwu:', JSON.stringify(diag(base, teamZhiwu, 'lanyu', 100)));
const elena = GD.HEROES.find(h => h.id === 'elena');
console.log('elena kit:', JSON.stringify({ hp: elena.hp, atk: elena.atk, def: elena.def, spd: elena.spd, skill: elena.skill, passives: elena.passives.map(p => p.fx) }));
const storm = GD.HEROES.find(h => h.id === 'stormstring');
console.log('stormstring kit:', JSON.stringify({ hp: storm.hp, atk: storm.atk, def: storm.def, spd: storm.spd, skill: storm.skill, passives: storm.passives.map(p => p.fx) }));
