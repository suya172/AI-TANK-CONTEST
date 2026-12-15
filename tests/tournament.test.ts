import { describe, expect, it } from 'vitest';
import type { AIMetadata, AIModuleDefinition } from '../tank-api.d.ts';
import { expandReplayFrames } from '../src/core/replay.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import { aggregateTournamentResults, runRoundRobinTournament } from '../src/core/tournament.ts';
import { NodeWorkerAIRunner } from '../src/runtime/nodeWorkerRunner.ts';

describe('総当たり戦実行・集計・リプレイ展開・Worker通信速度計測', () => {
  it('5プリセット×入替2通り=10試合を実行し、勝点(勝1/分0.5/負0)とリプレイ展開が一致する', async () => {
    const aggressiveAI: AIModuleDefinition = {
      meta: { id: 'aggro', name: 'Aggro', version: '1.0' },
      createAI: () => ({
        update(api) {
          const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
          if (!enemy) return;
          const targetAngle = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
          const diff = api.math.angleDiff(api.state.me.turretAngle, targetAngle);
          api.setTurretTurn(api.math.clamp(diff * 10, -1, 1));
          api.setBodyTurn(api.math.clamp(api.math.angleDiff(api.state.me.bodyAngle, targetAngle) * 5, -1, 1));
          api.setMove(0.8);
          if (Math.abs(diff) < 0.15) api.shoot();
        },
      }),
    };

    const passiveAI: AIModuleDefinition = {
      meta: { id: 'passive', name: 'Passive', version: '1.0' },
      createAI: () => ({
        update(api) {
          api.setMove(0.2);
          api.setBodyTurn(0.3);
        },
      }),
    };

    const result = await runRoundRobinTournament(
      (p) => new InProcessAIRunner(p.aiId === 'aggro' ? aggressiveAI : passiveAI),
      {
        participants: [aggressiveAI.meta, passiveAI.meta],
        baseSeed: 42,
        persistStateAcrossMatches: false,
      },
    );

    expect(result.matches).toHaveLength(10);
    expect(result.standings[0].aiId).toBe('aggro');
    expect(result.standings[0].played).toBe(10);
    expect(result.standings[0].points).toBeGreaterThan(result.standings[1].points);

    // 任意試合のリプレイ展開が元試合記録の最終tick・HPと完全一致すること
    const sampleMatch = result.matches[0];
    const frames = expandReplayFrames(sampleMatch);
    expect(frames).toHaveLength(sampleMatch.ticksElapsed + 1);
    const lastFrame = frames[frames.length - 1];
    expect(lastFrame.tick).toBe(sampleMatch.ticksElapsed);
    for (const s of sampleMatch.standings) {
      const fTank = lastFrame.tanks.find((t) => t.id === s.tankId)!;
      expect(fTank.hp).toBe(s.finalHp);
      expect(fTank.alive).toBe(s.alive);
    }
  });

  it('途中中止された試合は記録に残しつつ、勝率・勝点集計からは除外する', () => {
    const a: AIMetadata = { id: 'a', name: 'A', version: '1.0' };
    const b: AIMetadata = { id: 'b', name: 'B', version: '1.0' };

    const result = aggregateTournamentResults([a, b], [
      {
        matchId: 'm1',
        config: {
          mode: '1v1',
          wallPresetId: 1,
          seed: 1,
          persistStateAcrossMatches: false,
          participants: [],
        },
        winnerTankId: 1,
        isDraw: false,
        aborted: false,
        ticksElapsed: 100,
        durationSeconds: 100 / 60,
        standings: [
          { rank: 1, tankId: 1, slotIndex: 0, aiId: 'a', aiVersion: '1', name: 'A', alive: true, finalHp: 100, eliminatedTick: null },
          { rank: 2, tankId: 2, slotIndex: 1, aiId: 'b', aiVersion: '1', name: 'B', alive: false, finalHp: 0, eliminatedTick: 99 },
        ],
        errors: [],
        inputLog: {
          config: { mode: '1v1', wallPresetId: 1, seed: 1, persistStateAcrossMatches: false, participants: [] },
          ticks: [],
        },
      },
      {
        matchId: 'm2-aborted',
        config: {
          mode: '1v1',
          wallPresetId: 2,
          seed: 2,
          persistStateAcrossMatches: false,
          participants: [],
        },
        winnerTankId: null,
        isDraw: false,
        aborted: true,
        ticksElapsed: 50,
        durationSeconds: 50 / 60,
        standings: [],
        errors: [],
        inputLog: {
          config: { mode: '1v1', wallPresetId: 2, seed: 2, persistStateAcrossMatches: false, participants: [] },
          ticks: [],
        },
      },
    ]);

    expect(result.matches).toHaveLength(2);
    expect(result.standings[0].played).toBe(1);
    expect(result.standings[0].wins).toBe(1);
    expect(result.standings[0].points).toBe(1);
    expect(result.standings[1].played).toBe(1);
    expect(result.standings[1].losses).toBe(1);
  });

  it('NodeWorkerAIRunner（隔離Worker）による総当たり10試合が高速に完走し所要時間を計測できる', async () => {
    const chaserSource = `() => ({
      update(api) {
        const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
        if (!enemy) return;
        const ang = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
        const tDiff = api.math.angleDiff(api.state.me.turretAngle, ang);
        api.setTurretTurn(api.math.clamp(tDiff * 8, -1, 1));
        api.setBodyTurn(api.math.clamp(api.math.angleDiff(api.state.me.bodyAngle, ang) * 4, -1, 1));
        api.setMove(1);
        if (Math.abs(tDiff) < 0.2) api.shoot();
      }
    })`;

    const spinnerSource = `() => ({
      update(api) {
        api.setMove(0.6);
        api.setBodyTurn(0.5);
        api.setTurretTurn(-0.7);
        api.shoot();
      }
    })`;

    const metaA: AIMetadata = { id: 'w-chaser', name: 'WorkerChaser', version: '1.0' };
    const metaB: AIMetadata = { id: 'w-spinner', name: 'WorkerSpinner', version: '1.0' };

    const tStart = performance.now();
    const result = await runRoundRobinTournament(
      (p) => new NodeWorkerAIRunner(p.aiId, p.aiId === 'w-chaser' ? chaserSource : spinnerSource),
      {
        participants: [metaA, metaB],
        baseSeed: 1001,
        persistStateAcrossMatches: false,
        concurrency: 4,
      },
    );
    const elapsedMs = performance.now() - tStart;
    console.info(`[Worker隔離総当たり10試合] 所要時間: ${elapsedMs.toFixed(1)} ms`);

    expect(result.matches).toHaveLength(10);
    expect(elapsedMs).toBeLessThan(15000);
  }, 20000);

  it('persistStateAcrossMatches: true の総当たり戦では全10試合でAI内部状態が保持される', async () => {
    const matchCounts = new Map<string, number>();

    const makeStateful = (id: string): AIModuleDefinition => ({
      meta: { id, name: id.toUpperCase(), version: '1.0' },
      createAI: () => {
        let count = 0;
        return {
          setup() {
            count += 1;
            matchCounts.set(id, count);
          },
          update(api) {
            const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
            if (!enemy) return;
            const ang = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
            api.setTurretTurn(api.math.clamp(api.math.angleDiff(api.state.me.turretAngle, ang) * 10, -1, 1));
            api.setMove(id === 's1' ? 1 : 0.2);
            api.shoot();
          },
        };
      },
    });

    const ai1 = makeStateful('s1');
    const ai2 = makeStateful('s2');

    const res = await runRoundRobinTournament(
      (p) => new InProcessAIRunner(p.aiId === 's1' ? ai1 : ai2),
      {
        participants: [ai1.meta, ai2.meta],
        baseSeed: 55,
        persistStateAcrossMatches: true,
      },
    );

    expect(res.matches).toHaveLength(10);
    expect(matchCounts.get('s1')).toBe(10);
    expect(matchCounts.get('s2')).toBe(10);
  });
});
