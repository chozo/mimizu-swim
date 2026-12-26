// 告知動画の BGM（tools/promo/bgm.wav）を、ゲーム内の BGM から書き出す。先に npm run build が必要。
// ゲームを ?promo で開き、敵を出さずに進めて、BGM の音（pluck・bass・bub）が鳴る時刻を記録する。
// それをゲームと同じ関数（__game.audio.render）で鳴らし直すので、曲も音色もゲームと同じ。外部の音源は使っていない。
// 場面の切り替えで途切れないよう、1本の続いた曲にする。ゲームと同じく、進むほどテンポが上がる。
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL('../../' + p, import.meta.url));
const { chromium } = createRequire(import.meta.url)(at('tests/pw.js'));
const LEN = 36, FULL = 26; // 曲の長さ（秒）と、いちばん速くなるまでの時間（秒）

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 216, height: 384 } });
  await page.addInitScript('{ let a = 7; Math.random = () => (a = a * 16807 % 2147483647) / 2147483647; }');
  await page.goto('file://' + at('dist/mimizu-swim/index.html') + '?promo&hold');
  const { b64, notes, peak } = await page.evaluate(async ({ LEN, FULL }) => {
    const G = window.__game, R = G.raw, BGM = ['pluck', 'bass', 'bub'], DT = 1 / 120, notes = [];
    G.audio.capture(true); G.start(); G.skipDive(); R.autoSpawn = false; R.invincible = true;
    for (let t = 0; t < LEN - .7; t += DT) {
      R.dist = Math.min(1, t / FULL) * 39; // テンポはゲームと同じく距離で決まる
      G.skip(DT);
      for (const s of G.audio.drain()) if (BGM.includes(s.name)) notes.push({ ...s, t });
    }
    const c = new OfflineAudioContext(1, 44100 * LEN, 44100);
    for (const n of notes) G.audio.render(c, n.name, n.args, n.t);
    const d = (await c.startRendering()).getChannelData(0);
    let peak = 0; for (const x of d) peak = Math.max(peak, Math.abs(x));
    const pcm = new Int16Array(d.length); for (let i = 0; i < d.length; i++) pcm[i] = d[i] / peak * .8 * 32767;
    const u = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return { b64: btoa(s), notes: notes.length, peak };
  }, { LEN, FULL });
  if (notes < 50) throw new Error('BGM の音を記録できなかった');
  const pcm = Buffer.from(b64, 'base64'), h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(44100, 24); h.writeUInt32LE(88200, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(at('tools/promo/bgm.wav'), Buffer.concat([h, pcm]));
  console.log(`tools/promo/bgm.wav を作りました（${LEN}秒、${notes}音、元の最大値 ${peak.toFixed(2)}）`);
} finally {
  await browser.close();
}
