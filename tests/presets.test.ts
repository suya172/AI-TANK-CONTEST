import { describe, expect, it } from 'vitest';
import {
  ARENA_HALF_HEIGHT,
  ARENA_HALF_WIDTH,
  TANK_RADIUS,
  WALL_RADIUS,
} from '../src/core/constants.ts';
import { distance, pointToSegmentDistance } from '../src/core/math.ts';
import { getInitialSpawns, WALL_PRESETS } from '../src/core/presets.ts';

describe('初期配置と全5プリセット壁の非干渉検証', () => {
  it('3機初期配置は原点中心・半径38の正三角形であり、機体間距離は 38√3 である', () => {
    const spawns = getInitialSpawns(3);
    expect(spawns).toHaveLength(3);

    for (const s of spawns) {
      expect(Math.hypot(s.x, s.y)).toBeCloseTo(38, 10);
    }

    const expectedPairDist = 38 * Math.sqrt(3);
    expect(distance(spawns[0].x, spawns[0].y, spawns[1].x, spawns[1].y)).toBeCloseTo(expectedPairDist, 10);
    expect(distance(spawns[1].x, spawns[1].y, spawns[2].x, spawns[2].y)).toBeCloseTo(expectedPairDist, 10);
    expect(distance(spawns[2].x, spawns[2].y, spawns[0].x, spawns[0].y)).toBeCloseTo(expectedPairDist, 10);
  });

  it('2機・3機・4機の全初期配置は全5種壁プリセットの内部壁および外周壁と干渉しない', () => {
    const counts = [2, 3, 4] as const;
    const minCenterToWall = TANK_RADIUS + WALL_RADIUS; // 3.5

    for (const count of counts) {
      const spawns = getInitialSpawns(count);

      // 機体同士の最小距離 >= 5.0
      for (let i = 0; i < spawns.length; i++) {
        for (let j = i + 1; j < spawns.length; j++) {
          expect(distance(spawns[i].x, spawns[i].y, spawns[j].x, spawns[j].y)).toBeGreaterThanOrEqual(5.0);
        }
      }

      for (const preset of WALL_PRESETS) {
        for (const s of spawns) {
          // 外周壁との距離 >= TANK_RADIUS (2.5)
          expect(ARENA_HALF_WIDTH - Math.abs(s.x)).toBeGreaterThan(TANK_RADIUS);
          expect(ARENA_HALF_HEIGHT - Math.abs(s.y)).toBeGreaterThan(TANK_RADIUS);

          // 内部壁中心線との距離 > 3.5
          for (const w of preset.walls) {
            const d = pointToSegmentDistance(s.x, s.y, w.x1, w.y1, w.x2, w.y2);
            expect(d).toBeGreaterThan(minCenterToWall);
          }
        }
      }
    }
  });
});
