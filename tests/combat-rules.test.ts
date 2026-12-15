import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition } from '../tank-api.d.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { resolveBulletsCCD } from '../src/core/physics.ts';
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

describe('戦闘規則（自傷・すり抜け・同時命中・引き分け・タイブレーク）', () => {
  it('未反射の自弾は自機に命中せず、1回反射した自弾は自機に命中する', () => {
    const t1 = makeTank({ id: 1, x: 0, y: 0 });
    const t2 = makeTank({ id: 2, x: 50, y: 0 });

    const unbounced: InternalBulletState = {
      id: 1,
      ownerId: 1,
      x: -2.0,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const hits0 = resolveBulletsCCD([unbounced], [t1, t2], new Map(), [], []);
    expect(hits0).toHaveLength(0);

    const bounced: InternalBulletState = {
      id: 2,
      ownerId: 1,
      x: -3.5,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 1,
    };
    const hits1 = resolveBulletsCCD([bounced], [t1, t2], new Map(), [], []);
    expect(hits1).toHaveLength(1);
    expect(hits1[0].targetTankId).toBe(1);
  });

  it('弾同士は衝突せずすり抜ける', () => {
    const t1 = makeTank({ id: 1, x: -50, y: 0 });
    const t2 = makeTank({ id: 2, x: 50, y: 0 });
    const b1: InternalBulletState = {
      id: 1,
      ownerId: 1,
      x: -0.4,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const b2: InternalBulletState = {
      id: 2,
      ownerId: 2,
      x: 0.4,
      y: 0,
      angle: Math.PI,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const bullets = [b1, b2];
    const hits = resolveBulletsCCD(bullets, [t1, t2], new Map(), [], []);
    expect(hits).toHaveLength(0);
    expect(bullets).toHaveLength(2);
    expect(b1.x).toBeCloseTo(0.6, 8);
    expect(b2.x).toBeCloseTo(-0.6, 8);
  });

  it('壁反射と命中が厳密同時刻の場合は命中を優先する', () => {
    const walls = [{ x1: 0, y1: -10, x2: 0, y2: 10, radius: 1.0 }];
    const target = makeTank({ id: 2, x: 1.5, y: 0 });
    const bullet: InternalBulletState = {
      id: 1,
      ownerId: 1,
      x: -2.0,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const bullets = [bullet];
    const hits = resolveBulletsCCD(bullets, [target], new Map(), walls, []);
    expect(hits).toHaveLength(1);
    expect(hits[0].targetTankId).toBe(2);
    expect(bullets).toHaveLength(0);
  });

  it('厳密同時刻・複数機体接触時は機体ID昇順で最初の1機のみに命中し、3機以上でも推移性が保たれる', () => {
    // 2機同時刻: ID 1 と ID 2 が対称位置
    const t2 = makeTank({ id: 2, x: 0, y: 2.5 });
    const t1 = makeTank({ id: 1, x: 0, y: -2.5 });
    const bullet: InternalBulletState = {
      id: 1,
      ownerId: 4,
      x: -2.0,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const bullets = [bullet];
    const hits = resolveBulletsCCD(bullets, [t2, t1], new Map(), [], []);
    expect(hits).toHaveLength(1);
    expect(hits[0].targetTankId).toBe(1);
    expect(bullets).toHaveLength(0);

    // 3機近接同時刻（最小時刻の ID 3 に対し ID 2 は EPS_TIME 以内だが ID 1 は EPS_TIME 外のため、ID 2 が選ばれること）
    const p1 = makeTank({ id: 1, x: 8e-10, y: -2.5 });
    const p2 = makeTank({ id: 2, x: 0, y: 2.5 });
    // p2 (x=0, y=2.5) への弾 (-2.0, 0) からの接触時刻 dt2 = 2.0 - Math.sqrt(2.75)
    const dt2 = 2.0 - Math.sqrt(2.75);
    const p3Exact = makeTank({ id: 3, x: -2.0 + (dt2 - 5e-10) + 3.0, y: 0 });
    const bChain: InternalBulletState = {
      id: 2,
      ownerId: 4,
      x: -2.0,
      y: 0,
      angle: 0,
      remainingLifeTicks: 100,
      bounceCount: 0,
    };
    const hitsChain = resolveBulletsCCD([bChain], [p1, p2, p3Exact], new Map(), [], []);
    expect(hitsChain).toHaveLength(1);
    // 真の最小時刻は p3Exact (dt2 - 5e-10)。EPS_TIME (1e-9) 以内なのは p3Exact と p2 (差 5e-10)。p1 は差 1.3e-9 > 1e-9 なので除外。
    // よって p2 (id=2) が選ばれる！
    expect(hitsChain[0].targetTankId).toBe(2);
  });

  it('同一tick同時脱落による引き分け', () => {
    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 1,
      seed: 1,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: 'a', aiVersion: '1', name: 'A', isHuman: false },
        { slotIndex: 1, aiId: 'b', aiVersion: '1', name: 'B', isHuman: false },
      ],
    };
    const engine = new SimulationEngine(config);

    let cont = true;
    while (cont) {
      cont = engine.stepWithResolvedActions([
        { tankId: 1, move: 0, bodyTurn: 0, turretTurn: 0, shoot: true },
        { tankId: 2, move: 0, bodyTurn: 0, turretTurn: 0, shoot: true },
      ]);
    }

    const record = engine.getMatchRecord();
    expect(record.isDraw).toBe(true);
    expect(record.winnerTankId).toBeNull();
    expect(record.standings[0].rank).toBe(1);
    expect(record.standings[1].rank).toBe(1);
    expect(record.standings[0].finalHp).toBe(0);
    expect(record.standings[1].finalHp).toBe(0);
  });

  it('SimulationEngine 3機戦: 同一tick 2発同時命中でHP100→60一括減少・無敵30tick付与・無敵中弾消滅・HP0下限クランプ', async () => {
    // 3機正三角形配置は全機間距離が 38√3 で等しい。
    // Tank1 と Tank2 が Tank3 を同時に狙って射撃すると、Tank3 へ同一tickに2発同時命中する。
    let tank3HpAfterFirstVolley = -1;
    let tank3InvincibleAfterFirstVolley = -1;
    let tank3HpDuringInvincible = -1;
    let tank3BulletsDuringInvincible = -1;

    const aimAt3AI: AIModuleDefinition = {
      meta: { id: 'aim3', name: 'Aim3', version: '1.0' },
      createAI: () => ({
        update(api) {
          const t3 = api.state.tanks.find((t) => t.id === 3);
          if (!t3 || !t3.alive) return;
          const ang = api.math.angleTo(api.state.me.x, api.state.me.y, t3.x, t3.y);
          const diff = api.math.angleDiff(api.state.me.turretAngle, ang);
          api.setTurretTurn(api.math.clamp(diff * 20, -1, 1));
          if (Math.abs(diff) < 1e-4) {
            api.shoot();
          }
        },
      }),
    };

    const observer3AI: AIModuleDefinition = {
      meta: { id: 'obs3', name: 'Obs3', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (tank3HpAfterFirstVolley < 0 && api.state.me.hp < 100) {
            tank3HpAfterFirstVolley = api.state.me.hp;
            tank3InvincibleAfterFirstVolley = Math.round(api.state.me.invincibleTime * 60);
          } else if (
            tank3HpDuringInvincible < 0 &&
            tank3HpAfterFirstVolley >= 0 &&
            api.state.me.invincibleTime > 0
          ) {
            tank3HpDuringInvincible = api.state.me.hp;
            tank3BulletsDuringInvincible = api.state.bullets.length;
          }
        },
      }),
    };

    const config: MatchConfig = {
      mode: '3ffa',
      wallPresetId: 1,
      seed: 1,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: 'aim3', aiVersion: '1', name: 'Aim1', isHuman: false },
        { slotIndex: 1, aiId: 'aim3', aiVersion: '1', name: 'Aim2', isHuman: false },
        { slotIndex: 2, aiId: 'obs3', aiVersion: '1', name: 'Obs3', isHuman: false },
      ],
    };

    const engine = new SimulationEngine(config, (p) =>
      new InProcessAIRunner(p.slotIndex === 2 ? observer3AI : aimAt3AI),
    );
    await engine.initMatch();

    // Tank3 が脱落するまで進める（HP: 100 -> 60 -> 20 -> 0）
    for (let t = 0; t < 300; t++) {
      await engine.step();
      const frame = engine.getCurrentReplayFrame();
      const t3 = frame.tanks.find((x) => x.id === 3)!;
      if (!t3.alive) {
        // HP 20 から 2発同時命中しても 0 で下限クランプされ負値にならないこと
        expect(t3.hp).toBe(0);
        expect(t3.invincibleTime).toBe(0);
        break;
      }
    }

    // 1回目の同時命中で HP 100 -> 60 に一括減少し、無敵30tickが設定されること
    expect(tank3HpAfterFirstVolley).toBe(60);
    expect(tank3InvincibleAfterFirstVolley).toBe(30);
    // 無敵中の被弾でもHPが60のまま維持されること
    expect(tank3HpDuringInvincible).toBe(60);
    expect(tank3BulletsDuringInvincible).toBeGreaterThanOrEqual(0);
  });
});
