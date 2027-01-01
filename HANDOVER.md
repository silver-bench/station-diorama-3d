# HANDOVER.md — 作業の引き継ぎ

## 現在のフェーズ（2027-01-01）

Step 1 のプロトタイプを `CLAUDE.md` の規約に合わせる改修が完了し、`main` へ push して GitHub Pages に反映する（利用者の指示）。

### 完了

- `CLAUDE.md` を配置し、`SPEC.md` を `CONTEXT.md` に統合
- `js/` → `src/{core,render,ui,audio}`、`assets/models/` → `models/`
- セーブ読み込みの破損耐性、データひきつぎ
- 音声の遅延初期化・中断からの復帰・消音モード対策
- `manifest.webmanifest` とアイコン、`?debug=1` の診断HUD
- Playwright の3画面検証（`npm run e2e`）
- スマホ幅で「みる」「けす」「もとに もどす」が折り返す表示を修正、右上のボタンを折り返して配置

## 実測値

条件：Windows 11 / Edge（ヘッドレス）/ AMD Radeon 内蔵 GPU / 初期プリセット駅。iPhone・iPad は画面サイズの模擬で、実機ではない。

| 項目 | 値 |
|---|---|
| 自動テスト | 30 件すべて成功 |
| E2E チェック | 23 件すべて成功 |
| JS エラー / HTTP 404 | 0 / 0 |
| FPS（平均） | 120（3画面とも。画面の更新上限と思われる） |
| ドローコール（ぜんぶ表示・影を含む） | 約 200（最大 220） |
| ドローコール（1F 表示） | 約 180〜190 |
| 三角形数 | 約 9 万 |

影の内訳（1024x768、別の時点の1回の測定）：影あり 194 / 影なし 116。

## 残課題

1. **ドローコールが目標（60前後）の3倍以上。** 影を切っても 116 で届かない。パーツや乗客の `InstancedMesh` 化・結合と、影を落とす対象の整理が必要。
2. **実機の iPad / iPhone が未確認。** 消音スイッチ、着信などの中断からの復帰、ホーム画面アプリ、長押しコピー／はりつけ、実際の FPS。
3. **Safari（WebKit）が未確認。** 検証は Edge（Chromium）だけ。
4. 吹き出しが多いと重なって読みにくい。iPhone の縦画面では駅が小さく、下に余白がある。
5. GLB の動くパーツ（Root 直下の Door / Bar / Cabin）の再生は未対応。Gemini 連携も未実装。
6. Three.js は CDN から読むため、オフラインでは起動しない。

## 使い方

```powershell
npm install
npm test
npm run e2e
```

`npm run e2e` は PC の Edge を使う。スクショと `report.json` は `tmp_shots/` に出る。
