import type {
  GameConstants,
  GameState,
  SelfTankInfo,
  TankAI,
  TankAPI,
  TankInfo,
  TankMathHelpers,
  WallSegment,
} from '../../tank-api.d.ts';
import { getAIModule } from '../ais/registry.ts';
import { createMathHelpers } from '../core/math.ts';
import { deriveSlotSeed, SeededPRNG } from '../core/prng.ts';
import { validateAndClampControl } from '../core/runner.ts';
import { deepFreeze } from '../core/snapshot.ts';
import type { TickControls } from '../core/types.ts';
import type {
  WorkerRequest,
  WorkerResponse,
  WorkerTankMeta,
  WorkerTickPayload,
} from './protocol.ts';

/**
 * Worker内で動作するAIセッション管理クラス。
 * 不変データを初回setupでキャッシュし、毎tickの転送量を最小化する。
 */
export class WorkerAISession {
  private aiInstance: TankAI | null = null;
  private currentAiId: string | null = null;
  private tankId = 1;
  private walls: readonly WallSegment[] = [];
  private constants!: GameConstants;
  private tankNameMap = new Map<number, string>();
  private mathHelpers: TankMathHelpers = createMathHelpers([]);
  private prng: SeededPRNG = new SeededPRNG(1);

  handleMessage(req: WorkerRequest): WorkerResponse {
    if (req.type === 'probe') {
      return this.handleProbe(req);
    }
    if (req.type === 'setup') {
      return this.handleSetup(req);
    }
    return this.handleUpdate(req);
  }

  private handleProbe(req: Extract<WorkerRequest, { type: 'probe' }>): WorkerResponse {
    try {
      const probe = new Function(`return (${req.probeSource});`)() as () => {
        meta: Record<string, unknown> | null;
        instance: TankAI;
      };
      const { meta, instance } = probe();
      const hasUpdate = Boolean(instance && typeof instance.update === 'function');
      const safeMeta = meta
        ? {
            id: typeof meta.id === 'string' ? meta.id : undefined,
            name: typeof meta.name === 'string' ? meta.name : undefined,
            version: typeof meta.version === 'string' ? meta.version : undefined,
            description: typeof meta.description === 'string' ? meta.description : undefined,
          }
        : undefined;
      return {
        reqId: req.reqId,
        type: 'probe_result',
        ok: true,
        hasUpdate,
        meta: safeMeta,
      };
    } catch (err) {
      return {
        reqId: req.reqId,
        type: 'probe_result',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private handleSetup(req: Extract<WorkerRequest, { type: 'setup' }>): WorkerResponse {
    try {
      this.tankId = req.tankId;
      this.walls = deepFreeze(req.walls.map((w) => ({ ...w })));
      this.constants = deepFreeze({ ...req.constants });
      this.tankNameMap = new Map<number, string>();
      for (const m of req.tankMetas as readonly WorkerTankMeta[]) {
        this.tankNameMap.set(m.id, m.name);
      }
      this.mathHelpers = createMathHelpers(this.walls);

      // 毎試合開始時にシード付きPRNGを (matchSeed, slotIndex) で初期化し、Math.random も決定論化
      this.prng = new SeededPRNG(deriveSlotSeed(req.matchSeed, req.slotIndex));
      Math.random = () => this.prng.next();

      if (
        !req.persistStateAcrossMatches ||
        this.aiInstance === null ||
        this.currentAiId !== req.aiId
      ) {
        if (req.aiFactorySource) {
          const factory = new Function(`return (${req.aiFactorySource});`)() as () => TankAI;
          this.aiInstance = factory();
        } else {
          const mod = getAIModule(req.aiId);
          if (!mod) {
            this.aiInstance = null;
            this.currentAiId = null;
            return {
              reqId: req.reqId,
              type: 'setup_result',
              fatal: true,
              error: {
                type: 'setup_error',
                message: `AIモジュールが見つかりません: ${req.aiId}`,
              },
            };
          }
          this.aiInstance = mod.createAI();
        }
        this.currentAiId = req.aiId;
      }

      if (typeof this.aiInstance.setup !== 'function') {
        return { reqId: req.reqId, type: 'setup_result' };
      }

      const state = this.reconstructState(req.initialTick);
      const setupApi: TankAPI = {
        state,
        math: this.mathHelpers,
        random: () => this.prng.next(),
        setMove: () => {},
        setBodyTurn: () => {},
        setTurretTurn: () => {},
        shoot: () => {},
      };

      this.aiInstance.setup(setupApi);
      return { reqId: req.reqId, type: 'setup_result' };
    } catch (err) {
      const fatal = this.aiInstance === null;
      return {
        reqId: req.reqId,
        type: 'setup_result',
        fatal,
        error: {
          type: 'setup_error',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  private handleUpdate(req: Extract<WorkerRequest, { type: 'update' }>): WorkerResponse {
    if (!this.aiInstance) {
      return {
        reqId: req.reqId,
        type: 'update_result',
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        error: { type: 'runtime_error', message: 'AIインスタンスが初期化されていません' },
      };
    }

    const state = this.reconstructState(req.tickData);
    const controls: TickControls = { shoot: false };
    const api: TankAPI = {
      state,
      math: this.mathHelpers,
      random: () => this.prng.next(),
      setMove: (v: number) => {
        controls.move = validateAndClampControl(v, 'setMove');
      },
      setBodyTurn: (v: number) => {
        controls.bodyTurn = validateAndClampControl(v, 'setBodyTurn');
      },
      setTurretTurn: (v: number) => {
        controls.turretTurn = validateAndClampControl(v, 'setTurretTurn');
      },
      shoot: () => {
        controls.shoot = true;
      },
    };

    try {
      this.aiInstance.update(api);
      return {
        reqId: req.reqId,
        type: 'update_result',
        controls,
        resetHeldControls: false,
      };
    } catch (err) {
      return {
        reqId: req.reqId,
        type: 'update_result',
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        error: {
          type: 'runtime_error',
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  private reconstructState(payload: WorkerTickPayload): GameState {
    const tanks: TankInfo[] = [];
    let me: SelfTankInfo | undefined;

    for (const t of payload.tanks) {
      const info: TankInfo = {
        id: t.id,
        name: this.tankNameMap.get(t.id) ?? `Tank-${t.id}`,
        x: t.x,
        y: t.y,
        hp: t.hp,
        bodyAngle: t.bodyAngle,
        turretAngle: t.turretAngle,
        alive: t.alive,
      };
      tanks.push(info);
      if (t.id === this.tankId) {
        me = {
          ...info,
          cooldown: payload.selfCooldown,
          invincibleTime: payload.selfInvincibleTime,
          radius: this.constants.tankRadius,
        };
      }
    }

    if (!me) {
      throw new Error(`自機ID ${this.tankId} の再構築に失敗しました`);
    }

    return deepFreeze({
      tick: payload.tick,
      elapsedTime: payload.elapsedTime,
      remainingTime: payload.remainingTime,
      me,
      tanks,
      bullets: payload.bullets.map((b) => ({ ...b })),
      walls: this.walls,
      constants: this.constants,
    });
  }
}
