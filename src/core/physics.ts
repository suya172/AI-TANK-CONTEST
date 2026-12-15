import type { WallSegment } from '../../tank-api.d.ts';
import {
  ARENA_HALF_HEIGHT,
  ARENA_HALF_WIDTH,
  BULLET_LIFETIME_TICKS,
  BULLET_RADIUS,
  BULLET_SPAWN_DISTANCE,
  BULLET_SPEED_PER_TICK,
  EPS_DIST,
  EPS_PUSH,
  EPS_TIME,
  EPS_ZERO,
  MAX_BACKWARD_SPEED,
  MAX_BODY_TURN_PER_TICK,
  MAX_FORWARD_SPEED,
  MAX_TURRET_TURN_PER_TICK,
  TANK_MIN_DISTANCE,
  TANK_RADIUS,
  TICK_RATE,
  WALL_RADIUS,
} from './constants.ts';
import {
  closestPointOnSegment,
  normalizeAngle,
  reflectAngle,
  sweepPointToWalls,
  sweepRelativePointToCircle,
} from './math.ts';
import type {
  InternalBulletState,
  InternalTankState,
  ResolvedTankAction,
} from './types.ts';

/** 命中確定イベント */
export interface BulletHitEvent {
  readonly bulletId: number;
  readonly shooterTankId: number;
  readonly targetTankId: number;
}

/** フェーズ2（射撃生成）の結果 */
export interface ShotSpawnResult {
  readonly spawnedBullet: InternalBulletState | null;
  readonly immediateHit: BulletHitEvent | null;
}

/** フェーズ3（機体移動）の開始・終了位置記録（フェーズ4の相対速度CCD用） */
export interface TankMoveTrajectory {
  readonly tankId: number;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
}

/**
 * 距離 0 → 3.0 の射撃線分を壁・外周反射および機体接触を考慮して展開する（フェーズ2）。
 */
export function resolveShotSpawn(
  shooter: InternalTankState,
  bulletId: number,
  tanksSnapshot: readonly InternalTankState[],
  walls: readonly WallSegment[],
): ShotSpawnResult {
  let bx = shooter.x;
  let by = shooter.y;
  let angle = shooter.turretAngle;
  let remainingDist = BULLET_SPAWN_DISTANCE;
  let bounceCount = 0;

  // ID昇順で機体をソート
  const aliveTanks = tanksSnapshot
    .filter((t) => t.alive)
    .sort((a, b) => a.id - b.id);

  const hitRadius = TANK_RADIUS + BULLET_RADIUS; // 3.0

  for (let iter = 0; iter < 16 && remainingDist > EPS_ZERO; iter++) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    const wallHit = sweepPointToWalls(
      bx,
      by,
      dx,
      dy,
      walls,
      BULLET_RADIUS,
      remainingDist,
    );
    const sWall = wallHit ? wallHit.t : Infinity;

    // 射撃線分上の全機体接触距離を収集し、真の最小距離から推移的にID昇順タイブレーク
    const hitCandidates: Array<{ dist: number; tankId: number }> = [];
    for (const tank of aliveTanks) {
      if (bounceCount === 0 && tank.id === shooter.id) {
        continue;
      }
      const sHit = sweepRelativePointToCircle(
        bx - tank.x,
        by - tank.y,
        dx,
        dy,
        hitRadius,
        remainingDist,
      );
      if (sHit !== null) {
        hitCandidates.push({ dist: sHit, tankId: tank.id });
      }
    }

    let bestHitDist = Infinity;
    let bestTargetId: number | null = null;
    if (hitCandidates.length > 0) {
      let minDist = Infinity;
      for (const c of hitCandidates) {
        if (c.dist < minDist) minDist = c.dist;
      }
      bestHitDist = minDist;
      for (const c of hitCandidates) {
        if (c.dist <= minDist + EPS_DIST) {
          if (bestTargetId === null || c.tankId < bestTargetId) {
            bestTargetId = c.tankId;
          }
        }
      }
    }

    // 命中が壁交差以前（または厳密同時）なら時刻0即時命中候補として確定
    if (bestTargetId !== null && bestHitDist <= sWall + EPS_DIST) {
      return {
        spawnedBullet: null,
        immediateHit: {
          bulletId,
          shooterTankId: shooter.id,
          targetTankId: bestTargetId,
        },
      };
    }

    // 壁交差がある場合は進入方向を確認した上で反射して残余距離を継続
    if (wallHit && wallHit.t <= remainingDist + EPS_DIST) {
      const dot = dx * wallHit.normalX + dy * wallHit.normalY;
      const stepDist = Math.min(wallHit.t, remainingDist);
      bx += dx * stepDist;
      by += dy * stepDist;
      remainingDist -= stepDist;

      if (dot < -EPS_ZERO) {
        angle = reflectAngle(angle, wallHit.normalX, wallHit.normalY);
        bounceCount += 1;
      }

      // 壁内部スタック防止の微小押し出し
      bx += wallHit.normalX * EPS_PUSH;
      by += wallHit.normalY * EPS_PUSH;
      continue;
    }

    // 障害物なしで残余距離を進めた地点が発生位置
    bx += dx * remainingDist;
    by += dy * remainingDist;
    remainingDist = 0;
  }

  return {
    spawnedBullet: {
      id: bulletId,
      ownerId: shooter.id,
      x: bx,
      y: by,
      angle: normalizeAngle(angle),
      remainingLifeTicks: BULLET_LIFETIME_TICKS,
      bounceCount,
    },
    immediateHit: null,
  };
}

/** 半平面制約 v · n >= rhs */
interface HalfPlaneConstraint {
  readonly nx: number;
  readonly ny: number;
  readonly rhs: number;
}

/** 機体ペア間の接触制約（j -> i 向き法線） */
interface PairConstraint {
  readonly i: number;
  readonly j: number;
  readonly nx: number;
  readonly ny: number;
}

/**
 * 2D希望速度 (v0x, v0y) を、すべての半平面制約 (v · n_k >= rhs_k, rhs_k <= 0) を満たす
 * 実行可能領域へ最小ノルム射影する（厳密解、ID順非依存）。
 */
function projectVelocityOntoHalfPlanes(
  v0x: number,
  v0y: number,
  constraints: readonly HalfPlaneConstraint[],
): { vx: number; vy: number } {
  if (constraints.length === 0) {
    return { vx: v0x, vy: v0y };
  }

  const satisfiesAll = (vx: number, vy: number): boolean => {
    for (const c of constraints) {
      if (vx * c.nx + vy * c.ny < c.rhs - 1e-10) {
        return false;
      }
    }
    return true;
  };

  if (satisfiesAll(v0x, v0y)) {
    return { vx: v0x, vy: v0y };
  }

  // (0, 0) は rhs <= 0 により常に実行可能なフォールバック解
  let bestVx = 0;
  let bestVy = 0;
  let bestDistSq = v0x * v0x + v0y * v0y;

  const tryCandidate = (vx: number, vy: number): void => {
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
    if (!satisfiesAll(vx, vy)) return;
    const dSq = (vx - v0x) * (vx - v0x) + (vy - v0y) * (vy - v0y);
    if (dSq < bestDistSq - 1e-14) {
      bestDistSq = dSq;
      bestVx = vx;
      bestVy = vy;
    }
  };

  // 1. 各単一制約への直交射影
  for (const c of constraints) {
    const dot = v0x * c.nx + v0y * c.ny;
    if (dot < c.rhs) {
      const push = c.rhs - dot;
      tryCandidate(v0x + push * c.nx, v0y + push * c.ny);
    }
  }

  // 2. 2制約の境界交点
  for (let a = 0; a < constraints.length; a++) {
    const ca = constraints[a];
    for (let b = a + 1; b < constraints.length; b++) {
      const cb = constraints[b];
      const det = ca.nx * cb.ny - ca.ny * cb.nx;
      if (Math.abs(det) <= 1e-12) continue;
      const ix = (ca.rhs * cb.ny - ca.ny * cb.rhs) / det;
      const iy = (ca.nx * cb.rhs - ca.rhs * cb.nx) / det;
      tryCandidate(ix, iy);
    }
  }

  return { vx: bestVx, vy: bestVy };
}

/**
 * 1tick中の機体旋回・移動（フェーズ3）を実行し、各生存機体の開始・終了位置を返す。
 * 同時TOIイベント駆動＋厳密2D半平面最小ノルム射影（真のヤコビ反復）により、
 * 処理順バイアス・逆方向反発・相手押し出しを完全に防止する。
 */
export function resolveTankMovement(
  tanks: InternalTankState[],
  actionsByTankId: ReadonlyMap<number, ResolvedTankAction>,
  walls: readonly WallSegment[],
): Map<number, TankMoveTrajectory> {
  const trajectories = new Map<number, TankMoveTrajectory>();
  const aliveTanks = tanks.filter((t) => t.alive).sort((a, b) => a.id - b.id);
  const n = aliveTanks.length;

  if (n === 0) {
    return trajectories;
  }

  const posX = new Float64Array(n);
  const posY = new Float64Array(n);
  const velX = new Float64Array(n);
  const velY = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const tank = aliveTanks[i];
    const act = actionsByTankId.get(tank.id);
    const move = act ? act.move : 0;
    const bodyTurn = act ? act.bodyTurn : 0;
    const turretTurn = act ? act.turretTurn : 0;

    const startX = tank.x;
    const startY = tank.y;
    const startBody = tank.bodyAngle;
    const deltaBody = bodyTurn * MAX_BODY_TURN_PER_TICK;
    const deltaTurret = turretTurn * MAX_TURRET_TURN_PER_TICK;

    // 旋回更新（(-π, π] 正規化）
    tank.bodyAngle = normalizeAngle(startBody + deltaBody);
    tank.turretAngle = normalizeAngle(tank.turretAngle + deltaTurret);

    // 中間車体角による1tick移動変位
    const midAngle = startBody + deltaBody / 2;
    const speed = move >= 0 ? move * MAX_FORWARD_SPEED : move * MAX_BACKWARD_SPEED;
    const distPerTick = speed / TICK_RATE;

    posX[i] = startX;
    posY[i] = startY;
    velX[i] = Math.cos(midAngle) * distPerTick;
    velY[i] = Math.sin(midAngle) * distPerTick;

    trajectories.set(tank.id, {
      tankId: tank.id,
      startX,
      startY,
      endX: startX,
      endY: startY,
    });
  }

  const minX = -ARENA_HALF_WIDTH + TANK_RADIUS;
  const maxX = ARENA_HALF_WIDTH - TANK_RADIUS;
  const minY = -ARENA_HALF_HEIGHT + TANK_RADIUS;
  const maxY = ARENA_HALF_HEIGHT - TANK_RADIUS;

  // 正規化時間 τ ∈ [0, 1] の同時TOI移動ループ
  let tau = 0;
  for (let iter = 0; iter < 16 && tau < 1 - EPS_ZERO; iter++) {
    const remTau = 1 - tau;
    let minDt = remTau;

    // 1. 各機体 vs 外周壁・内部壁カプセルの最早衝突時刻
    for (let i = 0; i < n; i++) {
      if (Math.hypot(velX[i], velY[i]) <= EPS_ZERO) continue;
      const hit = sweepPointToWalls(
        posX[i],
        posY[i],
        velX[i],
        velY[i],
        walls,
        TANK_RADIUS,
        remTau,
      );
      if (hit && hit.t < minDt) {
        minDt = hit.t;
      }
    }

    // 2. 機体ペア間の最早衝突時刻
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const relPx = posX[i] - posX[j];
        const relPy = posY[i] - posY[j];
        const relVx = velX[i] - velX[j];
        const relVy = velY[i] - velY[j];
        const distNow = Math.hypot(relPx, relPy);
        if (distNow <= TANK_MIN_DISTANCE + EPS_DIST) {
          const vn = (relPx * relVx + relPy * relVy) / Math.max(distNow, EPS_ZERO);
          if (vn < -EPS_ZERO) {
            minDt = 0;
          }
          continue;
        }
        const hitT = sweepRelativePointToCircle(
          relPx,
          relPy,
          relVx,
          relVy,
          TANK_MIN_DISTANCE,
          remTau,
        );
        if (hitT !== null && hitT < minDt) {
          minDt = hitT;
        }
      }
    }

    // 全機体を同時に minDt 進める
    if (minDt > EPS_ZERO) {
      for (let i = 0; i < n; i++) {
        posX[i] += velX[i] * minDt;
        posY[i] += velY[i] * minDt;
      }
      tau += minDt;
    }

    if (tau >= 1 - EPS_ZERO) {
      break;
    }

    // 3. 現在時刻における各機体の壁制約と機体ペア制約を収集
    const wallConstraintsByTank: HalfPlaneConstraint[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      if (posX[i] <= minX + EPS_DIST) wallConstraintsByTank[i].push({ nx: 1, ny: 0, rhs: 0 });
      if (posX[i] >= maxX - EPS_DIST) wallConstraintsByTank[i].push({ nx: -1, ny: 0, rhs: 0 });
      if (posY[i] <= minY + EPS_DIST) wallConstraintsByTank[i].push({ nx: 0, ny: 1, rhs: 0 });
      if (posY[i] >= maxY - EPS_DIST) wallConstraintsByTank[i].push({ nx: 0, ny: -1, rhs: 0 });

      for (const w of walls) {
        const tankWallRadius = (w.radius ?? WALL_RADIUS) + TANK_RADIUS;
        const cp = closestPointOnSegment(posX[i], posY[i], w.x1, w.y1, w.x2, w.y2);
        const ox = posX[i] - cp.x;
        const oy = posY[i] - cp.y;
        const d = Math.hypot(ox, oy);
        if (d <= tankWallRadius + EPS_DIST && d > EPS_ZERO) {
          wallConstraintsByTank[i].push({ nx: ox / d, ny: oy / d, rhs: 0 });
        }
      }
    }

    const pairConstraints: PairConstraint[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ox = posX[i] - posX[j];
        const oy = posY[i] - posY[j];
        const d = Math.hypot(ox, oy);
        if (d <= TANK_MIN_DISTANCE + EPS_DIST && d > EPS_ZERO) {
          pairConstraints.push({ i, j, nx: ox / d, ny: oy / d });
        }
      }
    }

    // 4. 厳密2D半平面射影による真のヤコビ反復（最大12回）
    const baseVx = Float64Array.from(velX);
    const baseVy = Float64Array.from(velY);
    const nextVx = new Float64Array(n);
    const nextVy = new Float64Array(n);

    for (let k = 0; k < 12; k++) {
      const perTankConstraints: HalfPlaneConstraint[][] = wallConstraintsByTank.map((arr) => [...arr]);

      for (const pc of pairConstraints) {
        const vin = velX[pc.i] * pc.nx + velY[pc.i] * pc.ny;
        const vjn = velX[pc.j] * pc.nx + velY[pc.j] * pc.ny;
        // 相手を押し出さない非正（i側）/非負（j側）の上下限を半平面制約として課す
        perTankConstraints[pc.i].push({
          nx: pc.nx,
          ny: pc.ny,
          rhs: Math.min(0, vjn),
        });
        perTankConstraints[pc.j].push({
          nx: -pc.nx,
          ny: -pc.ny,
          rhs: -Math.max(0, vin),
        });
      }

      let maxDelta = 0;
      for (let i = 0; i < n; i++) {
        const proj = projectVelocityOntoHalfPlanes(
          baseVx[i],
          baseVy[i],
          perTankConstraints[i],
        );
        nextVx[i] = proj.vx;
        nextVy[i] = proj.vy;
        const diff = Math.hypot(nextVx[i] - velX[i], nextVy[i] - velY[i]);
        if (diff > maxDelta) maxDelta = diff;
      }

      for (let i = 0; i < n; i++) {
        velX[i] = nextVx[i];
        velY[i] = nextVy[i];
      }

      if (maxDelta <= EPS_ZERO) {
        break;
      }
    }

    // 全速度がほぼ0になった場合はループ終了
    let anyMoving = false;
    for (let i = 0; i < n; i++) {
      if (Math.hypot(velX[i], velY[i]) > EPS_ZERO) {
        anyMoving = true;
        break;
      }
    }
    if (!anyMoving) {
      break;
    }
  }

  // 数値誤差による微小めり込みガード（外周・内部壁の厳密クランプ）
  for (let i = 0; i < n; i++) {
    if (posX[i] < minX) posX[i] = minX;
    if (posX[i] > maxX) posX[i] = maxX;
    if (posY[i] < minY) posY[i] = minY;
    if (posY[i] > maxY) posY[i] = maxY;

    for (const w of walls) {
      const tankWallRadius = (w.radius ?? WALL_RADIUS) + TANK_RADIUS;
      const cp = closestPointOnSegment(posX[i], posY[i], w.x1, w.y1, w.x2, w.y2);
      const ox = posX[i] - cp.x;
      const oy = posY[i] - cp.y;
      const d = Math.hypot(ox, oy);
      if (d < tankWallRadius && d > EPS_ZERO) {
        const push = tankWallRadius - d;
        posX[i] += (ox / d) * push;
        posY[i] += (oy / d) * push;
      }
    }
  }

  // 確定位置を機体へ反映し軌跡を記録
  for (let i = 0; i < n; i++) {
    const tank = aliveTanks[i];
    const prev = trajectories.get(tank.id)!;
    tank.x = posX[i];
    tank.y = posY[i];
    trajectories.set(tank.id, {
      tankId: tank.id,
      startX: prev.startX,
      startY: prev.startY,
      endX: posX[i],
      endY: posY[i],
    });
  }

  return trajectories;
}

/**
 * フェーズ4: 弾の移動・壁反射・相対速度CCDによる命中判定を解析的に処理する。
 * 返り値: 確定した命中イベント配列（命中弾は bullets から削除済み）。
 */
export function resolveBulletsCCD(
  bullets: InternalBulletState[],
  tanks: readonly InternalTankState[],
  trajectories: ReadonlyMap<number, TankMoveTrajectory>,
  walls: readonly WallSegment[],
  immediateHits: readonly BulletHitEvent[],
): BulletHitEvent[] {
  const hitEvents: BulletHitEvent[] = [...immediateHits];
  const aliveTanks = tanks.filter((t) => t.alive).sort((a, b) => a.id - b.id);
  const hitRadius = TANK_RADIUS + BULLET_RADIUS; // 3.0

  const survivingBullets: InternalBulletState[] = [];

  for (const bullet of bullets) {
    let bx = bullet.x;
    let by = bullet.y;
    let vx = Math.cos(bullet.angle) * BULLET_SPEED_PER_TICK;
    let vy = Math.sin(bullet.angle) * BULLET_SPEED_PER_TICK;
    let tau = 0;
    let destroyed = false;

    for (let iter = 0; iter < 64 && tau < 1 - EPS_ZERO; iter++) {
      const remTau = 1 - tau;

      // 1. 壁・外周との最早反射時刻
      const wallHit = sweepPointToWalls(
        bx,
        by,
        vx,
        vy,
        walls,
        BULLET_RADIUS,
        remTau,
      );
      const dtWall = wallHit ? wallHit.t : Infinity;

      // 2. 全生存機体（線分移動）との最早命中時刻を収集し、真の最小時刻から推移的にID昇順タイブレーク
      const hitCandidates: Array<{ dt: number; tankId: number }> = [];
      for (const tank of aliveTanks) {
        if (bullet.bounceCount === 0 && tank.id === bullet.ownerId) {
          continue;
        }
        const traj = trajectories.get(tank.id);
        const dxTank = traj ? traj.endX - traj.startX : 0;
        const dyTank = traj ? traj.endY - traj.startY : 0;
        const tankXAtTau = traj ? traj.startX + tau * dxTank : tank.x;
        const tankYAtTau = traj ? traj.startY + tau * dyTank : tank.y;

        const relPx = bx - tankXAtTau;
        const relPy = by - tankYAtTau;
        const relVx = vx - dxTank;
        const relVy = vy - dyTank;

        const dtHit = sweepRelativePointToCircle(
          relPx,
          relPy,
          relVx,
          relVy,
          hitRadius,
          remTau,
        );
        if (dtHit !== null) {
          hitCandidates.push({ dt: dtHit, tankId: tank.id });
        }
      }

      let bestDtHit = Infinity;
      let bestTargetId: number | null = null;
      if (hitCandidates.length > 0) {
        let minDt = Infinity;
        for (const c of hitCandidates) {
          if (c.dt < minDt) minDt = c.dt;
        }
        bestDtHit = minDt;
        for (const c of hitCandidates) {
          if (c.dt <= minDt + EPS_TIME) {
            if (bestTargetId === null || c.tankId < bestTargetId) {
              bestTargetId = c.tankId;
            }
          }
        }
      }

      // 3. 命中と壁反射が同時刻または命中が先なら命中を優先
      if (bestTargetId !== null && bestDtHit <= dtWall + EPS_TIME) {
        hitEvents.push({
          bulletId: bullet.id,
          shooterTankId: bullet.ownerId,
          targetTankId: bestTargetId,
        });
        destroyed = true;
        break;
      }

      // 4. 壁反射を処理して残余時間継続（進入方向 dot < -EPS_ZERO のみ反射計上）
      if (wallHit && wallHit.t <= remTau + EPS_TIME) {
        const dt = Math.min(wallHit.t, remTau);
        bx += vx * dt;
        by += vy * dt;
        tau += dt;

        const dot = vx * wallHit.normalX + vy * wallHit.normalY;
        if (dot < -EPS_ZERO) {
          const rx = vx - 2 * dot * wallHit.normalX;
          const ry = vy - 2 * dot * wallHit.normalY;
          const rLen = Math.hypot(rx, ry);
          if (rLen > EPS_ZERO) {
            vx = (rx / rLen) * BULLET_SPEED_PER_TICK;
            vy = (ry / rLen) * BULLET_SPEED_PER_TICK;
          }
          bullet.angle = normalizeAngle(Math.atan2(vy, vx));
          bullet.bounceCount += 1;
        }

        // 微小押し出しで同一壁再衝突を防止
        bx += wallHit.normalX * EPS_PUSH;
        by += wallHit.normalY * EPS_PUSH;
        continue;
      }

      // 5. イベントなしで残余時間移動して完了
      bx += vx * remTau;
      by += vy * remTau;
      tau = 1;
    }

    if (!destroyed) {
      bullet.x = bx;
      bullet.y = by;
      survivingBullets.push(bullet);
    }
  }

  bullets.length = 0;
  bullets.push(...survivingBullets);
  return hitEvents;
}
