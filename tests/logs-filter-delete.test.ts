import { describe, expect, it } from 'vitest';
import type { MatchConfig, MatchRecord } from '../src/core/types.ts';
import { filterMatchRecords } from '../src/ui/components/LogViewer.ts';
import { AppStore } from '../src/ui/state.ts';

function makeRecord(
  matchId: string,
  mode: MatchConfig['mode'],
  aiNames: string[],
  errorCount = 0,
): MatchRecord {
  const config: MatchConfig = {
    mode,
    wallPresetId: 1,
    seed: 1,
    persistStateAcrossMatches: false,
    participants: aiNames.map((name, idx) => ({
      slotIndex: idx,
      aiId: `${name.toLowerCase()}-id`,
      aiVersion: '1.0.0',
      name,
      isHuman: false,
    })),
  };
  return {
    matchId,
    config,
    winnerTankId: 1,
    isDraw: false,
    aborted: false,
    ticksElapsed: 120,
    durationSeconds: 2.0,
    standings: aiNames.map((name, idx) => ({
      rank: idx + 1,
      tankId: idx + 1,
      slotIndex: idx,
      aiId: `${name.toLowerCase()}-id`,
      aiVersion: '1.0.0',
      name,
      alive: idx === 0,
      finalHp: idx === 0 ? 100 : 0,
      eliminatedTick: idx === 0 ? null : 120,
    })),
    errors: Array.from({ length: errorCount }, (_, i) => ({
      tankId: 2,
      tankName: aiNames[1] ?? 'Enemy',
      tick: i + 1,
      type: 'runtime_error',
      message: 'err',
    })),
    inputLog: { config, ticks: [] },
  };
}

describe('試合記録フィルタリング・削除機能', () => {
  it('filterMatchRecords は検索クエリ・モード・エラー有無で正しく絞り込む', () => {
    const records = [
      makeRecord('m-101', '1v1', ['Chaser', 'Ricochet'], 0),
      makeRecord('m-102', '3ffa', ['Chaser', 'Evader', 'CustomBot'], 2),
      makeRecord('m-103', 'human_vs_ai', ['Human', 'Evader'], 0),
      makeRecord('m-104', '1v1', ['Alpha', 'Beta'], 1),
    ];

    expect(
      filterMatchRecords(records, { query: '', mode: 'all', errorFilter: 'all' }).map(
        (r) => r.matchId,
      ),
    ).toEqual(['m-101', 'm-102', 'm-103', 'm-104']);

    // AI名部分一致（大文字小文字無視）
    expect(
      filterMatchRecords(records, { query: 'ricochet', mode: 'all', errorFilter: 'all' }).map(
        (r) => r.matchId,
      ),
    ).toEqual(['m-101']);

    // モード + エラーのみ
    expect(
      filterMatchRecords(records, { query: '', mode: '1v1', errorFilter: 'withErrors' }).map(
        (r) => r.matchId,
      ),
    ).toEqual(['m-104']);

    // モード + エラーなし + ID検索
    expect(
      filterMatchRecords(records, { query: '103', mode: 'human_vs_ai', errorFilter: 'noErrors' }).map(
        (r) => r.matchId,
      ),
    ).toEqual(['m-103']);

    // AI ID 部分一致
    expect(
      filterMatchRecords(records, { query: 'custombot-id', mode: 'all', errorFilter: 'all' }).map(
        (r) => r.matchId,
      ),
    ).toEqual(['m-102']);
  });

  it('AppStore.deleteRecord と deleteRecords で単体削除・一括削除と通知が正しく動作する', () => {
    const store = new AppStore();
    const r1 = makeRecord('match-1', '1v1', ['A', 'B'], 0);
    const r2 = makeRecord('match-2', '1v1', ['A', 'C'], 1);
    const r3 = makeRecord('match-3', '3ffa', ['A', 'B', 'C'], 0);
    store.addRecords([r1, r2, r3]);
    expect(store.records.map((r) => r.matchId)).toEqual(['match-1', 'match-2', 'match-3']);

    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });

    expect(store.deleteRecord('non-existent')).toBe(false);
    expect(notifications).toBe(0);

    expect(store.deleteRecord('match-2')).toBe(true);
    expect(notifications).toBe(1);
    expect(store.records.map((r) => r.matchId)).toEqual(['match-1', 'match-3']);

    const removed = store.deleteRecords(new Set(['match-1', 'match-3']));
    expect(removed).toBe(2);
    expect(notifications).toBe(2);
    expect(store.records).toHaveLength(0);

    unsub();
  });
});
