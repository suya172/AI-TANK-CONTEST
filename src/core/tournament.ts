import type { AIMetadata } from '../../tank-api.d.ts';
import { SimulationEngine } from './engine.ts';
import type { WallPresetId } from './presets.ts';
import { deriveTournamentMatchSeed } from './prng.ts';
import type {
  AbortSignalLike,
  AIRunner,
  AIRunnerFactory,
  MatchConfig,
  MatchRecord,
  ParticipantConfig,
} from './types.ts';

/** 総当たり戦のオプション */
export interface TournamentOptions {
  readonly participants: readonly AIMetadata[];
  readonly baseSeed: number;
  readonly persistStateAcrossMatches: boolean;
  readonly concurrency?: number;
  readonly setupTimeoutMs?: number;
  readonly updateTimeoutMs?: number;
  readonly signal?: AbortSignalLike;
  readonly onMatchComplete?: (completed: number, total: number, record: MatchRecord) => void;
}

/** 1組（AI同士）の1試合スケジュール */
interface ScheduledTournamentMatch {
  readonly matchId: string;
  readonly pairIndex: number;
  readonly presetId: WallPresetId;
  readonly swapIndex: 0 | 1;
  readonly aiA: AIMetadata;
  readonly aiB: AIMetadata;
  readonly config: MatchConfig;
}

/** 参加者ごとの総当たり集計 */
export interface TournamentStanding {
  readonly rank: number;
  readonly aiId: string;
  readonly name: string;
  readonly version: string;
  readonly played: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly points: number;
  readonly winRate: number;
}

/** 対戦マトリクスの1セル（rowAi vs colAi） */
export interface MatrixCell {
  readonly rowAiId: string;
  readonly colAiId: string;
  readonly played: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly points: number;
}

/** 総当たり戦の最終結果 */
export interface TournamentResult {
  readonly standings: readonly TournamentStanding[];
  readonly matrix: ReadonlyMap<string, ReadonlyMap<string, MatrixCell>>;
  readonly matches: readonly MatchRecord[];
}

const ALL_PRESETS: readonly WallPresetId[] = [1, 2, 3, 4, 5];

/**
 * 参加AI一覧から「5壁プリセット × 初期位置入れ替え2通り = 10試合/組」の総当たり戦を実行する。
 */
export async function runRoundRobinTournament(
  runnerFactory: AIRunnerFactory,
  options: TournamentOptions,
): Promise<TournamentResult> {
  const {
    participants,
    baseSeed,
    persistStateAcrossMatches,
    concurrency = 4,
    setupTimeoutMs,
    updateTimeoutMs,
    signal,
    onMatchComplete,
  } = options;

  if (participants.length < 2) {
    throw new Error('総当たり戦には最低2体のAIが必要です');
  }
  const seenAiIds = new Set<string>();
  for (const p of participants) {
    if (seenAiIds.has(p.id)) {
      throw new Error(`総当たり戦の参加AI IDが重複しています: ${p.id}`);
    }
    seenAiIds.add(p.id);
  }

  const schedule: ScheduledTournamentMatch[] = [];
  let pairIndex = 0;

  for (let i = 0; i < participants.length; i++) {
    for (let j = i + 1; j < participants.length; j++) {
      const aiA = participants[i];
      const aiB = participants[j];

      for (const presetId of ALL_PRESETS) {
        for (const swapIndex of [0, 1] as const) {
          const first = swapIndex === 0 ? aiA : aiB;
          const second = swapIndex === 0 ? aiB : aiA;
          const seed = deriveTournamentMatchSeed(baseSeed, pairIndex, presetId, swapIndex);

          const p0: ParticipantConfig = {
            slotIndex: 0,
            aiId: first.id,
            aiVersion: first.version,
            name: first.name,
            isHuman: false,
          };
          const p1: ParticipantConfig = {
            slotIndex: 1,
            aiId: second.id,
            aiVersion: second.version,
            name: second.name,
            isHuman: false,
          };

          schedule.push({
            matchId: `rr-p${pairIndex}-w${presetId}-s${swapIndex}`,
            pairIndex,
            presetId,
            swapIndex,
            aiA,
            aiB,
            config: {
              mode: '1v1',
              wallPresetId: presetId,
              seed,
              persistStateAcrossMatches,
              participants: [p0, p1],
              setupTimeoutMs,
              updateTimeoutMs,
            },
          });
        }
      }
      pairIndex++;
    }
  }

  const totalMatches = schedule.length;
  const records: MatchRecord[] = new Array(totalMatches);
  let completedCount = 0;

  if (persistStateAcrossMatches) {
    // 状態保持ON時はAIごとにランナーを再利用するため直列実行する
    const persistentRunners = new Map<string, AIRunner>();

    const getOrCreateRunner = (p: ParticipantConfig): AIRunner => {
      const existing = persistentRunners.get(p.aiId);
      if (existing && !existing.isTerminated()) {
        return existing;
      }
      const created = runnerFactory(p);
      persistentRunners.set(p.aiId, created);
      return created;
    };

    try {
      for (let idx = 0; idx < totalMatches; idx++) {
        const item = schedule[idx];
        if (signal?.aborted) {
          const abortedEngine = new SimulationEngine(item.config, undefined, item.matchId);
          abortedEngine.abort();
          const rec = abortedEngine.getMatchRecord();
          records[idx] = rec;
          completedCount++;
          onMatchComplete?.(completedCount, totalMatches, rec);
          continue;
        }
        const engine = new SimulationEngine(item.config, getOrCreateRunner, item.matchId);
        const rec = await engine.runToCompletion(signal);
        records[idx] = rec;
        completedCount++;
        onMatchComplete?.(completedCount, totalMatches, rec);
      }
    } finally {
      await Promise.all(
        Array.from(persistentRunners.values()).map((r) => Promise.resolve(r.terminate())),
      );
    }
  } else {
    // 状態保持OFF時は各試合独立ランナーを生成し並列実行する
    let nextIdx = 0;
    const workerCount = Math.max(1, Math.min(concurrency, totalMatches));

    const runWorker = async (): Promise<void> => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= totalMatches) return;
        const item = schedule[idx];

        if (signal?.aborted) {
          const abortedEngine = new SimulationEngine(item.config, undefined, item.matchId);
          abortedEngine.abort();
          const rec = abortedEngine.getMatchRecord();
          records[idx] = rec;
          completedCount++;
          onMatchComplete?.(completedCount, totalMatches, rec);
          continue;
        }

        const engine = new SimulationEngine(item.config, runnerFactory, item.matchId);
        try {
          const rec = await engine.runToCompletion(signal);
          records[idx] = rec;
          completedCount++;
          onMatchComplete?.(completedCount, totalMatches, rec);
        } finally {
          await engine.disposeRunners();
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  }

  return aggregateTournamentResults(participants, records);
}

/**
 * 総当たり戦の試合記録から勝点・勝率・対戦マトリクスを集計する。
 * 途中中止（aborted === true）の試合は記録には残すが集計からは除外する。
 */
export function aggregateTournamentResults(
  participants: readonly AIMetadata[],
  records: readonly MatchRecord[],
): TournamentResult {
  const stats = new Map<
    string,
    {
      meta: AIMetadata;
      played: number;
      wins: number;
      draws: number;
      losses: number;
      points: number;
    }
  >();

  const matrix = new Map<
    string,
    Map<
      string,
      {
        rowAiId: string;
        colAiId: string;
        played: number;
        wins: number;
        draws: number;
        losses: number;
        points: number;
      }
    >
  >();

  for (const p of participants) {
    stats.set(p.id, {
      meta: p,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
    });
    const row = new Map<
      string,
      {
        rowAiId: string;
        colAiId: string;
        played: number;
        wins: number;
        draws: number;
        losses: number;
        points: number;
      }
    >();
    for (const q of participants) {
      row.set(q.id, {
        rowAiId: p.id,
        colAiId: q.id,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
      });
    }
    matrix.set(p.id, row);
  }

  for (const rec of records) {
    if (rec.aborted) continue;
    if (rec.standings.length !== 2) continue;

    const s0 = rec.standings[0];
    const s1 = rec.standings[1];

    const st0 = stats.get(s0.aiId);
    const st1 = stats.get(s1.aiId);
    const cell01 = matrix.get(s0.aiId)?.get(s1.aiId);
    const cell10 = matrix.get(s1.aiId)?.get(s0.aiId);

    if (!st0 || !st1 || !cell01 || !cell10) continue;

    st0.played += 1;
    st1.played += 1;
    cell01.played += 1;
    cell10.played += 1;

    if (rec.isDraw || s0.rank === s1.rank) {
      st0.draws += 1;
      st1.draws += 1;
      st0.points += 0.5;
      st1.points += 0.5;
      cell01.draws += 1;
      cell10.draws += 1;
      cell01.points += 0.5;
      cell10.points += 0.5;
    } else {
      // standings[0] が rank 1（勝者）
      st0.wins += 1;
      st0.points += 1;
      st1.losses += 1;
      cell01.wins += 1;
      cell01.points += 1;
      cell10.losses += 1;
    }
  }

  const sortedStats = Array.from(stats.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const rateA = a.played > 0 ? a.wins / a.played : 0;
    const rateB = b.played > 0 ? b.wins / b.played : 0;
    if (rateB !== rateA) return rateB - rateA;
    return a.meta.name.localeCompare(b.meta.name);
  });

  const standings: TournamentStanding[] = [];
  for (let i = 0; i < sortedStats.length; i++) {
    const cur = sortedStats[i];
    const rank = i > 0 && cur.points === sortedStats[i - 1].points ? standings[i - 1].rank : i + 1;
    standings.push({
      rank,
      aiId: cur.meta.id,
      name: cur.meta.name,
      version: cur.meta.version,
      played: cur.played,
      wins: cur.wins,
      draws: cur.draws,
      losses: cur.losses,
      points: cur.points,
      winRate: cur.played > 0 ? cur.wins / cur.played : 0,
    });
  }

  return {
    standings,
    matrix,
    matches: records,
  };
}
