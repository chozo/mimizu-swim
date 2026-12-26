// 告知動画の台本。つかみ（食べられる）→ 題名 → ダイブ → 5種の敵 → 終盤 → 到達 → エンドカード。
// 使える操作は record.mjs の createDirector。
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

export const config = {
  slug: 'mimizu-swim',
  url: 'https://game.chozo.net/mimizu-swim/',
  game: { width: 390, height: 693 },
  serveDir: 'dist',
  gamePath: '/mimizu-swim/',
  music: { file: 'tools/promo/bgm.wav', volume: 0.22 }, // ゲーム内の BGM（make-bgm.mjs で書き出す）
};

export default async function scenario(p) {
  await p.seed(7);
  // 撮影用の準備：下の案内文と画面の部品、回避数（場面ごとに0へ戻るため）を隠し、場面ごとに切れる BGM の音は除く（bgm.wav を通しで流す）。
  // 泳ぎは tests/bots.js の人間寄りボットに任せる（ドラッグと同じ関数で動かす。無敵にはしない）。
  await p.eval(({ L, B }, w) => {
    const st = w.document.createElement('style'); st.textContent = '#hint,.scr,#snd,#dodge{display:none!important}'; w.document.head.append(st);
    const load = (s, rq) => { const m = { exports: {} }, f = rq || (() => {}); f.main = null; new w.Function('module', 'require', s)(m, f); return m.exports; };
    const lg = load(L), { bots, rngOf } = load(B, () => lg), G = w.__game, step = G.step, drain = G.audio.drain;
    G.audio.drain = () => drain().filter(s => !['pluck', 'bass', 'bub'].includes(s.name));
    let bot = null, rng = null;
    G.pilot = on => { bot = on ? bots.human(.25, 7, .15) : null; rng = rngOf(3); };
    G.step = dt => { if (bot && G.raw.phase === 'play') bot(G.raw, dt, rng); step(dt); };
    // 敵を1匹だけ出す場面。dist は距離、y はミミズの水深
    G.scene = (type, dist, y) => { const R = G.raw; G.start(); G.skipDive(); R.autoSpawn = false; R.dist = dist; R.worm.y = R.worm.ty = y; if (type) R.spawn(type); };
  }, { L: src('src/logic.js'), B: src('tests/bots.js') });

  const alive = async where => { const s = await p.state(); if (!['play', 'clear', 'result'].includes(s.phase)) throw new Error(`${where}で食べられた（${s.eater}）`); };
  const enemy = async (type, dist, y, ready, sec, text, cy = .27) => {
    await p.call('scene', type, dist, y);
    await p.call('pilot', false);
    await p.until(ready, { max: 12, record: false });
    await p.call('pilot', true);
    p.flash({ dur: .2, strength: .6 });
    p.caption(text, { y: cy, dur: sec - .15 });
    await p.wait(sec);
    await alive(text);
  };

  // つかみ：鯉が突進してきて、食べられる
  await p.call('scene', 'koi', 14, -4.2);
  await p.until(s => s.preds[0]?.st === 'lock' || s.preds[0]?.st === 'rush', { max: 8, record: false });
  p.on('eaten', () => { p.fx('パクッ！', { x: .5, y: .36, dur: .85, size: 92 }); p.shake(14, .4); p.flash({ dur: .2, strength: .6 }); });
  p.caption('逃げて、ミミズ！', { y: .27, dur: 1.1 });
  p.zoom(1.3, .8, { x: .42, y: .52 });
  p.speed(.45, { badge: false });
  await p.until(s => s.phase === 'eaten', { max: 4 });
  await p.wait(.9);
  p.off('eaten');
  p.speed(1); p.zoom(1, .01);

  // 題名
  await p.call('toTitle');
  p.title({ title: 'ミミズスイム', sub: '泳いで対岸まで\nたどり着け。', dur: 2.3 });
  await p.wait(2.4);

  // ダイブ → 操作
  await p.call('start');
  await p.eval((_, w) => { w.__game.raw.autoSpawn = false; });
  p.caption('いざ、池へ！', { y: .44, dur: 1.5 });
  await p.until(s => s.phase === 'play', { max: 3 });
  p.caption('ドラッグで泳ぐ', { y: .27, dur: 1.7 });
  await p.call('touchDown', 160, 360);
  for (let i = 1; i <= 51; i++) { await p.call('touchMove', 160 + 25 * Math.sin(i / 8), 360 + 85 * Math.sin(i / 8)); await p.wait(1 / 30); }
  await p.call('touchUp', 160, 360);

  // 5種の敵
  const near = (s, x) => s.preds.some(q => q.x < x);
  await enemy('funa', 4, -4.2, s => near(s, 2.6), 2, '吸い込む、フナ');
  await enemy('koi', 9, -4.2, s => s.preds[0]?.st === 'lock', 1.8, '突っ込む、鯉');
  await enemy('kame', 14, -6.6, s => s.preds[0]?.st === 'warn', 1.9, '噛みつく、亀');
  await enemy('kamo', 18, -2.4, s => s.preds[0]?.st === 'warn', 1.9, '水面から、カモ', .62);
  await enemy('kawasemi', 24, -4.2, s => s.preds[0]?.st === 'warn', 2.3, '空から、カワセミ');

  // 終盤：自然な出現のまま
  await p.call('scene', null, 38.6, -4.2);
  await p.eval((_, w) => { const R = w.__game.raw; R.autoSpawn = true; });
  await p.call('pilot', true);
  await p.skip(4.2);
  await alive('終盤の準備');
  p.flash({ dur: .2, strength: .6 });
  p.caption('困難を乗り越えて！', { y: .27, dur: 2.4, size: 42 });
  await p.wait(3.6);
  await alive('終盤');

  // 到達
  await p.call('scene', null, 49.1, -3.4);
  await p.call('pilot', true);
  p.flash({ dur: .2, strength: .6 });
  p.on('clear', () => { p.flash({ dur: .4 }); p.caption('対岸に到着！', { y: .27, dur: 2, size: 52 }); });
  await p.until(s => s.phase === 'clear', { max: 4 });
  await p.wait(3);

  p.endCard({ logo: '/mimizu-swim/favicon.svg', title: 'ミミズスイム', sub: '迫りくる困難を\n乗り越えて！', dur: 3 });
  await p.wait(3);
}
