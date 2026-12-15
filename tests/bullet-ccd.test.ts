import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition, WallSegment } from '../tank-api.d.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { resolveBulletsCCD, resolveShotSpawn } from '../src/core/physics.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import type { InternalBulletState, InternalTankState, MatchConfig } from '../src/core/types.ts';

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

describe('弾のCCD・反射・壁接触射撃・密着射撃', () => {
  it('外周壁および内部壁（側面と両端半円・斜め入射）で法線反射し、弾速1.0/tickを維持する', () => {
    const walls: WallSegment[] = [{ x1: 0, y1: -5, x2: 0, y2: 5, radius: 1.0 }];
    const tanks = [makeTank({ id: 1, x: -50, y: 0 }), makeTank({ id: 2, x: 50, y: 0 })];

    // 1. 内部壁の側面（x=1.5）へ左向きに斜め衝突
    const b1: InternalBulletState = {
      id: 1,
      ownerId: 2,
      x: 2.0,
      y: 0,
      angle: (3 * Math.PI) / 4,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const hits1 = resolveBulletsCCD([b1], tanks, new Map(), walls, []);
    expect(hits1).toHaveLength(0);
    expect(b1.bounceCount).toBe(1);
    expect(b1.angle).toBeCloseTo(Math.PI / 4, 8);
    expect(b1.x).toBeGreaterThan(1.5);

    // 2. 内部壁の上端半円（中心(0,5), 膨張半径1.5）へ斜め左下入射（45度点へ）
    const nx = Math.SQRT1_2;
    const ny = Math.SQRT1_2;
    const b2: InternalBulletState = {
      id: 2,
      ownerId: 2,
      x: 0 + nx * 1.8,
      y: 5 + ny * 1.8,
      angle: Math.PI, // 左向きに飛ぶと45度付近の半円に斜め衝突
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    resolveBulletsCCD([b2], tanks, new Map(), walls, []);
    expect(b2.bounceCount).toBe(1);
    expect(b2.angle).toBeGreaterThan(0); // 上向き成分を持って反射

    // 3. 外周壁（x=79.5）での反射
    const b3: InternalBulletState = {
      id: 3,
      ownerId: 1,
      x: 79.0,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    resolveBulletsCCD([b3], tanks, new Map(), [], []);
    expect(b3.bounceCount).toBe(1);
    expect(b3.angle).toBeCloseTo(Math.PI, 8);
    expect(b3.x).toBeCloseTo(79.0, 6);
  });

  it('壁端円を平行に接線かすりする弾は偽反射せず bounceCount === 0 のまま直進する', () => {
    const walls: WallSegment[] = [{ x1: 0, y1: 0, x2: 10, y2: 0, radius: 1.0 }];
    const tanks = [makeTank({ id: 1, x: -50, y: 0 }), makeTank({ id: 2, x: 50, y: 0 })];

    const bullet: InternalBulletState = {
      id: 1,
      ownerId: 1,
      x: -0.2,
      y: 1.5, // 膨張半径1.5の上端に厳密平行
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    resolveBulletsCCD([bullet], tanks, new Map(), walls, []);
    expect(bullet.bounceCount).toBe(0);
    expect(bullet.x).toBeCloseTo(0.8, 10);
    expect(bullet.y).toBeCloseTo(1.5, 10);
    expect(bullet.angle).toBe(0);
  });

  it('コーナーで1tick内に複数回の壁反射が連続処理される', () => {
    const tanks = [makeTank({ id: 1, x: -50, y: 0 }), makeTank({ id: 2, x: 50, y: 0 })];
    const b: InternalBulletState = {
      id: 1,
      ownerId: 1,
      x: 79.2,
      y: 44.2,
      angle: Math.PI / 4,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    resolveBulletsCCD([b], tanks, new Map(), [], []);
    expect(b.bounceCount).toBe(2);
    expect(b.angle).toBeCloseTo((-3 * Math.PI) / 4, 8);
    expect(b.x).toBeLessThanOrEqual(79.5);
    expect(b.y).toBeLessThanOrEqual(44.5);
  });

  it('壁接触時の垂直・斜め射撃（内部壁・外周壁）は交点反射により即時自傷・スタックなし、壁を外れれば通常生成される', () => {
    // 1. 外周右壁接触時の垂直射撃 → 即時自傷
    const shooterBoundary = makeTank({ id: 1, x: 77.5, y: 0, turretAngle: 0 });
    const resB = resolveShotSpawn(shooterBoundary, 1, [shooterBoundary], []);
    expect(resB.spawnedBullet).toBeNull();
    expect(resB.immediateHit?.targetTankId).toBe(1);

    // 2. 内部壁 (x=0, y∈[-20, 20], 半径1.0) に密着 (x=-3.5, y=0) した状態での斜め射撃 (角度 -0.3 rad)
    // 距離2.0 / cos(-0.3) ≈ 2.09 < 3.0 で内部壁側面と交差反射し、自機中心から距離 < 3.0 のため即時自傷
    const walls: WallSegment[] = [{ x1: 0, y1: -20, x2: 0, y2: 20, radius: 1.0 }];
    const shooterInternal = makeTank({ id: 1, x: -3.5, y: 0, turretAngle: -0.3 });
    const resI = resolveShotSpawn(shooterInternal, 2, [shooterInternal], walls);
    expect(resI.spawnedBullet).toBeNull();
    expect(resI.immediateHit?.targetTankId).toBe(1);

    // 3. 同じ密着位置 (x=-3.5, y=0) から壁をギリギリ外れる斜め角（上向き 1.2 rad）なら壁に当たらず通常生成
    const shooterClear = makeTank({ id: 1, x: -3.5, y: 0, turretAngle: 1.2 });
    const resClear = resolveShotSpawn(shooterClear, 3, [shooterClear], walls);
    expect(resClear.immediateHit).toBeNull();
    expect(resClear.spawnedBullet).not.toBeNull();
    expect(resClear.spawnedBullet!.bounceCount).toBe(0);
  });

  it('他機体密着時の射撃は時刻0即時命中となり、SimulationEngine上でダメージとクールタイムが適用される', async () => {
    const shooter = makeTank({ id: 1, x: 0, y: 0, turretAngle: 0 });
    const enemy = makeTank({ id: 2, x: 5.0, y: 0 });
    const res = resolveShotSpawn(shooter, 1, [shooter, enemy], []);
    expect(res.spawnedBullet).toBeNull();
    expect(res.immediateHit).toEqual({
      bulletId: 1,
      shooterTankId: 1,
      targetTankId: 2,
    });

    // SimulationEngine経由で2機を接近させて密着射撃を確認
    const rushShootAI: AIModuleDefinition = {
      meta: { id: 'rush', name: 'Rush', version: '1.0' },
      createAI: () => ({
        update(api) {
          const me = api.state.me;
          const other = api.state.tanks.find((t) => t.id !== me.id)!;
          const d = api.math.distance(me.x, me.y, other.x, other.y);
          if (d > 5.05) {
            api.setMove(1);
          } else {
            api.setMove(0);
            api.shoot();
          }
        },
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 1,
      seed: 1,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: 'rush', aiVersion: '1', name: 'Rush', isHuman: false },
        { slotIndex: 1, aiId: 'idle', aiVersion: '1', name: 'Idle', isHuman: false },
      ],
    };
    const engine = new SimulationEngine(config, (p) =>
      new InProcessAIRunner(p.slotIndex === 0 ? rushShootAI : idleAI),
    );
    const rec = await engine.runToCompletion();
    expect(rec.winnerTankId).toBe(1);
    expect(rec.standings[1].finalHp).toBe(0);
  });
});
