import type { GameConstants, GameState, WallSegment } from '../../tank-api.d.ts';
import type { AIErrorType, TickControls } from '../core/types.ts';

/** Workerへ送信する機体メタ情報（試合中不変） */
export interface WorkerTankMeta {
  readonly id: number;
  readonly name: string;
}

/** 毎tick送信する最小限の機体可変データ */
export interface WorkerTankDynamic {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly bodyAngle: number;
  readonly turretAngle: number;
  readonly alive: boolean;
}

/** 毎tick送信する最小限の弾可変データ */
export interface WorkerBulletDynamic {
  readonly id: number;
  readonly ownerId: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly remainingLife: number;
}

/** 毎tick送信する可変スナップショット（不変データは初回送信分を再利用） */
export interface WorkerTickPayload {
  readonly tick: number;
  readonly elapsedTime: number;
  readonly remainingTime: number;
  readonly selfCooldown: number;
  readonly selfInvincibleTime: number;
  readonly tanks: readonly WorkerTankDynamic[];
  readonly bullets: readonly WorkerBulletDynamic[];
}

/** メインスレッド → Worker へのリクエストメッセージ */
export type WorkerRequest =
  | {
      readonly reqId: number;
      readonly type: 'setup';
      readonly aiId: string;
      /** テスト用の動的AIファクトリ関数ソース（通常は aiId でレジストリ参照） */
      readonly aiFactorySource?: string;
      readonly tankId: number;
      readonly slotIndex: number;
      readonly matchSeed: number;
      readonly persistStateAcrossMatches: boolean;
      readonly walls: readonly WallSegment[];
      readonly constants: GameConstants;
      readonly tankMetas: readonly WorkerTankMeta[];
      readonly initialTick: WorkerTickPayload;
    }
  | {
      readonly reqId: number;
      readonly type: 'update';
      readonly tickData: WorkerTickPayload;
    }
  | {
      readonly reqId: number;
      readonly type: 'probe';
      readonly probeSource: string;
    };

/** Worker → メインスレッド へのレスポンスメッセージ */
export type WorkerResponse =
  | {
      readonly reqId: number;
      readonly type: 'setup_result';
      readonly fatal?: boolean;
      readonly error?: { readonly type: AIErrorType; readonly message: string };
    }
  | {
      readonly reqId: number;
      readonly type: 'update_result';
      readonly controls: TickControls;
      readonly resetHeldControls: boolean;
      readonly error?: { readonly type: AIErrorType; readonly message: string };
    }
  | {
      readonly reqId: number;
      readonly type: 'probe_result';
      readonly ok: boolean;
      readonly hasUpdate?: boolean;
      readonly meta?: {
        readonly id?: string;
        readonly name?: string;
        readonly version?: string;
        readonly description?: string;
      };
      readonly error?: string;
    };

/** GameState から毎tick送信用の軽量可変ペイロードを抽出する */
export function extractWorkerTickPayload(state: GameState): WorkerTickPayload {
  return {
    tick: state.tick,
    elapsedTime: state.elapsedTime,
    remainingTime: state.remainingTime,
    selfCooldown: state.me.cooldown,
    selfInvincibleTime: state.me.invincibleTime,
    tanks: state.tanks.map((t) => ({
      id: t.id,
      x: t.x,
      y: t.y,
      hp: t.hp,
      bodyAngle: t.bodyAngle,
      turretAngle: t.turretAngle,
      alive: t.alive,
    })),
    bullets: state.bullets.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      angle: b.angle,
      remainingLife: b.remainingLife,
    })),
  };
}
