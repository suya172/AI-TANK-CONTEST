import type { WallSegment } from '../../tank-api.d.ts';
import {
  BULLET_DAMAGE,
  INVINCIBLE_TICKS,
  MAX_TICKS,
  SHOOT_COOLDOWN_TICKS,
  TANK_MAX_HP,
  TICK_RATE,
} from './constants.ts';
import { clamp } from './math.ts';
import {
  type BulletHitEvent,
  resolveBulletsCCD,
  resolveShotSpawn,
  resolveTankMovement,
} from './physics.ts';
import { getInitialSpawns, getWallPreset } from './presets.ts';
import { buildGameStateSnapshot, buildReplayFrame } from './snapshot.ts';
import type {
  AbortSignalLike,
  AIRunner,
  AIRunnerFactory,
  ErrorLogEntry,
  InternalBulletState,
  InternalTankState,
  MatchConfig,
  MatchRecord,
  ReplayFrame,
  ResolvedTankAction,
  TankStanding,
  TickInputEntry,
} from './types.ts';

const DEFAULT_SETUP_TIMEOUT_MS = 1000;
const DEFAULT_UPDATE_TIMEOUT_MS = 50;

/**
 * 1tick 5フェーズの決定論的シミュレーションエンジン。
 */
export class SimulationEngine {
  readonly config: MatchConfig;
  readonly walls: readonly WallSegment[];
  private readonly matchId: string;
  private readonly tanks: InternalTankState[] = [];
  private readonly bullets: InternalBulletState[] = [];
  private readonly runners = new Map<number, AIRunner>();
  private readonly errors: ErrorLogEntry[] = [];
  private readonly inputTicks: TickInputEntry[] = [];

  private tick = 0;
  private nextBulletId = 1;
  private finished = false;
  private aborted = false;
  private winnerTankId: number | null = null;
  private isDraw = false;
  private initialized = false;

  constructor(config: MatchConfig, runnerFactory?: AIRunnerFactory, matchId = 'match-1') {
    this.config = config;
    this.matchId = matchId;
    this.walls = getWallPreset(config.wallPresetId).walls;

    const count = config.participants.length;
    if (count !== 2 && count !== 3 && count !== 4) {
      throw new Error(`参加機体数は 2〜4 である必要があります（現在: ${count}）`);
    }
    const spawns = getInitialSpawns(count);
    const usedSlots = new Set<number>();

    for (let i = 0; i < config.participants.length; i++) {
      const p = config.participants[i];
      if (!Number.isInteger(p.slotIndex) || p.slotIndex < 0 || p.slotIndex >= count) {
        throw new Error(`slotIndex が範囲外です: ${p.slotIndex}`);
      }
      if (usedSlots.has(p.slotIndex)) {
        throw new Error(`slotIndex が重複しています: ${p.slotIndex}`);
      }
      usedSlots.add(p.slotIndex);

      const spawn = spawns[p.slotIndex];
      const tankId = i + 1;
      this.tanks.push({
        id: tankId,
        slotIndex: p.slotIndex,
        aiId: p.aiId,
        aiVersion: p.aiVersion,
        name: p.name,
        isHuman: p.isHuman,
        x: spawn.x,
        y: spawn.y,
        hp: TANK_MAX_HP,
        bodyAngle: spawn.angle,
        turretAngle: spawn.angle,
        alive: true,
        eliminatedTick: null,
        cooldownTicks: 0,
        invincibleTicks: 0,
        heldMove: 0,
        heldBodyTurn: 0,
        heldTurretTurn: 0,
      });

      if (runnerFactory) {
        this.runners.set(tankId, runnerFactory(p));
      }
    }
  }

  /**
   * 試合開始前に全生存機体の setup() を並列実行し、完了を待機する。
   */
  async initMatch(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const setupTimeoutMs = this.config.setupTimeoutMs ?? DEFAULT_SETUP_TIMEOUT_MS;
    const updateTimeoutMs = this.config.updateTimeoutMs ?? DEFAULT_UPDATE_TIMEOUT_MS;

    const setupResults = await Promise.all(
      this.tanks.map(async (tank) => {
        const runner = this.runners.get(tank.id);
        if (!runner) return { tank, res: null };
        const snapshot = buildGameStateSnapshot(
          0,
          tank.id,
          this.tanks,
          this.bullets,
          this.walls,
        );
        const res = await runner.setup(
          {
            tankId: tank.id,
            slotIndex: tank.slotIndex,
            matchSeed: this.config.seed,
            persistStateAcrossMatches: this.config.persistStateAcrossMatches,
            walls: this.walls,
            setupTimeoutMs,
            updateTimeoutMs,
          },
          snapshot,
        );
        return { tank, res };
      }),
    );

    // 機体ID昇順で決定論的にエラーを記録
    for (const { tank, res } of setupResults) {
      if (res?.error) {
        this.errors.push({
          tankId: tank.id,
          tankName: tank.name,
          tick: 0,
          type: res.error.type,
          message: res.error.message,
        });
      }
    }
  }

  /**
   * AIランナーを用いて1tick（フェーズ1〜5）を進行する。
   */
  async step(): Promise<boolean> {
    if (this.finished) {
      return false;
    }
    if (!this.initialized) {
      await this.initMatch();
    }

    const currentTick = this.tick;
    const aliveTanks = this.tanks.filter((t) => t.alive).sort((a, b) => a.id - b.id);

    // === フェーズ1: AI入力取得（tick開始時点の同一スナップショットを渡す） ===
    const snapshots = new Map<number, ReturnType<typeof buildGameStateSnapshot>>();
    for (const tank of aliveTanks) {
      snapshots.set(
        tank.id,
        buildGameStateSnapshot(currentTick, tank.id, this.tanks, this.bullets, this.walls),
      );
    }

    const outcomes = await Promise.all(
      aliveTanks.map(async (tank) => {
        const runner = this.runners.get(tank.id);
        if (!runner || runner.isTerminated()) {
          return {
            tank,
            outcome: {
              controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
              resetHeldControls: true,
              terminated: true,
            },
          };
        }
        const outcome = await runner.update(snapshots.get(tank.id)!);
        return { tank, outcome };
      }),
    );

    const resolvedActions: ResolvedTankAction[] = [];
    for (const { tank, outcome } of outcomes) {
      if (outcome.error) {
        this.errors.push({
          tankId: tank.id,
          tankName: tank.name,
          tick: currentTick,
          type: outcome.error.type,
          message: outcome.error.message,
        });
      }

      if (outcome.resetHeldControls || outcome.terminated) {
        tank.heldMove = 0;
        tank.heldBodyTurn = 0;
        tank.heldTurretTurn = 0;
        resolvedActions.push({
          tankId: tank.id,
          move: 0,
          bodyTurn: 0,
          turretTurn: 0,
          shoot: false,
        });
      } else {
        if (outcome.controls.move !== undefined && Number.isFinite(outcome.controls.move)) {
          tank.heldMove = clamp(outcome.controls.move, -1, 1);
        }
        if (outcome.controls.bodyTurn !== undefined && Number.isFinite(outcome.controls.bodyTurn)) {
          tank.heldBodyTurn = clamp(outcome.controls.bodyTurn, -1, 1);
        }
        if (
          outcome.controls.turretTurn !== undefined &&
          Number.isFinite(outcome.controls.turretTurn)
        ) {
          tank.heldTurretTurn = clamp(outcome.controls.turretTurn, -1, 1);
        }
        const canShoot = outcome.controls.shoot && tank.cooldownTicks === 0;
        resolvedActions.push({
          tankId: tank.id,
          move: tank.heldMove,
          bodyTurn: tank.heldBodyTurn,
          turretTurn: tank.heldTurretTurn,
          shoot: canShoot,
        });
      }
    }

    return this.executePhases2To5(resolvedActions);
  }

  /**
   * 確定済み操作配列を用いてフェーズ2〜5を同期実行する（リプレイ展開・純粋物理テスト用）。
   */
  stepWithResolvedActions(resolvedActions: readonly ResolvedTankAction[]): boolean {
    if (this.finished) {
      return false;
    }
    return this.executePhases2To5(resolvedActions);
  }

  private executePhases2To5(resolvedActions: readonly ResolvedTankAction[]): boolean {
    const currentTick = this.tick;
    this.inputTicks.push({
      tick: currentTick,
      actions: resolvedActions.map((a) => ({ ...a })),
    });

    const actionMap = new Map<number, ResolvedTankAction>();
    for (const a of resolvedActions) {
      actionMap.set(a.tankId, a);
    }

    // === フェーズ2: 射撃生成（tick開始時点の位置・砲塔向き基準） ===
    const aliveAtStart = this.tanks.filter((t) => t.alive).sort((a, b) => a.id - b.id);
    const tanksSnapshotForPhase2 = this.tanks.map((t) => ({ ...t }));
    const immediateHits: BulletHitEvent[] = [];

    for (const tank of aliveAtStart) {
      const act = actionMap.get(tank.id);
      if (act && act.shoot && tank.cooldownTicks === 0) {
        const bulletId = this.nextBulletId++;
        const spawnResult = resolveShotSpawn(
          tank,
          bulletId,
          tanksSnapshotForPhase2,
          this.walls,
        );
        if (spawnResult.immediateHit) {
          immediateHits.push(spawnResult.immediateHit);
        } else if (spawnResult.spawnedBullet) {
          this.bullets.push(spawnResult.spawnedBullet);
        }
        tank.cooldownTicks = SHOOT_COOLDOWN_TICKS;
      }
    }

    // === フェーズ3: 機体の旋回と移動 ===
    const trajectories = resolveTankMovement(this.tanks, actionMap, this.walls);

    // === フェーズ4: 弾の移動・反射・命中判定 ===
    const hitEvents = resolveBulletsCCD(
      this.bullets,
      this.tanks,
      trajectories,
      this.walls,
      immediateHits,
    );

    // === フェーズ5: ダメージ適用・脱落・タイマー更新・終了判定 ===
    // tick開始時点の無敵状態に基づき一括判定・適用
    const wasInvincibleAtTickStart = new Map<number, boolean>();
    for (const t of this.tanks) {
      wasInvincibleAtTickStart.set(t.id, t.invincibleTicks > 0);
    }

    const damagedTankIds = new Set<number>();
    const tankById = new Map<number, InternalTankState>();
    for (const t of this.tanks) {
      tankById.set(t.id, t);
    }

    for (const hit of hitEvents) {
      const target = tankById.get(hit.targetTankId);
      if (!target || !target.alive) continue;
      if (wasInvincibleAtTickStart.get(target.id)) {
        // 無敵中の被弾はダメージ0（弾はフェーズ4で既に消滅）
        continue;
      }
      target.hp = Math.max(0, target.hp - BULLET_DAMAGE);
      damagedTankIds.add(target.id);
    }

    // HP <= 0 となった機体を脱落確定（脱落機体のタイマーはクリア）、生存して被弾した機体は無敵30tick設定
    for (const t of this.tanks) {
      if (t.alive && t.hp <= 0) {
        t.alive = false;
        t.eliminatedTick = currentTick;
        t.invincibleTicks = 0;
        t.cooldownTicks = 0;
      }
    }
    for (const tankId of damagedTankIds) {
      const target = tankById.get(tankId)!;
      if (target.alive) {
        target.invincibleTicks = INVINCIBLE_TICKS;
      }
    }

    // 生存機体数 <= 1 で即終了判定
    const survivors = this.tanks.filter((t) => t.alive);
    if (survivors.length <= 1) {
      this.finished = true;
      this.tick = currentTick + 1;
      if (survivors.length === 1) {
        this.winnerTankId = survivors[0].id;
        this.isDraw = false;
      } else {
        this.winnerTankId = null;
        this.isDraw = true;
      }
      return false;
    }

    // 未終了の場合: タイマー減算・弾寿命0消滅
    for (const t of this.tanks) {
      if (!t.alive) continue;
      // クールタイム: 毎tick末に1減算（射撃tick末に 60 → 59 となり、t + 60 で 0 になる）
      if (t.cooldownTicks > 0) {
        t.cooldownTicks -= 1;
      }
      // 無敵時間: 本tickで新規設定された機体は減算せず、次tick開始時に30tick残る形とする
      if (t.invincibleTicks > 0 && !damagedTankIds.has(t.id)) {
        t.invincibleTicks -= 1;
      }
    }

    // 弾寿命: 1tick減算し、0 tick に達した弾を即消滅（次tickへ開示しない）
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      this.bullets[i].remainingLifeTicks -= 1;
      if (this.bullets[i].remainingLifeTicks <= 0) {
        this.bullets.splice(i, 1);
      }
    }

    // 経過tickを +1 し、7200到達なら制限時間終了
    this.tick = currentTick + 1;
    if (this.tick >= MAX_TICKS) {
      this.finished = true;
      this.resolveTimeLimitWinner();
      return false;
    }

    return true;
  }

  private resolveTimeLimitWinner(): void {
    const standings = this.computeStandings();
    const topRankCount = standings.filter((s) => s.rank === 1).length;
    if (topRankCount === 1) {
      this.winnerTankId = standings[0].tankId;
      this.isDraw = false;
    } else {
      this.winnerTankId = null;
      this.isDraw = true;
    }
  }

  /**
   * 試合を終了または中断まで実行し、試合記録を返す。
   */
  async runToCompletion(signal?: AbortSignalLike): Promise<MatchRecord> {
    if (signal?.aborted) {
      this.abort();
      return this.getMatchRecord();
    }
    await this.initMatch();

    while (!this.finished) {
      if (signal?.aborted) {
        this.aborted = true;
        this.finished = true;
        break;
      }
      const cont = await this.step();
      if (!cont) break;
    }

    return this.getMatchRecord();
  }

  /** 途中中止フラグを立てて終了状態にする */
  abort(): void {
    this.aborted = true;
    this.finished = true;
  }

  /** 現在の状態から描画用フレームを取得 */
  getCurrentReplayFrame(): ReplayFrame {
    return buildReplayFrame(this.tick, this.tanks, this.bullets);
  }

  /** 試合記録を構築して返す */
  getMatchRecord(): MatchRecord {
    const standings = this.aborted ? [] : this.computeStandings();
    return {
      matchId: this.matchId,
      config: this.config,
      winnerTankId: this.aborted ? null : this.winnerTankId,
      isDraw: this.aborted ? false : this.isDraw,
      aborted: this.aborted,
      ticksElapsed: this.tick,
      durationSeconds: this.tick / TICK_RATE,
      standings,
      errors: [...this.errors],
      inputLog: {
        config: this.config,
        ticks: [...this.inputTicks],
      },
    };
  }

  /** GAME_SPEC 7.1 に従い順位表を算出 */
  computeStandings(): TankStanding[] {
    const sorted = [...this.tanks].sort((a, b) => {
      // 生存機体は脱落済み機体より常に上位
      if (a.alive !== b.alive) {
        return a.alive ? -1 : 1;
      }
      if (a.alive && b.alive) {
        // 生存機体間は残りHPが多いほど上位
        if (b.hp !== a.hp) return b.hp - a.hp;
        return a.id - b.id;
      }
      // 脱落済み機体間は脱落tickが遅いほど上位
      const ta = a.eliminatedTick ?? -1;
      const tb = b.eliminatedTick ?? -1;
      if (tb !== ta) return tb - ta;
      return a.id - b.id;
    });

    const standings: TankStanding[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      let rank = i + 1;
      if (i > 0) {
        const prev = sorted[i - 1];
        const sameTier =
          cur.alive === prev.alive &&
          (cur.alive
            ? cur.hp === prev.hp
            : (cur.eliminatedTick ?? -1) === (prev.eliminatedTick ?? -1));
        if (sameTier) {
          rank = standings[i - 1].rank;
        }
      }
      standings.push({
        rank,
        tankId: cur.id,
        slotIndex: cur.slotIndex,
        aiId: cur.aiId,
        aiVersion: cur.aiVersion,
        name: cur.name,
        alive: cur.alive,
        finalHp: cur.hp,
        eliminatedTick: cur.eliminatedTick,
      });
    }
    return standings;
  }

  /** 内部ランナーをすべて終了（単発試合破棄時用） */
  async disposeRunners(): Promise<void> {
    await Promise.all(
      Array.from(this.runners.values()).map((r) => Promise.resolve(r.terminate())),
    );
  }
}
