import type { TankMathHelpers, WallRaycastHit, WallSegment } from '../../tank-api.d.ts';
import {
  ARENA_HALF_HEIGHT,
  ARENA_HALF_WIDTH,
  EPS_DISC,
  EPS_DIST,
  EPS_ZERO,
  WALL_RADIUS,
} from './constants.ts';

/**
 * 角度を (-π, π] に正規化する。
 * -π は +π に統一し、-0 は +0 に統一する。
 */
export function normalizeAngle(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a <= -Math.PI) {
    a += 2 * Math.PI;
  } else if (a > Math.PI) {
    a -= 2 * Math.PI;
  }
  if (a <= -Math.PI + 1e-15) {
    a = Math.PI;
  }
  return a === 0 ? 0 : a;
}

/** from から to への最短有向角度差を (-π, π] で返す */
export function angleDiff(from: number, to: number): number {
  return normalizeAngle(to - from);
}

/** 2点間のユークリッド距離を返す */
export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** 点 (x1, y1) から点 (x2, y2) への絶対角度を (-π, π] で返す */
export function angleTo(x1: number, y1: number, x2: number, y2: number): number {
  return normalizeAngle(Math.atan2(y2 - y1, x2 - x1));
}

/** 値を [min, max] へクランプする */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** 点 (px, py) から線分 (x1, y1)-(x2, y2) 上の最近接点を返す */
export function closestPointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { x: number; y: number; t: number } {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const lenSq = sx * sx + sy * sy;
  if (lenSq <= EPS_ZERO) {
    return { x: x1, y: y1, t: 0 };
  }
  const t = clamp(((px - x1) * sx + (py - y1) * sy) / lenSq, 0, 1);
  return {
    x: x1 + t * sx,
    y: y1 + t * sy,
    t,
  };
}

/** 点 (px, py) と線分 (x1, y1)-(x2, y2) の最短距離を返す */
export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const c = closestPointOnSegment(px, py, x1, y1, x2, y2);
  return Math.hypot(px - c.x, py - c.y);
}

/** 線分 (x1, y1)-(x2, y2) と円 (cx, cy, radius) が交差するか判定する */
export function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  return pointToSegmentDistance(cx, cy, x1, y1, x2, y2) <= radius + EPS_DIST;
}

/** 入射角と接触面単位法線 (normalX, normalY) から反射角を (-π, π] で返す */
export function reflectAngle(incidentAngle: number, normalX: number, normalY: number): number {
  const vx = Math.cos(incidentAngle);
  const vy = Math.sin(incidentAngle);
  const dot = vx * normalX + vy * normalY;
  const rx = vx - 2 * dot * normalX;
  const ry = vy - 2 * dot * normalY;
  return normalizeAngle(Math.atan2(ry, rx));
}

/** 点対壁（カプセルまたは外周）の連続衝突結果 */
export interface WallSweepHit {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly isBoundary: boolean;
}

/**
 * 移動する点 P(t) = (px + t*dx, py + t*dy), t ∈ [0, maxT] が
 * 円 (cx, cy, r) に初めて進入する時刻 t を返す（既に内側で進入方向の場合 t = 0）。
 */
export function sweepPointToCircle(
  px: number,
  py: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  radius: number,
  maxT: number,
): { t: number; nx: number; ny: number } | null {
  const ox = px - cx;
  const oy = py - cy;
  const a = dx * dx + dy * dy;
  if (a <= EPS_ZERO) {
    return null;
  }
  const b = ox * dx + oy * dy;
  const c = ox * ox + oy * oy - radius * radius;

  // 既に円内・境界上の場合：離脱方向（b >= 0）なら衝突しない
  if (c <= EPS_DIST) {
    if (b >= -EPS_ZERO) {
      return null;
    }
    const len = Math.hypot(ox, oy);
    const nx = len > EPS_ZERO ? ox / len : -dx / Math.sqrt(a);
    const ny = len > EPS_ZERO ? oy / len : -dy / Math.sqrt(a);
    return { t: 0, nx, ny };
  }

  // 外側かつ離脱方向なら当たらない
  if (b >= 0) {
    return null;
  }

  const disc = b * b - a * c;
  // 接線かすり（disc <= 0）は壁内部へ進入しないため非衝突とする
  if (disc <= EPS_DISC * a) {
    return null;
  }

  const t = (-b - Math.sqrt(disc)) / a;
  if (t < -EPS_DIST || t > maxT + EPS_DIST) {
    return null;
  }
  const clampedT = clamp(t, 0, maxT);
  const hx = px + clampedT * dx;
  const hy = py + clampedT * dy;
  const rx = hx - cx;
  const ry = hy - cy;
  const rLen = Math.hypot(rx, ry);
  if (rLen <= EPS_ZERO) {
    return null;
  }
  const nx = rx / rLen;
  const ny = ry / rLen;
  if (dx * nx + dy * ny >= -EPS_ZERO) {
    return null;
  }
  return {
    t: clampedT,
    nx,
    ny,
  };
}

/**
 * 移動する点 P(t) = (px + t*dx, py + t*dy), t ∈ [0, maxT] が
 * カプセル（線分 (x1,y1)-(x2,y2)、膨張半径 radius）へ最初に衝突する時刻と法線を返す。
 */
export function sweepPointToCapsule(
  px: number,
  py: number,
  dx: number,
  dy: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  maxT: number,
): { t: number; nx: number; ny: number } | null {
  const cp0 = closestPointOnSegment(px, py, x1, y1, x2, y2);
  const ox0 = px - cp0.x;
  const oy0 = py - cp0.y;
  const dist0Sq = ox0 * ox0 + oy0 * oy0;
  if (dist0Sq <= (radius + EPS_DIST) * (radius + EPS_DIST)) {
    const dist0 = Math.sqrt(dist0Sq);
    if (dist0 > EPS_ZERO) {
      const nx = ox0 / dist0;
      const ny = oy0 / dist0;
      if (dx * nx + dy * ny < -EPS_ZERO) {
        return { t: 0, nx, ny };
      }
      return null;
    }
    return null;
  }

  const sx = x2 - x1;
  const sy = y2 - y1;
  const segLen = Math.hypot(sx, sy);

  let best: { t: number; nx: number; ny: number } | null = null;

  const updateBest = (cand: { t: number; nx: number; ny: number } | null): void => {
    if (!cand) return;
    if (!best || cand.t < best.t) {
      best = cand;
    }
  };

  if (segLen > EPS_ZERO) {
    const ux = sx / segLen;
    const uy = sy / segLen;
    // 両側面法線 (+n, -n)
    const sides = [
      { nx: -uy, ny: ux },
      { nx: uy, ny: -ux },
    ];
    for (const side of sides) {
      const vn = dx * side.nx + dy * side.ny;
      // 側面に対して進入する方向のみ対象
      if (vn >= -EPS_ZERO) continue;

      const ox = px - x1;
      const oy = py - y1;
      const dist0 = ox * side.nx + oy * side.ny;
      // 側面より内側（裏側）にある場合は対象外
      if (dist0 <= radius - EPS_DIST) continue;

      const tHit = (radius - dist0) / vn;
      if (tHit < -EPS_DIST || tHit > maxT + EPS_DIST) continue;
      const clampedT = clamp(tHit, 0, maxT);
      const hx = px + clampedT * dx;
      const hy = py + clampedT * dy;
      const proj = (hx - x1) * ux + (hy - y1) * uy;
      if (proj >= -EPS_DIST && proj <= segLen + EPS_DIST) {
        updateBest({ t: clampedT, nx: side.nx, ny: side.ny });
      }
    }

    // 両端の外向き半円のみ判定（カプセル内側の半円による偽衝突を防止）
    const c1 = sweepPointToCircle(px, py, dx, dy, x1, y1, radius, maxT);
    if (c1) {
      const hx = px + c1.t * dx;
      const hy = py + c1.t * dy;
      if ((hx - x1) * ux + (hy - y1) * uy <= EPS_DIST) {
        updateBest(c1);
      }
    }
    const c2 = sweepPointToCircle(px, py, dx, dy, x2, y2, radius, maxT);
    if (c2) {
      const hx = px + c2.t * dx;
      const hy = py + c2.t * dy;
      if ((hx - x2) * ux + (hy - y2) * uy >= -EPS_DIST) {
        updateBest(c2);
      }
    }
  } else {
    updateBest(sweepPointToCircle(px, py, dx, dy, x1, y1, radius, maxT));
  }

  return best;
}

/**
 * 移動する点 P(t) = (px + t*dx, py + t*dy), t ∈ [0, maxT] が
 * 矩形領域 [minX, maxX] × [minY, maxY] の境界へ衝突する最早時刻と内向き法線を返す。
 */
export function sweepPointToBoundary(
  px: number,
  py: number,
  dx: number,
  dy: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  maxT: number,
): { t: number; nx: number; ny: number } | null {
  let bestT = Infinity;
  let bestNx = 0;
  let bestNy = 0;

  if (dx < -EPS_ZERO) {
    const t = px <= minX ? 0 : (minX - px) / dx;
    if (t >= -EPS_DIST && t <= maxT + EPS_DIST) {
      const ct = clamp(t, 0, maxT);
      if (ct < bestT) {
        bestT = ct;
        bestNx = 1;
        bestNy = 0;
      }
    }
  } else if (dx > EPS_ZERO) {
    const t = px >= maxX ? 0 : (maxX - px) / dx;
    if (t >= -EPS_DIST && t <= maxT + EPS_DIST) {
      const ct = clamp(t, 0, maxT);
      if (ct < bestT) {
        bestT = ct;
        bestNx = -1;
        bestNy = 0;
      }
    }
  }

  if (dy < -EPS_ZERO) {
    const t = py <= minY ? 0 : (minY - py) / dy;
    if (t >= -EPS_DIST && t <= maxT + EPS_DIST) {
      const ct = clamp(t, 0, maxT);
      if (ct < bestT) {
        bestT = ct;
        bestNx = 0;
        bestNy = 1;
      }
    }
  } else if (dy > EPS_ZERO) {
    const t = py >= maxY ? 0 : (maxY - py) / dy;
    if (t >= -EPS_DIST && t <= maxT + EPS_DIST) {
      const ct = clamp(t, 0, maxT);
      if (ct < bestT) {
        bestT = ct;
        bestNx = 0;
        bestNy = -1;
      }
    }
  }

  if (!Number.isFinite(bestT)) {
    return null;
  }
  return { t: bestT, nx: bestNx, ny: bestNy };
}

/**
 * 移動する点 P(t) = (px + t*dx, py + t*dy), t ∈ [0, maxT] に対する
 * 全内部壁（膨張半径 wall.radius + entityRadius）および外周壁（内向き余白 entityRadius）との最早衝突を返す。
 */
export function sweepPointToWalls(
  px: number,
  py: number,
  dx: number,
  dy: number,
  walls: readonly WallSegment[],
  entityRadius: number,
  maxT: number,
): WallSweepHit | null {
  let best: WallSweepHit | null = null;

  const boundaryHit = sweepPointToBoundary(
    px,
    py,
    dx,
    dy,
    -ARENA_HALF_WIDTH + entityRadius,
    ARENA_HALF_WIDTH - entityRadius,
    -ARENA_HALF_HEIGHT + entityRadius,
    ARENA_HALF_HEIGHT - entityRadius,
    maxT,
  );
  if (boundaryHit) {
    best = {
      t: boundaryHit.t,
      x: px + boundaryHit.t * dx,
      y: py + boundaryHit.t * dy,
      normalX: boundaryHit.nx,
      normalY: boundaryHit.ny,
      isBoundary: true,
    };
  }

  for (const w of walls) {
    const hit = sweepPointToCapsule(
      px,
      py,
      dx,
      dy,
      w.x1,
      w.y1,
      w.x2,
      w.y2,
      w.radius + entityRadius,
      maxT,
    );
    if (hit && (!best || hit.t < best.t)) {
      best = {
        t: hit.t,
        x: px + hit.t * dx,
        y: py + hit.t * dy,
        normalX: hit.nx,
        normalY: hit.ny,
        isBoundary: false,
      };
    }
  }

  return best;
}

/**
 * 始点 (x, y) が既に壁または外周の膨張領域内にあるかチェックし、
 * 該当する場合は自由空間側を向く単位法線を返す。
 */
function findInitialOverlapNormal(
  x: number,
  y: number,
  walls: readonly WallSegment[],
  entityRadius: number,
): { nx: number; ny: number; isBoundary: boolean } | null {
  const minX = -ARENA_HALF_WIDTH + entityRadius;
  const maxX = ARENA_HALF_WIDTH - entityRadius;
  const minY = -ARENA_HALF_HEIGHT + entityRadius;
  const maxY = ARENA_HALF_HEIGHT - entityRadius;

  if (x <= minX + EPS_DIST) return { nx: 1, ny: 0, isBoundary: true };
  if (x >= maxX - EPS_DIST) return { nx: -1, ny: 0, isBoundary: true };
  if (y <= minY + EPS_DIST) return { nx: 0, ny: 1, isBoundary: true };
  if (y >= maxY - EPS_DIST) return { nx: 0, ny: -1, isBoundary: true };

  for (const w of walls) {
    const r = (w.radius ?? WALL_RADIUS) + entityRadius;
    const cp = closestPointOnSegment(x, y, w.x1, w.y1, w.x2, w.y2);
    const ox = x - cp.x;
    const oy = y - cp.y;
    const dist = Math.hypot(ox, oy);
    if (dist <= r + EPS_DIST) {
      if (dist > EPS_ZERO) {
        return { nx: ox / dist, ny: oy / dist, isBoundary: false };
      }
      // 完全に中心線上の場合は線分に垂直な法線を選択
      const sx = w.x2 - w.x1;
      const sy = w.y2 - w.y1;
      const sLen = Math.hypot(sx, sy);
      if (sLen > EPS_ZERO) {
        return { nx: -sy / sLen, ny: sx / sLen, isBoundary: false };
      }
      return { nx: 1, ny: 0, isBoundary: false };
    }
  }

  return null;
}

/**
 * 相対位置 (relPx, relPy) と相対変位 (relDx, relDy), t ∈ [0, maxT] について
 * 距離 <= hitRadius となる最早接触時刻 t を返す。
 */
export function sweepRelativePointToCircle(
  relPx: number,
  relPy: number,
  relDx: number,
  relDy: number,
  hitRadius: number,
  maxT: number,
): number | null {
  const rSq = hitRadius * hitRadius;
  const c = relPx * relPx + relPy * relPy - rSq;
  // 既に接触距離以内にある場合、時刻0で命中
  if (c <= EPS_DIST) {
    return 0;
  }

  const a = relDx * relDx + relDy * relDy;
  if (a <= EPS_ZERO) {
    return null;
  }
  const b = relPx * relDx + relPy * relDy;
  if (b >= 0) {
    return null;
  }

  let disc = b * b - a * c;
  if (disc < -EPS_DISC * a) {
    return null;
  }
  if (disc < 0) {
    disc = 0;
  }

  const t = (-b - Math.sqrt(disc)) / a;
  if (t < -EPS_DIST || t > maxT + EPS_DIST) {
    return null;
  }
  return clamp(t, 0, maxT);
}

/**
 * 特定の壁リストに紐づいた TankMathHelpers インスタンスを生成する。
 */
export function createMathHelpers(walls: readonly WallSegment[]): TankMathHelpers {
  const helpers: TankMathHelpers = {
    normalizeAngle,
    angleDiff,
    distance,
    angleTo,
    clamp,
    pointToSegmentDistance,
    segmentIntersectsCircle,
    reflectAngle,
    raycastWalls(
      x: number,
      y: number,
      angle: number,
      maxDistance = Infinity,
      radius = 0,
    ): WallRaycastHit | null {
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(angle) ||
        !Number.isFinite(radius) ||
        radius < 0
      ) {
        return null;
      }
      if (Number.isNaN(maxDistance) || maxDistance <= 0) {
        return null;
      }

      // 境界条件: 始点がすでに壁・外周から radius 以内にある場合は distance = 0 と自由空間側法線を即座に返す
      const overlap = findInitialOverlapNormal(x, y, walls, radius);
      if (overlap) {
        return {
          x,
          y,
          distance: 0,
          normalX: overlap.nx,
          normalY: overlap.ny,
          reflectedAngle: reflectAngle(angle, overlap.nx, overlap.ny),
          isBoundary: overlap.isBoundary,
        };
      }

      const limit = Number.isFinite(maxDistance) ? maxDistance : 1000;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const hit = sweepPointToWalls(x, y, dx, dy, walls, radius, limit);
      if (!hit) {
        return null;
      }
      return {
        x: hit.x,
        y: hit.y,
        distance: hit.t,
        normalX: hit.normalX,
        normalY: hit.normalY,
        reflectedAngle: reflectAngle(angle, hit.normalX, hit.normalY),
        isBoundary: hit.isBoundary,
      };
    },
  };
  return Object.freeze(helpers);
}
