// 食べられた場面を再現し、同じ場面で「反応の遅れのあとに逃げれば助かる動き」があるかを探す
const Lg = require('../src/logic.js'), { play, rngOf } = require('./bots.js');
const DT = 1 / 60, BACK = 1.5, REACT = .35, HAND = 7; // 何秒前から／反応の遅れ（秒）／手の速さ（ボットと同じ）
const Y = [-1, -2.5, -4, -5.5, -7, -8.4], X = [-.9, 1.1, -1.8];
// 一つの水深へ動く案を先に、だめなら途中（swt 秒後）で別の水深へ切り返す案を試す
const PLANS = []; for (const x of X) for (const y of Y) PLANS.push({ x, y, y2: y, swt: 9 });
for (const swt of [.65, .85, 1.05]) for (const x of X) for (const y of Y) for (const y2 of Y) if (y !== y2) PLANS.push({ x, y, y2, swt });
// 戻り値：助かる動き（なければ null）
function escape(mk, seed) {
  const log = [], rec = () => { const bot = mk(); return (g, dt, r2) => { const d = g.drag; let v = [0, 0]; g.drag = (a, b) => { v = [a, b]; d(a, b); }; bot(g, dt, r2); g.drag = d; log.push(v); }; };
  const r = play(rec, seed); if (!r.g.eater) throw new Error('食べられていない');
  const T = r.g.t - r.g.pt;
  for (const q of PLANS) {
    const g = Lg.create(rngOf(seed)); g.update(.5); g.start(); let i = 0;
    while (g.t < T - BACK) { g.drag(...log[i++]); g.update(DT); }
    const t0 = g.t;
    while (g.phase === 'play' && g.t < T + .7) {
      const t = g.t - t0; if (t > REACT) g.drag(Lg.clamp(q.x - g.worm.tx, -5 * DT, 5 * DT), Lg.clamp((t < q.swt ? q.y : q.y2) - g.worm.ty, -HAND * DT, HAND * DT)); else g.drag(...log[i++]);
      g.update(DT);
    }
    if (g.phase !== 'eaten') return q;
  }
  return null;
}
module.exports = { escape };
