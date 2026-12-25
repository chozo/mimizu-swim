// 自動プレイ：人間寄り（反応の遅れ・手の速さ・位置の誤差あり）と、単純な攻略
const Lg = require('../src/logic.js');
const { CFG } = Lg;
function rngOf(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const snap = g => ({ w: { x: g.worm.x, y: g.worm.y }, ps: g.preds.map(p => ({ ...p })), fl: g.groundAt(g.worm.x) });
// 見えている情報だけで各水深の危なさを点数化し、いちばん安全な水深へ動く
function danger(y, s) {
  let c = 0.05 * Math.abs(y + 4.6);
  for (const p of s.ps) {
    if (p.scored) continue;
    if (p.type === 'koi' && p.st !== 'in') c += 9 * Math.max(0, 1.25 - Math.abs(y - p.my)) * (p.st === 'aim' ? 0.15 : 1);
    if (p.type === 'funa' && p.mx < 4.2 && p.mx > s.w.x - 2.4) c += 7 * Math.max(0, 1.2 - Math.abs(y - p.my));
    if (p.type === 'kame' && p.bx > -4 && p.bx < 5) c += Math.max(0, 3.9 - (y - p.ry)) * 1.2;
    if (p.type === 'kamo' && p.bx > -4 && p.bx < 5) c += Math.max(0, 3.9 - (p.ry - y)) * 1.2;
    if (p.type === 'kawasemi' && (p.st === 'warn' || p.st === 'dive')) {
      for (const bx of [0, 0.7, 1.4, 2.1]) { const X = s.w.x - bx, k = (y - p.sy) / p.dy; const lx = p.sx + p.dx * k; if (k < p.len + 0.6) c += 3 * Math.max(0, 0.95 - Math.abs(X - lx) * Math.abs(p.dy)); }
    }
  }
  return c;
}
const bots = {
  human(delay, handSpeed, err) {
    const buf = []; let goal = -4.2, next = 0;
    return (g, dt, rng) => {
      buf.push([g.t, snap(g)]); let s = buf[0][1];
      while (buf.length > 1 && buf[1][0] <= g.t - delay) { buf.shift(); s = buf[0][1]; }
      if (g.t >= next) {
        next = g.t + 0.15; let best = 1e9;
        for (let y = CFG.bed + 0.4; y <= -0.5; y += 0.25) { const c = danger(y, s) + 0.12 * Math.abs(y - g.worm.y); if (y > s.fl + 0.3 && c < best) { best = c; goal = y; } }
        goal += (rng() - 0.5) * 2 * err;
      }
      const d = goal - g.worm.ty; g.drag((-0.9 - g.worm.tx) * dt * 2, Lg.clamp(d, -handSpeed * dt, handSpeed * dt));
    };
  },
  still: () => () => {},
  top: () => (g, dt) => g.drag(-dt, 5 * dt),
  bottom: () => (g, dt) => g.drag(-dt, -5 * dt),
  zigzag: () => (g, dt) => g.drag(0, (-4.6 + 2.6 * Math.sin(g.t * 2.2)) - g.worm.ty),
  shake: () => (g, dt) => g.drag(0, (-4.6 + 1.0 * Math.sin(g.t * 6)) - g.worm.ty),
};
function play(mk, seed) {
  const rng = rngOf(seed), g = Lg.create(rng), bot = mk(), r2 = rngOf(seed + 999);
  g.update(0.5); g.start(); const dt = 1 / 60;
  const strikes = [], spawns = []; let max = 0, last = 0;
  while (g.phase === 'dive' || g.phase === 'play') { // 開始のダイブも省かずに通す
    bot(g, dt, r2); g.update(dt); for (const e of g.events) if (e.type === 'strike') strikes.push({ t: g.t, d: g.dist, k: e.pred }); for (const p of g.preds) if (p.id > last) { last = p.id; spawns.push({ d: g.dist, k: p.type, grp: p.grp || p.id }); } max = Math.max(max, g.preds.length); g.events.length = 0; }
  return { clear: g.phase === 'clear', dist: g.dist, dodges: g.dodges, by: g.eater && g.eater.p.type, strikes, spawns, max, g };
}
module.exports = { bots, play, rngOf };
if (require.main === module) {
  const N = 300, table = { '人間寄り(反応0.30s)': () => bots.human(0.30, 7, 0.25), '人間寄り(反応0.40s)': () => bots.human(0.40, 6, 0.35), '静止': bots.still, '水面にはりつく': bots.top, '底にはりつく': bots.bottom, '大きく往復': bots.zigzag, '小刻みに往復': bots.shake };
  // 戦略ごとに別プロセスで同時に測る（引数なし＝全部、番号＝その1つ）
  const rows = Object.entries(table), arg = process.argv[2];
  if (arg === undefined) {
    const { execFile } = require('child_process'), cpus = Math.max(1, Math.min(4, require('os').cpus().length - 1));
    const out = []; let next = 0;
    const run = () => { const i = next++; if (i >= rows.length) return Promise.resolve(); return new Promise((ok, ng) => execFile(process.execPath, [__filename, String(i)], (e, so) => e ? ng(e) : (out[i] = so, ok()))).then(run); };
    Promise.all(Array.from({ length: cpus }, run)).then(() => process.stdout.write(out.join('')));
  } else {
    const [k, mk] = rows[+arg];
    const r = Array.from({ length: N }, (_, i) => play(mk, i + 1)), by = {}; r.forEach(x => { if (x.by) by[x.by] = (by[x.by] || 0) + 1; });
    console.log(k, 'クリア率', (r.filter(x => x.clear).length / N * 100).toFixed(1) + '%', '平均距離', (r.reduce((a, x) => a + x.dist, 0) / N).toFixed(1), '平均回避', (r.reduce((a, x) => a + x.dodges, 0) / N).toFixed(1), '総攻撃まで到達', (r.filter(x => x.dist >= CFG.rush.from).length / N * 100).toFixed(1) + '%', 'うち突破', (r.filter(x => x.clear).length / Math.max(1, r.filter(x => x.dist >= CFG.rush.from).length) * 100).toFixed(1) + '%', JSON.stringify(by));
  }
}
