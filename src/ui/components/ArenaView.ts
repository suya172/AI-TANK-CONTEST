import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Film,
  Gamepad2,
  Info,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Square,
  StepForward,
  User,
} from 'lucide';
import { MAX_TICKS, TANK_MAX_HP, TICK_RATE } from '../../core/constants.ts';
import { SimulationEngine } from '../../core/engine.ts';
import { getWallPreset, WALL_PRESETS, type WallPresetId } from '../../core/presets.ts';
import { expandReplayFrames } from '../../core/replay.ts';
import { HumanInputRunner } from '../../core/runner.ts';
import type {
  AIRunner,
  MatchConfig,
  MatchMode,
  MatchRecord,
  ParticipantConfig,
  ReplayFrame,
} from '../../core/types.ts';
import { getWallPresetLabel, t } from '../../i18n/index.ts';
import { WebWorkerAIRunner } from '../../runtime/webWorkerRunner.ts';
import { HumanInputController } from '../humanInput.ts';
import { createLucideIcon, setElementWithIcon, setStatusWithIcon } from '../icons.ts';
import { ArenaRenderer, formatWinnerName, getTankColor, getWinnerTankId } from '../renderer.ts';
import type { AppStore } from '../state.ts';
import { openReplayShareModal } from './ReplayShareModal.ts';

type ArenaStatusKind = 'idlePreview' | 'setup' | 'human' | 'live' | 'resetPersist' | 'replay';

/**
 * 対戦設定パネル ＋ 観戦・人間テストプレイ・リプレイ再生画面
 */
export class ArenaView {
  readonly element: HTMLElement;
  private readonly store: AppStore;
  private readonly humanInput = new HumanInputController();
  private readonly renderer: ArenaRenderer;

  // 設定UI要素
  private readonly settingsTitleEl: HTMLElement;
  private readonly modeLabelEl: HTMLLabelElement;
  private readonly modeSelect: HTMLSelectElement;
  private readonly presetLabelEl: HTMLLabelElement;
  private readonly presetSelect: HTMLSelectElement;
  private readonly seedLabelEl: HTMLLabelElement;
  private readonly seedInput: HTMLInputElement;
  private readonly randBtn: HTMLButtonElement;
  private readonly persistCheckbox: HTMLInputElement;
  private readonly persistLabelText: Text;
  private readonly resetPersistBtn: HTMLButtonElement;
  private readonly slotsContainer: HTMLElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly abortBtn: HTMLButtonElement;

  // 観戦・再生UI要素
  private readonly hudTimeEl: HTMLElement;
  private readonly hudTimeTextEl: HTMLSpanElement;
  private readonly hudTanksEl: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly stepBtn: HTMLButtonElement;
  private readonly speedGroupEl: HTMLElement;
  private readonly speedBtns: Map<number, HTMLButtonElement> = new Map();
  private readonly seekSlider: HTMLInputElement;
  private readonly shareVideoBtn: HTMLButtonElement;
  private readonly keyHintsEl: HTMLElement;
  private readonly statusBannerEl: HTMLElement;

  // 実行状態
  private mode: MatchMode = '1v1';
  private slotAiIds: string[] = [];
  private engine: SimulationEngine | null = null;
  private liveRunnersToDispose: AIRunner[] = [];
  private currentWalls = getWallPreset(1).walls;
  private isLiveRunning = false;
  private isPaused = false;
  private speedMultiplier = 1;
  private rafId: number | null = null;
  private lastRafTime = 0;
  private tickAccumulator = 0;
  private stepping = false;
  private statusKind: ArenaStatusKind = 'idlePreview';
  private lastRecord: MatchRecord | null = null;

  // リプレイ状態・待機時初期プレビュー
  private replayFrames: ReplayFrame[] = [];
  private replayIndex = 0;
  private isReplayMode = false;
  private previewFrame: ReplayFrame | null = null;

  constructor(store: AppStore) {
    this.store = store;
    const defaultIds = this.store.aiCatalog.list().map((a) => a.id);
    this.slotAiIds = [
      defaultIds[0] ?? '',
      defaultIds[1] ?? defaultIds[0] ?? '',
      defaultIds[2] ?? defaultIds[0] ?? '',
      defaultIds[0] ?? '',
    ];

    this.element = document.createElement('div');
    this.element.className = 'arena-layout';

    // === 左ペイン: 対戦設定パネル ===
    const left = document.createElement('aside');
    left.className = 'panel';
    this.settingsTitleEl = document.createElement('h2');
    this.settingsTitleEl.className = 'panel-title';
    left.appendChild(this.settingsTitleEl);

    // モード
    const modeGroup = this.createFormGroup('arena-mode');
    this.modeLabelEl = modeGroup.label;
    this.modeSelect = document.createElement('select');
    this.modeSelect.id = 'arena-mode';
    this.populateModeOptions();
    this.modeSelect.addEventListener('change', () => {
      this.mode = this.modeSelect.value as MatchMode;
      this.renderSlotSelectors();
      this.resetToInitialPreview();
    });
    modeGroup.wrap.appendChild(this.modeSelect);
    left.appendChild(modeGroup.wrap);

    // スロットAI選択
    this.slotsContainer = document.createElement('div');
    left.appendChild(this.slotsContainer);
    this.renderSlotSelectors();

    // 壁プリセット
    const presetGroup = this.createFormGroup('arena-preset');
    this.presetLabelEl = presetGroup.label;
    this.presetSelect = document.createElement('select');
    this.presetSelect.id = 'arena-preset';
    this.populatePresetOptions();
    this.presetSelect.addEventListener('change', () => {
      this.resetToInitialPreview();
    });
    presetGroup.wrap.appendChild(this.presetSelect);
    left.appendChild(presetGroup.wrap);

    // シード（入力右端に1px罫線で直結する乱数アイコンボタン）
    const seedGroup = this.createFormGroup('arena-seed');
    this.seedLabelEl = seedGroup.label;
    const seedRow = document.createElement('div');
    seedRow.className = 'input-addon-group';
    this.seedInput = document.createElement('input');
    this.seedInput.id = 'arena-seed';
    this.seedInput.type = 'number';
    this.seedInput.className = 'mono';
    this.seedInput.value = '42';
    this.seedInput.addEventListener('input', () => this.resetToInitialPreview());
    this.seedInput.addEventListener('change', () => this.resetToInitialPreview());
    this.randBtn = document.createElement('button');
    this.randBtn.type = 'button';
    this.randBtn.className = 'addon-btn';
    this.randBtn.addEventListener('click', () => {
      this.seedInput.value = String(Math.floor(Math.random() * 1000000));
      this.resetToInitialPreview();
    });
    seedRow.append(this.seedInput, this.randBtn);
    seedGroup.wrap.appendChild(seedRow);
    left.appendChild(seedGroup.wrap);

    // 状態保持切替
    const persistGroup = document.createElement('div');
    persistGroup.className = 'form-group';
    const label = document.createElement('label');
    label.className = 'checkbox-row';
    this.persistCheckbox = document.createElement('input');
    this.persistCheckbox.type = 'checkbox';
    this.persistCheckbox.addEventListener('change', () => this.resetToInitialPreview());
    this.persistLabelText = document.createTextNode('');
    label.append(this.persistCheckbox, this.persistLabelText);
    persistGroup.appendChild(label);
    left.appendChild(persistGroup);

    // 実行制御ボタン（上段: 開始/中止 2カラム均等幅、下段: 全幅リセット）
    const actionStack = document.createElement('div');
    actionStack.className = 'action-stack';
    const actionRow = document.createElement('div');
    actionRow.className = 'action-grid-2';
    this.startBtn = document.createElement('button');
    this.startBtn.type = 'button';
    this.startBtn.className = 'primary';
    this.startBtn.addEventListener('click', () => void this.startLiveMatch());

    this.abortBtn = document.createElement('button');
    this.abortBtn.type = 'button';
    this.abortBtn.className = 'stop-btn';
    this.abortBtn.disabled = true;
    this.abortBtn.addEventListener('click', () => void this.abortLiveMatch());

    this.resetPersistBtn = document.createElement('button');
    this.resetPersistBtn.type = 'button';
    this.resetPersistBtn.className = 'full-width';
    this.resetPersistBtn.addEventListener('click', () => {
      this.store.resetPersistentRunners();
      this.statusKind = 'resetPersist';
      this.updateStatusText();
    });

    actionRow.append(this.startBtn, this.abortBtn);
    actionStack.append(actionRow, this.resetPersistBtn);
    left.appendChild(actionStack);

    // === 右ペイン: 観戦・テストプレイ・リプレイ ===
    const right = document.createElement('section');
    right.className = 'panel';

    const telemetryFrame = document.createElement('div');
    telemetryFrame.className = 'telemetry-frame';

    const hudBar = document.createElement('div');
    hudBar.className = 'hud-bar';
    this.hudTimeEl = document.createElement('div');
    this.hudTimeEl.className = 'hud-time mono';
    this.hudTimeEl.appendChild(createLucideIcon(Clock, { size: 14, className: 'icon-muted' }));
    this.hudTimeTextEl = document.createElement('span');
    this.hudTimeTextEl.textContent = 'tick 0 / 7200 | 0.0s / 120s';
    this.hudTimeEl.appendChild(this.hudTimeTextEl);
    this.hudTanksEl = document.createElement('div');
    this.hudTanksEl.className = 'hud-tanks';
    hudBar.append(this.hudTimeEl, this.hudTanksEl);

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'canvas-wrap';
    const canvas = document.createElement('canvas');
    canvasWrap.appendChild(canvas);
    this.renderer = new ArenaRenderer(canvas);

    telemetryFrame.append(hudBar, canvasWrap);

    // 再生コントロール
    const controlsBar = document.createElement('div');
    controlsBar.className = 'controls-bar';

    this.pauseBtn = document.createElement('button');
    this.pauseBtn.type = 'button';
    this.pauseBtn.disabled = true;
    this.pauseBtn.addEventListener('click', () => this.togglePause());

    this.stepBtn = document.createElement('button');
    this.stepBtn.type = 'button';
    this.stepBtn.disabled = true;
    this.stepBtn.addEventListener('click', () => void this.stepSingleTick());

    controlsBar.append(this.pauseBtn, this.stepBtn);

    this.speedGroupEl = document.createElement('div');
    this.speedGroupEl.className = 'segmented';
    this.speedGroupEl.setAttribute('role', 'group');
    for (const spd of [0.5, 1, 2]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${spd}x`;
      btn.setAttribute('aria-pressed', String(spd === 1));
      if (spd === 1) btn.classList.add('active-toggle');
      btn.addEventListener('click', () => this.setSpeed(spd));
      this.speedBtns.set(spd, btn);
      this.speedGroupEl.appendChild(btn);
    }
    controlsBar.appendChild(this.speedGroupEl);

    this.seekSlider = document.createElement('input');
    this.seekSlider.type = 'range';
    this.seekSlider.className = 'seek-slider';
    this.seekSlider.min = '0';
    this.seekSlider.max = '0';
    this.seekSlider.value = '0';
    this.seekSlider.disabled = true;
    this.seekSlider.addEventListener('input', () => {
      if (!this.isReplayMode || this.replayFrames.length === 0) return;
      this.replayIndex = Number(this.seekSlider.value);
      this.renderFrame(this.replayFrames[this.replayIndex]);
    });
    controlsBar.appendChild(this.seekSlider);

    this.shareVideoBtn = document.createElement('button');
    this.shareVideoBtn.type = 'button';
    this.shareVideoBtn.disabled = true;
    this.shareVideoBtn.addEventListener('click', () => {
      if (!this.lastRecord) return;
      if (this.isReplayMode && !this.isPaused) {
        this.togglePause();
      }
      openReplayShareModal(this.lastRecord, this.shareVideoBtn);
    });
    controlsBar.appendChild(this.shareVideoBtn);

    // 人間操作キーヒント（テストプレイ時のみ表示）
    this.keyHintsEl = document.createElement('div');
    this.keyHintsEl.className = 'key-hints hidden';

    this.statusBannerEl = document.createElement('div');
    this.statusBannerEl.className = 'status-banner mono';
    this.statusBannerEl.setAttribute('role', 'status');
    this.statusBannerEl.setAttribute('aria-live', 'polite');

    right.append(telemetryFrame, controlsBar, this.keyHintsEl, this.statusBannerEl);
    this.element.append(left, right);

    window.addEventListener('resize', () => {
      this.redraw();
    });

    this.store.subscribe(() => {
      this.renderSlotSelectors();
      if (!this.isLiveRunning && !this.isReplayMode) {
        this.resetToInitialPreview();
      }
    });

    this.applyStaticTexts();
    this.resetToInitialPreview();
  }

  private createFormGroup(htmlFor?: string): { wrap: HTMLElement; label: HTMLLabelElement } {
    const wrap = document.createElement('div');
    wrap.className = 'form-group';
    const label = document.createElement('label');
    label.className = 'form-label';
    if (htmlFor) label.htmlFor = htmlFor;
    wrap.appendChild(label);
    return { wrap, label };
  }

  private populateModeOptions(): void {
    const prev = this.mode;
    this.modeSelect.innerHTML = '';
    const defs: Array<{ val: MatchMode; key: 'mode.1v1Option' | 'mode.3ffaOption' | 'mode.4ffaOption' | 'mode.humanOption' }> = [
      { val: '1v1', key: 'mode.1v1Option' },
      { val: '3ffa', key: 'mode.3ffaOption' },
      { val: '4ffa', key: 'mode.4ffaOption' },
      { val: 'human_vs_ai', key: 'mode.humanOption' },
    ];
    for (const d of defs) {
      const opt = document.createElement('option');
      opt.value = d.val;
      opt.textContent = t(d.key);
      this.modeSelect.appendChild(opt);
    }
    this.modeSelect.value = prev;
  }

  private populatePresetOptions(): void {
    const prev = this.presetSelect.value || '1';
    this.presetSelect.innerHTML = '';
    for (const p of WALL_PRESETS) {
      const opt = document.createElement('option');
      opt.value = String(p.id);
      opt.textContent = `${p.id}: ${getWallPresetLabel(p.id)}`;
      this.presetSelect.appendChild(opt);
    }
    this.presetSelect.value = prev;
  }

  private setPauseButtonVisual(paused: boolean): void {
    setElementWithIcon(
      this.pauseBtn,
      paused ? Play : Pause,
      paused ? t('arena.resumeBtn') : t('arena.pauseBtn'),
      { size: 14 },
    );
  }

  private applyStaticTexts(): void {
    setElementWithIcon(this.settingsTitleEl, SlidersHorizontal, t('arena.settingsTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.modeLabelEl.textContent = t('arena.modeLabel');
    this.presetLabelEl.textContent = t('arena.wallPresetLabel');
    this.seedLabelEl.textContent = t('arena.seedLabel');
    this.randBtn.replaceChildren(createLucideIcon(Shuffle, { size: 14 }));
    this.randBtn.title = t('arena.randomSeedTitle');
    this.randBtn.setAttribute('aria-label', t('arena.randomSeedTitle'));
    this.persistLabelText.textContent = t('arena.persistLabel');
    setElementWithIcon(this.resetPersistBtn, RotateCcw, t('arena.resetPersistBtn'), { size: 14 });
    setElementWithIcon(this.startBtn, Play, t('arena.startBtn'), { size: 14 });
    setElementWithIcon(this.abortBtn, Square, t('arena.abortBtn'), { size: 14 });
    this.setPauseButtonVisual(this.isPaused);
    setElementWithIcon(this.stepBtn, StepForward, t('arena.stepBtn'), { size: 14 });
    this.speedGroupEl.setAttribute('aria-label', t('arena.speedAriaLabel'));
    this.seekSlider.setAttribute('aria-label', t('arena.seekAriaLabel'));
    setElementWithIcon(this.shareVideoBtn, Film, t('share.openBtn'), { size: 14 });

    this.keyHintsEl.innerHTML = '';
    this.keyHintsEl.appendChild(createLucideIcon(Keyboard, { size: 15, className: 'icon-muted' }));
    for (const key of [
      'arena.keyMove',
      'arena.keyBodyTurn',
      'arena.keyTurretTurn',
      'arena.keyShoot',
    ] as const) {
      const span = document.createElement('span');
      span.className = 'key-chip mono';
      span.textContent = t(key);
      this.keyHintsEl.appendChild(span);
    }
  }

  /** 言語切替時に現在の対戦・リプレイ状態を維持したままUIを再描画する */
  applyLocale(): void {
    this.applyStaticTexts();
    this.populateModeOptions();
    this.populatePresetOptions();
    this.renderSlotSelectors();

    if (!this.isLiveRunning && !this.isReplayMode) {
      // 初期プレビュー状態なら同梱AI名も新言語で再構築
      const config = this.buildMatchConfig();
      this.previewFrame = new SimulationEngine(config).getCurrentReplayFrame();
      this.renderFrame(this.previewFrame);
    } else if (this.isReplayMode && this.replayFrames[this.replayIndex]) {
      this.renderFrame(this.replayFrames[this.replayIndex]);
    } else if (this.isLiveRunning && this.engine) {
      this.renderFrame(this.engine.getCurrentReplayFrame());
    }
    this.updateStatusText();
  }

  private getSlotCount(): 2 | 3 | 4 {
    if (this.mode === '3ffa') return 3;
    if (this.mode === '4ffa') return 4;
    return 2;
  }

  private renderSlotSelectors(): void {
    this.slotsContainer.innerHTML = '';
    const count = this.getSlotCount();
    const availableAIs = this.store.aiCatalog.list();
    for (let i = 0; i < count; i++) {
      const selId = `arena-slot-${i}`;
      const isHumanSlot = this.mode === 'human_vs_ai' && i === 0;
      const wrap = document.createElement('div');
      wrap.className = 'form-group';
      const labelRow = document.createElement('div');
      labelRow.className = 'form-label-row';
      const label = document.createElement('label');
      label.className = 'form-label';
      if (!isHumanSlot) label.htmlFor = selId;
      label.textContent = t('arena.slotLabel', { index: i + 1 });
      const verTag = document.createElement('span');
      verTag.className = 'version-tag';
      labelRow.append(label, verTag);
      wrap.appendChild(labelRow);

      if (isHumanSlot) {
        const badge = document.createElement('div');
        badge.className = 'human-badge mono';
        setElementWithIcon(badge, User, t('arena.humanPlayerBadge'), {
          size: 14,
          className: 'icon-muted',
        });
        wrap.appendChild(badge);
      } else {
        const sel = document.createElement('select');
        sel.id = selId;
        for (const ai of availableAIs) {
          const opt = document.createElement('option');
          opt.value = ai.id;
          opt.textContent = ai.name;
          sel.appendChild(opt);
        }
        const preferred = this.slotAiIds[i];
        sel.value = availableAIs.some((a) => a.id === preferred)
          ? preferred
          : (availableAIs[0]?.id ?? '');
        this.slotAiIds[i] = sel.value;
        const syncVer = () => {
          const picked = availableAIs.find((a) => a.id === sel.value);
          verTag.textContent = picked ? `v${picked.version}` : '';
        };
        syncVer();
        sel.addEventListener('change', () => {
          this.slotAiIds[i] = sel.value;
          syncVer();
          this.resetToInitialPreview();
        });
        wrap.appendChild(sel);
      }
      this.slotsContainer.appendChild(wrap);
    }
  }

  private buildMatchConfig(): MatchConfig {
    const count = this.getSlotCount();
    const availableAIs = this.store.aiCatalog.list();
    const participants: ParticipantConfig[] = [];
    for (let i = 0; i < count; i++) {
      if (this.mode === 'human_vs_ai' && i === 0) {
        participants.push({
          slotIndex: 0,
          aiId: 'human',
          aiVersion: '1.0.0',
          name: 'Human',
          isHuman: true,
        });
      } else {
        const aiId = this.slotAiIds[i] || availableAIs[0]?.id || '';
        const mod = this.store.aiCatalog.get(aiId);
        participants.push({
          slotIndex: i,
          aiId,
          aiVersion: mod?.version ?? '1.0.0',
          name: mod ? mod.name : aiId,
          isHuman: false,
        });
      }
    }
    const presetId = Number(this.presetSelect.value) as WallPresetId;
    const parsedSeed = Number.parseInt(this.seedInput.value, 10);
    const seed = Number.isNaN(parsedSeed) ? 42 : parsedSeed;
    return {
      mode: this.mode,
      wallPresetId: presetId,
      seed,
      persistStateAcrossMatches: this.persistCheckbox.checked,
      participants,
    };
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private async cleanupLiveRunners(): Promise<void> {
    for (const r of this.liveRunnersToDispose) {
      await Promise.resolve(r.terminate());
    }
    this.liveRunnersToDispose = [];
  }

  async startLiveMatch(): Promise<void> {
    this.stopLoop();
    await this.cleanupLiveRunners();

    const config = this.buildMatchConfig();
    this.currentWalls = getWallPreset(config.wallPresetId).walls;
    this.isReplayMode = false;
    this.isLiveRunning = true;
    this.isPaused = false;
    this.lastRecord = null;
    this.tickAccumulator = 0;
    this.replayFrames = [];
    this.seekSlider.disabled = true;
    this.seekSlider.max = '0';
    this.seekSlider.value = '0';
    this.shareVideoBtn.disabled = true;

    this.startBtn.disabled = true;
    this.abortBtn.disabled = false;
    this.pauseBtn.disabled = false;
    this.setPauseButtonVisual(false);
    this.stepBtn.disabled = false;
    this.shareVideoBtn.disabled = true;

    const isHuman = config.mode === 'human_vs_ai';
    this.humanInput.setActive(isHuman);
    this.keyHintsEl.classList.toggle('hidden', !isHuman);

    const compiledMap = new Map<string, string | undefined>();
    const persistentRunnerMap = new Map<number, AIRunner>();
    for (const p of config.participants) {
      if (p.isHuman) continue;
      const factorySource = await this.store.aiCatalog.ensureCompiledForRunner(p.aiId);
      compiledMap.set(p.aiId, factorySource);
      if (config.persistStateAcrossMatches) {
        const runner = await this.store.createRunnerForAi(
          p.aiId,
          `arena-slot-${p.slotIndex}-${p.aiId}`,
        );
        persistentRunnerMap.set(p.slotIndex, runner);
      }
    }

    const runnerFactory = (p: ParticipantConfig): AIRunner => {
      if (p.isHuman) {
        return new HumanInputRunner(() => this.humanInput.consumeTickControls());
      }
      if (config.persistStateAcrossMatches) {
        return persistentRunnerMap.get(p.slotIndex)!;
      }
      const r = new WebWorkerAIRunner(p.aiId, compiledMap.get(p.aiId));
      this.liveRunnersToDispose.push(r);
      return r;
    };

    const engine = new SimulationEngine(
      config,
      runnerFactory,
      `match-${Date.now()}`,
    );
    this.engine = engine;

    this.statusKind = 'setup';
    this.updateStatusText();
    await engine.initMatch();
    if (!this.isLiveRunning || this.engine !== engine) {
      return;
    }
    this.renderFrame(engine.getCurrentReplayFrame());
    this.statusKind = isHuman ? 'human' : 'live';
    this.updateStatusText();

    this.lastRafTime = performance.now();
    this.rafId = requestAnimationFrame((ts) => this.loop(ts));
  }

  private async abortLiveMatch(): Promise<void> {
    if (!this.isLiveRunning || !this.engine) return;
    this.stopLoop();
    this.engine.abort();
    const record = this.engine.getMatchRecord();
    await this.finishMatch(record);
  }

  private loop(now: number): void {
    const dt = Math.min(0.1, (now - this.lastRafTime) / 1000);
    this.lastRafTime = now;

    if (!this.isPaused && !this.stepping) {
      if (this.isLiveRunning && this.engine) {
        this.tickAccumulator += dt * TICK_RATE * this.speedMultiplier;
        void this.advanceLiveTicks();
      } else if (this.isReplayMode && this.replayFrames.length > 0) {
        this.tickAccumulator += dt * TICK_RATE * this.speedMultiplier;
        const steps = Math.floor(this.tickAccumulator);
        if (steps > 0) {
          this.tickAccumulator -= steps;
          this.replayIndex = Math.min(this.replayFrames.length - 1, this.replayIndex + steps);
          this.seekSlider.value = String(this.replayIndex);
          this.renderFrame(this.replayFrames[this.replayIndex]);
          if (this.replayIndex >= this.replayFrames.length - 1) {
            this.isPaused = true;
            this.setPauseButtonVisual(true);
          }
        }
      }
    }

    if (this.isLiveRunning || (this.isReplayMode && !this.isPaused)) {
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    } else {
      this.rafId = null;
    }
  }

  private async advanceLiveTicks(): Promise<void> {
    if (!this.engine || this.stepping) return;
    this.stepping = true;
    try {
      const maxStepsPerFrame = this.speedMultiplier >= 2 ? 3 : 2;
      let done = 0;
      while (this.tickAccumulator >= 1 && done < maxStepsPerFrame && this.isLiveRunning) {
        this.tickAccumulator -= 1;
        done += 1;
        const cont = await this.engine.step();
        if (!cont) {
          const record = this.engine.getMatchRecord();
          await this.finishMatch(record);
          return;
        }
      }
      if (this.isLiveRunning && this.engine) {
        this.renderFrame(this.engine.getCurrentReplayFrame());
      }
    } finally {
      this.stepping = false;
    }
  }

  private async finishMatch(record: MatchRecord): Promise<void> {
    this.stopLoop();
    this.isLiveRunning = false;
    this.humanInput.setActive(false);
    this.keyHintsEl.classList.add('hidden');
    await this.cleanupLiveRunners();

    this.store.addRecord(record);
    this.loadReplay(record, false);
  }

  loadReplay(record: MatchRecord, autoPlay = true): void {
    this.stopLoop();
    this.isLiveRunning = false;
    this.humanInput.setActive(false);
    this.keyHintsEl.classList.add('hidden');

    this.currentWalls = getWallPreset(record.config.wallPresetId).walls;
    this.replayFrames = expandReplayFrames(record);
    this.isReplayMode = true;
    this.lastRecord = record;
    this.replayIndex = autoPlay ? 0 : Math.max(0, this.replayFrames.length - 1);
    this.isPaused = !autoPlay;

    this.startBtn.disabled = false;
    this.abortBtn.disabled = true;
    this.pauseBtn.disabled = false;
    this.setPauseButtonVisual(this.isPaused);
    this.stepBtn.disabled = false;

    this.seekSlider.disabled = false;
    this.seekSlider.max = String(Math.max(0, this.replayFrames.length - 1));
    this.seekSlider.value = String(this.replayIndex);
    this.shareVideoBtn.disabled = false;

    const frame = this.replayFrames[this.replayIndex] ?? null;
    if (frame) this.renderFrame(frame);

    this.statusKind = 'replay';
    this.updateStatusText();

    if (autoPlay) {
      this.lastRafTime = performance.now();
      this.tickAccumulator = 0;
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  private togglePause(): void {
    if (!this.isLiveRunning && !this.isReplayMode) return;
    if (this.isReplayMode && this.replayIndex >= this.replayFrames.length - 1 && this.isPaused) {
      this.replayIndex = 0;
      this.seekSlider.value = '0';
      this.tickAccumulator = 0;
      if (this.replayFrames[0]) {
        this.renderFrame(this.replayFrames[0]);
      }
    }
    this.isPaused = !this.isPaused;
    this.setPauseButtonVisual(this.isPaused);
    if (this.isLiveRunning && this.mode === 'human_vs_ai') {
      this.humanInput.setActive(!this.isPaused);
    }
    if (!this.isPaused && this.rafId === null) {
      this.lastRafTime = performance.now();
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  private async stepSingleTick(): Promise<void> {
    if (this.stepping) return;
    if (this.isLiveRunning && this.engine) {
      this.stepping = true;
      try {
        this.isPaused = true;
        this.setPauseButtonVisual(true);
        if (this.mode === 'human_vs_ai') {
          this.humanInput.setActive(false);
        }
        const cont = await this.engine.step();
        if (!cont) {
          await this.finishMatch(this.engine.getMatchRecord());
        } else {
          this.renderFrame(this.engine.getCurrentReplayFrame());
        }
      } finally {
        this.stepping = false;
      }
    } else if (this.isReplayMode && this.replayFrames.length > 0) {
      this.isPaused = true;
      this.setPauseButtonVisual(true);
      this.replayIndex = Math.min(this.replayFrames.length - 1, this.replayIndex + 1);
      this.seekSlider.value = String(this.replayIndex);
      this.renderFrame(this.replayFrames[this.replayIndex]);
    }
  }

  /**
   * 対戦設定の現在値で画面を初期配置（tick 0）へリセットし、Canvas・HUD を即時描画する。
   */
  private resetToInitialPreview(): void {
    this.stopLoop();
    this.isLiveRunning = false;
    this.isReplayMode = false;
    this.isPaused = false;
    this.engine = null;
    this.lastRecord = null;
    this.replayFrames = [];
    this.replayIndex = 0;
    this.tickAccumulator = 0;

    this.humanInput.setActive(false);
    this.keyHintsEl.classList.add('hidden');
    void this.cleanupLiveRunners();

    this.startBtn.disabled = false;
    this.abortBtn.disabled = true;
    this.pauseBtn.disabled = true;
    this.setPauseButtonVisual(false);
    this.stepBtn.disabled = true;
    this.seekSlider.disabled = true;
    this.seekSlider.max = '0';
    this.seekSlider.value = '0';
    this.shareVideoBtn.disabled = true;

    const config = this.buildMatchConfig();
    this.currentWalls = getWallPreset(config.wallPresetId).walls;
    this.previewFrame = new SimulationEngine(config).getCurrentReplayFrame();
    this.renderFrame(this.previewFrame);
    this.statusKind = 'idlePreview';
    this.updateStatusText();
  }

  redraw(): void {
    const frame = this.isReplayMode
      ? (this.replayFrames[this.replayIndex] ?? null)
      : (this.engine?.getCurrentReplayFrame() ?? this.previewFrame);
    this.renderer.render(frame, this.currentWalls, {
      winnerTankId: this.getActiveWinnerTankId(),
    });
  }

  private getActiveWinnerTankId(): number | null {
    if (
      !this.isReplayMode ||
      !this.lastRecord ||
      this.replayFrames.length === 0 ||
      this.replayIndex !== this.replayFrames.length - 1
    ) {
      return null;
    }
    return getWinnerTankId(this.lastRecord);
  }

  private setSpeed(spd: number): void {
    this.speedMultiplier = spd;
    for (const [k, btn] of this.speedBtns) {
      const active = k === spd;
      btn.classList.toggle('active-toggle', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  private renderFrame(frame: ReplayFrame): void {
    const winnerTankId = this.getActiveWinnerTankId();
    this.renderer.render(frame, this.currentWalls, { winnerTankId });
    this.hudTimeTextEl.textContent =
      `tick ${frame.tick} / ${MAX_TICKS} | ${frame.elapsedTime.toFixed(1)}s / ${(MAX_TICKS / TICK_RATE).toFixed(0)}s`;

    this.hudTanksEl.innerHTML = '';
    for (const tInfo of frame.tanks) {
      const color = getTankColor(tInfo.id);
      const isWinner = winnerTankId !== null && tInfo.id === winnerTankId;
      const item = document.createElement('div');
      item.className = `hud-tank mono${tInfo.alive ? '' : ' dead'}${isWinner ? ' winner' : ''}`;
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = color;

      const hpTrack = document.createElement('span');
      hpTrack.className = 'hud-hp-bar';
      const hpFill = document.createElement('span');
      hpFill.className = 'hud-hp-fill';
      hpFill.style.display = 'block';
      const ratio = Math.max(0, Math.min(1, tInfo.hp / TANK_MAX_HP));
      hpFill.style.width = `${Math.round(ratio * 100)}%`;
      hpFill.style.background = ratio > 0.4 ? color : 'var(--danger)';
      hpTrack.appendChild(hpFill);

      const nameSpan = document.createElement('span');
      nameSpan.textContent = `#${tInfo.id} ${tInfo.name}`;

      const hpNum = document.createElement('span');
      hpNum.className = 'mono';
      hpNum.style.display = 'inline-block';
      hpNum.style.minWidth = '3ch';
      hpNum.style.textAlign = 'right';
      hpNum.style.fontWeight = '600';
      hpNum.textContent = String(tInfo.hp);

      item.append(sw, nameSpan, hpNum);
      if (isWinner) {
        const winBadge = document.createElement('span');
        winBadge.className = 'hud-win-tag mono';
        winBadge.textContent = 'WIN';
        item.appendChild(winBadge);
      }
      if (this.mode === 'human_vs_ai' && tInfo.id === 1 && !this.isReplayMode) {
        const ctSpan = document.createElement('span');
        ctSpan.className = 'mono';
        ctSpan.style.color = 'var(--text-secondary)';
        ctSpan.textContent = `CT:${tInfo.cooldown.toFixed(2)}s`;
        item.appendChild(ctSpan);
      }
      item.appendChild(hpTrack);
      this.hudTanksEl.appendChild(item);
    }
  }

  private updateStatusText(): void {
    switch (this.statusKind) {
      case 'idlePreview':
        setStatusWithIcon(this.statusBannerEl, Info, t('arena.statusIdlePreview'), 'icon-muted');
        break;
      case 'setup':
        setStatusWithIcon(this.statusBannerEl, Activity, t('arena.statusSetup'), 'icon-ok');
        break;
      case 'human':
        setStatusWithIcon(this.statusBannerEl, Gamepad2, t('arena.statusHuman'), 'icon-ok');
        break;
      case 'live':
        setStatusWithIcon(this.statusBannerEl, Activity, t('arena.statusLive'), 'icon-ok');
        break;
      case 'resetPersist':
        setStatusWithIcon(this.statusBannerEl, RotateCcw, t('arena.resetPersistDone'), 'icon-ok');
        break;
      case 'replay': {
        const rec = this.lastRecord;
        if (!rec) {
          setStatusWithIcon(this.statusBannerEl, Info, t('common.waiting'), 'icon-muted');
          return;
        }
        const summary = rec.aborted
          ? t('arena.summaryAborted', { tick: rec.ticksElapsed })
          : rec.isDraw
            ? t('arena.summaryDraw', {
                tick: rec.ticksElapsed,
                seconds: rec.durationSeconds.toFixed(1),
              })
            : t('arena.summaryWin', {
                winner: formatWinnerName(rec, t('common.unknown')),
                tick: rec.ticksElapsed,
                seconds: rec.durationSeconds.toFixed(1),
              });
        const errText =
          rec.errors.length > 0 ? t('arena.summaryErrors', { count: rec.errors.length }) : '';
        const hasWarn = rec.aborted || rec.errors.length > 0;
        setStatusWithIcon(
          this.statusBannerEl,
          hasWarn ? AlertTriangle : CheckCircle2,
          `${summary}${errText}`,
          hasWarn ? 'icon-warn' : 'icon-ok',
        );
        break;
      }
    }
  }
}
