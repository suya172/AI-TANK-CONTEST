import type { AIModuleDefinition, GameState, TankAI, TankAPI } from '../../tank-api.d.ts';
import { clamp, createMathHelpers } from './math.ts';
import { deriveSlotSeed, SeededPRNG } from './prng.ts';
import type {
  AIExecutionOutcome,
  AIRunner,
  AIRunnerSetupContext,
  TickControls,
} from './types.ts';

/**
 * AI操作値（move / bodyTurn / turretTurn）の検証とクランプを行う。
 * NaN, ±Infinity, 非数値の場合は RangeError を送出する（通常例外扱い）。
 */
export function validateAndClampControl(value: unknown, methodName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${methodName} に不正な数値が渡されました: ${String(value)}`);
  }
  return clamp(value, -1, 1);
}

/**
 * 同一プロセス内で TankAI を実行するランナー（単体テスト・ヘッドレス・高速実行用）。
 */
export class InProcessAIRunner implements AIRunner {
  private readonly moduleDef: AIModuleDefinition;
  private aiInstance: TankAI | null = null;
  private prng: SeededPRNG = new SeededPRNG(1);
  private mathHelpers = createMathHelpers([]);
  private terminated = false;

  constructor(moduleDef: AIModuleDefinition) {
    this.moduleDef = moduleDef;
  }

  async setup(
    context: AIRunnerSetupContext,
    initialState: GameState,
  ): Promise<{ error?: { type: 'setup_error' | 'timeout'; message: string }; terminated: boolean }> {
    if (this.terminated) {
      return { terminated: true };
    }

    // 試合間状態保持が OFF または未生成の場合のみ新規生成（ON の場合は既存インスタンスを維持）
    if (!context.persistStateAcrossMatches || this.aiInstance === null) {
      try {
        this.aiInstance = this.moduleDef.createAI();
      } catch (err) {
        this.terminated = true;
        const message = err instanceof Error ? err.message : String(err);
        return {
          error: { type: 'setup_error', message },
          terminated: true,
        };
      }
    }

    // 状態保持設定にかかわらず、各試合開始時にPRNGを当該試合の (matchSeed, slotIndex) で初期化
    this.prng = new SeededPRNG(deriveSlotSeed(context.matchSeed, context.slotIndex));
    this.mathHelpers = createMathHelpers(context.walls);

    if (typeof this.aiInstance.setup !== 'function') {
      return { terminated: false };
    }

    // setup() 内の操作メソッドは完全 no-op（無効）
    const setupApi: TankAPI = {
      state: initialState,
      math: this.mathHelpers,
      random: () => this.prng.next(),
      setMove: () => {},
      setBodyTurn: () => {},
      setTurretTurn: () => {},
      shoot: () => {},
    };

    try {
      this.aiInstance.setup(setupApi);
      return { terminated: false };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        error: { type: 'setup_error', message },
        terminated: false,
      };
    }
  }

  async update(state: GameState): Promise<AIExecutionOutcome> {
    if (this.terminated || !this.aiInstance) {
      return {
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        terminated: this.terminated,
      };
    }

    const controls: TickControls = { shoot: false };
    const api: TankAPI = {
      state,
      math: this.mathHelpers,
      random: () => this.prng.next(),
      setMove: (value: number) => {
        controls.move = validateAndClampControl(value, 'setMove');
      },
      setBodyTurn: (value: number) => {
        controls.bodyTurn = validateAndClampControl(value, 'setBodyTurn');
      },
      setTurretTurn: (value: number) => {
        controls.turretTurn = validateAndClampControl(value, 'setTurretTurn');
      },
      shoot: () => {
        controls.shoot = true;
      },
    };

    try {
      this.aiInstance.update(api);
      return {
        controls,
        resetHeldControls: false,
        terminated: false,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        error: { type: 'runtime_error', message },
        resetHeldControls: true,
        terminated: false,
      };
    }
  }

  terminate(): void {
    this.terminated = true;
    this.aiInstance = null;
  }

  isTerminated(): boolean {
    return this.terminated;
  }
}

/** 人間入力プロバイダ型 */
export type HumanControlProvider = () => TickControls;

/**
 * 人間テストプレイ用の操作ランナー。
 */
export class HumanInputRunner implements AIRunner {
  private readonly provider: HumanControlProvider;

  constructor(provider: HumanControlProvider) {
    this.provider = provider;
  }

  async setup(): Promise<{ terminated: boolean }> {
    return { terminated: false };
  }

  async update(): Promise<AIExecutionOutcome> {
    const c = this.provider();
    return {
      controls: {
        move: c.move ?? 0,
        bodyTurn: c.bodyTurn ?? 0,
        turretTurn: c.turretTurn ?? 0,
        shoot: Boolean(c.shoot),
      },
      resetHeldControls: false,
      terminated: false,
    };
  }

  terminate(): void {}

  isTerminated(): boolean {
    return false;
  }
}
