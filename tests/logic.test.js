const test = require('node:test'), assert = require('node:assert');
const Lg = require('../src/logic.js'), { CFG } = Lg; const { rngOf } = require('./bots.js');
const mk = (d = 12) => { const g = Lg.create(rngOf(5)); g.update(.4); g.start(); g.skipDive(); g.autoSpawn = false; g.dist = d; return g; };
const run = (g, s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(g); g.update(1 / 60); } };
const evs = (g, t) => g.events.filter(e => e.type === t);

test('距離：敵なしなら約68秒で50.0mに届きクリア、結果まで進む', () => {
  const g = mk(0); let t = 0; while (g.phase === 'play' && t < 100) { g.update(1 / 60); t += 1 / 60; assert.ok(g.phase !== 'play' || +g.distText() < 50, '表示50.0なのに続行'); }
  assert.equal(g.phase, 'clear'); assert.equal(g.distText(), '50.0'); assert.ok(t > 65 && t < 70, t); run(g, 5); assert.equal(g.phase, 'result');
});
for (const [type, y] of [['koi', -4.2], ['funa', -4.2], ['kame', -7.4], ['kamo', -1.5], ['kawasemi', -4.2]]) {
  test(type + '：危険な水深で動かなければ食べられ、ゲームオーバーになる', () => { const g = mk(); g.worm.y = g.worm.ty = y; run(g, .5); g.spawn(type); run(g, 9); assert.equal(g.phase, 'over'); assert.equal(g.eater.p.type, type); assert.equal(g.dodges, 0); });
  test(type + '：予告を見て0.35秒後に逃げればかわせて、回避が増える', () => {
    for (const d of [12, 34, 41]) { const g = mk(d); g.worm.y = g.worm.ty = y; run(g, .5); const p = g.spawn(type); let at = null;
      run(g, 4.6, g => { const sig = { koi: p.st === 'aim' && p.st_t > p.aim * .8, funa: p.mx < 3.2, kame: p.st === 'warn', kamo: p.st === 'warn', kawasemi: p.st === 'warn' && p.st_t > .4 }[type]; if (sig && at === null) at = g.t;
        if (at !== null && g.t > at + .35) { const to = type === 'kame' ? -4 : type === 'kamo' ? -5.2 : type === 'kawasemi' ? -8 : -7; g.drag(type === 'kawasemi' ? p.side * .12 : 0, Lg.clamp(to - g.worm.ty, -.13, .13)); } });
      assert.equal(g.phase, 'play', d + 'm ' + type); assert.ok(g.dodges >= 1, d + 'm 回避 ' + g.dodges); } });
}
test('安全な水深：深ければカモ、浅ければ亀は攻撃してこない', () => {
  for (const [t, y] of [['kamo', -6.5], ['kame', -2]]) { const g = mk(); g.worm.y = g.worm.ty = y; g.spawn(t); run(g, 9); assert.equal(evs(g, 'strike').length, 0); assert.equal(g.phase, 'play'); } });
test('カワセミ：予告線の終わりまで一直線（線の外に当たり判定がない）', () => {
  const g = mk(); g.invincible = true; const p = g.spawn('kawasemi'); run(g, 6, () => { if (p.st === 'dive') { const q = Math.abs((p.mx - p.sx) * p.dy - (p.my - p.sy) * p.dx); assert.ok(q < 1e-6); } else assert.ok(!p.hot); }); });
test('操作：画面内に収まり、池底と水面を越えない', () => { const g = mk(); run(g, 1, g => g.drag(9, -9)); assert.ok(g.worm.y >= CFG.bed + .3 && g.worm.x <= 1.2); run(g, 1.5, g => g.drag(-9, 9)); assert.ok(g.worm.y <= -.3 && g.worm.x >= -1.95); });
test('リトライで距離・回避・敵が初期化される', () => { const g = mk(); g.spawn('koi'); run(g, 9); assert.equal(g.phase, 'over'); g.start(); assert.deepEqual([g.phase, g.dist, g.dodges, g.preds.length, g.eater], ['dive', 0, 0, 0, null]); });

const body = g => Array.from({ length: 21 }, (_, i) => { const b = g.bodyAt(i / 20); return { x: b.x + g.scroll(), y: b.y }; });
test('ダイブ：岸の上 → 空中 → 着水 → 水中の順に進み、1.2〜2.0秒で距離0.0mの通常プレイになる', () => {
  const g = Lg.create(rngOf(5)); g.update(.4); g.toTitle(); g.update(.5); const wait = body(g);
  assert.ok(wait.every(b => b.y > .3 && b.x < CFG.startX), 'タイトルでは全身が岸の上');
  g.start(); let t = 0, top = 0, prev = body(g), scr = g.scroll();
  assert.ok(prev.every((b, i) => Math.hypot(b.x - wait[i].x, b.y - wait[i].y) < .01), 'タイトルの姿勢から続く');
  while (g.phase === 'dive' && t < 5) {
    g.drag(1, -1); g.update(1 / 60); t += 1 / 60; const b = body(g); top = Math.max(top, b[0].y);
    b.forEach((q, i) => { assert.ok(Math.hypot(q.x - prev[i].x, q.y - prev[i].y) < .45, `体が飛ぶ ${t.toFixed(2)}s ${i}`); assert.ok(q.y >= Lg.groundW(q.x) + .1, '地面にめりこむ ' + t.toFixed(2)); });
    assert.ok(g.scroll() >= scr - 1e-9 && g.scroll() - scr < .12, 'カメラが飛ぶ ' + t.toFixed(2)); prev = b; scr = g.scroll();
    if (g.phase === 'dive') assert.equal(g.dist, 0);
  }
  assert.ok(t >= 1.2 && t <= 2.0, t); assert.ok(top > 1.3, '跳ぶ高さ ' + top); assert.equal(g.phase, 'play'); assert.equal(g.distText(), '0.0'); assert.ok(Math.abs(g.worm.y + 4.2) < .01);
  assert.deepEqual(g.events.map(e => e.type), ['start', 'leap', 'plunge', 'swim']);
  for (let i = 0; i < 30; i++) { g.update(1 / 60); const b = body(g); b.forEach((q, j) => assert.ok(Math.hypot(q.x - prev[j].x, q.y - prev[j].y) < .45)); prev = b; }
});
test('ダイブ中は捕食者が目の前にいても食べられず、新しい敵も出ない', () => { const g = Lg.create(rngOf(5)); g.start(); for (const y of [-1, -3]) g.spawn('funa', { oy: 0 }).my = y; const n = g.preds.length; while (g.phase === 'dive') { g.preds.forEach(p => { p.mx = g.worm.x; p.my = g.worm.y; }); g.update(1 / 60); assert.notEqual(g.phase, 'eaten'); assert.ok(g.preds.length <= n); } assert.equal(g.phase, 'play'); });
test('ダイブの省略：どの時点でも0.0mの通常プレイになり、ダイブ以外では何もしない', () => {
  for (const at of [0, .3, .8, 1.3, 1.6]) { const g = Lg.create(rngOf(5)); g.start(); if (at) g.update(at); assert.ok(g.skipDive()); assert.deepEqual([g.phase, g.dist, g.worm.x, g.worm.y], ['play', 0, -.4, -4.2]); assert.equal(g.events.filter(e => e.type === 'plunge').length, 1); assert.ok(body(g).every(b => isFinite(b.x) && b.y < 0)); assert.equal(g.skipDive(), false); }
});
