# ミミズスイム

池の断面を右へ泳ぎ、5種の捕食者の「口」をかわして50m先の向こう岸を目指す、縦画面（9:16）の3Dミニゲーム。仕様は [SPEC.md](SPEC.md)。
参考ゲームは「逃げろ！鹿せんべい」（距離制＋回避カウンタ形式）。

遊ぶのに必要なのは `index.html` だけ（three.js 0.187.0・MIT を内蔵、外部通信なし）。

## 遊び方

1. スタートを押すと、陸（出発側の岸）の上にいるミミズが池へダイブする（約1.7秒、ダイブ中は無敵。タップ／ドラッグで省略可）
2. 水中ではドラッグで上下（水深）と前後の位置を操作する。距離は自動で進む（0.74m/秒、ダイブ後の通常プレイで約68秒で50.0mに到達）
3. 捕食者の口・くちばしに触れると食べられてゲームオーバー。50m先の向こう岸に着けばクリア

### 捕食者（初登場の距離）

- フナ（2.5m）：群れ／単体で横切り、口を開けて接近
- 鯉（6.5m）：ミミズの水深に合わせて突進
- 亀（11m）：池底付近から首を伸ばして噛みつく
- カモ（15.5m）：水面から頭と首を突っ込む（浅い水深が危険）
- カワセミ（20m）：影と予告線のあと、直線軌道で水中まで急降下

40mまでは、進むほど出現間隔が短く、動きが速くなる。35.5〜40mは新しい敵が出ない小休止。

### 終盤（40.0〜50.0m）

終盤は表示や演出を変えず、出現頻度と速度だけが上がる。5種すべてが約半分の間隔（設定0.8秒、実測 約1.0秒。27〜35.5mは実測 約2.0秒）、1.15倍の速さで襲ってくる。予告の長さと攻撃どうしの最低間隔は縮めない。新しい敵は種類ごとに45.5〜48mで止まる。数値は `CFG.rush`、詳細は [SPEC.md](SPEC.md)。

## 開発

Muse の VM 上の Claude Code（Opus 5.6）が 2026-12-22〜25 に制作した試作を引き継いだもの。以後の開発は Mac mini の Claude Code が担当する。Node.js 22 以上が必要。

```bash
npm ci
npm run build        # src/ → index.html と公開用の dist/mimizu-swim/（どちらも直接編集しない。自動生成される）
npm run serve        # ビルドして http://localhost:8080/ で配信（favicon・OGP 画像つき）
npm test             # ルールと難易度（ブラウザ不要）。現在 27件すべて合格
npm run test:screen  # 画面テスト（PW_CHROME_PATH または Google Chrome が必要）。画像は shots/（git管理外）
npm run ogp          # OGP 画像 public/ogp.png を作り直す
npm run promo        # 告知動画を作り直す（../video/ に出力、約1分）
npm run deploy       # ビルドして Cloudflare Workers に公開
node tests/bots.js   # 戦略ごとのクリア率を測る
```

`src/` を変えたら、画面テストの前に `npm run build` を実行する（画面テストはルートの `index.html` を開く）。

### ファイル構成

```text
index.html             生成物。外部参照なしの単一ファイル（これだけで遊べる）
src/game.html          画面の文字と配置、OGP のメタタグ
src/logic.js           ルール（描画・音・実時間に依存しない）。調整値は先頭の CFG（ダイブは CFG.dive、所要時間は end: 1.7 秒）
src/main.js            3D・音・操作
public/                favicon.svg / ogp.png（公開ルート直下に置く）
tests/                 自動テスト、自動操作のボット（bots.js）、ブラウザの起動（pw.js）
tools/build.js         ビルド（src/ と three.js を index.html にまとめ、dist/ を作る）
tools/ogp/             OGP 画像の生成
tools/promo/           告知動画の撮影・台本・BGM の書き出し
wrangler.jsonc         Cloudflare Workers の公開設定
SPEC.md                仕様
PROMPT_*.md            制作経緯の依頼文
dist/ shots/           生成物（git管理外）
```

`index.html?debug` で `window.__game`（`manual` / `step` / `state` など）が使え、`&hold` を足すと時間を止めて開く。

### 公開（Cloudflare Workers）

公開URLは <https://game.chozo.net/mimizu-swim/>（2026-12-26 公開）。Worker 名は `mimizu-swim`、受け持つルートは `game.chozo.net/mimizu-swim` と `game.chozo.net/mimizu-swim/*` だけ（workers.dev は使わない）。`npx wrangler deploy --dry-run` で事前に確認し、`npm run deploy` で公開する。GitHub への push だけでは公開されない。

- `dist/mimizu-swim/` は、`index.html` に favicon の `<link>` を足し、`public/` の中身をコピーしたもの。
- `public/ogp.png`（1200×630）は、鯉が突進してくるゲーム画面に題名と公開URLを重ねたもの。`public/favicon.svg` は水面の下を泳ぐミミズ。

### 告知動画

`npm run promo` で、縦型 1080×1920・約29秒の動画を `../video/mimizu-swim-promo.mp4` に書き出す（表紙は `-promo-cover.jpg`、一覧は `-promo-sheet.jpg`）。動画はリポジトリに含めない。

- 台本は `tools/promo/scenario.js`、見た目は `tools/promo/promo.css`。泳ぎは `tests/bots.js` の人間寄りボットの自動操作で、乱数を固定しているので毎回同じ展開になる。
- BGM はゲーム内の BGM。`tools/promo/make-bgm.mjs` がゲームの鳴らす音を記録し、同じ音色で1本の `bgm.wav` に書き出す（外部の音源なし）。効果音もゲームと同じ関数で鳴らす。
- `PROMO_EVERY=15 npm run promo` … 確認用の一覧画像だけを撮る。`PROMO_ENCODE_ONLY=1 node tools/promo/record.mjs` … 撮り直さずに音と書き出しだけやり直す（`../video/work/` が残っている場合）。

### 検証済み（2026-12-25 時点）

- `npm test` 27件すべて合格（ダイブの無敵・省略、捕食者5種の回避／捕食、同時攻撃の間隔、終盤の出現頻度・公平さ・到達演出など）
- 画面テストでタイトル／ダイブ（陸上・空中・着水）／プレイ／捕食／ゲームオーバー／終盤／クリアを確認。自動操作で50.0m完走（回避28回）。40mの前後で色・表示・音が切り替わらないことも確認
- 人間寄りボット（各300回）：反応0.30秒でクリア率 35.3%、反応0.40秒で 25.0%（40mゴールのときは 62.7%／48.7%。40mまで届く率は今も同じで、40m以降の突破率は 56.4%／51.4%）。静止・張りつき・往復など単純な動きはすべて 0%
- 40m以降で食べられた82場面（300回分、反応0.30秒）のすべてに、反応0.35秒後からでも助かる動きがあった（`tests/escape.js`）
- 公開版をスマートフォンの実機で動作確認済み（2026-12-28）。操作・描画・音を大きく変えたときは、重さ（1フレーム約18.5万三角形と多め）、操作感、音の聞こえ方を実機で確認し直す

## 仕様書にない点の決め方（変更可）

- 食べられるのは口・くちばしに触れたときだけ。体に触れても無害
- 距離は時間で進み、前後の位置は距離に影響しない
- 回避は、鯉とフナは通り過ぎたとき、亀・カモ・カワセミは攻撃を外したときに1回。フナの群れは1匹ずつ数える
- ダイブ中は捕食判定なし（無敵）で、新しい敵も出ない

## 未確認・今後の課題

- 人が遊んだときの難易度（上記クリア率は自動操作の値。終盤がきつすぎる／ぬるい場合は `CFG.rush` の `interval`・`speed`・`cap` で調整）
- 「回避！」文字が通常速度で正しい位置に出るか
- フォルダの通し番号は 046（ゲーム一覧、Notion「ゲーム」DB の No.46）

## ライセンス

[MIT License](./LICENSE)（Copyright (c) 2026 chozo）です。改変・再配布・商用利用ができます。利用するときは、著作権表示とライセンス文を残してください。

three.js（MIT License、Copyright 2010-2025 three.js authors）を `index.html` に内蔵しています。

「ミミズスイム」「chozo」の名前やロゴを、作者が関わっているように見える形で使わないでください。
