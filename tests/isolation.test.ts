import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition } from '../tank-api.d.ts';
import { GAME_CONSTANTS } from '../src/core/constants.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import { buildGameStateSnapshot } from '../src/core/snapshot.ts';
import type { MatchConfig, ParticipantConfig } from '../src/core/types.ts';
import { NodeWorkerAIRunner } from '../src/runtime/nodeWorkerRunner.ts';
import { extractWorkerTickPayload } from '../src/runtime/protocol.ts';
import { WorkerAISession } from '../src/runtime/workerSession.ts';

function makeParticipants(): ParticipantConfig[] {
  return [
    { slotIndex: 0, aiId: 'faulty', aiVersion: '1.0', name: 'Faulty', isHuman: false },
    { slotIndex: 1, aiId: 'idle', aiVersion: '1.0', name: 'Idle', isHuman: false },
  ];
}

function makeConfig(overrides?: Partial<MatchConfig>): MatchConfig {
  return {
    mode: '1v1',
    wallPresetId: 1,
    seed: 123,
    persistStateAcrossMatches: false,
    participants: makeParticipants(),
    ...overrides,
  };
}

describe('隔離実行・通常例外ハンドリング・タイムアウト強制終了', () => {
  it('setup() 内の操作指定（setMove / setBodyTurn / setTurretTurn / shoot）は無効（no-op）である', async () => {
    const setupMoveAI: AIModuleDefinition = {
      meta: { id: 'setup-move', name: 'SetupMove', version: '1.0' },
      createAI: () => ({
        setup(api) {
          api.setMove(1);
          api.setBodyTurn(1);
          api.setTurretTurn(1);
          api.shoot();
        },
        update() {},
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const engine = new SimulationEngine(makeConfig(), (p) =>
      new InProcessAIRunner(p.slotIndex === 0 ? setupMoveAI : idleAI),
    );
    await engine.initMatch();
    await engine.step();

    const rec = engine.getMatchRecord();
    expect(rec.errors).toHaveLength(0);
    expect(rec.inputLog.ticks[0].actions[0]).toMatchObject({
      move: 0,
      bodyTurn: 0,
      turretTurn: 0,
      shoot: false,
    });
  });

  it('setup() の通常例外はエラーログに記録され、update() は通常どおり実行される', async () => {
    let updateCalled = false;
    const setupThrowAI: AIModuleDefinition = {
      meta: { id: 'setup-throw', name: 'SetupThrow', version: '1.0' },
      createAI: () => ({
        setup() {
          throw new Error('setup failed intentionally');
        },
        update(api) {
          updateCalled = true;
          api.setMove(1);
        },
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const engine = new SimulationEngine(makeConfig(), (p) =>
      new InProcessAIRunner(p.slotIndex === 0 ? setupThrowAI : idleAI),
    );
    await engine.initMatch();
    await engine.step();

    const record = engine.getMatchRecord();
    expect(updateCalled).toBe(true);
    expect(record.errors).toHaveLength(1);
    expect(record.errors[0]).toMatchObject({
      tankId: 1,
      tick: 0,
      type: 'setup_error',
      message: 'setup failed intentionally',
    });
  });

  it('update() の通常例外（throw / NaN / ±Infinity / 非数値）は全操作0リセット、AI内部変数は維持される', async () => {
    let internalStateValue = 0;

    const faultyUpdateAI: AIModuleDefinition = {
      meta: { id: 'faulty-update', name: 'FaultyUpdate', version: '1.0' },
      createAI: () => ({
        update(api) {
          internalStateValue += 1;
          if (api.state.tick === 0) {
            api.setMove(1);
            api.setBodyTurn(0.5);
          } else if (api.state.tick === 1) {
            api.setMove(1);
            api.shoot();
            throw new Error('boom at tick 1');
          } else if (api.state.tick === 2) {
            api.setMove(Number.NaN);
          } else if (api.state.tick === 3) {
            api.setTurretTurn(-Infinity);
          } else if (api.state.tick === 4) {
            api.setBodyTurn('bad' as unknown as number);
          } else if (api.state.tick === 5) {
            api.setBodyTurn(-1);
          }
        },
      }),
    };
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0' },
      createAI: () => ({ update() {} }),
    };

    const engine = new SimulationEngine(makeConfig(), (p) =>
      new InProcessAIRunner(p.slotIndex === 0 ? faultyUpdateAI : idleAI),
    );
    await engine.initMatch();
    for (let t = 0; t < 6; t++) {
      await engine.step();
    }

    const record = engine.getMatchRecord();
    expect(internalStateValue).toBe(6);
    expect(record.errors).toHaveLength(4);
    expect(record.errors.map((e) => e.tick)).toEqual([1, 2, 3, 4]);
    expect(record.errors.every((e) => e.type === 'runtime_error')).toBe(true);

    for (const t of [1, 2, 3, 4]) {
      expect(record.inputLog.ticks[t].actions[0]).toMatchObject({
        move: 0,
        bodyTurn: 0,
        turretTurn: 0,
        shoot: false,
      });
    }
    expect(record.inputLog.ticks[5].actions[0]).toMatchObject({
      move: 0,
      bodyTurn: -1,
      turretTurn: 0,
      shoot: false,
    });
  });

  it('WorkerAISession 単体: setup無効化・通常例外時の状態維持・0リセット・非開示遮断が一致する', () => {
    const session = new WorkerAISession();
    const state0 = buildGameStateSnapshot(
      0,
      1,
      [
        {
          id: 1, slotIndex: 0, aiId: 'a', aiVersion: '1', name: 'A', isHuman: false,
          x: -62, y: 0, hp: 100, bodyAngle: 0, turretAngle: 0, alive: true,
          eliminatedTick: null, cooldownTicks: 0, invincibleTicks: 0,
          heldMove: 0, heldBodyTurn: 0, heldTurretTurn: 0,
        },
        {
          id: 2, slotIndex: 1, aiId: 'b', aiVersion: '1', name: 'B', isHuman: false,
          x: 62, y: 0, hp: 100, bodyAngle: Math.PI, turretAngle: Math.PI, alive: true,
          eliminatedTick: null, cooldownTicks: 0, invincibleTicks: 0,
          heldMove: 0, heldBodyTurn: 0, heldTurretTurn: 0,
        },
      ],
      [],
      [],
    );

    const setupRes = session.handleMessage({
      reqId: 1,
      type: 'setup',
      aiId: 'test',
      aiFactorySource: `() => { let count = 0; return { setup(api) { api.setMove(1); }, update(api) { count++; if (count === 1) throw new Error('err1'); api.setMove(count * 0.1); } }; }`,
      tankId: 1,
      slotIndex: 0,
      matchSeed: 42,
      persistStateAcrossMatches: false,
      walls: [],
      constants: GAME_CONSTANTS,
      tankMetas: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }],
      initialTick: extractWorkerTickPayload(state0),
    });
    expect(setupRes.type).toBe('setup_result');
    expect(setupRes.error).toBeUndefined();

    const u1 = session.handleMessage({
      reqId: 2,
      type: 'update',
      tickData: extractWorkerTickPayload(state0),
    });
    expect(u1.type === 'update_result' && u1.error?.type).toBe('runtime_error');
    expect(u1.type === 'update_result' && u1.resetHeldControls).toBe(true);

    const u2 = session.handleMessage({
      reqId: 3,
      type: 'update',
      tickData: extractWorkerTickPayload(state0),
    });
    expect(u2.type === 'update_result' && u2.error).toBeUndefined();
    expect(u2.type === 'update_result' && u2.controls.move).toBeCloseTo(0.2, 10);
  });

  it('NodeWorkerAIRunner: 通常例外（throw/NaN）時はWorkerを終了せず内部変数を維持して続行する', async () => {
    const exceptionThenRecoverFactory = `() => {
      let calls = 0;
      return {
        update(api) {
          calls += 1;
          if (api.state.tick === 0) {
            api.setMove(1);
            throw new Error('worker runtime err');
          }
          if (api.state.tick === 1) {
            api.setMove(Number.NaN);
          }
          if (api.state.tick === 2) {
            api.setMove(calls * 0.25);
          }
        }
      };
    }`;
    const idleFactory = `() => ({ update() {} })`;

    const runner0 = new NodeWorkerAIRunner('exc', exceptionThenRecoverFactory);
    const runner1 = new NodeWorkerAIRunner('idle', idleFactory);
    const engine = new SimulationEngine(makeConfig(), (p) =>
      p.slotIndex === 0 ? runner0 : runner1,
    );

    try {
      await engine.initMatch();
      await engine.step();
      await engine.step();
      await engine.step();

      const rec = engine.getMatchRecord();
      expect(runner0.isTerminated()).toBe(false);
      expect(rec.errors).toHaveLength(2);
      expect(rec.errors[0].type).toBe('runtime_error');
      expect(rec.errors[1].type).toBe('runtime_error');
      expect(rec.inputLog.ticks[0].actions[0].move).toBe(0);
      expect(rec.inputLog.ticks[1].actions[0].move).toBe(0);
      // 3回目の呼び出し (calls === 3) で 0.75 が返ること＝内部状態維持の証明
      expect(rec.inputLog.ticks[2].actions[0].move).toBeCloseTo(0.75, 10);
    } finally {
      await engine.disposeRunners();
    }
  });

  it('NodeWorkerAIRunner: update() 無限ループはタイムアウトで強制終了され、残余tickは無操作で続行する', async () => {
    const loopFactory = `() => ({
      update(api) {
        if (api.state.tick === 1) {
          while (true) {}
        }
        api.setMove(1);
      }
    })`;
    const idleFactory = `() => ({ update() {} })`;

    const runner0 = new NodeWorkerAIRunner('loop', loopFactory);
    const runner1 = new NodeWorkerAIRunner('idle', idleFactory);

    const engine = new SimulationEngine(
      makeConfig({ setupTimeoutMs: 500, updateTimeoutMs: 40 }),
      (p) => (p.slotIndex === 0 ? runner0 : runner1),
    );

    try {
      await engine.initMatch();
      for (let t = 0; t < 5; t++) {
        await engine.step();
      }

      const record = engine.getMatchRecord();
      expect(runner0.isTerminated()).toBe(true);
      expect(runner1.isTerminated()).toBe(false);
      expect(record.errors).toHaveLength(1);
      expect(record.errors[0]).toMatchObject({
        tankId: 1,
        tick: 1,
        type: 'timeout',
      });
      expect(record.inputLog.ticks[0].actions[0].move).toBe(1);
      for (const t of [1, 2, 3, 4]) {
        expect(record.inputLog.ticks[t].actions[0]).toMatchObject({
          move: 0,
          bodyTurn: 0,
          turretTurn: 0,
          shoot: false,
        });
      }
    } finally {
      await engine.disposeRunners();
    }
  });

  it('NodeWorkerAIRunner: setup() 無限ループもタイムアウトで強制終了され、残余tickは無操作で続行する', async () => {
    const setupLoopFactory = `() => ({
      setup() { while (true) {} },
      update(api) { api.setMove(1); }
    })`;
    const idleFactory = `() => ({ update() {} })`;

    const runner0 = new NodeWorkerAIRunner('setup-loop', setupLoopFactory);
    const runner1 = new NodeWorkerAIRunner('idle', idleFactory);

    const engine = new SimulationEngine(
      makeConfig({ setupTimeoutMs: 200, updateTimeoutMs: 40 }),
      (p) => (p.slotIndex === 0 ? runner0 : runner1),
    );

    try {
      await engine.initMatch();
      await engine.step();
      await engine.step();

      const record = engine.getMatchRecord();
      expect(runner0.isTerminated()).toBe(true);
      expect(record.errors).toHaveLength(1);
      expect(record.errors[0]).toMatchObject({
        tankId: 1,
        tick: 0,
        type: 'timeout',
      });
      expect(record.inputLog.ticks[0].actions[0].move).toBe(0);
      expect(record.inputLog.ticks[1].actions[0].move).toBe(0);
    } finally {
      await engine.disposeRunners();
    }
  });
});
