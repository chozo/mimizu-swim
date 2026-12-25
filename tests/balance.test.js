const test = require('node:test'), assert = require('node:assert');
const { bots, play } = require('./bots.js');

test('自動プレイ：難度の上昇・攻撃間隔・単純攻略の封じ込め', () => {
  const H = Array.from({ length: 120 }, (_, i) => play(() => bots.human(.3, 7, .25), i + 1)), rate = H.filter(r => r.clear).length / 120;
  assert.ok(rate > .35 && rate < .85, '人間寄りのクリア率 ' + rate);
  let a = 0, b = 0; const kinds = new Set();
  for (const r of H.filter(r => r.clear)) { r.strikes.forEach((s, i) => { kinds.add(s.k); if (s.d < 20) a++; else b++; }); }
  assert.ok(b > a * 1.3, `前半${a} 後半${b}`); assert.equal(kinds.size, 4); // フナは strike ではなく接近で攻撃する
  for (const n of ['still', 'top', 'bottom', 'zigzag', 'shake']) { const c = Array.from({ length: 60 }, (_, i) => play(bots[n], i + 1)).filter(r => r.clear).length; assert.ok(c <= 3, n + ' ' + c + '/60'); }
});
test('同時攻撃：決定的な攻撃の開始が重ならない', () => { for (let s = 1; s <= 40; s++) { const r = play(() => bots.human(.3, 7, .25), s); for (let i = 1; i < r.strikes.length; i++) assert.ok(r.strikes[i].t - r.strikes[i - 1].t > .25, `seed${s} ${r.strikes[i - 1].k}→${r.strikes[i].k} ${(r.strikes[i].t - r.strikes[i - 1].t).toFixed(2)}`); } });
