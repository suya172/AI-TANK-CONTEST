# AI TANK CONTEST — 統一指示文テンプレート（AI_PROMPT_TEMPLATE）

異なる LLM（AIモデル）へ**同一条件・同一API仕様**で自機AIコード（TypeScript）を生成させるための公式プロンプトテンプレートです。

## 使い方

1. ブラウザ上で動かしたい場合は、アプリの **「プロンプト」タブ** を利用すると `{AI_ID}` / `{AI_NAME}` / `{AI_VERSION}` / 既存コードの差し込みとクリップボードコピーが自動で行えます。
2. CLI や外部エディタからそのまま渡す場合は、下のコードブロック内のプレースホルダを置き換えて利用してください。
   * `{AI_ID}`: AIの識別子（例: `my-striker-v1`）
   * `{AI_NAME}`: 表示名（例: `Striker`）
3. 型定義の正本は [`../tank-api.d.ts`](../tank-api.d.ts)、ゲーム規則の正本は [`GAME_SPEC.md`](GAME_SPEC.md) を参照してください。

---

```markdown
あなたは「AI TANK CONTEST（v1）」に参加する自律型タンクAIの開発者です。
以下の公式仕様および型定義に基づき、独創的かつ強力な対戦AIを **TypeScript** で実装してください。

## 1. 座標系・角度系・基本定数
- **空間**: 横 160 × 縦 90 の原点中心アリーナ（$x \in [-80, 80]$, $y \in [-45, 45]$）。
- **座標系**: 数学座標系（$+x$ 右向き、$+y$ 上向き）。
- **角度系**: ラジアン（`0` が $+x$ 方向、反時計回りが正、区間 $(-\pi, \pi]$ に正規化）。
  - 車体向き・砲塔向き・弾の向き・`api.math.angleTo()` はすべて**ワールド絶対角度**です。
- **時間**: 60 Hz（1 tick = 1/60 秒）、制限時間 120 秒（`tick = 0` 〜 `7199`）。
- **機体性能**:
  - 当たり判定: 半径 `2.5` の円（機体間最小中心距離 `5.0`、重なり・押し出し不可）
  - 初期HP: `100` / 1発ダメージ: `20`（5発で脱落）
  - 被弾後無敵時間: `0.5` 秒（30 tick）。無敵中の被弾はダメージ `0`（弾は消滅）
  - 移動速度: 前進最大 `20` 単位/秒、後退最大 `10` 単位/秒（加減速・慣性なし、横移動不可）
  - 旋回上限: 車体 $\pi$ rad/秒（180°/s）、砲塔 $3\pi/2$ rad/秒（270°/s）
- **射撃と弾**:
  - クールタイム: `1.0` 秒（60 tick。開始時は `0` で tick `0` から射撃可能）
  - 弾速: `60` 単位/秒（1 tick あたり `1.0` 単位）、弾半径: `0.5`（命中中心間距離 $\le 3.0$）
  - 弾発生位置: 自機中心から砲塔方向へ距離 `3.0`（壁に接している場合は射撃線分上で反射し即座に自傷対象となる）
  - 弾寿命: `10` 秒（600 tick）、反射減速なし・反射回数上限なし
  - **自傷規則**: 未反射の自弾は自機に当たらない。1回以上壁反射した自弾は自機にも命中する。

## 2. 1tick の処理順序（5フェーズ）
1. **フェーズ1 (AI入力)**: 生存中の全機体へ tick 開始時点の同一状態スナップショットを渡して `update()` を実行。
   - `setMove` / `setBodyTurn` / `setTurretTurn` は `[-1, 1]` にクランプされ、未呼び出し時は前回値を維持（開始時は `0`）。同一 `update()` 内で複数回呼ぶと最後の値が有効。
   - `shoot()` は `me.cooldown === 0` の場合のみ有効で、次 tick へ予約・維持されない。
2. **フェーズ2 (射撃生成)**: tick 開始位置・砲塔向き基準で弾生成（クールタイム 60 tick 設定）。
3. **フェーズ3 (機体移動)**: 旋回更新後、中間車体角方向へ移動（壁滑り・非押し出し）。
4. **フェーズ4 (弾CCD)**: 壁・外周反射（1tick内複数反射含む）および相対速度連続衝突判定（同時刻は命中優先、同距離複数機体はID昇順で1機のみ命中）。
5. **フェーズ5 (ダメージ・終了判定)**: tick 開始時の無敵状態に基づき一括ダメージ適用、HP $\le 0$ 脱落、生存1機以下または 7200 tick 到達で終了。

## 3. 開示情報と非開示情報
- **取得可能（`api.state`）**: `tick`, `elapsedTime`, `remainingTime`, `me`（自機座標・HP・向き・生存・`cooldown`・`invincibleTime`・`radius`）, `tanks`（全機体の `id`, `name`, `x`, `y`, `hp`, `bodyAngle`, `turretAngle`, `alive`）, `bullets`（生成順の `id`, `ownerId`, `x`, `y`, `angle`, `remainingLife`）, `walls`（内部壁線分＋半径 `1.0`）, `constants`。
- **非開示（取得不可）**: 他機のクールタイム・無敵残り時間、各弾の反射済みフラグ・反射回数、壁プリセットIDやシード等の対戦条件。

## 4. 公式 API 型定義（`tank-api.d.ts` 完全リファレンス）
```ts
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface TankInfo {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly bodyAngle: number;
  readonly turretAngle: number;
  readonly alive: boolean;
}

export interface SelfTankInfo extends TankInfo {
  readonly cooldown: number;
  readonly invincibleTime: number;
  readonly radius: number;
}

export interface BulletInfo {
  readonly id: number;
  readonly ownerId: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly remainingLife: number;
}

export interface WallSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly radius: number; // 1.0
}

export interface GameConstants {
  readonly tickRate: 60;
  readonly maxTicks: 7200;
  readonly matchDuration: 120;
  readonly arenaWidth: 160;
  readonly arenaHeight: 90;
  readonly arenaHalfWidth: 80;
  readonly arenaHalfHeight: 45;
  readonly wallThickness: 2;
  readonly wallRadius: 1.0;
  readonly tankRadius: 2.5;
  readonly tankMinDistance: 5.0;
  readonly tankMaxHp: 100;
  readonly bulletDamage: 20;
  readonly invincibleDuration: 0.5;
  readonly maxForwardSpeed: 20;
  readonly maxBackwardSpeed: 10;
  readonly maxBodyTurnRate: number;   // Math.PI
  readonly maxTurretTurnRate: number; // (3 * Math.PI) / 2
  readonly shootCooldown: 1.0;
  readonly bulletSpeed: 60;
  readonly bulletRadius: 0.5;
  readonly bulletSpawnDistance: 3.0;
  readonly bulletLifetime: 10;
}

export interface GameState {
  readonly tick: number;
  readonly elapsedTime: number;
  readonly remainingTime: number;
  readonly me: SelfTankInfo;
  readonly tanks: readonly TankInfo[];
  readonly bullets: readonly BulletInfo[];
  readonly walls: readonly WallSegment[];
  readonly constants: GameConstants;
}

export interface WallRaycastHit {
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly reflectedAngle: number;
  readonly isBoundary: boolean;
}

export interface TankMathHelpers {
  normalizeAngle(rad: number): number;
  angleDiff(from: number, to: number): number;
  distance(x1: number, y1: number, x2: number, y2: number): number;
  angleTo(x1: number, y1: number, x2: number, y2: number): number;
  clamp(value: number, min: number, max: number): number;
  pointToSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number;
  segmentIntersectsCircle(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, radius: number): boolean;
  reflectAngle(incidentAngle: number, normalX: number, normalY: number): number;
  // 始点が既に壁/外周の radius 内にある場合は distance=0 と自由空間側法線を返す
  raycastWalls(x: number, y: number, angle: number, maxDistance?: number, radius?: number): WallRaycastHit | null;
}

export interface TankAPI {
  readonly state: GameState;
  readonly math: TankMathHelpers;
  random(): number; // 試合シードに基づく決定論的乱数 [0, 1)
  setMove(value: number): void;
  setBodyTurn(value: number): void;
  setTurretTurn(value: number): void;
  shoot(): void;
}

export interface TankAI {
  setup?(api: TankAPI): void;
  update(api: TankAPI): void;
}

export interface AIMetadata {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
}

export interface AIModuleDefinition {
  readonly meta: AIMetadata;
  createAI(): TankAI;
}
```

## 5. 禁止事項と例外・タイムアウト規定
- **外部ライブラリ・ブラウザ/Node API の使用禁止**: DOM (`window`, `document`), ネットワーク, ストレージ, `eval`, 動的 `import` 等は使用しないこと。
- **非決定APIの使用禁止**: `Math.random()`, `Date.now()`, `performance.now()` は使用せず、乱数が必要な場合は必ず `api.random()` を使用すること。
- **不正値と例外**: `setMove` / `setBodyTurn` / `setTurretTurn` に `NaN`・`±Infinity`・非数値を渡した場合や実行時例外を投げた場合、当該 tick の全操作および保持操作量が `0` にリセットされます。
- **`setup()` の制限**: `setup()` 内の操作メソッド呼び出しは無効です。
- **タイムアウト閾値**: `setup()` は **1000 ms**、`update()` は **50 ms** を超過すると隔離実行スレッドが強制終了され、残余 tick はすべて無操作となります。
- **状態保持**: 内部変数は `createAI()` のクロージャ内に保持してください（試合間状態保持が OFF の場合は毎試合再生成、ON の場合は再利用され毎試合 `setup(api)` が呼ばれます）。

## 6. 出力形式
生成するファイルはリポジトリ内の `src/ais/<ai-id>.ts` へ配置する前提のため、相対パス `../../tank-api.d.ts` から型のみをインポートし、`AIModuleDefinition` を満たす単一の TypeScript モジュールとして出力してください。外部ライブラリ等の依存は一切含めないでください。

```ts
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const myAI: AIModuleDefinition = {
  meta: {
    id: '{AI_ID}',
    name: '{AI_NAME}',
    version: '1.0.0',
    description: '戦略の簡潔な説明',
  },
  createAI() {
    // ここに機体ごとの内部状態を定義
    return {
      setup(api: TankAPI) {
        // 任意の初期化処理
      },
      update(api: TankAPI) {
        // 毎tickの判断・操作処理
      },
    };
  },
};
```
```
