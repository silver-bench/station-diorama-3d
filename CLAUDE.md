# CLAUDE.md — station-diorama-3d 開発・運用ルール

## 0. プロジェクト概要とドキュメント運用

- **目的**: PC / iPhone / iPad（Safari・ホーム画面 Web App）で快適に動く、小学1年生向けの「日本の駅構内3Dジオラマ設計・運営ゲーム」。
- **世界観**: プレイヤーは「みならい駅長（設計・運営担当）」、サポート役は「ベテラン総駅長（師匠）」。ゲームオーバーなし、ひらがな・カタカナ中心のやさしいUI。
- **技術スタック**: ビルド不要 ES Modules（`index.html` の `importmap` で Three.js を読み込み） / Playwright（視覚・E2E検証） / GitHub Pages（`main` ブランチ直公開）。
- **運用ドキュメント3点セット**:
  - `CLAUDE.md`: 不変の開発規約
  - `CONTEXT.md`: 確定仕様・パーツカタログ・UI構成（旧 `SPEC.md` を統合）
  - `HANDOVER.md`: 毎セッション終了時に更新
- **必須**: セッション開始時に `CLAUDE.md`・`CONTEXT.md`・`HANDOVER.md` の3点を必ず読むこと。

## 1. ディレクトリ構成と設計原則

```text
index.html
manifest.webmanifest   # ホーム画面追加用（apple-touch-icon も用意する）
data/
  parts_catalog.json   # パーツ定義の正
models/                # .glb パーツ配置先
src/
  core/                # 純粋なゲームロジック（Three.js / DOM 依存禁止）
  render/              # Three.js の描画
  ui/                  # DOM UI
  audio/               # 音声（core の外に置く）
tests/
tmp_shots/             # 検証スクショ出力先（.gitignore 必須）
```

- **相対パス徹底**（`./data/...` など）。
- **大規模改修はフェーズ分割**: Phase A（`src/core/` ＋テスト）→ Phase B（`src/render/` ＋視覚検証）→ Phase C（`src/ui/` ＋音＋3画面E2E検証）。
- **セーブデータ**: 後方互換と破損耐性を保つ。不正行・null・重複・最上階を超える階段は、検査して安全に破棄する。
- **秘密情報**: 将来の Gemini API キー等はコードに書かない。`localStorage` に保存し、使えないときは定型セリフにフォールバックする。

## 2. 駅ジオラマ共通規格

- 平面グリッド `1m × 1m`、階高は一律 `5m`、線路だけ `-1m`。

| 階 | 床 Y | 線路 Y |
|---|---|---|
| B1F | -5 | -6 |
| 1F | 0 | -1 |
| 2F | 5 | — |
| 3F（将来） | 10 | 9 |

- 階段（`2×6`）と EV（`2×2`）は2点リンク方式の A* 経路探索。車いす客は階段不可。階段を設置したら上階の床は自動でくり抜く。
- `parts_catalog.json` 駆動（`behavior` は7種）。`model` を指定したら GLB を読み込み、未指定・失敗時はわかりやすい仮モデルへフォールバックする。

## 3. Blender / GLB・パフォーマンス規約

- `+Y Up`、`1.0m = 1マス`、底面中心が原点、正面は `+Z`。
- 動くパーツ（Door, Bar, Cabin 等）は Root 直下に分離する。
- `SRGBColorSpace` を維持する。
- 目標はドローコール 60 前後・60fps。

## 4. iPhone / iPad（Safari・ホーム画面 Web App）必須仕様

### 音声

- **完全遅延初期化**: 初回ユーザー操作の同期処理内でのみ生成する。
- **「おと なし」**: `AudioContext` 自体を作らず、完全無音にする。
- **復帰**: `statechange` / `visibilitychange` / `pageshow` を監視し、`suspended` / `interrupted` / `closed` から復帰する（失敗時は再生成）。
- **消音モード対策**（音ON時のみ）: `navigator.audioSession.type = 'playback'` と、初回の極小無音 WAV（`<audio playsinline>`）再生。
- すべての発音を `try/catch` で保護する。

### セーブ＆バックアップ

- メニューに「データひきつぎ（書き出し／読み込み）」を実装する（バージョン接頭辞つき UTF-8 Base64 JSON）。
- コピー失敗時用の `<textarea>` フォールバックは必須。
- 読み込み時は上書き確認を挟み、リロード時の `pagehide` 自動保存が読み込んだデータを上書きしないよう制御する。

### ホーム画面アイコン

- `manifest.webmanifest` と `apple-touch-icon`（駅モチーフのシンプルなアイコン画像）を用意する。

### タッチ操作・診断HUD

- `みる` / `おく` / `けす` のモードを維持する。`touch-action: manipulation`・`user-select: none`。
- 診断HUD（FPS・ドローコール・Audio状態・画面サイズ・Standalone判定）は `?debug=1` のときのみ表示する（`?debug=0` では無効）。

## 5. 検証・視覚チェック規約

- ローカル静的サーバー＋Playwright で3ビューポートを検証する: PC `1280x720` / iPhone `390x844` / iPad `1024x768`。
- JS エラー 0件・HTTP 404 0件。
- `tmp_shots/` にスクショを出力して目で確認し、問題があれば最大2周まで修正→再撮影する。

## 6. Git / デプロイ運用ルール

- `.gitignore` に `tmp_shots/`・`video_shots/`・`.env`・`*.blend1`・`node_modules/` を含める。
- 検証とドキュメント更新が通ったら、ユーザー確認を挟まずローカルへの `git commit` まで自律で完了する。
- `git push` は明示の指示があるまで実行しない。
