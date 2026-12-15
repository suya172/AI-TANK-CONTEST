import { SimulationEngine } from './engine.ts';
import type { MatchRecord, ReplayFrame } from './types.ts';

/**
 * 試合記録の入力ログから、AIを再実行せずに全フレームの描画スナップショットを高速展開する。
 * frames[0] は tick = 0 の開始前状態、frames[k] は k tick 完了時点の状態を表す。
 */
export function expandReplayFrames(record: MatchRecord): ReplayFrame[] {
  const engine = new SimulationEngine(record.inputLog.config, undefined, record.matchId);
  const frames: ReplayFrame[] = [engine.getCurrentReplayFrame()];

  for (const entry of record.inputLog.ticks) {
    engine.stepWithResolvedActions(entry.actions);
    frames.push(engine.getCurrentReplayFrame());
  }

  return frames;
}
