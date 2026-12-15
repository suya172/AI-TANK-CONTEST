import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Grid3x3,
  Info,
  ListOrdered,
  Play,
  SlidersHorizontal,
  Square,
  Trophy,
} from 'lucide';
import { runRoundRobinTournament, type TournamentResult } from '../../core/tournament.ts';
import { getWallPresetLabel, t } from '../../i18n/index.ts';
import { WebWorkerAIRunner } from '../../runtime/webWorkerRunner.ts';
import { createLucideIcon, setElementWithIcon, setStatusWithIcon } from '../icons.ts';
import { formatWinnerName } from '../renderer.ts';
import type { AppStore } from '../state.ts';

/**
 * 総当たり戦・集計画面（参加AI選択 → ヘッドレス並列実行 → 順位表・対戦マトリクス・個別リプレイ再生）
 */
export class TournamentView {
  readonly element: HTMLElement;
  private readonly store: AppStore;

  private readonly settingsTitleEl: HTMLElement;
  private readonly aiGroup: HTMLElement;
  private readonly aiCheckboxes = new Map<string, HTMLInputElement>();
  private readonly seedLabelEl: HTMLLabelElement;
  private readonly seedInput: HTMLInputElement;
  private readonly persistCheckbox: HTMLInputElement;
  private readonly persistLabelText: Text;
  private readonly runBtn: HTMLButtonElement;
  private readonly abortBtn: HTMLButtonElement;
  private readonly progressEl: HTMLElement;
  private readonly progressTrackEl: HTMLElement;
  private readonly progressFillEl: HTMLElement;
  private readonly resultContainer: HTMLElement;

  private abortController: AbortController | null = null;
  private lastResult: TournamentResult | null = null;
  private progressState:
    | { kind: 'waiting' }
    | { kind: 'selectAtLeastTwo' }
    | { kind: 'starting' }
    | { kind: 'running'; done: number; total: number; pct: number }
    | { kind: 'aborted'; executed: number; total: number; elapsed: string }
    | { kind: 'completed'; total: number; elapsed: string } = { kind: 'waiting' };

  constructor(store: AppStore) {
    this.store = store;
    this.element = document.createElement('div');
    this.element.className = 'arena-layout';

    // 左ペイン: 総当たり設定
    const left = document.createElement('aside');
    left.className = 'panel';
    this.settingsTitleEl = document.createElement('h2');
    this.settingsTitleEl.className = 'panel-title';
    left.appendChild(this.settingsTitleEl);

    this.aiGroup = document.createElement('div');
    this.aiGroup.className = 'form-group';
    this.renderAICheckboxes();
    left.appendChild(this.aiGroup);

    const seedGroup = document.createElement('div');
    seedGroup.className = 'form-group';
    this.seedLabelEl = document.createElement('label');
    this.seedLabelEl.className = 'form-label';
    this.seedLabelEl.htmlFor = 'tournament-seed';
    this.seedInput = document.createElement('input');
    this.seedInput.id = 'tournament-seed';
    this.seedInput.type = 'number';
    this.seedInput.className = 'mono';
    this.seedInput.value = '2026';
    seedGroup.append(this.seedLabelEl, this.seedInput);
    left.appendChild(seedGroup);

    const persistGroup = document.createElement('div');
    persistGroup.className = 'form-group';
    const persistLabel = document.createElement('label');
    persistLabel.className = 'checkbox-row';
    this.persistCheckbox = document.createElement('input');
    this.persistCheckbox.type = 'checkbox';
    this.persistLabelText = document.createTextNode('');
    persistLabel.append(this.persistCheckbox, this.persistLabelText);
    persistGroup.appendChild(persistLabel);
    left.appendChild(persistGroup);

    const btnRow = document.createElement('div');
    btnRow.className = 'action-grid-2';
    this.runBtn = document.createElement('button');
    this.runBtn.type = 'button';
    this.runBtn.className = 'primary';
    this.runBtn.addEventListener('click', () => void this.runTournament());

    this.abortBtn = document.createElement('button');
    this.abortBtn.type = 'button';
    this.abortBtn.className = 'stop-btn';
    this.abortBtn.disabled = true;
    this.abortBtn.addEventListener('click', () => this.abortController?.abort());
    btnRow.append(this.runBtn, this.abortBtn);
    left.appendChild(btnRow);

    this.progressTrackEl = document.createElement('div');
    this.progressTrackEl.className = 'progress-track';
    this.progressTrackEl.setAttribute('role', 'progressbar');
    this.progressTrackEl.setAttribute('aria-valuemin', '0');
    this.progressTrackEl.setAttribute('aria-valuemax', '100');
    this.progressTrackEl.setAttribute('aria-valuenow', '0');
    this.progressFillEl = document.createElement('div');
    this.progressFillEl.className = 'progress-fill';
    this.progressTrackEl.appendChild(this.progressFillEl);
    left.appendChild(this.progressTrackEl);

    this.progressEl = document.createElement('div');
    this.progressEl.className = 'status-banner mono';
    this.progressEl.setAttribute('role', 'status');
    this.progressEl.setAttribute('aria-live', 'polite');
    left.appendChild(this.progressEl);

    // 右ペイン: 集計・マトリクス・個別試合
    const right = document.createElement('section');
    right.className = 'panel';
    this.resultContainer = document.createElement('div');
    right.appendChild(this.resultContainer);

    this.element.append(left, right);
    this.store.subscribe(() => this.renderAICheckboxes());
    this.applyLocale();
  }

  /** 言語切替時に選択状態と結果を保持したまま再描画する */
  applyLocale(): void {
    setElementWithIcon(this.settingsTitleEl, SlidersHorizontal, t('tournament.settingsTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.seedLabelEl.textContent = t('tournament.baseSeedLabel');
    this.persistLabelText.textContent = t('tournament.persistLabel');
    setElementWithIcon(this.runBtn, Play, t('tournament.runBtn'), { size: 14 });
    setElementWithIcon(this.abortBtn, Square, t('tournament.abortBtn'), { size: 14 });
    this.progressTrackEl.setAttribute('aria-label', t('tournament.progressAriaLabel'));
    this.renderAICheckboxes();
    this.updateProgressText();
    if (this.lastResult) {
      this.renderResult(this.lastResult);
    } else {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.append(
        createLucideIcon(Trophy, { size: 24, strokeWidth: 1.5, className: 'icon-muted' }),
        document.createTextNode(t('tournament.emptyState')),
      );
      this.resultContainer.replaceChildren(empty);
    }
  }

  private renderAICheckboxes(): void {
    const prevChecked = new Map<string, boolean>();
    for (const [id, cb] of this.aiCheckboxes) {
      prevChecked.set(id, cb.checked);
    }
    this.aiCheckboxes.clear();
    this.aiGroup.innerHTML = '';

    const aiLabel = document.createElement('div');
    aiLabel.className = 'form-label';
    aiLabel.textContent = t('tournament.participantsLabel');
    this.aiGroup.appendChild(aiLabel);

    for (const ai of this.store.aiCatalog.list()) {
      const row = document.createElement('label');
      row.className = 'checkbox-row-split';
      const mainSpan = document.createElement('span');
      mainSpan.className = 'checkbox-row-main';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = prevChecked.has(ai.id) ? Boolean(prevChecked.get(ai.id)) : true;
      cb.disabled = this.abortController !== null;
      this.aiCheckboxes.set(ai.id, cb);
      mainSpan.append(cb, document.createTextNode(ai.name));

      const verTag = document.createElement('span');
      verTag.className = 'version-tag';
      verTag.textContent = `v${ai.version}`;

      row.append(mainSpan, verTag);
      this.aiGroup.appendChild(row);
    }
  }

  private async runTournament(): Promise<void> {
    const selected = this.store.aiCatalog
      .listMetadata()
      .filter((m) => this.aiCheckboxes.get(m.id)?.checked);
    if (selected.length < 2) {
      this.progressState = { kind: 'selectAtLeastTwo' };
      this.updateProgressText();
      return;
    }

    const compiledSources = new Map<string, string | undefined>();
    for (const m of selected) {
      compiledSources.set(m.id, await this.store.aiCatalog.ensureCompiledForRunner(m.id));
    }

    const parsedSeed = Number.parseInt(this.seedInput.value, 10);
    const baseSeed = Number.isNaN(parsedSeed) ? 2026 : parsedSeed;
    const persist = this.persistCheckbox.checked;
    const controller = new AbortController();
    this.abortController = controller;

    this.runBtn.disabled = true;
    this.abortBtn.disabled = false;
    this.seedInput.disabled = true;
    this.persistCheckbox.disabled = true;
    for (const cb of this.aiCheckboxes.values()) cb.disabled = true;
    this.setProgress(0);
    this.progressState = { kind: 'starting' };
    this.updateProgressText();

    const t0 = performance.now();
    try {
      const result = await runRoundRobinTournament(
        (p) => new WebWorkerAIRunner(p.aiId, compiledSources.get(p.aiId)),
        {
          participants: selected,
          baseSeed,
          persistStateAcrossMatches: persist,
          concurrency: 4,
          signal: controller.signal,
          onMatchComplete: (done, total) => {
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            this.setProgress(pct);
            this.progressState = { kind: 'running', done, total, pct };
            this.updateProgressText();
          },
        },
      );
      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      const executedMatches = result.matches.filter((m) => !(m.aborted && m.ticksElapsed === 0));
      if (controller.signal.aborted) {
        this.progressState = {
          kind: 'aborted',
          executed: executedMatches.length,
          total: result.matches.length,
          elapsed,
        };
      } else {
        this.setProgress(100);
        this.progressState = {
          kind: 'completed',
          total: result.matches.length,
          elapsed,
        };
      }
      this.updateProgressText();
      this.lastResult = result;
      this.store.addRecords(executedMatches);
      this.renderResult(result);
    } finally {
      this.runBtn.disabled = false;
      this.abortBtn.disabled = true;
      this.seedInput.disabled = false;
      this.persistCheckbox.disabled = false;
      for (const cb of this.aiCheckboxes.values()) cb.disabled = false;
      this.abortController = null;
    }
  }

  private updateProgressText(): void {
    const s = this.progressState;
    switch (s.kind) {
      case 'waiting':
        setStatusWithIcon(this.progressEl, Info, t('common.waiting'), 'icon-muted');
        break;
      case 'selectAtLeastTwo':
        setStatusWithIcon(
          this.progressEl,
          AlertTriangle,
          t('tournament.selectAtLeastTwo'),
          'icon-warn',
        );
        break;
      case 'starting':
        setStatusWithIcon(this.progressEl, Activity, t('tournament.starting'), 'icon-ok');
        break;
      case 'running':
        setStatusWithIcon(
          this.progressEl,
          Activity,
          t('tournament.running', {
            done: s.done,
            total: s.total,
            pct: s.pct,
          }),
          'icon-ok',
        );
        break;
      case 'aborted':
        setStatusWithIcon(
          this.progressEl,
          Square,
          t('tournament.aborted', {
            executed: s.executed,
            total: s.total,
            elapsed: s.elapsed,
          }),
          'icon-warn',
        );
        break;
      case 'completed':
        setStatusWithIcon(
          this.progressEl,
          CheckCircle2,
          t('tournament.completed', {
            total: s.total,
            elapsed: s.elapsed,
          }),
          'icon-ok',
        );
        break;
    }
  }

  private renderResult(result: TournamentResult): void {
    this.resultContainer.innerHTML = '';

    // 1. 順位表
    const rankTitle = document.createElement('h3');
    rankTitle.className = 'panel-title';
    setElementWithIcon(rankTitle, Trophy, t('tournament.standingsTitle'), {
      size: 15,
      className: 'icon-ok',
    });
    this.resultContainer.appendChild(rankTitle);

    const rankTable = document.createElement('table');
    rankTable.innerHTML = `
      <thead>
        <tr>
          <th>${this.escapeHtml(t('tournament.colRank'))}</th>
          <th>${this.escapeHtml(t('tournament.colAi'))}</th>
          <th>${this.escapeHtml(t('tournament.colVersion'))}</th>
          <th>${this.escapeHtml(t('tournament.colPlayed'))}</th>
          <th>${this.escapeHtml(t('tournament.colWins'))}</th>
          <th>${this.escapeHtml(t('tournament.colDraws'))}</th>
          <th>${this.escapeHtml(t('tournament.colLosses'))}</th>
          <th>${this.escapeHtml(t('tournament.colPoints'))}</th>
          <th>${this.escapeHtml(t('tournament.colWinRate'))}</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const rankBody = rankTable.querySelector('tbody')!;
    for (const s of result.standings) {
      const tr = document.createElement('tr');
      tr.className = 'mono';
      const localizedName = this.store.aiCatalog.get(s.aiId)?.name ?? s.name;
      tr.innerHTML = `
        <td>${s.rank}</td>
        <td>${this.escapeHtml(localizedName)}</td>
        <td>${this.escapeHtml(s.version)}</td>
        <td>${s.played}</td>
        <td>${s.wins}</td>
        <td>${s.draws}</td>
        <td>${s.losses}</td>
        <td><strong>${s.points.toFixed(1)}</strong></td>
        <td>${(s.winRate * 100).toFixed(1)}%</td>
      `;
      rankBody.appendChild(tr);
    }
    this.resultContainer.appendChild(rankTable);

    // 2. 対戦マトリクス
    const matTitle = document.createElement('h3');
    matTitle.className = 'panel-title';
    matTitle.style.marginTop = '16px';
    setElementWithIcon(matTitle, Grid3x3, t('tournament.matrixTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.resultContainer.appendChild(matTitle);

    const matTable = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    headRow.innerHTML = `<th>${this.escapeHtml(t('tournament.colAi'))}</th>`;
    for (const s of result.standings) {
      const th = document.createElement('th');
      th.textContent = this.store.aiCatalog.get(s.aiId)?.name ?? s.name;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    matTable.appendChild(thead);

    const matBody = document.createElement('tbody');
    for (const rowAi of result.standings) {
      const tr = document.createElement('tr');
      tr.className = 'mono';
      const thCell = document.createElement('td');
      thCell.textContent = this.store.aiCatalog.get(rowAi.aiId)?.name ?? rowAi.name;
      tr.appendChild(thCell);

      const rowMap = result.matrix.get(rowAi.aiId);
      for (const colAi of result.standings) {
        const td = document.createElement('td');
        if (rowAi.aiId === colAi.aiId) {
          td.textContent = t('common.none');
        } else {
          const cell = rowMap?.get(colAi.aiId);
          td.textContent = cell
            ? `${cell.wins}-${cell.draws}-${cell.losses} (${cell.points.toFixed(1)})`
            : t('common.unknown');
        }
        tr.appendChild(td);
      }
      matBody.appendChild(tr);
    }
    matTable.appendChild(matBody);
    this.resultContainer.appendChild(matTable);

    // 3. 個別試合リプレイ導線
    const matchTitle = document.createElement('h3');
    matchTitle.className = 'panel-title';
    matchTitle.style.marginTop = '16px';
    setElementWithIcon(matchTitle, ListOrdered, t('tournament.matchesTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.resultContainer.appendChild(matchTitle);

    const matchTable = document.createElement('table');
    matchTable.innerHTML = `
      <thead>
        <tr>
          <th>${this.escapeHtml(t('tournament.colMatchId'))}</th>
          <th>${this.escapeHtml(t('tournament.colWall'))}</th>
          <th>${this.escapeHtml(t('tournament.colMatchup'))}</th>
          <th>${this.escapeHtml(t('tournament.colResult'))}</th>
          <th>${this.escapeHtml(t('tournament.colDuration'))}</th>
          <th>${this.escapeHtml(t('tournament.colErrors'))}</th>
          <th></th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const mBody = matchTable.querySelector('tbody')!;
    for (const m of result.matches) {
      const tr = document.createElement('tr');
      tr.className = 'mono';
      const pNames = m.config.participants.map((p) => p.name).join(' vs ');
      const presetName = getWallPresetLabel(m.config.wallPresetId);
      const outcome = m.aborted
        ? t('tournament.outcomeAborted')
        : m.isDraw
          ? t('tournament.outcomeDraw')
          : t('tournament.outcomeWin', { name: formatWinnerName(m, t('common.unknown')) });
      const errBadge =
        m.errors.length > 0
          ? `<span class="error-badge">${m.errors.length}</span>`
          : `<span class="ok-badge">0</span>`;

      tr.innerHTML = `
        <td>${this.escapeHtml(m.matchId)}</td>
        <td>${m.config.wallPresetId}:${this.escapeHtml(presetName)}</td>
        <td>${this.escapeHtml(pNames)}</td>
        <td>${this.escapeHtml(outcome)}</td>
        <td>${m.ticksElapsed}t (${m.durationSeconds.toFixed(1)}s)</td>
        <td>${errBadge}</td>
        <td></td>
      `;
      const errTd = tr.children[5] as HTMLElement;
      errTd.innerHTML = '';
      if (m.errors.length > 0) {
        const badge = document.createElement('span');
        badge.className = 'error-badge';
        setElementWithIcon(badge, AlertTriangle, String(m.errors.length), { size: 13 });
        errTd.appendChild(badge);
      } else {
        const badge = document.createElement('span');
        badge.className = 'ok-badge';
        badge.textContent = '0';
        errTd.appendChild(badge);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      setElementWithIcon(btn, Play, t('tournament.replayBtn'), { size: 13 });
      btn.addEventListener('click', () => this.store.openReplay(m));
      tr.lastElementChild!.appendChild(btn);
      mBody.appendChild(tr);
    }
    this.resultContainer.appendChild(matchTable);
  }

  private setProgress(percent: number): void {
    const clamped = Math.max(0, Math.min(100, percent));
    this.progressFillEl.style.width = `${clamped}%`;
    this.progressTrackEl.setAttribute('aria-valuenow', String(clamped));
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
