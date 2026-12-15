import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition, GameState } from '../tank-api.d.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import type { MatchConfig, ParticipantConfig } from '../src/core/types.ts';
import { NodeWorkerAIRunner } from '../src/runtime/nodeWorkerRunner.ts';

function makeParticipants(): ParticipantConfig[] {
  return [
    { slotIndex: 0, aiId: 'rand-a', aiVersion: '1.0', name: 'RandA', isHuman: false },
    { slotIndex: 1, aiId: 'rand-b', aiVersion: '1.0', name: 'RandB', isHuman: false },
  ];
}

describe('決定論的再現性・非開示情報遮断・試合間状態保持時のPRNG', () => {
  it('同一条件・同一シードで実行すると全tickの座標・HP・勝敗が完全に一致する', async () => {
    const randomAI: AIModuleDefinition = {
      meta: { id: 'rand', name: 'Rand', version: '1.0' },
      createAI: () => ({
        update(api) {
          api.setMove(api.random() * 2 - 1);
          api.setBodyTurn(api.random() * 2 - 1);
          api.setTurretTurn(api.random() * 2 - 1);
          if (api.random() < 0.2) api.shoot();
        },
      }),
    };

    const runOnce = async (seed: number) => {
      const config: MatchConfig = {
        mode: '1v1',
        wallPresetId: 4,
        seed,
        persistStateAcrossMatches: false,
        participants: makeParticipants(),
      };
      const engine = new SimulationEngine(config, () => new InProcessAIRunner(randomAI));
      return engine.runToCompletion();
    };

    const r1 = await runOnce(987654);
    const r2 = await runOnce(987654);
    const r3 = await runOnce(111111);

    expect(r1.ticksElapsed).toBe(r2.ticksElapsed);
    expect(r1.winnerTankId).toBe(r2.winnerTankId);
    expect(r1.standings).toEqual(r2.standings);
    expect(r1.inputLog.ticks).toEqual(r2.inputLog.ticks);

    // シードが異なれば入力ログも異なる
    expect(r1.inputLog.ticks).not.toEqual(r3.inputLog.ticks);
  }, 15000);

  it('非開示情報が一切含まれず、スナップショットはObject.freezeで改ざんできない', async () => {
    let capturedState: GameState | null = null;
    let mutateThrew = false;

    const inspectorAI: AIModuleDefinition = {
      meta: { id: 'inspector', name: 'Inspector', version: '1.0' },
      createAI: () => ({
        update(api) {
          if (api.state.tick === 1) {
            capturedState = api.state;
            try {
              (api.state.me as { hp: number }).hp = 9999;
            } catch {
              mutateThrew = true;
            }
          }
          api.shoot();
        },
      }),
    };

    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 2,
      seed: 42,
      persistStateAcrossMatches: false,
      participants: makeParticipants(),
    };
    const engine = new SimulationEngine(config, () => new InProcessAIRunner(inspectorAI));
    await engine.initMatch();
    await engine.step(); // tick 0 (shoot -> bullet spawned)
    await engine.step(); // tick 1 (capturedState)

    expect(capturedState).not.toBeNull();
    expect(mutateThrew).toBe(true);

    const state = capturedState!;
    // 他機に cooldown / invincibleTime が含まれないこと
    const enemy = state.tanks.find((t) => t.id !== state.me.id)!;
    expect('cooldown' in enemy).toBe(false);
    expect('invincibleTime' in enemy).toBe(false);

    // 弾に bounceCount / bounced が含まれないこと
    expect(state.bullets.length).toBeGreaterThan(0);
    const bullet = state.bullets[0];
    expect('bounceCount' in bullet).toBe(false);
    expect('bounced' in bullet).toBe(false);

    // state に wallPresetId / seed が含まれないこと
    expect('wallPresetId' in state).toBe(false);
    expect('seed' in state).toBe(false);
  });

  it('persistStateAcrossMatches=true でも各試合の api.random() は (matchSeed, slotIndex) で独立再初期化される', async () => {
    const match1Randoms: number[] = [];
    const match2Randoms: number[] = [];
    const seenCounts: number[] = [];

    const statefulAI: AIModuleDefinition = {
      meta: { id: 'stateful', name: 'Stateful', version: '1.0' },
      createAI: () => {
        let persistentMatchCounter = 0;
        return {
          setup() {
            persistentMatchCounter += 1;
            seenCounts.push(persistentMatchCounter);
          },
          update(api) {
            if (api.state.tick === 0) {
              const r = api.random();
              if (persistentMatchCounter === 1) match1Randoms.push(r);
              else match2Randoms.push(r);
            }
          },
        };
      },
    };

    const runner0 = new InProcessAIRunner(statefulAI);
    const runner1 = new InProcessAIRunner(statefulAI);

    const baseConfig: Omit<MatchConfig, 'seed'> = {
      mode: '1v1',
      wallPresetId: 1,
      persistStateAcrossMatches: true,
      participants: makeParticipants(),
    };

    // 同じ matchSeed=777 で2試合連続実行（状態は保持されるがPRNGは同一シードへ初期化）
    const e1 = new SimulationEngine({ ...baseConfig, seed: 777 }, (p) =>
      p.slotIndex === 0 ? runner0 : runner1,
    );
    await e1.initMatch();
    await e1.step();

    const e2 = new SimulationEngine({ ...baseConfig, seed: 777 }, (p) =>
      p.slotIndex === 0 ? runner0 : runner1,
    );
    await e2.initMatch();
    await e2.step();

    // 状態保持が効いているためカウンタが 1 -> 2 へ増加
    expect(seenCounts).toEqual([1, 1, 2, 2]);
    // 同じ試合シード777なので乱数系列は完全一致（かつスロット0と1では異なる）
    expect(match1Randoms).toEqual(match2Randoms);
    expect(match1Randoms[0]).not.toBe(match1Randoms[1]);
  });

  it('InProcessAIRunner と NodeWorkerAIRunner で同一条件・同一シードの試合結果が完全一致する', async () => {
    const botFactory = () => ({
      update(api: Parameters<import('../tank-api.d.ts').TankAI['update']>[0]) {
        const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
        if (!enemy) return;
        const ray = api.math.raycastWalls(api.state.me.x, api.state.me.y, api.state.me.turretAngle, 80, 0.5);
        const ang = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
        const diff = api.math.angleDiff(api.state.me.turretAngle, ang);
        api.setTurretTurn(api.math.clamp(diff * 6, -1, 1));
        api.setBodyTurn(api.random() * 2 - 1);
        api.setMove(ray && ray.distance < 10 ? -0.5 : 0.8);
        if (Math.abs(diff) < 0.2) api.shoot();
      },
    });
    const botSource = `() => ({
      update(api) {
        const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
        if (!enemy) return;
        const ray = api.math.raycastWalls(api.state.me.x, api.state.me.y, api.state.me.turretAngle, 80, 0.5);
        const ang = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
        const diff = api.math.angleDiff(api.state.me.turretAngle, ang);
        api.setTurretTurn(api.math.clamp(diff * 6, -1, 1));
        api.setBodyTurn(api.random() * 2 - 1);
        api.setMove(ray && ray.distance < 10 ? -0.5 : 0.8);
        if (Math.abs(diff) < 0.2) api.shoot();
      }
    })`;

    const aiDef: AIModuleDefinition = {
      meta: { id: 'cross', name: 'Cross', version: '1.0' },
      createAI: botFactory,
    };

    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 4,
      seed: 20261215,
      persistStateAcrossMatches: false,
      participants: makeParticipants(),
    };

    const inProcEngine = new SimulationEngine(config, () => new InProcessAIRunner(aiDef));
    const rInProc = await inProcEngine.runToCompletion();

    const workerEngine = new SimulationEngine(
      config,
      (p) => new NodeWorkerAIRunner(p.aiId, botSource),
    );
    let rWorker;
    try {
      rWorker = await workerEngine.runToCompletion();
    } finally {
      await workerEngine.disposeRunners();
    }

    expect(rWorker.ticksElapsed).toBe(rInProc.ticksElapsed);
    expect(rWorker.winnerTankId).toBe(rInProc.winnerTankId);
    expect(rWorker.standings).toEqual(rInProc.standings);
    expect(rWorker.inputLog.ticks).toEqual(rInProc.inputLog.ticks);
  }, 15000);
});
