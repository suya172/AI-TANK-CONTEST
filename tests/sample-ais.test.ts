import { describe, expect, it } from 'vitest';
import { AI_REGISTRY, getAIModule } from '../src/ais/registry.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import { runRoundRobinTournament } from '../src/core/tournament.ts';
import type { MatchConfig } from '../src/core/types.ts';

describe('ベースラインサンプルAI 3体の総当たり・再現性・多機戦検証', () => {
  it('3体間の総当たり戦（3組×10試合=30試合）がエラー0で完走し、同一シードで完全に再現される', async () => {
    expect(AI_REGISTRY.length).toBeGreaterThanOrEqual(3);
    const participants = AI_REGISTRY.map((m) => m.meta);

    const runTournament = (baseSeed: number) =>
      runRoundRobinTournament(
        (p) => {
          const mod = getAIModule(p.aiId);
          if (!mod) throw new Error(`Missing AI: ${p.aiId}`);
          return new InProcessAIRunner(mod);
        },
        {
          participants,
          baseSeed,
          persistStateAcrossMatches: false,
          concurrency: 4,
        },
      );

    const tStart = performance.now();
    const res1 = await runTournament(20261215);
    const elapsedMs = performance.now() - tStart;
    console.info(`[サンプルAI 3体総当たり30試合] 所要時間: ${elapsedMs.toFixed(1)} ms`);

    const res2 = await runTournament(20261215);

    expect(res1.matches).toHaveLength(30);
    for (const m of res1.matches) {
      expect(m.aborted).toBe(false);
      expect(m.errors).toHaveLength(0);
    }

    // 同一シードでの完全再現性
    expect(res1.standings).toEqual(res2.standings);
    for (let i = 0; i < res1.matches.length; i++) {
      expect(res1.matches[i].ticksElapsed).toBe(res2.matches[i].ticksElapsed);
      expect(res1.matches[i].winnerTankId).toBe(res2.matches[i].winnerTankId);
      expect(res1.matches[i].standings).toEqual(res2.matches[i].standings);
    }
  }, 30000);

  it('3機戦（3ffa）および4機戦（4ffa）がエラー0で完走する', async () => {
    const mod0 = AI_REGISTRY[0];
    const mod1 = AI_REGISTRY[1];
    const mod2 = AI_REGISTRY[2];

    const config3: MatchConfig = {
      mode: '3ffa',
      wallPresetId: 3,
      seed: 77,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: mod0.meta.id, aiVersion: mod0.meta.version, name: mod0.meta.name, isHuman: false },
        { slotIndex: 1, aiId: mod1.meta.id, aiVersion: mod1.meta.version, name: mod1.meta.name, isHuman: false },
        { slotIndex: 2, aiId: mod2.meta.id, aiVersion: mod2.meta.version, name: mod2.meta.name, isHuman: false },
      ],
    };
    const e3 = new SimulationEngine(config3, (p) => new InProcessAIRunner(getAIModule(p.aiId)!));
    const r3 = await e3.runToCompletion();
    expect(r3.errors).toHaveLength(0);
    expect(r3.standings).toHaveLength(3);

    const config4: MatchConfig = {
      mode: '4ffa',
      wallPresetId: 5,
      seed: 88,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: mod0.meta.id, aiVersion: mod0.meta.version, name: mod0.meta.name, isHuman: false },
        { slotIndex: 1, aiId: mod1.meta.id, aiVersion: mod1.meta.version, name: mod1.meta.name, isHuman: false },
        { slotIndex: 2, aiId: mod2.meta.id, aiVersion: mod2.meta.version, name: mod2.meta.name, isHuman: false },
        { slotIndex: 3, aiId: mod0.meta.id, aiVersion: mod0.meta.version, name: `${mod0.meta.name}-2`, isHuman: false },
      ],
    };
    const e4 = new SimulationEngine(config4, (p) => new InProcessAIRunner(getAIModule(p.aiId)!));
    const r4 = await e4.runToCompletion();
    expect(r4.errors).toHaveLength(0);
    expect(r4.standings).toHaveLength(4);
  }, 20000);
});
