// 総攻撃（40〜50m）：頻度・5種の出現・公平さ・到達演出
const test = require('node:test'), assert = require('node:assert');
const Lg = require('../src/logic.js'), { CFG, TYPES } = Lg, { bots, play, rngOf } = require('./bots.js'), { escape } = require('./escape.js');
const F = CFG.rush, DT = 1 / 60;
// 出現だけを見る：無敵で total まで進める
const cache = new Map();
function ghost(seed) {
  if (cache.has(seed)) return cache.get(seed);
  const g = Lg.create(rngOf(seed)); g.start(); g.skipDive(); g.invincible = true; const spawns = []; let last = 0; const types = new Set();
  while (g.phase === 'play') { g.update(DT); for (const p of g.preds) if (p.id > last) { last = p.id; spawns.push({ d: g.dist, k: p.type, grp: p.grp || p.id, p }); } for (const e of g.events) types.add(e.type); g.events.length = 0;
    if (g.dist > F.from) for (const p of g.preds) if (p.type === 'koi' || p.type === 'funa') assert.ok(p.my >= g.groundAt(p.mx) && p.my < 0, `seed${seed} ${p.type} が地面か水面の外 ${g.dist.toFixed(1)}m`); }
  const r = { g, spawns, types }; cache.set(seed, r); return r;
}
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const every = (a, b) => { let n = 0; for (const s of SEEDS) n += new Set(ghost(s).spawns.filter(x => x.d >= a && x.d < b).map(x => x.grp)).size; return (b - a) / CFG.speed * SEEDS.length / n; };

test('ゴールは50m、総攻撃は40mから。区間が変わったことを知らせるイベントは出ない', () => {
  assert.equal(CFG.goal, 50); assert.equal(F.from, 40);
  const known = ['start', 'plunge', 'swim', 'first', 'warn', 'strike', 'rush', 'suck', 'splash', 'dodge', 'clear']; // rush は鯉の突進
  for (const s of SEEDS) for (const t of ghost(s).types) assert.ok(known.includes(t), '想定外のイベント ' + t);
});
test('総攻撃：出現間隔が通常区間（27〜35.5m）の3分の2以下になる', () => {
  const n = every(27, F.lull), r = every(F.from, 46); assert.ok(r < n * .67, `通常${n.toFixed(2)}秒 総攻撃${r.toFixed(2)}秒`);
});
test('総攻撃：5種すべてが新しく出現し、敵が速い（予告は短くならない）', () => {
  const all = new Set(); let full = 0;
  for (const s of SEEDS) { const k = new Set(ghost(s).spawns.filter(x => x.d >= F.from).map(x => x.k)); k.forEach(t => all.add(t)); if (k.size === 5) full++; }
  assert.deepEqual([...all].sort(), [...TYPES].sort()); assert.ok(full >= SEEDS.length * .8, `5種そろった回 ${full}/${SEEDS.length}`);
  const at = (d, t) => { const g = Lg.create(rngOf(5)); g.start(); g.skipDive(); g.dist = d; return g.spawn(t); };
  for (const t of ['koi', 'funa', 'kawasemi']) assert.ok(Math.abs(at(40, t).spd / at(39.9999, t).spd - F.speed) < 1e-3, t);
  for (const t of ['kame', 'kamo', 'kawasemi']) assert.ok(at(40, t).warn >= at(39.9, t).warn - .01, t + ' の予告が短い');
});
test('総攻撃：新しい出現は相手ごとの停止位置まで。小休止の間は出ない', () => {
  for (const s of SEEDS) for (const x of ghost(s).spawns) { assert.ok(!(x.d > F.lull + .02 && x.d < F.from), '小休止中 ' + x.d); if (x.d >= F.from) assert.ok(x.d <= F.until[x.k] + .02, x.k + ' ' + x.d); }
});
test('40mまで：初登場の順番と距離を保つ', () => {
  for (const s of SEEDS) { const first = {}; for (const x of ghost(s).spawns) first[x.k] = first[x.k] ?? x.d; for (const t of TYPES) assert.ok(first[t] >= CFG.unlock[t] && first[t] < CFG.unlock[t] + 5, `${t} ${first[t]}`); }
  assert.deepEqual(CFG.unlock, { funa: 2.5, koi: 6.5, kame: 11, kamo: 15.5, kawasemi: 20 });
});
test('公平さ：総攻撃で食べられた場面には、反応0.35秒後からでも逃げ道があった', () => {
  let deaths = 0; const mk = () => bots.human(.3, 7, .25);
  for (let seed = 1; seed <= 60; seed++) { const r = play(mk, seed); if (r.clear || r.dist < F.from) continue; deaths++; assert.ok(escape(mk, seed), `seed${seed} ${r.dist.toFixed(1)}m ${r.by} に逃げ道がない`); }
  assert.ok(deaths >= 5, '調べた場面が少ない ' + deaths);
});
test('到達：残った敵は離れ、上陸をじゃましない', () => {
  for (const s of SEEDS) { const { g } = ghost(s); assert.equal(g.phase, 'clear'); while (g.phase === 'clear') { g.update(DT); if (g.pt > 1.3) for (const p of g.preds) assert.ok(!p.hot && Math.hypot(p.mx - g.worm.x, p.my - g.worm.y) > .8, `seed${s} ${p.type} ${p.st} が近い ${g.pt.toFixed(2)}`); } assert.equal(g.phase, 'result'); }
});
