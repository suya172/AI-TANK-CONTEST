import type { GameConstants } from '../../tank-api.d.ts';

/** 時間・更新関連定数 */
export const TICK_RATE = 60;
export const MAX_TICKS = 7200;
export const MATCH_DURATION = 120;

/** 空間・壁関連定数 */
export const ARENA_WIDTH = 160;
export const ARENA_HEIGHT = 90;
export const ARENA_HALF_WIDTH = 80;
export const ARENA_HALF_HEIGHT = 45;
export const WALL_THICKNESS = 2;
export const WALL_RADIUS = 1.0;

/** 機体関連定数 */
export const TANK_RADIUS = 2.5;
export const TANK_MIN_DISTANCE = 5.0;
export const TANK_MAX_HP = 100;
export const BULLET_DAMAGE = 20;
export const INVINCIBLE_TICKS = 30;
export const INVINCIBLE_DURATION = 0.5;
export const MAX_FORWARD_SPEED = 20;
export const MAX_BACKWARD_SPEED = 10;
export const MAX_BODY_TURN_RATE = Math.PI;
export const MAX_TURRET_TURN_RATE = (3 * Math.PI) / 2;

/** 射撃・弾関連定数 */
export const SHOOT_COOLDOWN_TICKS = 60;
export const SHOOT_COOLDOWN_DURATION = 1.0;
export const BULLET_SPEED = 60;
export const BULLET_RADIUS = 0.5;
export const BULLET_SPAWN_DISTANCE = 3.0;
export const BULLET_LIFETIME_TICKS = 600;
export const BULLET_LIFETIME_DURATION = 10;

/** 1tickあたりの最大移動・旋回量 */
export const MAX_BODY_TURN_PER_TICK = MAX_BODY_TURN_RATE / TICK_RATE;
export const MAX_TURRET_TURN_PER_TICK = MAX_TURRET_TURN_RATE / TICK_RATE;
export const BULLET_SPEED_PER_TICK = BULLET_SPEED / TICK_RATE;

/** 浮動小数点比較イプシロン定数 */
export const EPS_TIME = 1e-9;
export const EPS_DIST = 1e-9;
export const EPS_PUSH = 1e-7;
export const EPS_ZERO = 1e-12;
export const EPS_DISC = 1e-12;

/** AIへ開示する凍結済みゲーム定数オブジェクト */
export const GAME_CONSTANTS: GameConstants = Object.freeze({
  tickRate: TICK_RATE,
  maxTicks: MAX_TICKS,
  matchDuration: MATCH_DURATION,
  arenaWidth: ARENA_WIDTH,
  arenaHeight: ARENA_HEIGHT,
  arenaHalfWidth: ARENA_HALF_WIDTH,
  arenaHalfHeight: ARENA_HALF_HEIGHT,
  wallThickness: WALL_THICKNESS,
  wallRadius: WALL_RADIUS,
  tankRadius: TANK_RADIUS,
  tankMinDistance: TANK_MIN_DISTANCE,
  tankMaxHp: TANK_MAX_HP,
  bulletDamage: BULLET_DAMAGE,
  invincibleDuration: INVINCIBLE_DURATION,
  maxForwardSpeed: MAX_FORWARD_SPEED,
  maxBackwardSpeed: MAX_BACKWARD_SPEED,
  maxBodyTurnRate: MAX_BODY_TURN_RATE,
  maxTurretTurnRate: MAX_TURRET_TURN_RATE,
  shootCooldown: SHOOT_COOLDOWN_DURATION,
  bulletSpeed: BULLET_SPEED,
  bulletRadius: BULLET_RADIUS,
  bulletSpawnDistance: BULLET_SPAWN_DISTANCE,
  bulletLifetime: BULLET_LIFETIME_DURATION,
});
