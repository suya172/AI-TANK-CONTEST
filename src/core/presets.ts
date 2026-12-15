import type { WallSegment } from '../../tank-api.d.ts';
import { WALL_RADIUS } from './constants.ts';

/** 壁プリセットID（1〜5） */
export type WallPresetId = 1 | 2 | 3 | 4 | 5;

/** 壁プリセット定義 */
export interface WallPreset {
  readonly id: WallPresetId;
  readonly name: string;
  readonly walls: readonly WallSegment[];
}

/** 初期配置スロット情報 */
export interface SpawnSlot {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

function seg(x1: number, y1: number, x2: number, y2: number): WallSegment {
  return Object.freeze({ x1, y1, x2, y2, radius: WALL_RADIUS });
}

function normalizeAngleRaw(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a <= -Math.PI) a += 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  return a === 0 ? 0 : a;
}

/** GAME_SPEC 5.1 準拠の全5種壁プリセット */
export const WALL_PRESETS: readonly WallPreset[] = Object.freeze([
  Object.freeze({
    id: 1 as WallPresetId,
    name: '平原',
    walls: Object.freeze([]),
  }),
  Object.freeze({
    id: 2 as WallPresetId,
    name: 'ずらし壁',
    walls: Object.freeze([
      seg(-45, 18, -15, 18),
      seg(15, -18, 45, -18),
    ]),
  }),
  Object.freeze({
    id: 3 as WallPresetId,
    name: '中央遮蔽',
    walls: Object.freeze([
      seg(0, -16, 0, 16),
      seg(-55, 28, -30, 28),
      seg(30, -28, 55, -28),
    ]),
  }),
  Object.freeze({
    id: 4 as WallPresetId,
    name: '十字と斜め',
    walls: Object.freeze([
      seg(-18, 0, 18, 0),
      seg(-50, 30, -28, 12),
      seg(50, -30, 28, -12),
      seg(-50, -30, -34, -30),
      seg(34, 30, 50, 30),
    ]),
  }),
  Object.freeze({
    id: 5 as WallPresetId,
    name: '迷路寄り',
    walls: Object.freeze([
      seg(-60, 22, -20, 22),
      seg(20, -22, 60, -22),
      seg(-20, -38, -20, -6),
      seg(20, 6, 20, 38),
      seg(-8, 0, 8, 0),
      seg(-68, -12, -52, -12),
      seg(52, 12, 68, 12),
    ]),
  }),
]);

/** プリセットIDから壁プリセットを取得 */
export function getWallPreset(presetId: WallPresetId): WallPreset {
  const found = WALL_PRESETS.find((p) => p.id === presetId);
  if (!found) {
    throw new Error(`未知の壁プリセットIDです: ${String(presetId)}`);
  }
  return found;
}

/** 2機戦初期配置 */
const SPAWNS_2: readonly SpawnSlot[] = Object.freeze([
  Object.freeze({ x: -62, y: 0, angle: 0 }),
  Object.freeze({ x: 62, y: 0, angle: Math.PI }),
]);

/** 3機戦初期配置（原点中心・半径38の正三角形均等配置） */
const SPAWNS_3: readonly SpawnSlot[] = Object.freeze([
  Object.freeze({
    x: 38 * Math.cos(-Math.PI / 12),
    y: 38 * Math.sin(-Math.PI / 12),
    angle: normalizeAngleRaw((11 * Math.PI) / 12),
  }),
  Object.freeze({
    x: 38 * Math.cos((7 * Math.PI) / 12),
    y: 38 * Math.sin((7 * Math.PI) / 12),
    angle: normalizeAngleRaw((-5 * Math.PI) / 12),
  }),
  Object.freeze({
    x: 38 * Math.cos((-3 * Math.PI) / 4),
    y: 38 * Math.sin((-3 * Math.PI) / 4),
    angle: normalizeAngleRaw(Math.PI / 4),
  }),
]);

/** 4機戦初期配置 */
const SPAWNS_4: readonly SpawnSlot[] = Object.freeze([
  Object.freeze({ x: -62, y: 28, angle: normalizeAngleRaw(-0.42) }),
  Object.freeze({ x: 62, y: 28, angle: normalizeAngleRaw(-Math.PI + 0.42) }),
  Object.freeze({ x: 62, y: -28, angle: normalizeAngleRaw(Math.PI - 0.42) }),
  Object.freeze({ x: -62, y: -28, angle: normalizeAngleRaw(0.42) }),
]);

/** 参加機体数に応じた初期配置スロット一覧を取得 */
export function getInitialSpawns(count: 2 | 3 | 4): readonly SpawnSlot[] {
  switch (count) {
    case 2:
      return SPAWNS_2;
    case 3:
      return SPAWNS_3;
    case 4:
      return SPAWNS_4;
  }
}
