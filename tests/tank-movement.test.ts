import { describe, expect, it } from 'vitest';
import type { WallSegment } from '../tank-api.d.ts';
import { distance } from '../src/core/math.ts';
import { resolveTankMovement } from '../src/core/physics.ts';
import type { InternalTankState, ResolvedTankAction } from '../src/core/types.ts';

function makeTank(overrides: Partial<InternalTankState>): InternalTankState {
  return {
    id: 1,
    slotIndex: 0,
    aiId: 'test',
    aiVersion: '1.0',
    name: 'T1',
    isHuman: false,
    x: 0,
    y: 0,
    hp: 100,
    bodyAngle: 0,
    turretAngle: 0,
    alive: true,
    eliminatedTick: null,
    cooldownTicks: 0,
    invincibleTicks: 0,
    heldMove: 0,
    heldBodyTurn: 0,
    heldTurretTurn: 0,
    ...overrides,
  };
}

function actionMap(actions: ResolvedTankAction[]): Map<number, ResolvedTankAction> {
  return new Map(actions.map((a) => [a.tankId, a]));
}

describe('機体の壁滑り・外周滑り・機体間非押し出し', () => {
  it('内部壁および外周壁への斜め衝突時に法線成分を除去して接線方向へ滑る', () => {
    const tBoundary = makeTank({ id: 1, x: 0, y: 42.4, bodyAngle: Math.PI / 4 });
    resolveTankMovement(
      [tBoundary],
      actionMap([{ tankId: 1, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false }]),
      [],
    );
    expect(tBoundary.y).toBeCloseTo(42.5, 8);
    expect(tBoundary.x).toBeGreaterThan(0.15);

    const walls: WallSegment[] = [{ x1: -20, y1: 0, x2: 20, y2: 0, radius: 1.0 }];
    const tWall = makeTank({ id: 2, x: 0, y: 3.6, bodyAngle: -Math.PI / 4 });
    resolveTankMovement(
      [tWall],
      actionMap([{ tankId: 2, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false }]),
      walls,
    );
    expect(tWall.y).toBeCloseTo(3.5, 8);
    expect(tWall.x).toBeGreaterThan(0.15);
  });

  it('静止機体への斜め衝突時、静止機体は一切動かず衝突側が最小距離5.0を保って滑る', () => {
    const mover = makeTank({ id: 1, x: -5.1, y: 0.5, bodyAngle: 0 });
    const stationary = makeTank({ id: 2, x: 0, y: 0, bodyAngle: 0 });

    for (let tick = 0; tick < 20; tick++) {
      resolveTankMovement(
        [mover, stationary],
        actionMap([
          { tankId: 1, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false },
          { tankId: 2, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        ]),
        [],
      );
      expect(stationary.x).toBe(0);
      expect(stationary.y).toBe(0);
      expect(distance(mover.x, mover.y, stationary.x, stationary.y)).toBeGreaterThanOrEqual(5.0 - 1e-9);
    }
    expect(mover.y).toBeGreaterThan(0.5);
  });

  it('複数接触制約のくさび（静止2機に接する機体3）で逆方向反発・横ズレせず完全停止する', () => {
    const t1 = makeTank({ id: 1, x: -2.5, y: 0 });
    const t2 = makeTank({ id: 2, x: 2.5, y: 0 });
    const y3 = Math.sqrt(5 * 5 - 2.5 * 2.5); // 4.330127018922194
    const t3 = makeTank({ id: 3, x: 0, y: y3, bodyAngle: -Math.PI / 2 });

    resolveTankMovement(
      [t1, t2, t3],
      actionMap([
        { tankId: 1, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 2, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 3, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false },
      ]),
      [],
    );

    expect(t1.x).toBe(-2.5);
    expect(t1.y).toBe(0);
    expect(t2.x).toBe(2.5);
    expect(t2.y).toBe(0);
    expect(t3.x).toBeCloseTo(0, 10);
    expect(t3.y).toBeCloseTo(y3, 10);
  });

  it('正面衝突では対称に停止し、背後追突では前機が加速されない', () => {
    // 正面衝突
    const t1 = makeTank({ id: 1, x: -2.6, y: 0, bodyAngle: 0 });
    const t2 = makeTank({ id: 2, x: 2.6, y: 0, bodyAngle: Math.PI });

    resolveTankMovement(
      [t1, t2],
      actionMap([
        { tankId: 1, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 2, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false },
      ]),
      [],
    );

    expect(distance(t1.x, t1.y, t2.x, t2.y)).toBeCloseTo(5.0, 8);
    expect(t1.x).toBeCloseTo(-2.5, 8);
    expect(t2.x).toBeCloseTo(2.5, 8);

    // 背後追突: 前機は低速(move=0.2 -> 4/60)、後機は高速(move=1 -> 20/60)
    const front = makeTank({ id: 1, x: 5.0, y: 0, bodyAngle: 0 });
    const back = makeTank({ id: 2, x: 0, y: 0, bodyAngle: 0 });
    resolveTankMovement(
      [front, back],
      actionMap([
        { tankId: 1, move: 0.2, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 2, move: 1, bodyTurn: 0, turretTurn: 0, shoot: false },
      ]),
      [],
    );
    expect(front.x).toBeCloseTo(5.0 + 4 / 60, 10);
    expect(back.x).toBeCloseTo(front.x - 5.0, 10);
  });

  it('旋回と移動の中間角 θ_mid モデル、後退速度10単位/秒、砲塔旋回上限3π/2 rad/秒が正確である', () => {
    const t = makeTank({ id: 1, x: 0, y: 0, bodyAngle: 0, turretAngle: 0 });
    resolveTankMovement(
      [t],
      actionMap([{ tankId: 1, move: 1, bodyTurn: 1, turretTurn: 1, shoot: false }]),
      [],
    );
    const deltaBody = Math.PI / 60;
    const deltaTurret = (3 * Math.PI) / 120;
    const mid = deltaBody / 2;
    const dist = 20 / 60;
    expect(t.bodyAngle).toBeCloseTo(deltaBody, 12);
    expect(t.turretAngle).toBeCloseTo(deltaTurret, 12);
    expect(t.x).toBeCloseTo(Math.cos(mid) * dist, 12);
    expect(t.y).toBeCloseTo(Math.sin(mid) * dist, 12);

    // 後退速度テスト
    const tBack = makeTank({ id: 2, x: 0, y: 0, bodyAngle: 0 });
    resolveTankMovement(
      [tBack],
      actionMap([{ tankId: 2, move: -1, bodyTurn: 0, turretTurn: 0, shoot: false }]),
      [],
    );
    expect(tBack.x).toBeCloseTo(-10 / 60, 12);
  });
});
