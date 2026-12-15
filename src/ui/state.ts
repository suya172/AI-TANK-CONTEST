import type { MatchRecord } from '../core/types.ts';
import { WebWorkerAIRunner } from '../runtime/webWorkerRunner.ts';
import { AICatalog, type ManagedAIEntry } from './aiCatalog.ts';
import { PromptCatalog } from './promptCatalog.ts';

export type AppTab = 'arena' | 'tournament' | 'ais' | 'prompts' | 'logs';

export interface AIDraftPayload {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly code: string;
}

/**
 * UI全体で共有する試合履歴・AIカタログ・プロンプトカタログ・永続ランナー管理ストア。
 */
export class AppStore {
  readonly records: MatchRecord[] = [];
  readonly aiCatalog = new AICatalog();
  readonly promptCatalog = new PromptCatalog();

  private readonly listeners = new Set<() => void>();
  private readonly persistentRunners = new Map<string, WebWorkerAIRunner>();
  private replayHandler: ((record: MatchRecord) => void) | null = null;
  private openAIDraftHandler: ((draft: AIDraftPayload) => void) | null = null;
  private openPromptForAiHandler: ((ai: ManagedAIEntry) => void) | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(): void {
    for (const fn of this.listeners) fn();
  }

  addRecord(record: MatchRecord): void {
    this.records.unshift(record);
    this.notify();
  }

  addRecords(records: readonly MatchRecord[]): void {
    for (let i = records.length - 1; i >= 0; i--) {
      this.records.unshift(records[i]);
    }
    this.notify();
  }

  deleteRecord(matchId: string): boolean {
    const idx = this.records.findIndex((r) => r.matchId === matchId);
    if (idx < 0) return false;
    this.records.splice(idx, 1);
    this.notify();
    return true;
  }

  deleteRecords(matchIds: ReadonlySet<string>): number {
    let removed = 0;
    for (let i = this.records.length - 1; i >= 0; i--) {
      if (matchIds.has(this.records[i].matchId)) {
        this.records.splice(i, 1);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.notify();
    }
    return removed;
  }

  setReplayHandler(handler: (record: MatchRecord) => void): void {
    this.replayHandler = handler;
  }

  openReplay(record: MatchRecord): void {
    this.replayHandler?.(record);
  }

  setOpenAIDraftHandler(handler: (draft: AIDraftPayload) => void): void {
    this.openAIDraftHandler = handler;
  }

  openAIManagerWithDraft(draft: AIDraftPayload): void {
    this.openAIDraftHandler?.(draft);
  }

  setOpenPromptForAiHandler(handler: (ai: ManagedAIEntry) => void): void {
    this.openPromptForAiHandler = handler;
  }

  openPromptManagerForAi(ai: ManagedAIEntry): void {
    this.openPromptForAiHandler?.(ai);
  }

  async createRunnerForAi(aiId: string, persistSlotKey?: string): Promise<WebWorkerAIRunner> {
    const factorySource = await this.aiCatalog.ensureCompiledForRunner(aiId);
    if (persistSlotKey) {
      const existing = this.persistentRunners.get(persistSlotKey);
      if (existing && !existing.isTerminated()) {
        return existing;
      }
      const created = new WebWorkerAIRunner(aiId, factorySource);
      this.persistentRunners.set(persistSlotKey, created);
      return created;
    }
    return new WebWorkerAIRunner(aiId, factorySource);
  }

  invalidatePersistentRunnerForAi(aiId: string): void {
    for (const [key, runner] of this.persistentRunners.entries()) {
      if (key.endsWith(`-${aiId}`)) {
        runner.terminate();
        this.persistentRunners.delete(key);
      }
    }
  }

  resetPersistentRunners(): void {
    for (const r of this.persistentRunners.values()) {
      r.terminate();
    }
    this.persistentRunners.clear();
  }
}
