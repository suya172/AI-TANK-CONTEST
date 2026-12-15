# 仕様対応・委任設計確定表（SPEC_MAPPING）

本書は [IMPLEMENTATION_BRIEF.md](IMPLEMENTATION_BRIEF.md) 第4章にて実装担当へ委任された設計細部の確定内容と、[GAME_SPEC.md](GAME_SPEC.md)（SSOT）との対応関係を定義する。

---

## 1. 委任領域別の確定設計一覧

### 1.1 AI操作ライブラリAPI（`tank-api.d.ts`）

| 項目 | 確定内容 | 対応 `GAME_SPEC.md` |
|---|---|---|
| エントリポイント契約 | `AIModuleDefinition { meta, createAI(): TankAI }` 形式。`TankAI` は `setup?(api: TankAPI)` と `update(api: TankAPI)` を実装 | 1, 8.3 |
| 操作メソッド | `setMove(v)`, `setBodyTurn(v)`, `setTurretTurn(v)`, `shoot()`。連続操作量は `[-1, 1]` クランプ、未指定維持、`setup()` 内は完全 no-op | 6.1, 8.3 |
| 砲塔角度の表現 | **ワールド絶対角度**（ラジアン）。車体向き・弾向き・`angleTo` と座標系を統一 | 4, 8.1 |
| 角度正規化区間 | **`(-π, π]`**（`-π` は `+π` へ、`-0` は `+0` へ統一） | 4, 6.3, 8.1 |
| 弾配列の並び順と識別子 | **生成順（弾ID `id` 昇順）**。`id` は試合中一意の単調増加整数 | 8.1 |
| 開示情報15項目 | `GameState`（`tick`, `elapsedTime`, `remainingTime`, `me`, `tanks`, `bullets`, `walls`, `constants`）で全15項目を網羅 | 8.1 |
| 非開示情報の遮断 | `snapshot.ts` / `protocol.ts` にて他機の `cooldown` / `invincibleTime`、弾の `bounceCount`、対戦条件（`wallPresetId`, `seed`）をプロパティごと除外し `deepFreeze` で凍結 | 8.2 |
| 計算補助関数群 | `normalizeAngle`, `angleDiff`, `distance`, `angleTo`, `clamp`, `pointToSegmentDistance`, `segmentIntersectsCircle`, `reflectAngle`, `raycastWalls` | 8.3 |
| `raycastWalls` 境界条件 | 始点 `(x, y)` が既に内部壁（距離 $\le \text{wallRadius} + \text{radius}$）または外周（距離 $\le \text{radius}$）内にある場合は、`distance: 0`、現在座標、自由空間側単位法線、`reflectedAngle` を即座に返す（中心線上は線分に垂直な法線） | 4, 5.1, 8.3 |
| イベント通知関数 | **設けない**（`setup()` / `update()` の状態スナップショット駆動に統一） | 8.3 |

### 1.2 制約・禁止事項・乱数・隔離実行

| 項目 | 確定内容 | 対応 `GAME_SPEC.md` / `IMPLEMENTATION_BRIEF.md` |
|---|---|---|
| 公式シード付き乱数API | `api.random(): number`（$[0, 1)$）を提供。アルゴリズムは **SplitMix32 + xoshiro128\*\***（32bit整数演算ベース） | BRIEF 2.1, 4 |
| 機体別乱数ストリーム | `deriveSlotSeed(matchSeed, slotIndex)` により機体ごとに独立初期化。状態保持 ON 時も毎試合開始時に再初期化 | BRIEF 2.1, 2.4 |
| 非決定APIの統制 | 統一指示文で `Math.random` / `Date.now` / `performance.now` を禁止し、Worker 隔離内では `Math.random` も当該機体のシードPRNGへバインド | 8.3, BRIEF 2.1 |
| タイムアウト閾値 | `setup()`: **`1000 ms`**、`update()`: **`50 ms`**（設定で上書き可） | 6.1, BRIEF 2.3 |
| 隔離実行・例外分離 | ・**通常例外**（`throw`, `NaN`, `±Infinity`, 非数値）: 当該tick全操作と保持操作量を `0` リセット、AI内部変数は維持し次tick継続<br>・**タイムアウト**: `worker.terminate()` で強制終了、内部状態破棄、残余tick無操作<br>・**Worker起動/構文異常**: タイムアウトと分離し `setup_error` / `runtime_error` として記録 | 6.1, 7.3, BRIEF 2.3 |
| 試合間状態保持の切替単位 | 対戦設定（単発対戦セッション／総当たり1セット）単位の `persistStateAcrossMatches` フラグ（デフォルト `false`）。ON時は同一インスタンスを再利用して毎試合 `setup()` を再実行（強制終了Workerは再生成） | 8.3, BRIEF 2.4 |

### 1.3 進行・データ形式・物理計算細則

| 項目 | 確定内容 | 対応 `GAME_SPEC.md` / `IMPLEMENTATION_BRIEF.md` |
|---|---|---|
| 開始前進行と `setup()` 待機 | 全参加AIの `setup(api)` を並列実行し、全員の完了（または例外・タイムアウト確定）を待機してから `tick = 0` を開始。tick 0 初期条件（CT 0・無敵 0）へ非干渉 | 5.2, 8.3, BRIEF 4 |
| リプレイ保存形式 | **ハイブリッド方式**: 試合記録には軽量な「確定入力ログ（毎tickの全機体確定操作）」のみ保存し、再生時に `expandReplayFrames()` で純粋物理コアへ通して全フレームをオンデマンド展開 | 7.3, BRIEF 2.2 |
| 浮動小数点イプシロン | `EPS_TIME = 1e-9`, `EPS_DIST = 1e-9`, `EPS_PUSH = 1e-7`, `EPS_ZERO = 1e-12`, `EPS_DISC = 1e-12` | 6.2〜6.4 |
| 機体間非押し出し・壁滑り | 同時TOIイベント駆動 ＋ **厳密2D半平面最小ノルム射影＋真のヤコビ反復**（ID順バイアス排除、複数接触くさびでの逆反発防止、静止機体非押し出し） | 4, 6.3 |
| クールタイム / 無敵 / 弾寿命境界 | ・**クールタイム**: フェーズ2で `60` 設定 → フェーズ5で `60 → 59` 減算 → `t + 60` で `0`（再射撃可）<br>・**無敵時間**: フェーズ5被弾時に `30` 設定（同tick末は減算せず）→ `t + 1`〜`t + 30` 保護、`t + 31` で `0`<br>・**弾寿命**: フェーズ5で減算し `0` tick 到達時に即消滅（`t + 600` には非開示） | 4, 6.4, 6.5 |
| HP下限クランプ | 同一tick複数発命中時も `Math.max(0, hp - 20)` により `hp` は常に `[0, 100]` に収まる | 4, 6.5, 8.1 |

---

## 2. `GAME_SPEC.md` 章別・実装ファイル対応表

| `GAME_SPEC.md` 章項目 | 主な実装ファイル | 検証テスト |
|---|---|---|
| 第4章 定数・パラメータ一覧 | [constants.ts](../src/core/constants.ts) | [timing.test.ts](../tests/timing.test.ts) |
| 第5章 壁プリセット5種・初期配置（2/3/4機） | [presets.ts](../src/core/presets.ts) | [presets.test.ts](../tests/presets.test.ts) |
| 第6章 フェーズ1（AI入力・例外・タイムアウト） | [engine.ts](../src/core/engine.ts), [runner.ts](../src/core/runner.ts), `src/runtime/*` | [isolation.test.ts](../tests/isolation.test.ts), [timing.test.ts](../tests/timing.test.ts) |
| 第6章 フェーズ2（射撃生成・壁反射・密着命中） | [physics.ts](../src/core/physics.ts) (`resolveShotSpawn`) | [bullet-ccd.test.ts](../tests/bullet-ccd.test.ts) |
| 第6章 フェーズ3（機体旋回・中間角移動・壁滑り・非押し出し） | [physics.ts](../src/core/physics.ts) (`resolveTankMovement`) | [tank-movement.test.ts](../tests/tank-movement.test.ts) |
| 第6章 フェーズ4（弾移動・複数反射・相対速度CCD・タイブレーク） | [physics.ts](../src/core/physics.ts) (`resolveBulletsCCD`), [math.ts](../src/core/math.ts) | [bullet-ccd.test.ts](../tests/bullet-ccd.test.ts), [combat-rules.test.ts](../tests/combat-rules.test.ts) |
| 第6章 フェーズ5（ダメージ一括・脱落・タイマー・終了判定） | [engine.ts](../src/core/engine.ts) | [timing.test.ts](../tests/timing.test.ts), [combat-rules.test.ts](../tests/combat-rules.test.ts) |
| 第7章 勝敗・順位・総当たり集計・試合記録 | [engine.ts](../src/core/engine.ts), [tournament.ts](../src/core/tournament.ts), [replay.ts](../src/core/replay.ts) | [tournament.test.ts](../tests/tournament.test.ts), [timing.test.ts](../tests/timing.test.ts) |
| 第8章 開示15項目・非開示遮断・PRNG・計算補助 | [tank-api.d.ts](../tank-api.d.ts), [snapshot.ts](../src/core/snapshot.ts), [prng.ts](../src/core/prng.ts), [math.ts](../src/core/math.ts) | [determinism.test.ts](../tests/determinism.test.ts) |
| 第9章 人間テストプレイ仕様 | [humanInput.ts](../src/ui/humanInput.ts), [ArenaView.ts](../src/ui/components/ArenaView.ts) | 実機ブラウザ検証 |
