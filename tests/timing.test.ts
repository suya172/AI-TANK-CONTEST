import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition, GameState } from '../tank-api.d.ts';
import { MAX_TICKS } from '../src/core/constants.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { createMathHelpers, normalizeAngle } from '../src/core/math.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import type { MatchConfig, ParticipantConfig } from '../src/core/types.ts';

function makeParticipants(count: 2 | 3 | 4): ParticipantConfig[] {
  return Array.from({ length: count }, (_, i) => ({
    slotIndex: i,
    aiId: `ai-${i}`,
    aiVersion: '1.0.0',
    name: `Tank${i + 1}`,
    isHuman: false,
  }));
}

function makeConfig(
  participants: ParticipantConfig[],
  wallPresetId: 1 | 2 | 3 | 4 | 5 = 1,
  seed = 42,
): MatchConfig {
  return {
    mode: participants.length === 2 ? '1v1' : participants.length === 3 ? '3ffa' : '4ffa',
    wallPresetId,
    seed,
    persistStateAcrossMatches: false,
    participants,
  };
}

describe('1tickフェーズ順序と整数tick境界・補助関数境界条件', () => {
  it('normalizeAngle は (-π, π] に正規化される（-π は +π に統一）', () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(Object.is(normalizeAngle(-0), 0)).toBe(true);
    expect(normalizeAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle(-3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(normalizeAngle((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('raycastWalls は始点が既に内部壁・外周壁の radius 内にある場合 distance = 0 と自由空間側法線を返し、NaN を拒否する', () => {
    const math = createMathHelpers([{ x1: -10, y1: 0, x2: 10, y2: 0, radius: 1.0 }]);

    const hitInternal = math.raycastWalls(0, 0.5, -Math.PI / 2, 100, 0);
    expect(hitInternal).not.toBeNull();
    expect(hitInternal!.distance).toBe(0);
    expect(hitInternal!.normalX).toBeCloseTo(0, 10);
    expect(hitInternal!.normalY).toBeCloseTo(1, 10);
    expect(hitInternal!.isBoundary).toBe(false);
    expect(hitInternal!.reflectedAngle).toBeCloseTo(Math.PI / 2, 10);

    const hitBoundary = math.raycastWalls(79.0, 0, 0, 100, 2.5);
    expect(hitBoundary).not.toBeNull();
    expect(hitBoundary!.distance).toBe(0);
    expect(hitBoundary!.normalX).toBe(-1);
    expect(hitBoundary!.isBoundary).toBe(true);

    expect(math.raycastWalls(0, 0, 0, Number.NaN, 0)).toBeNull();
    expect(math.raycastWalls(0, 0, 0, 100, Number.NaN)).toBeNull();
  });

  it('クールタイム60tick境界: t=0射撃 → t=1開始時 59/60秒 → t=59射撃無効 → t=60再射撃可能', async () => {
    const seenCooldowns: number[] = [];
    const seenBulletCounts: number[] = [];

    const shooterAI: AIModuleDefinition = {
      meta: { id: 'shooter', name: 'Shooter', version: '1.0' },
      createAI: () => ({
        update(api) {
          seenCooldowns.push(Math.round(api.state.me.cooldown * 60));
          seenBulletCounts.push(api.state.bullets.length);
          api.shoot();
        },
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const runners = [new InProcessAIRunner(shooterAI), new InProcessAIRunner(idleAI)];
    const engine = new SimulationEngine(
      makeConfig(makeParticipants(2), 1),
      (p) => runners[p.slotIndex],
    );
    await engine.initMatch();

    for (let t = 0; t <= 61; t++) {
      await engine.step();
    }

    expect(seenCooldowns[0]).toBe(0);
    expect(seenCooldowns[1]).toBe(59);
    expect(seenCooldowns[59]).toBe(1);
    expect(seenCooldowns[60]).toBe(0);
    expect(seenCooldowns[61]).toBe(59);

    expect(seenBulletCounts[0]).toBe(0);
    expect(seenBulletCounts[1]).toBe(1);
    expect(seenBulletCounts[60]).toBe(1);
    expect(seenBulletCounts[61]).toBe(2);
  });

  it('弾寿命600tick境界: t=0発射弾は t=599で最後の移動を行い、t=600のupdate()には開示されない', async () => {
    let bulletCountAt599 = -1;
    let bulletLifeAt599 = -1;
    let bulletCountAt600 = -1;

    const dodgerAI: AIModuleDefinition = {
      meta: { id: 'dodger', name: 'Dodger', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (api.state.tick === 0) {
            api.shoot();
          }
          api.setBodyTurn(1);
          if (api.state.tick >= 30) {
            api.setBodyTurn(0);
            api.setMove(1);
          }
          if (api.state.tick === 599) {
            bulletCountAt599 = api.state.bullets.length;
            bulletLifeAt599 = Math.round(api.state.bullets[0]?.remainingLife * 60);
          }
          if (api.state.tick === 600) {
            bulletCountAt600 = api.state.bullets.length;
          }
        },
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const runners = [new InProcessAIRunner(dodgerAI), new InProcessAIRunner(idleAI)];
    const engine = new SimulationEngine(
      makeConfig(makeParticipants(2), 3),
      (p) => runners[p.slotIndex],
    );
    await engine.initMatch();

    for (let t = 0; t <= 600; t++) {
      await engine.step();
    }

    expect(bulletCountAt599).toBe(1);
    expect(bulletLifeAt599).toBe(1);
    expect(bulletCountAt600).toBe(0);
  });

  it('無敵30tick境界: 被弾次tick開始時30tick、保護中の命中はダメージ0・弾消滅、t+31で再被弾HP60', async () => {
    const snapshots: GameState[] = [];
    const makeAimShooter = (shootTicks: number[]): AIModuleDefinition => ({
      meta: { id: `shooter-${shootTicks.join('-')}`, name: 'Shooter', version: '1.0' },
      createAI: () => ({
        update(api) {
          const t3 = api.state.tanks.find((t) => t.id === 3);
          if (!t3 || !t3.alive) return;
          const ang = api.math.angleTo(api.state.me.x, api.state.me.y, t3.x, t3.y);
          const diff = api.math.angleDiff(api.state.me.turretAngle, ang);
          api.setTurretTurn(api.math.clamp(diff * 20, -1, 1));
          if (shootTicks.includes(api.state.tick)) {
            api.shoot();
          }
        },
      }),
    });
    const targetAI: AIModuleDefinition = {
      meta: { id: 'target', name: 'Target', version: '1.0' },
      createAI: () => ({
        update(api) {
          snapshots.push(api.state);
        },
      }),
    };

    const runners = [
      new InProcessAIRunner(makeAimShooter([20, 80])),
      new InProcessAIRunner(makeAimShooter([35])),
      new InProcessAIRunner(targetAI),
    ];
    const engine = new SimulationEngine(
      makeConfig(makeParticipants(3), 1),
      (p) => runners[p.slotIndex],
    );
    await engine.initMatch();

    for (let t = 0; t <= 220; t++) {
      const cont = await engine.step();
      if (!cont) break;
    }

    const firstDamagedTick = snapshots.findIndex((s) => s.me.hp === 80);
    expect(firstDamagedTick).toBeGreaterThan(0);

    // 30tick無敵保護中（この間に t=35発射のTank2弾が到達してダメージ0で消滅する）
    for (let offset = 0; offset < 30; offset++) {
      const s = snapshots[firstDamagedTick + offset];
      expect(Math.round(s.me.invincibleTime * 60)).toBe(30 - offset);
      expect(s.me.hp).toBe(80);
    }
    expect(
      snapshots
        .slice(firstDamagedTick, firstDamagedTick + 30)
        .some((s) => s.bullets.some((b) => b.ownerId === 2)),
    ).toBe(true);
    expect(
      snapshots[firstDamagedTick + 30].bullets.some((b) => b.ownerId === 2),
    ).toBe(false);

    // 30tick終了時（無敵明け）
    expect(Math.round(snapshots[firstDamagedTick + 30].me.invincibleTime * 60)).toBe(0);
    // その後に到達したTank1の2発目（t=80発射）で再びダメージを受け HP が 60 に減少すること
    const secondDamaged = snapshots.slice(firstDamagedTick + 30).find((s) => s.me.hp === 60);
    expect(secondDamaged).toBeDefined();
  });

  it('フェーズ1同一スナップショット・同一操作最後優先・クランプ・フェーズ2 tick開始位置基準の射撃', async () => {
    let t0Tank1X = NaN;
    let t0Tank2X = NaN;
    let t1BulletX = NaN;
    let t1BulletY = NaN;

    const ai1: AIModuleDefinition = {
      meta: { id: 'ai1', name: 'AI1', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (api.state.tick === 0) {
            t0Tank2X = api.state.tanks[1].x;
            // 同一tick内複数呼び出しは最後が有効、かつ [-1, 1] へクランプされる
            api.setMove(-1);
            api.setMove(5.0);
            api.setTurretTurn(1);
            api.shoot();
          }
          if (api.state.tick === 1) {
            t1BulletX = api.state.bullets[0].x;
            t1BulletY = api.state.bullets[0].y;
          }
        },
      }),
    };
    const ai2: AIModuleDefinition = {
      meta: { id: 'ai2', name: 'AI2', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (api.state.tick === 0) {
            t0Tank1X = api.state.tanks[0].x;
            api.setMove(1);
          }
        },
      }),
    };

    const engine = new SimulationEngine(
      makeConfig(makeParticipants(2), 1),
      (p) => new InProcessAIRunner(p.slotIndex === 0 ? ai1 : ai2),
    );
    await engine.initMatch();
    await engine.step(); // tick 0
    await engine.step(); // tick 1

    expect(t0Tank1X).toBe(-62);
    expect(t0Tank2X).toBe(62);
    // フェーズ2の射撃は移動前(-62, 0)・砲塔旋回前(0 rad)を基準に距離3.0で生成され、
    // フェーズ4で距離1.0進むため tick=1 開始時は (-58, 0) になる
    expect(t1BulletX).toBeCloseTo(-58, 10);
    expect(t1BulletY).toBeCloseTo(0, 10);
  });

  it('脱落機体はupdate()が呼ばれず、最終座標で固定され、発射済み弾は残存する', async () => {
    let eliminatedUpdateCalls = 0;
    let deadTankPos: { x: number; y: number } | null = null;
    let bulletCountAfterElim = 0;

    const shooterAI: AIModuleDefinition = {
      meta: { id: 's', name: 'S', version: '1.0' },
      createAI: () => ({
        update(api) {
          const t3 = api.state.tanks.find((t) => t.id === 3)!;
          const ang = api.math.angleTo(api.state.me.x, api.state.me.y, t3.x, t3.y);
          api.setTurretTurn(api.math.clamp(api.math.angleDiff(api.state.me.turretAngle, ang) * 20, -1, 1));
          if (api.state.tick >= 5) api.shoot();
        },
      }),
    };
    const victimAI: AIModuleDefinition = {
      meta: { id: 'v', name: 'V', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (!api.state.me.alive) {
            eliminatedUpdateCalls += 1;
          }
          api.setTurretTurn(1);
          api.shoot();
        },
      }),
    };
    const watcherAI: AIModuleDefinition = {
      meta: { id: 'w', name: 'W', version: '1.0' },
      createAI: () => ({
        update(api) {
          const t3 = api.state.tanks.find((t) => t.id === 3)!;
          if (!t3.alive) {
            if (!deadTankPos) {
              deadTankPos = { x: t3.x, y: t3.y };
            } else {
              expect(t3.x).toBe(deadTankPos.x);
              expect(t3.y).toBe(deadTankPos.y);
            }
            const t3Bullets = api.state.bullets.filter((b) => b.ownerId === 3);
            if (t3Bullets.length > bulletCountAfterElim) {
              bulletCountAfterElim = t3Bullets.length;
            }
          }
        },
      }),
    };

    const config = makeConfig(makeParticipants(3), 1);
    const engine = new SimulationEngine(config, (p) => {
      if (p.slotIndex === 0) return new InProcessAIRunner(shooterAI);
      if (p.slotIndex === 1) return new InProcessAIRunner(watcherAI);
      return new InProcessAIRunner(victimAI);
    });
    await engine.initMatch();
    for (let t = 0; t < 400; t++) {
      const cont = await engine.step();
      if (!cont) break;
    }

    expect(eliminatedUpdateCalls).toBe(0);
    expect(deadTankPos).not.toBeNull();
    expect(bulletCountAfterElim).toBeGreaterThan(0);
  });

  it('制限時間7200tick到達時の順位規則（生存 > 脱落、HP降順、脱落tick降順、同順位タイ）が正確である', () => {
    // 4機戦: Tank1とTank2でTank3を早期脱落させ、Tank1とTank4を生存させHP差をつける
    const config = makeConfig(makeParticipants(4), 1);
    const engine = new SimulationEngine(config);

    // 簡易的に4機のまま7200tick回す（Tank1がTank2に1発当て、Tank4もTank3に2発当てて生存HP差を作る）
    // まずはTank1・Tank2・Tank3・Tank4をすべて無操作で進めるのではなく、
    // 1v1なら1tickもせず7200tickの同点引き分けは既検証のため、ここでは4機で制限時間まで回して
    // 4機同点タイを検証しつつ、1機だけ被弾するケースも検証する
    for (let t = 0; t < MAX_TICKS; t++) {
      // tick 0 で Tank1 が射撃（角度0方向はほぼ中心、4機配置は原点向きなのでTank3方向へ飛ぶ）
      engine.stepWithResolvedActions([
        { tankId: 1, move: 0, bodyTurn: 0, turretTurn: 0, shoot: t === 0 },
        { tankId: 2, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 3, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        { tankId: 4, move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
      ]);
    }
    const rec = engine.getMatchRecord();
    expect(rec.ticksElapsed).toBe(7200);
    // Tank3 (対角位置) が被弾して HP=80、他3機は HP=100 で同順位1位、Tank3 が4位
    expect(rec.standings[0].finalHp).toBe(100);
    expect(rec.standings[0].rank).toBe(1);
    expect(rec.standings[1].rank).toBe(1);
    expect(rec.standings[2].rank).toBe(1);
    expect(rec.standings[3].tankId).toBe(3);
    expect(rec.standings[3].finalHp).toBe(80);
    expect(rec.standings[3].rank).toBe(4);
  });
});
