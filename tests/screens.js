// 画面テスト：実際の index.html を開き、本物のタップ・ドラッグで遊んで撮る。時間は __game.step で進める（実時間に頼らない）。引数でジョブ名を指定すると、それだけを走らせる（例：node tests/screens.js rush）
const { chromium } = require('./pw.js'); const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'shots'); fs.mkdirSync(OUT, { recursive: true });
const URL_ = 'file://' + path.join(ROOT, 'index.html');
const errs = [], reqs = [], done = [];
const ok = (n, x = '') => { done.push(n); console.log('✔', n, x); };
async function open(b, w, h, q = '?debug&hold') {
  const p = await b.newPage(); await p.setViewportSize({ width: w, height: h });
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('request', r => !/^(file|data|blob):/.test(r.url()) && reqs.push(r.url()));
  await p.goto(URL_ + q); return p;
}
const shot = (p, n) => p.screenshot({ path: path.join(OUT, n + '.png') });
const adv = (p, s) => p.evaluate(s => { for (let i = 0; i < s * 60 - 1; i++) __game.skip(1 / 60); __game.step(1 / 60); return __game.state(); }, s);
// 場面が from の間だけ進め、最後に1回だけ描く。1コマごとに描くと、ソフトウェア描画の待ちがたまって撮影が時間切れになる
const pass = (p, from, max) => p.evaluate(([from, max]) => { let n = 0; while (from.includes(__game.state().phase) && n < max * 60) { __game.skip(1 / 60); n++; } __game.step(1 / 60); return { ...__game.state(), took: n / 60 }; }, [from, max]);
// 開始のダイブを省かずに通し、場面が順に進むことを確かめる
async function dive(p, pics) {
  let s = await adv(p, .3), t; assert.equal(s.phase, 'dive'); assert.ok(s.worm.y > .5, '岸の上'); if (pics) await shot(p, '13_dive_land');
  s = await adv(p, .5); assert.ok(s.phase === 'dive' && s.worm.y > .8, '空中 ' + s.worm.y); if (pics) await shot(p, '14_dive_air');
  s = await adv(p, .3); assert.ok(s.phase === 'dive' && s.worm.y < 0, '着水 ' + s.worm.y); assert.equal(s.dist, 0); if (pics) await shot(p, '15_dive_splash');
  s = await pass(p, ['dive'], 2); t = 1.1 + s.took; assert.equal(s.phase, 'play'); assert.ok(t <= 2, t);
  s = await adv(p, .3); if (pics) { await p.waitForTimeout(350); await shot(p, '16_dive_play'); } return s;
}
const jobs = {
  async flow(b) { // タイトル → 開始 → ドラッグ → 食べられる → リトライ → 食べられる → タイトルへ
    const p = await open(b, 390, 844); await adv(p, 1); await shot(p, '01_title');
    await p.click('#bStart'); let s = await dive(p, true); ok('ダイブ → 通常プレイ', s.distText + 'm');
    await p.mouse.move(200, 400); await p.mouse.down(); await p.mouse.move(230, 520, { steps: 5 }); await p.mouse.up();
    const s2 = await adv(p, .6); assert.ok(s2.worm.y < s.worm.y - 1 && s2.worm.x > s.worm.x + .2, JSON.stringify([s.worm, s2.worm])); await shot(p, '02_play'); ok('ドラッグで上下・前後に動く');
    s = await pass(p, ['play'], 10); assert.equal(s.phase, 'eaten'); await adv(p, .3); await shot(p, '08_eaten');
    s = await adv(p, 2.2); assert.equal(s.phase, 'over'); await p.waitForTimeout(350); await shot(p, '09_gameover'); assert.equal(await p.textContent('#ed'), s.distText); ok('捕食 → ゲームオーバー', s.eater + ' ' + s.distText + 'm');
    await p.click('#bRetry'); s = await dive(p); assert.ok(s.dist < .3); s = await pass(p, ['play', 'eaten'], 15); assert.equal(s.phase, 'over');
    await p.click('#back'); s = await adv(p, .1); assert.equal(s.phase, 'title'); assert.ok(await p.isVisible('#bStart')); assert.ok(s.worm.y > .5, 'タイトルは岸の上');
    await p.click('#bStart'); await dive(p); ok('リトライ・タイトルへ（どちらもダイブから）');
    // 省略：開始直後の二度押しでは省かれず、その後のタップ／ドラッグで水中へ
    for (const how of ['tap', 'drag']) { await p.evaluate(() => { __game.toTitle(); __game.step(1 / 60); }); await p.click('#bStart'); s = await adv(p, .1); await p.mouse.move(200, 400); await p.mouse.down(); s = await adv(p, .02); assert.equal(s.phase, 'dive', '早すぎる省略');
      if (how === 'tap') { await p.mouse.up(); await adv(p, .3); await p.mouse.down(); } else { await adv(p, .3); await p.mouse.move(200, 440, { steps: 4 }); }
      await p.mouse.up(); s = await adv(p, 1 / 60); assert.equal(s.phase, 'play', how); if (how === 'tap') await shot(p, '17_dive_skip'); } ok('ダイブの省略（タップ・ドラッグ）');
  },
  async clear(b) { // 自然な出現のまま、自動操作（ドラッグと同じ関数）で完走する
    const p = await open(b, 432, 768);
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const r = await p.evaluate(({ L, B }) => {
      const load = (s, rq) => { const m = { exports: {} }, f = rq || (() => {}); f.main = null; new Function('module', 'require', '__filename', s)(m, f, ''); return m.exports; };
      const lg = load(L), { bots, rngOf } = load(B, () => lg), G = __game, R = G.raw, H = document.getElementById('stage').getBoundingClientRect().height, S = 13.4 / H * 1.35;
      const px = Object.create(R); px.drag = (dx, dy) => { G.touchDown(0, 0); G.touchMove(dx / S, -dy / S); G.touchUp(); };
      for (let seed = 1; seed <= 20; seed++) { Math.random = rngOf(seed); const bot = bots.human(.3, 7, .25), r2 = rngOf(seed + 999); G.start(); G.drainEvents(); while (R.phase === 'dive' || R.phase === 'play') { bot(R.phase === 'dive' ? R : px, 1 / 60, r2); G.skip(1 / 60); }
        if (R.phase === 'clear') { const c = {}; G.drainEvents().forEach(e => { if (e.type === 'dodge') c[e.pred] = (c[e.pred] || 0) + 1; }); return { seed, c }; } }
      return null; }, { L: src('src/logic.js'), B: src('tests/bots.js') });
    assert.ok(r, '20回以内に完走できない'); let s = await adv(p, 2.6); assert.equal(s.phase, 'clear'); await shot(p, '10_climb'); s = await adv(p, 3); assert.equal(s.phase, 'result'); await p.waitForTimeout(350); await shot(p, '11_result');
    assert.equal(await p.textContent('#ed'), '50.0'); assert.equal(+(await p.textContent('#en')), s.dodges);
    await p.click('#bRetry'); await dive(p); ok('クリア後の「もう一度渡る」もダイブから'); ok('自然な出現で50.0m完走', JSON.stringify(r) + ' 回避' + s.dodges);
  },
  async rush(b) { // 40mを超えても、表示・色・音が切り替わらない（自然な出現。撮影のため無敵にする）
    const p = await open(b, 390, 844);
    assert.equal(await p.textContent('#gv'), '/ 50.0m');
    // 見た目の比較：敵を出さず、同じ姿勢のまま距離だけを変えて、画面の平均色とHUDの作りを測る
    const look = d => p.evaluate(d => { const G = __game, R = G.raw; G.start(); G.skipDive(); R.autoSpawn = false; R.invincible = true; R.dist = d; for (let i = 0; i < 240; i++) G.skip(1 / 60); G.step(1 / 60);
      const c = document.createElement('canvas'); c.width = 39; c.height = 84; const x = c.getContext('2d'); x.drawImage(document.getElementById('cv'), 0, 0, 39, 84); const q = x.getImageData(0, 0, 39, 84).data, m = [0, 0, 0]; for (let i = 0; i < q.length; i += 4) for (let k = 0; k < 3; k++) m[k] += q[i + k] / (q.length / 4);
      const hud = document.getElementById('hud'); return { d: R.dist, m, hud: [...hud.querySelectorAll('*')].map(e => e.id + '.' + e.className).join(), text: hud.innerText.replace(/[0-9.]+/, ''), hint: document.getElementById('hint').classList.contains('on') }; }, d);
    const A = await look(36.5), B = await look(41), tint = v => v.m[0] / v.m[2]; assert.ok(A.d < 40 && B.d > 43);
    assert.equal(B.hud, A.hud); assert.equal(B.text, A.text); assert.equal(B.hint, false, '40m過ぎに案内文');
    const dt = tint(B) / tint(A) - 1; assert.ok(Math.abs(dt) < .08, `赤みが変わった ${(dt * 100).toFixed(1)}%`); ok('40mの前後で色・HUDが同じ', `赤／青の比の差 ${(dt * 100).toFixed(1)}%`);
    // 音の比較：敵がいないとき、鳴るのはBGMだけで、拍の間隔も変わらない
    const au = await p.evaluate(() => { const G = __game, R = G.raw; G.start(); G.skipDive(); R.autoSpawn = false; R.dist = 38.5; G.audio.capture(true); G.skip(1 / 60); G.audio.drain(); /* 開始音は除く */ const names = new Set(), t = { a: [], b: [] }; for (let i = 0; i < 240; i++) { const k = R.dist < 40 ? 'a' : 'b'; G.skip(1 / 60); for (const s of G.audio.drain()) { names.add(s.name); if (s.name === 'bass') t[k].push(i / 60); } } G.audio.capture(false); const gap = v => (v[v.length - 1] - v[0]) / (v.length - 1); return { names: [...names], a: gap(t.a), b: gap(t.b) }; });
    assert.ok(au.names.every(n => ['pluck', 'bass', 'bub'].includes(n)), au.names.join()); assert.ok(Math.abs(au.b / au.a - 1) < .06, JSON.stringify(au)); ok('40mの前後で音が同じ', `低音の間隔 ${au.a.toFixed(2)}秒 → ${au.b.toFixed(2)}秒`);
    // 自然な出現で通す：39.9m → 40m超 → 岸
    await p.evaluate(() => { let a = 5; Math.random = () => (a = a * 16807 % 2147483647) / 2147483647; const G = __game, R = G.raw; G.start(); G.skipDive(); R.autoSpawn = true; R.dist = 37.5; R.invincible = true; for (const t of ['funa', 'koi', 'kame', 'kamo', 'kawasemi']) R.seen[t] = true; });
    let s = await adv(p, 3.1); assert.ok(s.dist > 39.7 && s.dist < 40, s.dist); const faded = () => p.waitForFunction(() => getComputedStyle(document.getElementById('hud')).opacity > .99 && getComputedStyle(document.getElementById('hint')).opacity < .01); await faded(); await shot(p, '16a_before40');
    const bad = await p.evaluate(() => { const G = __game, o = new Set(); for (let i = 0; i < 210; i++) { G.skip(1 / 60); const ids = [...document.querySelectorAll('#hud *')].map(e => e.id || e.tagName).join(); if (ids !== 'row,dist,dv,gv,dodge,nv,bar,fill') o.add(ids); if (document.querySelector('#hint.on, .scr.on')) o.add('案内文か画面'); } G.step(1 / 60); return [...o]; }); assert.deepEqual(bad, [], '40m前後で余分な表示');
    s = await p.evaluate(() => __game.state()); assert.ok(s.dist > 42); assert.ok(s.preds.length >= 2, '敵 ' + s.preds.length); await faded(); await shot(p, '16_final_rush');
    s = await adv(p, 4); await shot(p, '16b_final_rush2'); s = await pass(p, ['play'], 12); assert.equal(s.phase, 'clear'); await shot(p, '16c_final_goal'); await adv(p, 1.4); await shot(p, '16d_final_climb'); ok('40m以降の攻撃・到達');
  },
  async preds(b) { // 5種の攻撃の瞬間
    const p = await open(b, 432, 768);
    for (const [n, t, until, more, y] of [['03_koi', 'koi', 'rush', .12, -4.2], ['04_funa', 'funa', null, 1.35, -4.2], ['05_kame', 'kame', 'bite', .15, -6.8], ['06_kamo', 'kamo', 'bite', .18, -2.2], ['07a_kawasemi_warn', 'kawasemi', 'warn', .8, -4.2], ['07b_kawasemi_dive', 'kawasemi', 'dive', .3, -4.2]]) {
      const st = await p.evaluate(([t, until, more, y]) => { const G = __game, R = G.raw; G.start(); G.skipDive(); R.autoSpawn = false; R.invincible = true; R.dist = 14; R.worm.y = R.worm.ty = y; const q = R.spawn(t); let n = 0; while (until && q.st !== until && n++ < 900) G.skip(1 / 60); for (let i = 0; i < more * 60; i++) G.skip(1 / 60); G.step(1 / 60); return n < 900; }, [t, until, more, y]);
      assert.ok(st, t); await shot(p, n); } ok('5種の攻撃を撮影');
    const tri = await p.evaluate(() => __game.info().triangles); ok('描画量', tri + ' 三角形/フレーム');
  },
  async sizes(b) {
    const p = await open(b, 360, 640); // 同じページで大きさを変え、resize の追従も確かめる
    for (const [w, h] of [[360, 640], [1280, 800]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForFunction(w => innerWidth === w && Math.abs(document.getElementById('cv').width / document.getElementById('stage').getBoundingClientRect().width - 1) < .02, w); await adv(p, .2); const r = await p.evaluate(() => { const s = document.getElementById('stage').getBoundingClientRect(); const bad = [...document.querySelectorAll('#title h1,#title p,#title button,#snd')].filter(e => { const q = e.getBoundingClientRect(); return q.left < s.left - 1 || q.right > s.right + 1 || q.top < s.top || q.bottom > s.bottom + 1; }).map(e => e.id || e.tagName); return { a: s.width / s.height, in: s.top >= -1 && s.bottom <= innerHeight + 1 && s.left >= -1 && s.right <= innerWidth + 1, bad }; });
      assert.ok(Math.abs(r.a - 9 / 16) < .01 && r.in && !r.bad.length, JSON.stringify(r)); await shot(p, `12_size_${w}x${h}`); } ok('9:16・はみ出しなし（360×640／1280×800）');
  },
  async realtimeAndAudio(b) {
    const p = await open(b, 216, 384, '?debug'); await p.click('#bStart'); await p.waitForFunction(() => __game.state().dist > .15, null, { timeout: 30000 }); ok('通常ループ（実時間）でも進む');
    const v = await p.evaluate(async () => { __game.manual(true); const o = {}; for (const [n, a] of [['start', []], ['pluck', [440, .055]], ['bass', [147]], ['bub', [400]], ...['koi', 'kame', 'kamo', 'kawasemi'].map(k => ['warn', [k]]), ['rush', []], ['suck', []], ['bite', []], ['dive', []], ['splash', []], ['dodge', []], ['eaten', []], ['over', []], ['clear', []], ['result', []]]) { const c = new OfflineAudioContext(1, 44100 * 1.5, 44100); __game.audio.render(c, n, a, 0); const d = (await c.startRendering()).getChannelData(0); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); o[n + (a[0] || '')] = +m.toFixed(2); } return o; });
    for (const [k, x] of Object.entries(v)) assert.ok(x > .01 && x < 1.5, k + ' ' + x); ok('効果音の波形が無音でない', Object.keys(v).length + '種');
  },
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const only = process.argv.slice(2), Q = Object.entries(jobs).filter(([n]) => !only.length || only.includes(n)); let fail = 0;
  await Promise.all([0, 1, 2].map(async () => { while (Q.length) { const [n, f] = Q.shift(), c = await b.newContext(); try { await f(c); } catch (e) { fail++; console.log('✘', n, e.message); } finally { await c.close(); } } }));
  await b.close();
  if (errs.length) { fail++; console.log('✘ コンソールエラー', errs.slice(0, 5)); } else console.log('✔ コンソールエラーなし');
  if (reqs.length) { fail++; console.log('✘ 外部通信', reqs); } else console.log('✔ 外部通信なし');
  process.exit(fail ? 1 : 0);
})();
