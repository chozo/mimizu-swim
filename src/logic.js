// ルール層：描画・音・実時間に依存しない。座標は「画面内座標」（x: 右+、y: 上+、水面 y=0、池底 y=-9）。
// 食べられる条件はどの捕食者も同じ：「口（くちばし）の円」がミミズの体に触れたとき。体に触れても無害。
var MimizuLogic = (function () {
  'use strict';
  const CFG = {
    goal: 50,            // m
    unit: 3.3,           // 1m あたりの画面単位
    speed: 0.74,         // m/s（約68秒で渡りきる）
    bed: -9, halfW: 3.77,
    shoreX: 2.0,         // ゴール時の水際の x
    startX: -4.3,        // 出発側の岸の水際（池に固定した x。距離0.0mの画面内座標と同じ）
    // 開始のダイブ（秒）：leap=岸を蹴る、end=通常プレイへ。pan=開始時にカメラが岸側へ寄っている量
    dive: { leap: 0.55, end: 1.7, blend: 0.42, skipFrom: 0.25, pan: 3.6, panFrom: 0.4, x0: -5.45, lipX: -5.0, vx: 5.2, vy: 7.6, g: 40, coil: 0.3 },
    worm: { xMin: -1.9, xMax: 1.2, yMax: -0.35, floor: 0.32, len: 2.1, r: 0.12, follow: 11, vMax: 8.5, lag: 0.34 },
    ramp: 40,            // 難易度の上昇が終わる距離（ここまでは 序盤 → 終盤 へ少しずつ変わる）
    // 総攻撃（内部の呼び名。プレイヤーには知らせない）：from から岸まで。予告の長さと strikeGap は終盤の値のまま縮めない（公平さを保つ）。
    // lull = 総攻撃の前の小休止（ここから from まで新しく出さない）。school = フナが群れで出る割合。apart = 同時に出さない組
    // until = 相手ごとの、新しく出る最後の距離（岸の斜面に乗り上げず、到達までに攻撃が終わるように）
    rush: { from: 40, interval: 0.8, speed: 1.15, cap: 3, first: 0.8, lull: 35.5, school: 0,
      apart: [['kame', 'kamo'], ['funa', 'kawasemi'], ['koi', 'koi']],
      until: { funa: 47.5, koi: 46.5, kame: 45.5, kamo: 46.5, kawasemi: 48 } },
    unlock: { funa: 2.5, koi: 6.5, kame: 11, kamo: 15.5, kawasemi: 20 },
    interval: [3.1, 1.6], // 出現間隔（秒）：序盤 → 終盤
    strikeGap: [0.9, 0.62],// 攻撃開始どうしの最低間隔（同時に決定的な攻撃を重ねない）
    koi: { r: 0.33, stopX: 2.2, aim: [1.25, 0.85], lock: [0.42, 0.30], speed: [7.5, 10.5], yMin: -7.9, yMax: -1.2 },
    funa: { r: 0.24, speed: [2.9, 4.6], suck: 2.1, pull: 1.15, home: 0.55 },
    kame: { r: 0.35, drift: 1.75, reach: 3.5, range: 3.7, warn: [0.80, 0.58], strike: 0.17, hold: 0.16, retract: 0.55, cool: 1.3, bites: 2 },
    kamo: { r: 0.31, drift: 1.55, reach: 3.4, range: 3.6, warn: [0.80, 0.58], strike: 0.17, hold: 0.18, retract: 0.55, cool: 1.3, bites: 2 },
    kawasemi: { r: 0.33, track: [0.45, 0.40], warn: [1.35, 1.0], speed: [13, 16.5], startY: 1.35 },
  };
  const TYPES = ['funa', 'koi', 'kame', 'kamo', 'kawasemi'];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

  // r = 水際からの相対 x（右が陸）
  function bankProfile(r) {
    if (r <= -6) return CFG.bed;
    if (r <= 0) return CFG.bed * (1 - Math.pow((r + 6) / 6, 1.3));
    return 0.55 * smooth(r / 1.6);
  }

  // 出発側の岸（池に固定した x）。右が水、左が陸
  function startBank(X) {
    const r = X - CFG.startX;
    if (r >= 3.2) return CFG.bed;
    if (r >= 0) return CFG.bed * (1 - Math.pow(1 - r / 3.2, 1.6));
    return 0.75 * smooth(-r / 0.9);
  }
  const groundW = X => Math.max(bankProfile(X - CFG.goal * CFG.unit - CFG.shoreX), startBank(X));

  // ダイブで頭が通る道（池に固定した座標）：岸の上 → 放物線 → 水中で減速して通常プレイの開始位置へ。
  // 体は同じ道を後ろから追うので、弧に沿って曲がる
  const SX = -0.4, SY = -4.2; // 通常プレイの開始位置
  const DIVE = (function () {
    const D = CFG.dive, P = [], dt = 0.01, step = 0.1, y0 = groundW(D.lipX) + 0.15;
    const nLand = 60;
    for (let i = nLand; i > 0; i--) { const x = D.lipX - i * step; P.push({ x, y: groundW(x) + 0.15 }); }
    const tIn = (D.vy + Math.sqrt(D.vy * D.vy + 2 * D.g * y0)) / D.g; // 踏み切りから着水まで
    const T = D.end - D.leap - tIn, xi = D.lipX + D.vx * tIn, vyi = D.vy - D.g * tIn, vEnd = CFG.speed * CFG.unit;
    const n = Math.round((D.end - D.leap) / dt);
    for (let i = 0; i <= n; i++) {
      const t = i * dt;
      if (t <= tIn) { P.push({ x: D.lipX + D.vx * t, y: y0 + D.vy * t - D.g * t * t / 2 }); continue; }
      const k = Math.min(1, (t - tIn) / T), h = hermite(k);
      P.push({ x: h[0] * xi + h[1] * T * D.vx + h[2] * SX + h[3] * T * vEnd, y: h[1] * T * vyi + h[2] * SY });
    }
    for (let q = 0; q < 14; q++) { const o = P.map(p => ({ x: p.x, y: p.y })); for (let i = 1; i < P.length - 1; i++) { P[i].x = (o[i - 1].x + 2 * o[i].x + o[i + 1].x) / 4; P[i].y = (o[i - 1].y + 2 * o[i].y + o[i + 1].y) / 4; } }
    let l = 0; P.forEach((p, i) => { if (i) l += Math.hypot(p.x - P[i - 1].x, p.y - P[i - 1].y); p.l = l; });
    const atIndex = f => { f = clamp(f, 0, P.length - 1); const i = Math.min(P.length - 2, Math.floor(f)), k = f - i, a = P[i], b = P[i + 1]; return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), l: lerp(a.l, b.l, k), nx: -(b.y - a.y) / (b.l - a.l), ny: (b.x - a.x) / (b.l - a.l) }; };
    const atLen = v => { let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].l <= v) lo = m; else hi = m; } return atIndex(lo + clamp((v - P[lo].l) / (P[hi].l - P[lo].l), 0, 1)); };
    // 踏み切りまでは、少し引いて身を縮め、一気に前へ伸びる
    const back = D.lipX - D.x0, far = back + D.coil;
    const head = t => {
      if (t >= D.leap) return atIndex(nLand + (t - D.leap) / dt);
      const tc = D.leap * 0.55, d = t < tc ? back + D.coil * smooth(t / tc) : far * (1 - Math.pow((t - tc) / (D.leap - tc), 3));
      return atIndex(nLand - d / step);
    };
    return { head, atLen, lipL: P[nLand].l, tIn: D.leap + tIn };
  })();
  function hermite(k) { const a = k * k, b = a * k; return [2 * b - 3 * a + 1, b - 2 * a + k, 3 * a - 2 * b, b - a]; }

  function create(rng) {
    rng = rng || (() => Math.random());
    const W = CFG.worm;
    const g = {
      phase: 'title', t: 0, pt: 0, dist: 0, dodges: 0, preds: [], events: [], eater: null, seen: {},
      worm: { x: -0.4, y: -4.2, tx: -0.4, ty: -4.2, hist: [], out: 0 },
      spawnIn: 0, lastStrike: -9, lastType: '', rushed: false, rushSeen: {}, id: 0, autoSpawn: true, invincible: false, shield: false,
    };
    const emit = (type, d) => g.events.push(Object.assign({ type }, d));
    const L = () => clamp(g.dist / CFG.ramp, 0, 1);
    const inRush = () => g.dist >= CFG.rush.from;
    g.level = L; g.inRush = inRush;
    const R = a => lerp(a[0], a[1], L());
    // ダイブの間、カメラは岸側から右へ動き、終わりで通常プレイの速さにそろう
    const pan = () => {
      if (g.phase !== 'title' && g.phase !== 'dive') return 0;
      const D = CFG.dive, T = D.end - D.panFrom, h = hermite(clamp((diveT() - D.panFrom) / T, 0, 1));
      return h[0] * D.pan - h[3] * T * CFG.speed * CFG.unit;
    };
    const diveT = () => g.phase === 'dive' ? g.pt : 0; // タイトルはダイブの最初の姿勢で待つ
    g.scroll = () => g.dist * CFG.unit - pan();
    const groundAt = x => groundW(x + g.scroll());
    g.groundAt = groundAt;

    function pushHist() {
      g.worm.hist.unshift({ t: g.t, x: g.worm.x, y: g.worm.y });
      while (g.worm.hist.length > 2 && g.t - g.worm.hist[g.worm.hist.length - 2].t > W.lag + 0.1) g.worm.hist.pop();
    }
    // 頭から s（0〜1）だけ後ろの体の点。遅れて頭を追い、尾ほど大きくうねる
    function bodyAt(s) {
      if (g.phase !== 'title' && g.phase !== 'dive') return swimAt(s);
      const D = CFG.dive, t = diveT(), m = smooth((t - (D.end - D.blend)) / D.blend), a = diveAt(s, t);
      if (m <= 0) return a;
      const b = swimAt(s); return { x: lerp(a.x, b.x, m), y: lerp(a.y, b.y, m) };
    }
    // 岸の上〜ダイブ中の体：頭の通った道に沿って並べ、陸では尺取りのこぶ、空中ではくねりを足す
    function diveAt(s, t) {
      const D = CFG.dive, tc = D.leap * 0.55, coil = smooth(t / tc) * (1 - smooth((t - tc) / (D.leap - tc)));
      const h = DIVE.head(t), p = DIVE.atLen(h.l - s * W.len * (1 - 0.3 * coil)), fly = smooth((p.l - DIVE.lipL) / 0.6 + 0.5);
      const hump = (0.13 + 0.3 * coil) * Math.pow(Math.max(0, Math.sin(g.t * 4 + s * 9)), 2) * Math.sin(Math.PI * s);
      const rear = (0.12 + 0.05 * Math.sin(g.t * 1.9) + 0.38 * coil) * Math.pow(1 - s, 4); // 頭をもたげて池をのぞく
      const wig = Math.sin(g.t * 20 - s * 7.5) * (0.04 + 0.13 * s) * fly;
      const y = p.y + p.ny * wig + (hump + rear) * (1 - fly), X = p.x + p.nx * wig;
      return { x: X - g.scroll(), y: Math.max(y, groundW(X) + 0.13) };
    }
    function swimAt(s) {
      const h = g.worm.hist, want = g.t - s * W.lag;
      let p = h[h.length - 1] || g.worm;
      if (h.length > 1 && p.t <= want) { // 新しい順の履歴から want をはさむ2点を二分探索
        let lo = 0, hi = h.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (h[m].t <= want) hi = m; else lo = m; }
        const k = clamp((want - h[hi].t) / Math.max(1e-6, h[lo].t - h[hi].t), 0, 1);
        p = { x: lerp(h[hi].x, h[lo].x, k), y: lerp(h[hi].y, h[lo].y, k) };
      }
      const land = g.worm.out;
      const wave = Math.sin(g.t * 9 - s * 8.5) * (0.05 + 0.15 * s) * (1 - 0.8 * land);
      const x = p.x - s * W.len * (1 - 0.1 * Math.abs(Math.sin(g.t * 5)) * land);
      let y = p.y + wave;
      // 陸では地面に沿って、体を波打たせてはう
      if (land) y = lerp(y, Math.max(groundAt(x), -0.5) + 0.15 + 0.16 * Math.pow(Math.max(0, Math.sin(g.t * 6 + s * 9)), 2) * Math.sin(Math.PI * s), land);
      y = Math.max(y, groundAt(x) + 0.15);
      if (!land) y = Math.min(y, -0.16);
      return { x, y };
    }
    g.bodyAt = bodyAt;

    // 描画用：食べられている間は、口に近い所から吸い込まれていく
    g.wormShape = function (n) {
      const out = [];
      const e = g.eater;
      if (!e) { for (let i = 0; i < n; i++) out.push(bodyAt(i / (n - 1))); return out; }
      const kmax = e.p.type === 'kawasemi' ? 0.42 : 1;
      const k = smooth((g.pt - 0.35) / 0.95) * kmax;
      for (let i = 0; i < n; i++) {
        const d = i / (n - 1) - e.s0, sg = Math.sign(d) || 1;
        const a = Math.max(0, Math.abs(d) - k), q = e.body[Math.round(clamp(e.s0 + sg * a, 0, 1) * 40)];
        const o = e.body[Math.round(e.s0 * 40)];
        const wob = Math.sin(g.t * 26 - a * 9) * 0.22 * a;
        out.push({ x: e.p.mx + (q.x - o.x), y: e.p.my + (q.y - o.y) + wob, in: a === 0 });
      }
      return out;
    };

    // 岸からのダイブで始まる。水中に入りきると 'play' になり、そこから距離を数える
    g.start = function () {
      Object.assign(g, { phase: 'dive', plunged: false, leapt: false, pt: 0, dist: 0, dodges: 0, preds: [], eater: null, seen: {}, spawnIn: 0, lastStrike: -9, lastType: '', rushed: false, rushSeen: {} });
      Object.assign(g.worm, { x: SX, y: SY, tx: SX, ty: SY, hist: [], out: 1 });
      placeDive();
      emit('start');
    };
    function placeDive() { const h = DIVE.head(diveT()), w = g.worm; w.x = h.x - g.scroll(); w.y = h.y; }
    function plunge() { if (g.plunged) return; g.plunged = true; emit('plunge', { x: g.worm.x }); }
    function beginPlay() {
      plunge(); Object.assign(g, { phase: 'play', pt: 0 }); Object.assign(g.worm, { x: SX, y: SY, tx: SX, ty: SY, out: 0 });
      emit('swim');
    }
    // ダイブを省いて、すぐ通常プレイにする（画面のタップと、テスト用）。体は潜ってきた形から始める
    g.skipDive = function () {
      if (g.phase !== 'dive') return false;
      const t0 = g.t, end = CFG.dive.end; g.worm.hist = [];
      for (let q = W.lag + 0.1; q > 0; q -= 1 / 60) { g.pt = end - q; g.t = t0 - q; placeDive(); pushHist(); }
      g.t = t0; beginPlay(); return true;
    };
    g.toTitle = function () { g.start(); g.events.pop(); g.phase = 'title'; placeDive(); };
    g.drag = function (dx, dy) {
      if (g.phase !== 'play') return;
      const w = g.worm;
      w.tx = clamp(w.tx + dx, W.xMin, W.xMax);
      w.ty = clamp(w.ty + dy, CFG.bed + W.floor, W.yMax);
    };

    // ---- 捕食者 ----
    function spawn(type, o) {
      const p = Object.assign({ id: ++g.id, type, st: 'in', st_t: 0, t: 0, open: 0, mx: 9, my: 0, hot: false, gone: false, n: 0, mul: inRush() ? CFG.rush.speed : 1 }, o);
      const w = g.worm;
      if (type === 'koi') {
        p.mx = 5.2; p.my = clamp(w.y + (rng() - 0.5) * 2, CFG.koi.yMin, CFG.koi.yMax);
        p.spd = R(CFG.koi.speed) * p.mul; p.aim = R(CFG.koi.aim); p.lock = R(CFG.koi.lock); p.kind = Math.floor(rng() * 3);
      } else if (type === 'funa') {
        p.mx = 4.6 + (p.ox || 0); p.school = !!p.school;
        p.my = clamp(w.y + (p.oy || 0), -8.2, -0.9);
        p.spd = (p.spd || R(CFG.funa.speed)) * p.mul; p.passed = false;
      } else if (type === 'kame' || type === 'kamo') {
        p.bx = 6.2; p.by = type === 'kame' ? CFG.bed : 0; p.e = 0; p.warn = R(CFG[type].warn);
        restHead(p); p.mx = p.hx; p.my = p.hy;
      } else {
        p.side = rng() < 0.7 ? 1 : -1; p.warn = R(CFG.kawasemi.warn); p.spd = R(CFG.kawasemi.speed) * p.mul;
        p.sx = clamp(w.x + p.side * (1.6 + rng() * 1.2), -3.2, 3.2); p.sy = CFG.kawasemi.startY;
        p.mx = p.sx; p.my = p.sy; aimBird(p); p.st = 'wait';
      }
      g.preds.push(p);
      if (!g.seen[type]) { g.seen[type] = true; emit('first', { pred: type }); }
      return p;
    }
    g.spawn = spawn;
    // 首のつけ根（root）と、休んでいるときの口の位置（h）
    function restHead(p) {
      if (p.type === 'kame') { p.rx = p.bx - 0.95; p.ry = p.by + 0.55; p.hx = p.rx - 0.62; p.hy = p.ry + 0.12; }
      else { p.rx = p.bx - 0.72; p.ry = p.by + 0.42; p.hx = p.rx - 0.62; p.hy = p.ry + 0.62; }
    }
    function aimBird(p) {
      const w = g.worm, m = bodyAt(0.3);
      let dx = m.x - p.sx, dy = w.y - p.sy;
      const d = Math.hypot(dx, dy) || 1;
      p.dx = dx / d; p.dy = dy / d;
      p.len = Math.min(d + 0.9, (p.sy - (CFG.bed + 0.7)) / Math.max(0.05, -p.dy));
      while (p.len > 1.5 && p.sy + p.dy * p.len < groundAt(p.sx + p.dx * p.len) + 0.5) p.len -= 0.1; // 岸の斜面に突き刺さらない
      p.ex = p.sx + p.dx * p.len; p.ey = p.sy + p.dy * p.len;
    }
    const go = (p, st) => { p.st = st; p.st_t = 0; };
    // 今から lead 秒後に攻撃を始めてよいか。予告の長さは相手ごとに違うので、予告中の相手が攻撃する時刻とも間隔をあける
    const canStrike = (lead = 0) => { const gap = R(CFG.strikeGap); return g.t - g.lastStrike >= gap && g.preds.every(q => q.st !== 'warn' || Math.abs(q.warn - q.st_t - lead) >= gap); };
    function strike(p) { g.lastStrike = g.t; emit('strike', { pred: p.type, x: p.mx, y: p.my }); }
    function dodge(p) { if (g.phase !== 'play') return; g.dodges++; emit('dodge', { pred: p.type, x: g.worm.x, y: g.worm.y, n: g.dodges }); }

    function stepPred(p, dt) {
      p.t += dt; p.st_t += dt;
      const w = g.worm, ate = g.eater && g.eater.p === p, playing = g.phase === 'play';
      if (ate) { p.open = g.pt < 0.3 ? 1 : 0.5 + 0.5 * Math.sin(g.pt * 16) * Math.max(0, 1.4 - g.pt); p.open = clamp(p.open, 0, 1); }
      if (p.type === 'koi') {
        const C = CFG.koi, yMin = Math.min(C.yMax, Math.max(C.yMin, groundAt(p.mx) + 0.7));
        if (ate) { p.mx -= Math.max(0, p.spd * 0.3 * (1 - g.pt)) * dt; return; }
        if (p.st === 'in') {
          p.mx = Math.max(C.stopX, p.mx - 3.2 * dt);
          p.my += clamp(w.y - p.my, -2.6 * dt, 2.6 * dt);
          if (p.mx <= C.stopX) { go(p, 'aim'); emit('warn', { pred: 'koi' }); }
        } else if (p.st === 'aim') {
          p.my += clamp((w.y - p.my) * 4, -3.2, 3.2) * dt; p.open = 0.25 * smooth(p.st_t / p.aim);
          if (p.st_t >= p.aim && canStrike() && playing) { go(p, 'lock'); strike(p); }
        } else if (p.st === 'lock') { p.mx += 0.9 * dt; p.open = lerp(0.25, 1, p.st_t / p.lock); if (p.st_t >= p.lock) { go(p, 'rush'); emit('rush', { pred: 'koi' }); } }
        else {
          p.mx -= p.spd * Math.min(1, 0.45 + p.st_t * 4) * dt; p.open = 1;
          if (!p.scored && p.mx < w.x - W.len - 0.4) { p.scored = true; dodge(p); p.open = 0; }
          if (p.scored) p.open = 0;
          if (g.phase === 'clear') p.my -= 2.5 * dt;
          if (p.mx < -8) p.gone = true;
        }
        p.my = clamp(p.my, yMin, C.yMax); p.hot = p.st !== 'in' && !p.scored;
      } else if (p.type === 'funa') {
        const C = CFG.funa;
        if (ate) { p.mx -= Math.max(0, p.spd * 0.4 * (1 - g.pt)) * dt; return; }
        const b = bodyAt(0.15), dx = b.x - p.mx, dy = b.y - p.my, d = Math.hypot(dx, dy);
        const near = playing && dx < 0.3 && d < C.suck * 1.5;
        p.mx -= p.spd * (near ? 0.82 : 1) * dt;
        if (playing && dx < 0) p.my += clamp(dy, -1, 1) * C.home * (p.school ? 0.35 : 1) * dt;
        p.my = Math.max(p.my, groundAt(p.mx) + 0.6); p.my = Math.min(p.my, -0.6);
        p.open = lerp(p.open, near ? 1 : 0, 1 - Math.exp(-9 * dt)); p.suck = near && d < C.suck ? 1 - d / C.suck * 0.6 : 0;
        if (near && !p.warned) { p.warned = true; emit('suck', { pred: 'funa' }); }
        if (p.suck && d > 0.05) { // 吸い込み：ミミズを口へ引き寄せる
          const f = C.pull * p.suck * (p.school ? 0.6 : 1) * dt, vx = -dx / d * f, vy = -dy / d * f;
          w.x += vx; w.y += vy; w.tx = clamp(w.tx + vx, W.xMin, W.xMax); w.ty = clamp(w.ty + vy, CFG.bed + W.floor, W.yMax);
        }
        p.hot = !p.scored;
        if (!p.scored && p.mx < w.x - W.len - 0.3) { p.scored = true; dodge(p); }
        if (p.mx < -6.5) p.gone = true;
      } else if (p.type === 'kame' || p.type === 'kamo') {
        const C = CFG[p.type];
        p.bx -= (playing ? C.drift * p.mul : g.phase === 'clear' ? 3 : 0) * dt; if (p.type === 'kame') p.by = groundAt(p.bx);
        restHead(p);
        const m = bodyAt(0.2), d = Math.hypot(m.x - p.rx, m.y - p.ry);
        const setT = () => { const k = Math.min(1, C.reach / Math.max(d, 0.01)); p.tx = p.rx + (m.x - p.rx) * k; p.ty = p.ry + (m.y - p.ry) * k; };
        if (p.st === 'in') {
          p.open = 0;
          if (playing && p.n < C.bites && d < C.range && m.x < p.rx + 0.9 && p.bx < 4.4 && canStrike(p.warn)) { go(p, 'warn'); g.lastStrike = g.t; setT(); emit('warn', { pred: p.type }); }
        } else if (p.st === 'warn') {
          if (p.st_t < p.warn * 0.55) setT(); // 後半は狙いを固定
          p.open = smooth(p.st_t / p.warn) * 0.8; p.e = -0.22 * smooth(p.st_t / p.warn);
          if (p.st_t >= p.warn) { go(p, 'bite'); p.n++; strike(p); }
        } else if (p.st === 'bite') {
          p.e = lerp(-0.22, 1, Math.min(1, p.st_t / C.strike)); p.open = p.st_t < C.strike ? 1 : 0.1;
          if (p.st_t >= C.strike + C.hold) { go(p, 'back'); if (!ate) dodge(p); }
        } else if (p.st === 'back') {
          p.e = 1 - smooth(p.st_t / C.retract); if (!ate) p.open = 0;
          if (p.st_t >= C.retract) go(p, 'cool');
        } else if (p.st === 'cool') { p.e = 0; if (!ate && p.st_t > C.cool) go(p, 'in'); }
        const tx = p.tx === undefined ? p.hx : p.tx, ty = p.ty === undefined ? p.hy : p.ty;
        p.mx = lerp(p.hx, tx, p.e); p.my = lerp(p.hy, ty, p.e);
        p.hot = p.st === 'bite';
        if (p.bx < -6.5) p.gone = true;
      } else { // カワセミ
        const C = CFG.kawasemi;
        if (p.st === 'wait') { if (canStrike(p.warn) || !playing) { go(p, 'warn'); g.lastStrike = g.t; aimBird(p); emit('warn', { pred: 'kawasemi' }); } }
        else if (p.st === 'warn') {
          if (playing && p.st_t < R(C.track)) aimBird(p); // その後は軌道を固定
          if (p.st_t >= p.warn) { go(p, 'dive'); p.k = 0; strike(p); }
        } else if (p.st === 'dive') {
          p.k += p.spd * dt; p.open = 0.7;
          const py = p.my; p.mx = p.sx + p.dx * p.k; p.my = p.sy + p.dy * p.k;
          if (py > 0 && p.my <= 0) emit('splash', { x: p.mx });
          if (p.k >= p.len) { go(p, 'rise'); if (!ate) dodge(p); p.vx = p.dx * 5; p.vy = p.dy * 5; }
          if (ate) { go(p, 'rise'); p.vx = p.dx * 6; p.vy = p.dy * 4; }
        } else if (p.st === 'rise') {
          if (!ate) p.open = 0;
          const s = p.dx < 0 ? -1 : 1;
          p.vx += (s * 3.2 - p.vx) * 4 * dt; p.vy += (9 - p.vy) * 3.4 * dt;
          const py = p.my; p.mx += p.vx * dt; p.my += p.vy * dt;
          if (py < 0 && p.my >= 0) emit('splash', { x: p.mx });
          if (p.my > 7) { p.my = 7; if (!ate) p.gone = true; }
        }
        p.hot = p.st === 'dive';
      }
    }

    function hit(p) {
      const r = CFG[p.type].r + W.r;
      if (p.mx > g.worm.x + 1.5 || p.mx < g.worm.x - W.len - 1.5) return -1;
      for (let i = 0; i <= 8; i++) {
        const b = bodyAt(i / 8);
        if (Math.hypot(b.x - p.mx, b.y - p.my) < r) return i / 8;
      }
      return -1;
    }

    // 岸に着いたら、残っている相手は攻撃をやめて離れていく（上陸の演出をじゃましない）
    function callOff() {
      for (const p of g.preds) {
        if (p.type === 'koi') { p.scored = true; if (p.st !== 'rush') go(p, 'rush'); }
        else if (p.type === 'kawasemi') { if (p.st !== 'rise') { p.vx = p.dx * 3; p.vy = p.st === 'dive' ? p.dy * 4 : 2; go(p, 'rise'); } }
        else if (p.st === 'warn') go(p, 'cool');
      }
    }

    function director(dt) {
      if (!g.autoSpawn || (g.dist > CFG.rush.lull && !inRush())) return;
      g.spawnIn -= dt;
      if (g.spawnIn > 0) return;
      const F = CFG.rush, rush = inRush(), cap = rush ? F.cap : g.dist < 13 ? 1 : g.dist < 27 ? 2 : 3;
      const busy = p => !p.scored && p.st !== 'rise' && !(rush && p.bx < -1); // 総攻撃では、通り過ぎた亀・カモは数えない
      const groups = new Set(g.preds.filter(busy).map(p => p.grp || p.id)).size;
      const pool = TYPES.filter(t => g.dist >= CFG.unlock[t] && (rush ? g.dist <= F.until[t] : !(t === 'kame' && g.dist > 31))
        && !(rush && F.apart.some(q => q.includes(t) && g.preds.some(p => (p.type !== t || q[0] === q[1]) && q.includes(p.type) && busy(p))))
        && !(t !== 'funa' && t !== 'koi' && g.preds.some(p => p.type === t)));
      if (!pool.length || groups >= cap) return;
      // 初登場の相手（総攻撃では、総攻撃でまだ出ていない相手）を優先し、同じ相手の連続は避ける
      const seen = rush ? g.rushSeen : g.seen, fresh = pool.filter(t => !seen[t]);
      if (rush && fresh.includes('kame') && fresh.includes('kamo')) fresh.splice(0, fresh.length, 'kame', 'kamo'); // 長く居座る相手から出し、5種がそろうようにする
      const cand = fresh.length ? fresh : pool.filter(t => t !== g.lastType);
      const list = cand.length ? cand : pool;
      const type = list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
      g.lastType = type; if (rush) g.rushSeen[type] = true;
      if (type === 'funa' && g.dist > 9 && rng() < (rush ? F.school : 0.55)) {
        const grp = 'g' + (++g.id), spd = R(CFG.funa.speed) * 0.9, flip = rng() < 0.5 ? 1 : -1;
        spawn('funa', { school: true, grp, spd, ox: 0, oy: 0 });
        spawn('funa', { school: true, grp, spd, ox: 1.7, oy: 1.9 * flip });
        spawn('funa', { school: true, grp, spd, ox: 3.0, oy: -1.8 * flip });
      } else spawn(type);
      g.spawnIn = (rush ? F.interval : R(CFG.interval)) * (0.85 + rng() * 0.3);
    }

    function step(dt) {
      g.t += dt; g.pt += dt;
      const w = g.worm;
      if (g.phase === 'title') {
        w.out = 1; placeDive(); return; // 岸の上で待つ
      }
      if (g.phase === 'dive') {
        const D = CFG.dive; g.pt = Math.min(g.pt, D.end); placeDive(); pushHist();
        w.out = 1 - smooth((g.pt - D.leap) / (DIVE.tIn - D.leap));
        if (!g.leapt && g.pt >= D.leap) { g.leapt = true; emit('leap'); }
        if (g.pt >= DIVE.tIn) plunge();
        if (g.pt >= D.end) beginPlay();
        return;
      }
      if (g.phase === 'play') {
        g.dist = Math.min(CFG.goal, g.dist + CFG.speed * dt);
        const k = 1 - Math.exp(-W.follow * dt), m = W.vMax * dt;
        let dx = (w.tx - w.x) * k, dy = (w.ty - w.y) * k; const d = Math.hypot(dx, dy);
        if (d > m) { dx *= m / d; dy *= m / d; }
        w.x += dx; w.y += dy;
        const fl = Math.min(W.yMax, groundAt(w.x) + W.floor);
        if (w.y < fl) w.y = fl; if (w.ty < fl) w.ty = fl;
        w.y = Math.min(w.y, W.yMax);
        pushHist();
        // 表示（小数1桁・切り捨て）がゴール距離になった時点でクリア確定
        if (g.dist >= CFG.goal - 1e-9) { g.dist = CFG.goal; g.phase = 'clear'; g.pt = 0; w.cx = w.x; w.cy = w.y; callOff(); emit('clear', { dodges: g.dodges }); return; }
        if (!g.rushed && inRush()) { g.rushed = true; g.spawnIn = CFG.rush.first; } // 画面や音には知らせない（合図を出さない仕様）
        director(dt);
      } else if (g.phase === 'clear') {
        // 水際まで泳ぎ、岸へはい上がる
        const a = smooth(g.pt / 1.1), b = clamp((g.pt - 1.0) / 2.6, 0, 1);
        const x0 = lerp(w.cx, 1.35, a); w.x = x0 + 2.75 * b;
        w.y = lerp(w.cy, Math.max(-1.0, groundAt(w.x) + 0.17), a); w.out = smooth((g.pt - 1.0) / 0.8);
        if (b > 0) w.y = groundAt(w.x) + 0.17 + 0.05 * Math.sin(g.t * 9) * w.out;
        pushHist();
        if (g.pt > 4.2) { g.phase = 'result'; g.pt = 0; emit('result', { clear: true }); }
      }
      for (const p of g.preds) {
        if (g.phase === 'eaten' && p !== g.eater.p && p.type !== 'kawasemi') { p.t += dt * 0.3; continue; }
        if (g.phase === 'over' && p !== (g.eater && g.eater.p)) { p.t += dt * 0.3; continue; }
        stepPred(p, dt);
        if (g.phase === 'play' && p.hot && !g.invincible && !g.shield) {
          const s = hit(p);
          if (s >= 0) {
            const body = []; for (let i = 0; i <= 40; i++) body.push(bodyAt(i / 40));
            g.eater = { p, s0: s, body }; g.phase = 'eaten'; g.pt = 0; emit('eaten', { pred: p.type, dist: g.dist });
          }
        }
      }
      g.preds = g.preds.filter(p => !p.gone);
      if (g.phase === 'eaten' && g.pt > 1.9) { g.phase = 'over'; g.pt = 0; emit('over', { pred: g.eater.p.type }); }
    }
    g.update = function (dt) {
      const n = Math.max(1, Math.ceil(dt / (1 / 120) - 1e-6));
      g.shield = g.phase === 'dive'; // ダイブが終わるフレームの残りの刻みでも食べられない
      for (let i = 0; i < n; i++) step(dt / n);
    };
    g.distText = () => (Math.floor(g.dist * 10 + 1e-6) / 10).toFixed(1);
    return g;
  }
  return { CFG, TYPES, create, bankProfile, groundW, clamp, lerp, smooth };
})();
if (typeof module !== 'undefined') module.exports = MimizuLogic;
