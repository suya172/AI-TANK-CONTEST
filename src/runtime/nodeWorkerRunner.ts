import { Worker } from 'node:worker_threads';
import type { GameState } from '../../tank-api.d.ts';
import type { AIExecutionOutcome, AIRunner, AIRunnerSetupContext } from '../core/types.ts';
import { extractWorkerTickPayload, type WorkerRequest, type WorkerResponse } from './protocol.ts';

type SendResult =
  | { readonly kind: 'response'; readonly data: WorkerResponse }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'worker_error'; readonly message: string };

/**
 * Node.js worker_threads を用いた隔離AIランナー（Vitest・CLI用）。
 * タイムアウト時は worker.terminate() で即時強制終了し、残余tickを無操作で続行する。
 */
export class NodeWorkerAIRunner implements AIRunner {
  private readonly aiId: string;
  private readonly aiFactorySource: string;
  private worker: Worker | null = null;
  private terminated = false;
  private nextReqId = 1;
  private setupTimeoutMs = 1000;
  private updateTimeoutMs = 50;

  constructor(aiId: string, aiFactorySource: string) {
    this.aiId = aiId;
    this.aiFactorySource = aiFactorySource;
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      const w = new Worker(new URL('./nodeWorker.mjs', import.meta.url));
      // 待機中やterminate直前の非同期例外でホストプロセスが落ちないよう常設の安全リスナーを登録
      w.on('error', () => {});
      this.worker = w;
    }
    return this.worker;
  }

  async setup(
    context: AIRunnerSetupContext,
    initialState: GameState,
  ): Promise<{ error?: { type: 'setup_error' | 'timeout'; message: string }; terminated: boolean }> {
    if (this.terminated) {
      return { terminated: true };
    }
    this.setupTimeoutMs = context.setupTimeoutMs;
    this.updateTimeoutMs = context.updateTimeoutMs;

    const worker = this.ensureWorker();
    const reqId = this.nextReqId++;
    const req: WorkerRequest = {
      reqId,
      type: 'setup',
      aiId: this.aiId,
      aiFactorySource: this.aiFactorySource,
      tankId: context.tankId,
      slotIndex: context.slotIndex,
      matchSeed: context.matchSeed,
      persistStateAcrossMatches: context.persistStateAcrossMatches,
      walls: context.walls,
      constants: initialState.constants,
      tankMetas: initialState.tanks.map((t) => ({ id: t.id, name: t.name })),
      initialTick: extractWorkerTickPayload(initialState),
    };

    const res = await this.sendWithTimeout(worker, req, this.setupTimeoutMs);
    if (res.kind === 'timeout') {
      await this.terminate();
      return {
        error: {
          type: 'timeout',
          message: `setup() が制限時間 (${this.setupTimeoutMs}ms) を超過したため隔離終了しました`,
        },
        terminated: true,
      };
    }
    if (res.kind === 'worker_error') {
      await this.terminate();
      return {
        error: {
          type: 'setup_error',
          message: `Worker異常終了: ${res.message}`,
        },
        terminated: true,
      };
    }

    if (res.data.type === 'setup_result' && res.data.error) {
      const fatal = Boolean(res.data.fatal);
      if (fatal) {
        await this.terminate();
      }
      return {
        error: { type: 'setup_error', message: res.data.error.message },
        terminated: fatal,
      };
    }
    return { terminated: false };
  }

  async update(state: GameState): Promise<AIExecutionOutcome> {
    if (this.terminated || !this.worker) {
      return {
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        terminated: true,
      };
    }

    const reqId = this.nextReqId++;
    const req: WorkerRequest = {
      reqId,
      type: 'update',
      tickData: extractWorkerTickPayload(state),
    };

    const res = await this.sendWithTimeout(this.worker, req, this.updateTimeoutMs);
    if (res.kind === 'timeout') {
      await this.terminate();
      return {
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        error: {
          type: 'timeout',
          message: `update() が制限時間 (${this.updateTimeoutMs}ms) を超過したため隔離終了しました`,
        },
        resetHeldControls: true,
        terminated: true,
      };
    }
    if (res.kind === 'worker_error') {
      await this.terminate();
      return {
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        error: {
          type: 'runtime_error',
          message: `Worker異常終了: ${res.message}`,
        },
        resetHeldControls: true,
        terminated: true,
      };
    }

    if (res.data.type === 'update_result') {
      return {
        controls: res.data.controls,
        error: res.data.error,
        resetHeldControls: res.data.resetHeldControls,
        terminated: false,
      };
    }

    return {
      controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
      resetHeldControls: true,
      terminated: false,
    };
  }

  private sendWithTimeout(
    worker: Worker,
    req: WorkerRequest,
    timeoutMs: number,
  ): Promise<SendResult> {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ kind: 'timeout' });
      }, timeoutMs);

      const onMessage = (data: WorkerResponse) => {
        if (data.reqId !== req.reqId) return;
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ kind: 'response', data });
      };

      const onError = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ kind: 'worker_error', message: err.message });
      };

      const onExit = (code: number) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ kind: 'worker_error', message: `Worker exited with code ${code}` });
      };

      const cleanup = () => {
        clearTimeout(timer);
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
      };

      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('exit', onExit);
      worker.postMessage(req);
    });
  }

  async terminate(): Promise<void> {
    this.terminated = true;
    if (this.worker) {
      const w = this.worker;
      this.worker = null;
      await w.terminate();
    }
  }

  isTerminated(): boolean {
    return this.terminated;
  }
}
