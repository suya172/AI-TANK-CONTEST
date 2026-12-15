import tankApiDtsRaw from '../../tank-api.d.ts?raw';
import type { Locale } from './index.ts';

export interface BuiltinPromptDef {
  readonly id: string;
  readonly title: string;
  readonly targetLlm: string;
  readonly category: string;
  readonly description: string;
  readonly body: string;
  readonly updatedAt: string;
}

const API_REF_JA = `## 4. 公式 API 型定義（tank-api.d.ts）
\`\`\`ts
${tankApiDtsRaw.trim()}
\`\`\``;

const API_REF_EN = `## 4. Official API Type Definitions (tank-api.d.ts)
\`\`\`ts
${tankApiDtsRaw.trim()}
\`\`\``;

const API_REF_ZH_CN = `## 4. 官方 API 类型定义 (tank-api.d.ts)
\`\`\`ts
${tankApiDtsRaw.trim()}
\`\`\``;

const API_REF_ZH_TW = `## 4. 官方 API 型別定義 (tank-api.d.ts)
\`\`\`ts
${tankApiDtsRaw.trim()}
\`\`\``;

const COMMON_SPEC_JA = `## 1. 座標系・角度系・基本定数
- 空間: 横 160 × 縦 90 の原点中心アリーナ（x ∈ [-80, 80], y ∈ [-45, 45]）
- 座標系: 数学座標系（+x 右向き、+y 上向き）
- 角度系: ラジアン（0 が +x 方向、反時計回りが正、区間 (-π, π] に正規化。車体角・砲塔角・弾角・angleTo はすべてワールド絶対角度）
- 時間: 60 Hz（1 tick = 1/60 秒）、制限時間 120 秒（tick 0〜7199）
- 機体: 半径 2.5（最小中心距離 5.0、押し出し不可）、初期HP 100 / 1発ダメージ 20 / 被弾無敵 0.5秒（30 tick）
- 移動速度: 前進最大 20 単位/秒、後退最大 10 単位/秒（慣性なし、横移動不可）
- 旋回上限: 車体 π rad/秒（180°/s）、砲塔 3π/2 rad/秒（270°/s）
- 射撃・弾: クールタイム 1.0秒（60 tick）、弾速 60 単位/秒（1.0/tick）、弾半径 0.5（命中中心距離 <= 3.0）、発生距離 3.0、寿命 10秒（600 tick）、反射減速なし
- 自傷規則: 未反射の自弾は自機に当たらない。1回以上壁反射した自弾は自機にも命中する。

## 2. 1tick 5フェーズと操作ルール
1. AI入力: 生存全機体へ tick 開始時点の同一状態スナップショット（api.state）を渡して update(api) を実行。
   - setMove / setBodyTurn / setTurretTurn は [-1, 1] へクランプ。未指定時は前回値を維持（開始時は 0）。同一tick内複数指定は最後が有効。
   - shoot() は me.cooldown === 0 の場合のみ有効（次tickへ維持しない）。
2. 射撃生成: tick開始位置・砲塔角基準で距離 3.0 展開（壁接触時は交点反射し即自傷対象）。
3. 機体移動: 旋回後、中間車体角方向へ移動（壁滑り・機体間非押し出し）。
4. 弾CCD: 壁・外周反射（1tick複数反射可）と相対速度CCD（同時刻は命中優先、同距離複数はID昇順で1機命中）。
5. ダメージ・終了判定: tick開始時無敵に基づく一括ダメージ適用、HP<=0脱落、生存1機以下または7200tickで終了。

## 3. 非開示情報・禁止事項
- 非開示: 他機のクールタイム/無敵時間、各弾の反射回数・反射フラグ、壁プリセットIDやシード。
- 禁止: 外部ライブラリ、DOM/ブラウザ/Node API、Math.random()・Date.now()・performance.now() の使用禁止（乱数は必ず api.random() を使用）。
- 制限時間: setup() 1000ms、update() 50ms を超過すると隔離スレッドが強制終了され残余tick無操作となります。
- setup() 内の setMove / setBodyTurn / setTurretTurn / shoot 呼び出しは無効です。`;

const COMMON_SPEC_EN = `## 1. Coordinate System, Angles & Constants
- Arena: 160 × 90 centered at origin (x ∈ [-80, 80], y ∈ [-45, 45]).
- Coordinates: Mathematical 2D (+x right, +y up).
- Angles: Radians (0 is +x, counterclockwise positive, normalized to (-π, π]). Body angle, turret angle, bullet angle, and angleTo are all world-absolute angles.
- Time: 60 Hz (1 tick = 1/60 s), match limit 120 s (ticks 0–7199).
- Tank: Radius 2.5 (min center distance 5.0, no pushing), initial HP 100 / bullet damage 20 / post-hit invincibility 0.5 s (30 ticks).
- Speed: Max forward 20 units/s, max reverse 10 units/s (no inertia, no strafing).
- Turn rates: Body π rad/s (180°/s), Turret 3π/2 rad/s (270°/s).
- Shooting & Bullets: Cooldown 1.0 s (60 ticks), speed 60 units/s (1.0/tick), radius 0.5 (hit center distance <= 3.0), spawn distance 3.0, lifetime 10 s (600 ticks), no speed loss on bounce.
- Self-hit rule: Unbounced own bullets do not hit yourself. After 1+ wall bounces, own bullets can hit yourself.

## 2. 1-Tick 5-Phase Execution & Control Rules
1. AI Input: All alive tanks receive the identical tick-start snapshot (api.state) for update(api).
   - setMove / setBodyTurn / setTurretTurn are clamped to [-1, 1]; omitted values keep the previous tick's value (0 at start); last call wins within a tick.
   - shoot() is valid only when me.cooldown === 0 (never queued across ticks).
2. Shot Spawn: Expands 3.0 units from tick-start position & turret angle (bounces off contacting walls and becomes immediately self-hit eligible).
3. Tank Movement: Applies turns, then moves along mid-angle (wall sliding & non-pushing tank collision).
4. Bullet CCD: Analytical wall/boundary bounces (multiple per tick) and relative-velocity CCD (hit takes priority on tie; lowest tank ID wins on equal time).
5. Damage & Termination: Batch damage using tick-start invincibility, HP <= 0 elimination, ends at <= 1 survivor or 7200 ticks.

## 3. Hidden Info & Prohibitions
- Hidden: Other tanks' cooldown/invincibleTime, bullet bounce count/flag, wall preset ID or match seed.
- Forbidden: External libraries, DOM/browser/Node APIs, Math.random(), Date.now(), performance.now() (always use api.random()).
- Timeouts: setup() > 1000ms or update() > 50ms terminates the isolated Worker and leaves the tank idle for remaining ticks.
- Calls to setMove / setBodyTurn / setTurretTurn / shoot inside setup() are no-ops.`;

const COMMON_SPEC_ZH_CN = `## 1. 坐标系・角度系・基本常量
- 空间: 宽 160 × 高 90、以原点为中心的竞技场（x ∈ [-80, 80], y ∈ [-45, 45]）。
- 坐标系: 数学直角坐标系（+x 向右，+y 向上）。
- 角度系: 弧度制（0 为 +x 方向，逆时针为正，归一化到 (-π, π]）。车体角、炮塔角、子弹角、angleTo 均为世界绝对角度。
- 时间: 60 Hz（1 tick = 1/60 秒），单场上限 120 秒（tick 0–7199）。
- 坦克: 半径 2.5（最小中心距 5.0，不可推动），初始 HP 100 / 单发伤害 20 / 受击无敌 0.5 秒（30 tick）。
- 移动速度: 前进最大 20 单位/秒，后退最大 10 单位/秒（无惯性，不可横移）。
- 旋转上限: 车体 π rad/秒（180°/s），炮塔 3π/2 rad/秒（270°/s）。
- 射击与子弹: 冷却时间 1.0 秒（60 tick），弹速 60 单位/秒（1.0/tick），子弹半径 0.5（命中中心距 <= 3.0），生成距离 3.0，寿命 10 秒（600 tick），反弹无减速。
- 自伤规则: 未反弹的己方子弹不会命中自己；经过 1 次及以上墙面反弹的己方子弹也会命中自己。

## 2. 单 tick 5 阶段处理与控制规则
1. AI 输入: 向所有存活机甲传入 tick 起始时的同一状态快照（api.state）并执行 update(api)。
   - setMove / setBodyTurn / setTurretTurn 限幅至 [-1, 1]；未调用时沿用上一 tick 的值（开局为 0）；同 tick 内多次调用以最后一次为准。
   - shoot() 仅在 me.cooldown === 0 时有效（不会跨 tick 缓存预约）。
2. 射击生成: 基于 tick 起始位置与炮塔角向前展开距离 3.0（接触墙面时在交点反射，并立即成为可自伤对象）。
3. 机甲移动: 旋转更新后，沿中间车体角方向移动（贴墙滑动、机甲间互不推动）。
4. 子弹 CCD: 解析计算墙面/边界反弹（单 tick 可多次反弹）与相对速度连续碰撞检测（同时刻优先判定命中；同距离多机甲取 ID 升序首位）。
5. 伤害与结束判定: 依据 tick 起始无敌状态批量扣血，HP <= 0 淘汰，存活 <= 1 机或到达 7200 tick 时结束。

## 3. 非公开信息与禁止事项
- 非公开: 敌机的冷却时间/无敌时间、子弹的反弹次数/标志、墙体预设 ID 与比赛种子。
- 禁止: 外部库、DOM/浏览器/Node API、Math.random()・Date.now()・performance.now()（随机请务必使用 api.random()）。
- 超时限制: setup() > 1000ms 或 update() > 50ms 将强制终止隔离 Worker，剩余 tick 保持无操作。
- 在 setup() 中调用 setMove / setBodyTurn / setTurretTurn / shoot 无效。`;

const COMMON_SPEC_ZH_TW = `## 1. 座標系・角度系・基本常數
- 空間: 寬 160 × 高 90、以原點為中心的競技場（x ∈ [-80, 80], y ∈ [-45, 45]）。
- 座標系: 數學直角座標系（+x 向右，+y 向上）。
- 角度系: 弧度制（0 為 +x 方向，逆時針為正，正規化至 (-π, π]）。車體角、砲塔角、子彈角、angleTo 均為世界絕對角度。
- 時間: 60 Hz（1 tick = 1/60 秒），單場上限 120 秒（tick 0–7199）。
- 戰車: 半徑 2.5（最小中心距 5.0，不可推動），初始 HP 100 / 單發傷害 20 / 受擊無敵 0.5 秒（30 tick）。
- 移動速度: 前進最大 20 單位/秒，後退最大 10 單位/秒（無慣性，不可橫移）。
- 旋轉上限: 車體 π rad/秒（180°/s），砲塔 3π/2 rad/秒（270°/s）。
- 射擊與子彈: 冷卻時間 1.0 秒（60 tick），彈速 60 單位/秒（1.0/tick），子彈半徑 0.5（命中中心距 <= 3.0），產生距離 3.0，壽命 10 秒（600 tick），反彈無減速。
- 自傷規則: 未反彈的己方子彈不會命中自己；經過 1 次以上牆面反彈的己方子彈也會命中自己。

## 2. 單 tick 5 階段處理與控制規則
1. AI 輸入: 向所有存活戰車傳入 tick 起始時的同一狀態快照（api.state）並執行 update(api)。
   - setMove / setBodyTurn / setTurretTurn 限幅至 [-1, 1]；未呼叫時沿用上一 tick 的值（開局為 0）；同 tick 內多次呼叫以最後一次為準。
   - shoot() 僅在 me.cooldown === 0 時有效（不會跨 tick 快取預約）。
2. 射擊產生: 基於 tick 起始位置與砲塔角向前展開距離 3.0（接觸牆面時在交點反射，並立即成為可自傷對象）。
3. 戰車移動: 旋轉更新後，沿中間車體角方向移動（貼牆滑動、戰車間互不推動）。
4. 子彈 CCD: 解析計算牆面/邊界反彈（單 tick 可多次反彈）與相對速度連續碰撞偵測（同時刻優先判定命中；同距離多戰車取 ID 升序首位）。
5. 傷害與結束判定: 依據 tick 起始無敵狀態批次扣血，HP <= 0 淘汰，存活 <= 1 台或到達 7200 tick 時結束。

## 3. 非公開資訊與禁止事項
- 非公開: 敵機的冷卻時間/無敵時間、子彈的反彈次數/旗標、牆體預設 ID 與比賽種子。
- 禁止: 外部函式庫、DOM/瀏覽器/Node API、Math.random()・Date.now()・performance.now()（隨機請務必使用 api.random()）。
- 逾時限制: setup() > 1000ms 或 update() > 50ms 將強制終止隔離 Worker，剩餘 tick 保持無操作。
- 在 setup() 中呼叫 setMove / setBodyTurn / setTurretTurn / shoot 無效。`;

const OUTPUT_FORMAT_JA = `## 5. 出力形式
\`../../tank-api.d.ts\` からの型インポート（\`import type\`）のみを用い、\`AIModuleDefinition\` を満たす単一の TypeScript コードブロックのみを出力してください。GUIのエディタへそのまま貼り付けて即座にコンパイル・対戦実行できます。

\`\`\`ts
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const aiModule: AIModuleDefinition = {
  meta: {
    id: '{AI_ID}',
    name: '{AI_NAME}',
    version: '{AI_VERSION}',
    description: '戦略の簡潔な説明',
  },
  createAI() {
    // 機体ごとの内部状態（クロージャ変数）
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
\`\`\``;

const OUTPUT_FORMAT_EN = `## 5. Output Format
Output a single TypeScript code block implementing \`AIModuleDefinition\` using only \`import type\` from \`../../tank-api.d.ts\`. You can paste it directly into the GUI editor to compile and run.

\`\`\`ts
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const aiModule: AIModuleDefinition = {
  meta: {
    id: '{AI_ID}',
    name: '{AI_NAME}',
    version: '{AI_VERSION}',
    description: 'Brief strategy description',
  },
  createAI() {
    // Per-tank internal state (closure variables)
    return {
      setup(api: TankAPI) {
        // Optional initialization
      },
      update(api: TankAPI) {
        // Per-tick decision and control logic
      },
    };
  },
};
\`\`\``;

const OUTPUT_FORMAT_ZH_CN = `## 5. 输出格式
请仅使用来自 \`../../tank-api.d.ts\` 的 \`import type\`，并输出实现 \`AIModuleDefinition\` 的单个 TypeScript 代码块，以便直接粘贴到 GUI 编辑器中编译对战。

\`\`\`ts
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const aiModule: AIModuleDefinition = {
  meta: {
    id: '{AI_ID}',
    name: '{AI_NAME}',
    version: '{AI_VERSION}',
    description: '策略简述',
  },
  createAI() {
    // 每台坦克的内部状态（闭包变量）
    return {
      setup(api: TankAPI) {
        // 可选初始化逻辑
      },
      update(api: TankAPI) {
        // 每 tick 的决策与控制逻辑
      },
    };
  },
};
\`\`\``;

const OUTPUT_FORMAT_ZH_TW = `## 5. 輸出格式
請僅使用來自 \`../../tank-api.d.ts\` 的 \`import type\`，並輸出實作 \`AIModuleDefinition\` 的單一 TypeScript 程式碼區塊，以便直接貼入 GUI 編輯器編譯對戰。

\`\`\`ts
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const aiModule: AIModuleDefinition = {
  meta: {
    id: '{AI_ID}',
    name: '{AI_NAME}',
    version: '{AI_VERSION}',
    description: '策略簡述',
  },
  createAI() {
    // 每台戰車的內部狀態（閉包變數）
    return {
      setup(api: TankAPI) {
        // 可選初始化邏輯
      },
      update(api: TankAPI) {
        // 每 tick 的決策與控制邏輯
      },
    };
  },
};
\`\`\``;

const PROMPTS_JA: readonly BuiltinPromptDef[] = [
  {
    id: 'standard-benchmark',
    title: '標準・統一条件ベンチマーク用（全LLM共通）',
    targetLlm: '全LLM共通（GPT / Claude / Gemini 等）',
    category: 'ベンチマーク',
    description: '異なるLLMモデルに完全に同一の条件でタンクAIを書かせ、実力を比較するための標準テンプレート。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `あなたは「AI TANK CONTEST（v1）」の自律型タンクAI開発者です。
以下の公式仕様と型定義に基づき、勝率を最大化する独創的で強力なAIを TypeScript で実装してください。

${COMMON_SPEC_JA}

## 追加指示・要望
{EXTRA_NOTES}

${API_REF_JA}

${OUTPUT_FORMAT_JA}`,
  },
  {
    id: 'aggressive-ricochet',
    title: '攻撃・偏差射撃＆壁反射（バンクショット）特化',
    targetLlm: '推論特化 / コーディングモデル向け',
    category: '攻撃戦術',
    description: '敵速度の推定による偏差射撃と、壁遮蔽時の1回反射バンクショットを重視させるプロンプト。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `あなたは「AI TANK CONTEST（v1）」における高精度スナイパーAIの設計者です。
以下の重点戦術を取り入れた攻撃特化型のAIを TypeScript で実装してください。

### 重点戦術要件
1. **移動予測と偏差射撃**: 前tickの敵座標から速度ベクトルを推定し、着弾までの時間 \`distance / 60\` を考慮したリード角へ砲塔を先行照準する。
2. **壁反射（バンクショット）**: 直接射線が壁で遮られている場合、\`api.math.raycastWalls()\` を用いて1回反射で敵に届く軌道を探索し、自傷しないことを確認した上で射撃する。
3. **壁接触時の自傷防止**: 自機が壁に密着している場合は壁方向へ撃たないよう安全判定を入れる。
4. **追加要望**: {EXTRA_NOTES}

${COMMON_SPEC_JA}

${API_REF_JA}

${OUTPUT_FORMAT_JA}`,
  },
  {
    id: 'evasive-control',
    title: '回避・弾幕予測＆距離管理特化',
    targetLlm: '全LLM共通',
    category: '生存・回避',
    description: '飛来弾の軌道を解析して回避し、有利な間合いを保ちながら戦う生存重視AI用プロンプト。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `あなたは「AI TANK CONTEST（v1）」における回避・距離管理マスターAIの設計者です。
被弾を最小限に抑えつつ確実にダメージを蓄積するAIを TypeScript で実装してください。

### 重点戦術要件
1. **飛来弾の脅威判定と回避**: \`api.state.bullets\` の位置・角度・速度（60単位/秒）から数tick〜1秒以内の最接近距離を計算し、危険弾に対して進行方向と垂直かつ壁から離れる方向へ即座に回避する（後退の方が早い場合は \`setMove(-1)\` を活用）。
2. **間合い管理と壁回避**: \`api.math.raycastWalls()\` で周囲の壁との距離を測り、コーナーに追い詰められないよう中距離を保って周回移動する。
3. **車体と砲塔の独立制御**: 車体は回避・位置取りに専念させつつ、砲塔は常に敵の移動先を狙い続ける。
4. **追加要望**: {EXTRA_NOTES}

${COMMON_SPEC_JA}

${API_REF_JA}

${OUTPUT_FORMAT_JA}`,
  },
  {
    id: 'multi-ffa',
    title: '多機戦（3〜4機乱戦）特化',
    targetLlm: '全LLM共通',
    category: '多機戦',
    description: '3〜4機の個人戦（漁夫の利・集中砲火回避・残りHP監視）に最適化したプロンプト。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `あなたは「AI TANK CONTEST（v1）」の多機戦（3〜4機個人戦）チャンピオンAIの設計者です。
1対1ではなく3〜4機が同時に戦う乱戦環境で生き残り、最終的に1位を取るAIを TypeScript で実装してください。

### 重点戦術要件
1. **ターゲット優先度**: 生存敵機の中から「距離・HPの少なさ・射線の通りやすさ」を総合評価して最も撃破しやすい標的（弱った敵へのトドメ）を選ぶ。
2. **挟み撃ち回避**: 複数敵機の重心から距離を取り、盤面の外周寄りや遮蔽物の陰を利用して1対多の集中砲火を避ける。
3. **時間切れ判定の意識**: 7200tick到達時は残りHPが多いほど上位になるため、終盤はHP優位なら無理な接近戦を避ける。
4. **追加要望**: {EXTRA_NOTES}

${COMMON_SPEC_JA}

${API_REF_JA}

${OUTPUT_FORMAT_JA}`,
  },
  {
    id: 'refine-existing',
    title: '既存AIコード改良・バージョンアップ用',
    targetLlm: '全LLM共通',
    category: 'コード改善',
    description: '現在のAIコード（{CURRENT_CODE}）と改善メモ（{EXTRA_NOTES}）を渡して次世代版を書かせるプロンプト。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `あなたは「AI TANK CONTEST（v1）」のAIチューニング専門エンジニアです。
以下の既存AIコードを分析し、弱点を克服した改良版（ID: \`{AI_ID}\`, 名前: \`{AI_NAME}\`, バージョン: \`{AI_VERSION}\`）を TypeScript で実装してください。

### 現在のAIコード
\`\`\`ts
{CURRENT_CODE}
\`\`\`

### 今回の改善課題・変更方針
{EXTRA_NOTES}

${COMMON_SPEC_JA}

${API_REF_JA}

${OUTPUT_FORMAT_JA}`,
  },
];

const PROMPTS_EN: readonly BuiltinPromptDef[] = [
  {
    id: 'standard-benchmark',
    title: 'Standard Unified Benchmark (All LLMs)',
    targetLlm: 'All LLMs (GPT / Claude / Gemini, etc.)',
    category: 'Benchmark',
    description: 'Standard template for evaluating different LLMs under identical rules and API conditions.',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `You are an autonomous tank AI developer for "AI TANK CONTEST (v1)".
Implement an original, high-win-rate AI in TypeScript based on the official specifications and type definitions below.

${COMMON_SPEC_EN}

## Extra Instructions / Requirements
{EXTRA_NOTES}

${API_REF_EN}

${OUTPUT_FORMAT_EN}`,
  },
  {
    id: 'aggressive-ricochet',
    title: 'Lead Aim & Wall Bounce (Bank Shot)',
    targetLlm: 'Reasoning / Coding Models',
    category: 'Offense',
    description: 'Focuses on velocity estimation lead shots and 1-bounce bank shots using raycastWalls.',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `You are designing a precision sniper AI for "AI TANK CONTEST (v1)".
Implement an offense-focused AI in TypeScript incorporating the tactical requirements below.

### Key Tactical Requirements
1. **Velocity Prediction & Lead Aim**: Estimate target velocity from previous ticks and lead the turret using flight time \`distance / 60\`.
2. **Bank Shots**: When direct line-of-sight is blocked, use \`api.math.raycastWalls()\` to find a 1-bounce trajectory to the enemy without hitting yourself.
3. **Self-Hit Prevention**: Avoid shooting directly into an adjacent wall.
4. **Extra Notes**: {EXTRA_NOTES}

${COMMON_SPEC_EN}

${API_REF_EN}

${OUTPUT_FORMAT_EN}`,
  },
  {
    id: 'evasive-control',
    title: 'Bullet Evasion & Range Control',
    targetLlm: 'All LLMs',
    category: 'Survival',
    description: 'Focuses on predicting incoming bullet paths, dodging perpendicular to threats, and spacing.',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `You are designing a survival and evasion specialist AI for "AI TANK CONTEST (v1)".
Minimize damage taken while steadily landing shots in TypeScript.

### Key Tactical Requirements
1. **Incoming Threat Evasion**: Analyze \`api.state.bullets\` (speed 60 units/s) to compute closest approach and dodge perpendicular to threats away from walls (use \`setMove(-1)\` when reversing is faster).
2. **Spacing & Wall Avoidance**: Use \`api.math.raycastWalls()\` to avoid corners and maintain optimal mid-range orbit.
3. **Independent Hull & Turret**: Dedicate hull movement to dodging/positioning while keeping the turret locked on the target.
4. **Extra Notes**: {EXTRA_NOTES}

${COMMON_SPEC_EN}

${API_REF_EN}

${OUTPUT_FORMAT_EN}`,
  },
  {
    id: 'multi-ffa',
    title: 'Multi-Tank Free-for-All (3–4 Tanks)',
    targetLlm: 'All LLMs',
    category: 'FFA',
    description: 'Optimized for 3–4 tank free-for-all battles (target prioritization, avoiding crossfire, HP tiebreaks).',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `You are designing a Free-for-All (3–4 tanks) champion AI for "AI TANK CONTEST (v1)".
Survive chaotic multi-tank battles and finish 1st in TypeScript.

### Key Tactical Requirements
1. **Target Prioritization**: Score alive enemies by distance, low HP, and clear line of sight to finish off weakened opponents.
2. **Crossfire Avoidance**: Stay away from the centroid of multiple enemies and use perimeter/wall cover to avoid getting focused.
3. **Time-Limit Tiebreak Awareness**: At 7200 ticks, higher HP wins; play conservatively when ahead on HP late in the match.
4. **Extra Notes**: {EXTRA_NOTES}

${COMMON_SPEC_EN}

${API_REF_EN}

${OUTPUT_FORMAT_EN}`,
  },
  {
    id: 'refine-existing',
    title: 'Refine & Upgrade Existing AI Code',
    targetLlm: 'All LLMs',
    category: 'Refinement',
    description: 'Pass current AI code ({CURRENT_CODE}) and improvement notes ({EXTRA_NOTES}) to generate an upgraded version.',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `You are an AI tuning engineer for "AI TANK CONTEST (v1)".
Analyze the existing AI code below and implement an improved version (ID: \`{AI_ID}\`, Name: \`{AI_NAME}\`, Version: \`{AI_VERSION}\`) in TypeScript.

### Current AI Code
\`\`\`ts
{CURRENT_CODE}
\`\`\`

### Improvement Goals / Notes
{EXTRA_NOTES}

${COMMON_SPEC_EN}

${API_REF_EN}

${OUTPUT_FORMAT_EN}`,
  },
];

const PROMPTS_ZH_CN: readonly BuiltinPromptDef[] = [
  {
    id: 'standard-benchmark',
    title: '标准统一条件基准测试（全LLM通用）',
    targetLlm: '全LLM通用（GPT / Claude / Gemini 等）',
    category: '基准测试',
    description: '在完全相同的规则与 API 条件下评估并对比不同大模型所编写的坦克 AI 实力。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是“AI TANK CONTEST（v1）”的自主坦克 AI 开发者。
请严格依据以下官方规范与类型定义，使用 TypeScript 实现胜率最大化的强力 AI。

${COMMON_SPEC_ZH_CN}

## 补充指示与需求
{EXTRA_NOTES}

${API_REF_ZH_CN}

${OUTPUT_FORMAT_ZH_CN}`,
  },
  {
    id: 'aggressive-ricochet',
    title: '进攻・预判提前量与墙面反弹特化',
    targetLlm: '推理 / 代码特化模型',
    category: '进攻战术',
    description: '侧重敌机速度推算的提前量射击，以及被墙体遮挡时利用 raycastWalls 的一次反弹射击。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是“AI TANK CONTEST（v1）”高精度狙击 AI 设计师。
请使用 TypeScript 实现融合以下核心进攻战术的 AI。

### 重点战术要求
1. **移动预测与提前量射击**: 根据前几 tick 的敌机坐标估算速度矢量，结合飞行时间 \`distance / 60\` 将炮塔预先瞄准拦截点。
2. **墙面反弹（Bank Shot）**: 当直线射界被墙体遮挡时，利用 \`api.math.raycastWalls()\` 搜索经过 1 次反弹即可命中敌机且不误伤自身的弹道后开火。
3. **贴墙防自伤**: 若自身紧贴墙面，须判定安全后才射击，防止零距离反射误伤。
4. **补充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_CN}

${API_REF_ZH_CN}

${OUTPUT_FORMAT_ZH_CN}`,
  },
  {
    id: 'evasive-control',
    title: '规避・弹幕预测与距离控制特化',
    targetLlm: '全LLM通用',
    category: '生存规避',
    description: '预测来袭子弹轨迹进行垂直机动躲避，并保持有利中远距离交战。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是“AI TANK CONTEST（v1）”规避与控距大师级 AI 的设计师。
请使用 TypeScript 实现尽量减少受弹并稳定累积伤害的生存向 AI。

### 重点战术要求
1. **来袭威胁判定与躲避**: 分析 \`api.state.bullets\`（弹速 60 单位/秒）未来数 tick 至 1 秒内的最近距离，向垂直于威胁方向且远离墙体的安全侧机动（必要时善用 \`setMove(-1)\` 倒车）。
2. **距离控制与防卡死**: 使用 \`api.math.raycastWalls()\` 探测四周墙体，避免被逼入角落并保持中远距离环绕。
3. **车体与炮塔独立控制**: 车体专注走位躲避，炮塔持续锁定敌方预判位置。
4. **补充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_CN}

${API_REF_ZH_CN}

${OUTPUT_FORMAT_ZH_CN}`,
  },
  {
    id: 'multi-ffa',
    title: '多机混战（3–4机个人战）特化',
    targetLlm: '全LLM通用',
    category: '混战模式',
    description: '针对 3–4 机混战优化目标优先级选择、避免腹背受敌及残局血量优胜策略。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是“AI TANK CONTEST（v1）”多机混战（3–4 机）冠军 AI 的设计师。
请在多机同场混战环境中存活并最终夺得第 1 名，使用 TypeScript 实现该 AI。

### 重点战术要求
1. **目标优先级**: 综合评估存活敌机的距离、低 HP 与射界通畅度，优先收割残血目标。
2. **避免夹击**: 远离多名敌机的几何中心，借助场地边缘或掩体避免陷入 1 对多集火。
3. **超时血量判定意识**: 到达 7200 tick 时剩余 HP 越高排名越靠前，末期血量领先时应稳健拉扯避免无谓换血。
4. **补充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_CN}

${API_REF_ZH_CN}

${OUTPUT_FORMAT_ZH_CN}`,
  },
  {
    id: 'refine-existing',
    title: '现有AI代码改进与迭代升级',
    targetLlm: '全LLM通用',
    category: '代码优化',
    description: '传入当前 AI 代码（{CURRENT_CODE}）与改进方向（{EXTRA_NOTES}），生成升级版。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是“AI TANK CONTEST（v1）”的 AI 调优资深工程师。
请分析以下现有 AI 代码的短板，并用 TypeScript 实现克服弱点的改进版本（ID: \`{AI_ID}\`, 名称: \`{AI_NAME}\`, 版本: \`{AI_VERSION}\`）。

### 当前 AI 代码
\`\`\`ts
{CURRENT_CODE}
\`\`\`

### 本次改进课题与优化方向
{EXTRA_NOTES}

${COMMON_SPEC_ZH_CN}

${API_REF_ZH_CN}

${OUTPUT_FORMAT_ZH_CN}`,
  },
];

const PROMPTS_ZH_TW: readonly BuiltinPromptDef[] = [
  {
    id: 'standard-benchmark',
    title: '標準統一條件基準測試（全LLM通用）',
    targetLlm: '全LLM通用（GPT / Claude / Gemini 等）',
    category: '基準測試',
    description: '在完全相同的規則與 API 條件下評估並比較不同大型語言模型所撰寫的戰車 AI 實力。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是「AI TANK CONTEST（v1）」的自主戰車 AI 開發者。
請嚴格依據以下官方規範與型別定義，使用 TypeScript 實作勝率最大化的強力 AI。

${COMMON_SPEC_ZH_TW}

## 補充指示與需求
{EXTRA_NOTES}

${API_REF_ZH_TW}

${OUTPUT_FORMAT_ZH_TW}`,
  },
  {
    id: 'aggressive-ricochet',
    title: '進攻・預判前置量與牆面反彈特化',
    targetLlm: '推理 / 程式特化模型',
    category: '進攻戰術',
    description: '著重敵機速度推算的前置量射擊，以及被牆體遮擋時利用 raycastWalls 的一次反彈射擊。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是「AI TANK CONTEST（v1）」高精度狙擊 AI 設計師。
請使用 TypeScript 實作融合以下核心進攻戰術的 AI。

### 重點戰術要求
1. **移動預測與前置量射擊**: 根據前幾 tick 的敵機座標估算速度向量，結合飛行時間 \`distance / 60\` 將砲塔預先瞄準攔截點。
2. **牆面反彈（Bank Shot）**: 當直線射界被牆體遮擋時，利用 \`api.math.raycastWalls()\` 搜尋經過 1 次反彈即可命中敵機且不誤傷自身的彈道後開火。
3. **貼牆防自傷**: 若自身緊貼牆面，須判定安全後才射擊，防止零距離反射誤傷。
4. **補充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_TW}

${API_REF_ZH_TW}

${OUTPUT_FORMAT_ZH_TW}`,
  },
  {
    id: 'evasive-control',
    title: '閃避・彈幕預測與距離控制特化',
    targetLlm: '全LLM通用',
    category: '生存閃避',
    description: '預測來襲子彈軌跡進行垂直機動閃避，並維持有利中遠距離交戰。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是「AI TANK CONTEST（v1）」閃避與控距大師級 AI 的設計師。
請使用 TypeScript 實作盡量減少受彈並穩定累積傷害的生存向 AI。

### 重點戰術要求
1. **來襲威脅判定與閃避**: 分析 \`api.state.bullets\`（彈速 60 單位/秒）未來數 tick 至 1 秒內的最近距離，向垂直於威脅方向且遠離牆體的安全側機動（必要時善用 \`setMove(-1)\` 倒車）。
2. **距離控制與防卡死**: 使用 \`api.math.raycastWalls()\` 探測四周牆體，避免被逼入角落並維持中遠距離環繞。
3. **車體與砲塔獨立控制**: 車體專注走位閃避，砲塔持續鎖定敵方預判位置。
4. **補充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_TW}

${API_REF_ZH_TW}

${OUTPUT_FORMAT_ZH_TW}`,
  },
  {
    id: 'multi-ffa',
    title: '多機混戰（3–4機個人戰）特化',
    targetLlm: '全LLM通用',
    category: '混戰模式',
    description: '針對 3–4 機混戰最佳化目標優先順序、避免腹背受敵及殘局血量優勝策略。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是「AI TANK CONTEST（v1）」多機混戰（3–4 機）冠軍 AI 的設計師。
請在多機同場混戰環境中存活並最終奪得第 1 名，使用 TypeScript 實作該 AI。

### 重點戰術要求
1. **目標優先順序**: 綜合評估存活敵機的距離、低 HP 與射界通暢度，優先收割殘血目標。
2. **避免夾擊**: 遠離多名敵機的幾何中心，借助場地邊緣或掩體避免陷入 1 對多集火。
3. **逾時血量判定意識**: 到達 7200 tick 時剩餘 HP 越高排名越靠前，末期血量領先時應穩健拉扯避免無謂換血。
4. **補充需求**: {EXTRA_NOTES}

${COMMON_SPEC_ZH_TW}

${API_REF_ZH_TW}

${OUTPUT_FORMAT_ZH_TW}`,
  },
  {
    id: 'refine-existing',
    title: '現有AI程式碼改進與迭代升級',
    targetLlm: '全LLM通用',
    category: '程式碼優化',
    description: '傳入目前 AI 程式碼（{CURRENT_CODE}）與改進方向（{EXTRA_NOTES}），產生升級版。',
    updatedAt: '2026-12-15T00:00:00.000Z',
    body: `你是「AI TANK CONTEST（v1）」的 AI 調校資深工程師。
請分析以下現有 AI 程式碼的短板，並用 TypeScript 實作克服弱點的改進版本（ID: \`{AI_ID}\`, 名稱: \`{AI_NAME}\`, 版本: \`{AI_VERSION}\`）。

### 目前 AI 程式碼
\`\`\`ts
{CURRENT_CODE}
\`\`\`

### 本次改進課題與優化方向
{EXTRA_NOTES}

${COMMON_SPEC_ZH_TW}

${API_REF_ZH_TW}

${OUTPUT_FORMAT_ZH_TW}`,
  },
];

export function getBuiltinPrompts(locale: Locale): readonly BuiltinPromptDef[] {
  switch (locale) {
    case 'en':
      return PROMPTS_EN;
    case 'zh-CN':
      return PROMPTS_ZH_CN;
    case 'zh-TW':
      return PROMPTS_ZH_TW;
    default:
      return PROMPTS_JA;
  }
}
