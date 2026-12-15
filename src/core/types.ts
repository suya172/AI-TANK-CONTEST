import type { GameState, TankAPI, WallSegment } from '../../tank-api.d.ts';
import type { WallPresetId } from './presets.ts';

/** 対戦モード */
export type MatchMode = '1v1' | '3ffa' | '4ffa' | 'human_vs_ai';

/** エラー種別 */
export type AIErrorType = 'setup_error' | 'runtime_error' | 'timeout';

/** 試合中に発生したAIエラー記録 */
export interface ErrorLogEntry {
  readonly tankId: number;
  readonly tankName: string;
  readonly tick: number;
  readonly type: AIErrorType;
  readonly message: string;
}

/** 内部機体状態 */
export interface InternalTankState {
  id: number;
  slotIndex: number;
  aiId: string;
  aiVersion: string;
  name: string;
  isHuman: boolean;
  x: number;
  y: number;
  hp: number;
  bodyAngle: number;
  turretAngle: number;
  alive: boolean;
  eliminatedTick: number | null;
  cooldownTicks: number;
  invincibleTicks: number;
  /** 保持操作量（移動・車体旋回・砲塔旋回） */
  heldMove: number;
  heldBodyTurn: number;
  heldTurretTurn: number;
}

/** 内部弾状態 */
export interface InternalBulletState {
  id: number;
  ownerId: number;
  x: number;
  y: number;
  angle: number;
  remainingLifeTicks: number;
  bounceCount: number;
}

/** AIから返却された当該tick操作指定 */
export interface TickControls {
  move?: number;
  bodyTurn?: number;
  turretTurn?: number;
  shoot: boolean;
}

/** フェーズ1確定後の機体操作（入力ログ保存用） */
export interface ResolvedTankAction {
  readonly tankId: number;
  readonly move: number;
  readonly bodyTurn: number;
  readonly turretTurn: number;
  readonly shoot: boolean;
}

/** 1tick分の全機体確定操作 */
export interface TickInputEntry {
  readonly tick: number;
  readonly actions: readonly ResolvedTankAction[];
}

/** AI実行結果 */
export interface AIExecutionOutcome {
  readonly controls: TickControls;
  readonly error?: {
    readonly type: AIErrorType;
    readonly message: string;
  };
  readonly resetHeldControls: boolean;
  readonly terminated: boolean;
}

/** 参加者スロット設定 */
export interface ParticipantConfig {
  readonly slotIndex: number;
  readonly aiId: string;
  readonly aiVersion: string;
  readonly name: string;
  readonly isHuman: boolean;
}

/** 試合条件設定 */
export interface MatchConfig {
  readonly mode: MatchMode;
  readonly wallPresetId: WallPresetId;
  readonly seed: number;
  readonly persistStateAcrossMatches: boolean;
  readonly participants: readonly ParticipantConfig[];
  readonly setupTimeoutMs?: number;
  readonly updateTimeoutMs?: number;
}

/** 試合終了後の順位情報 */
export interface TankStanding {
  readonly rank: number;
  readonly tankId: number;
  readonly slotIndex: number;
  readonly aiId: string;
  readonly aiVersion: string;
  readonly name: string;
  readonly alive: boolean;
  readonly finalHp: number;
  readonly eliminatedTick: number | null;
}

/** 入力ログ（リプレイ再構築用） */
export interface InputLog {
  readonly config: MatchConfig;
  readonly ticks: readonly TickInputEntry[];
}

/** 試合記録（GAME_SPEC 7.3 準拠） */
export interface MatchRecord {
  readonly matchId: string;
  readonly config: MatchConfig;
  readonly winnerTankId: number | null;
  readonly isDraw: boolean;
  readonly aborted: boolean;
  readonly ticksElapsed: number;
  readonly durationSeconds: number;
  readonly standings: readonly TankStanding[];
  readonly errors: readonly ErrorLogEntry[];
  readonly inputLog: InputLog;
}

/** リプレイ描画用機体フレーム */
export interface ReplayTankFrame {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly bodyAngle: number;
  readonly turretAngle: number;
  readonly alive: boolean;
  readonly cooldown: number;
  readonly invincibleTime: number;
}

/** リプレイ描画用弾フレーム */
export interface ReplayBulletFrame {
  readonly id: number;
  readonly ownerId: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly remainingLife: number;
}

/** リプレイ描画用1フレームスナップショット */
export interface ReplayFrame {
  readonly tick: number;
  readonly elapsedTime: number;
  readonly remainingTime: number;
  readonly tanks: readonly ReplayTankFrame[];
  readonly bullets: readonly ReplayBulletFrame[];
}

/** AIRunner の試合初期化コンテキスト */
export interface AIRunnerSetupContext {
  readonly tankId: number;
  readonly slotIndex: number;
  readonly matchSeed: number;
  readonly persistStateAcrossMatches: boolean;
  readonly walls: readonly WallSegment[];
  readonly setupTimeoutMs: number;
  readonly updateTimeoutMs: number;
}

/** AI実行ランナー抽象インターフェース */
export interface AIRunner {
  setup(
    context: AIRunnerSetupContext,
    initialState: GameState,
  ): Promise<{ error?: { type: AIErrorType; message: string }; terminated: boolean }>;
  update(state: GameState): Promise<AIExecutionOutcome>;
  terminate(): Promise<void> | void;
  isTerminated(): boolean;
}

/** ランナー生成ファクトリ */
export type AIRunnerFactory = (participant: ParticipantConfig) => AIRunner;

/** ブラウザ/Node非依存の中断シグナル構造型 */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

/** setup/update 共通の内部API型エイリアス */
export type InternalTankAPI = TankAPI;
