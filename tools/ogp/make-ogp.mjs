// OGP 画像（public/ogp.png、1200×630）を作る: npm run ogp
//  1. ビルド済みの index.html を ?debug&hold で開き、window.__game で鯉が突進してくる場面まで進めて撮る
//     （乱数は固定の種、時間は1コマずつ進めるので、同じ環境なら同じ場面になる）
//  2. その水中の部分を背景にして、題名・遊び方・公開URLを重ねて撮る
// ブラウザは tests/pw.js と同じ（環境変数 PW_CHROME_PATH、無ければインストール済みの Google Chrome）
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL('../../' + p, import.meta.url));
const { chromium } = createRequire(import.meta.url)(at('tests/pw.js'));
const W = 1200, H = 630, STAGE_H = Math.ceil(W * 16 / 9);
const TOP = .315; // 切り出す範囲の上端（画面の高さに対する割合）

const browser = await chromium.launch();
try {
  const game = await browser.newPage({ viewport: { width: W, height: STAGE_H } });
  await game.addInitScript('{ let a = 5; Math.random = () => (a = a * 16807 % 2147483647) / 2147483647; }');
  await game.goto('file://' + at('index.html') + '?debug&hold');
  await game.addStyleTag({ content: '#hud,#hint,#float,.scr,#snd{visibility:hidden!important}' });
  const found = await game.evaluate(() => {
    const G = window.__game, R = G.raw;
    G.start(); G.skipDive(); R.autoSpawn = false; R.invincible = true; R.dist = 14; R.worm.y = R.worm.ty = -4.2;
    const koi = R.spawn('koi'); let n = 0;
    while (koi.st !== 'rush' && n++ < 900) G.skip(1 / 60);
    for (let i = 0; i < 10; i++) G.skip(1 / 60);
    G.step(1 / 60);
    return koi.st === 'rush';
  });
  if (!found) throw new Error('鯉の突進の場面を作れなかった');
  const bg = await game.screenshot({ clip: { x: 0, y: Math.round(STAGE_H * TOP), width: W, height: H } });

  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.setContent(`<!doctype html><html lang="ja"><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{position:relative;width:${W}px;height:${H}px;overflow:hidden;color:#fffaf0;font-family:"Hiragino Sans","Noto Sans CJK JP",sans-serif}
    img{position:absolute;inset:0}
    .shade{position:absolute;inset:0;background:linear-gradient(#06282acc,#06282a80 42%,#06282a00 60%,#06282a00 82%,#06282a99)}
    h1{position:absolute;left:52px;top:34px;font-family:"Hiragino Mincho ProN","Noto Serif CJK JP",serif;font-weight:900;font-size:172px;line-height:1.12;white-space:nowrap;letter-spacing:-.01em;text-shadow:0 4px 22px #06282a}
    p{position:absolute;left:58px;top:256px;font-size:38px;font-weight:700;text-shadow:0 2px 10px #06282a}
    .url{position:absolute;left:58px;bottom:30px;font-size:28px;font-weight:700;text-shadow:0 2px 10px #06282a}
  </style><img src="data:image/png;base64,${bg.toString('base64')}"><div class="shade"></div>
  <h1>ミミズスイム</h1>
  <p>泳いで対岸までたどり着け。迫りくる困難を乗り越えて！</p>
  <div class="url">game.chozo.net/mimizu-swim</div></html>`);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())]));
  await page.screenshot({ path: at('public/ogp.png') });
  console.log(`public/ogp.png を作りました（${W}×${H}、${Math.round(fs.statSync(at('public/ogp.png')).size / 1024)} KB）`);
} finally {
  await browser.close();
}
