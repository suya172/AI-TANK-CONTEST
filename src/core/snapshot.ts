import type {
  BulletInfo,
  GameState,
  SelfTankInfo,
  TankInfo,
  WallSegment,
} from '../../tank-api.d.ts';
import { GAME_CONSTANTS, MAX_TICKS, TANK_RADIUS, TICK_RATE } from './constants.ts';
import type {
  InternalBulletState,
  InternalTankState,
  ReplayBulletFrame,
  ReplayFrame,
  ReplayTankFrame,
} from './types.ts';

/** オブジェクトと配列を再帰的に凍結する */
export function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (!Object.isFrozen(obj)) {
    Object.freeze(obj);
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      deepFreeze(obj[i]);
    }
  } else {
    for (const key of Object.keys(obj)) {
      const value = (obj as Record<string, unknown>)[key];
      if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
        deepFreeze(value);
      }
    }
  }
  return obj;
}

/**
 * tick 開始時点の AI 開示スナップショット（15項目）を構築し、deepFreeze で凍結して返す。
 * 非開示情報（他機の cooldown / invincibleTime、弾の bounceCount、壁プリセットID等）は一切含めない。
 */
export function buildGameStateSnapshot(
  tick: number,
  selfTankId: number,
  tanks: readonly InternalTankState[],
  bullets: readonly InternalBulletState[],
  walls: readonly WallSegment[],
): GameState {
  const sortedTanks = [...tanks].sort((a, b) => a.id - b.id);
  const publicTanks: TankInfo[] = [];
  let me: SelfTankInfo | undefined;

  for (const t of sortedTanks) {
    const base: TankInfo = {
      id: t.id,
      name: t.name,
      x: t.x,
      y: t.y,
      hp: t.hp,
      bodyAngle: t.bodyAngle,
      turretAngle: t.turretAngle,
      alive: t.alive,
    };
    publicTanks.push(base);

    if (t.id === selfTankId) {
      me = {
        ...base,
        cooldown: t.cooldownTicks / TICK_RATE,
        invincibleTime: t.invincibleTicks / TICK_RATE,
        radius: TANK_RADIUS,
      };
    }
  }

  if (!me) {
    throw new Error(`自機ID ${selfTankId} が見つかりません`);
  }

  const sortedBullets = [...bullets].sort((a, b) => a.id - b.id);
  const publicBullets: BulletInfo[] = sortedBullets.map((b) => ({
    id: b.id,
    ownerId: b.ownerId,
    x: b.x,
    y: b.y,
    angle: b.angle,
    remainingLife: b.remainingLifeTicks / TICK_RATE,
  }));

  const state: GameState = {
    tick,
    elapsedTime: tick / TICK_RATE,
    remainingTime: (MAX_TICKS - tick) / TICK_RATE,
    me,
    tanks: publicTanks,
    bullets: publicBullets,
    walls,
    constants: GAME_CONSTANTS,
  };

  return deepFreeze(state);
}

/**
 * 描画・リプレイ用の軽量フレームスナップショットを構築する。
 */
export function buildReplayFrame(
  tick: number,
  tanks: readonly InternalTankState[],
  bullets: readonly InternalBulletState[],
): ReplayFrame {
  const tankFrames: ReplayTankFrame[] = [...tanks]
    .sort((a, b) => a.id - b.id)
    .map((t) => ({
      id: t.id,
      name: t.name,
      x: t.x,
      y: t.y,
      hp: t.hp,
      bodyAngle: t.bodyAngle,
      turretAngle: t.turretAngle,
      alive: t.alive,
      cooldown: t.cooldownTicks / TICK_RATE,
      invincibleTime: t.invincibleTicks / TICK_RATE,
    }));

  const bulletFrames: ReplayBulletFrame[] = [...bullets]
    .sort((a, b) => a.id - b.id)
    .map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      angle: b.angle,
      remainingLife: b.remainingLifeTicks / TICK_RATE,
    }));

  return {
    tick,
    elapsedTime: tick / TICK_RATE,
    remainingTime: (MAX_TICKS - tick) / TICK_RATE,
    tanks: tankFrames,
    bullets: bulletFrames,
  };
}
