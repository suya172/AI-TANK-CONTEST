import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  Inbox,
  Play,
  RotateCcw,
  ScrollText,
  Search,
  Trash2,
  Trophy,
} from 'lucide';
import type { MatchMode, MatchRecord } from '../../core/types.ts';
import { getModeLabel, getWallPresetLabel, t } from '../../i18n/index.ts';
import { createLucideIcon, setElementWithIcon } from '../icons.ts';
import { formatWinnerName } from '../renderer.ts';
import type { AppStore } from '../state.ts';
import { openReplayShareModal } from './ReplayShareModal.ts';

export type LogErrorFilter = 'all' | 'withErrors' | 'noErrors';

export interface LogFilterCriteria {
  readonly query: string;
  readonly mode: 'all' | MatchMode;
  readonly errorFilter: LogErrorFilter;
}

/**
 * 試合記録リストを検索文字列・対戦形式・エラー有無で絞り込む純粋関数。
 */
export function filterMatchRecords(
  records: readonly MatchRecord[],
  criteria: LogFilterCriteria,
): MatchRecord[] {
  const q = criteria.query.trim().toLowerCase();
  return records.filter((rec) => {
    if (criteria.mode !== 'all' && rec.config.mode !== criteria.mode) {
      return false;
    }
    if (criteria.errorFilter === 'withErrors' && rec.errors.length === 0) {
      return false;
    }
    if (criteria.errorFilter === 'noErrors' && rec.errors.length > 0) {
      return false;
    }
    if (q.length > 0) {
      const idHit = rec.matchId.toLowerCase().includes(q);
      const participantHit = rec.config.participants.some(
        (p) => p.name.toLowerCase().includes(q) || p.aiId.toLowerCase().includes(q),
      );
      const standingHit = rec.standings.some(
        (s) => s.name.toLowerCase().includes(q) || s.aiId.toLowerCase().includes(q),
      );
      if (!idHit && !participantHit && !standingHit) {
        return false;
      }
    }
    return true;
  });
}

/**
 * 試合記録・エラーログビューア・フィルタリング・削除・JSONエクスポート画面
 */
export class LogViewer {
  readonly element: HTMLElement;
  private readonly store: AppStore;
  private readonly listTitleEl: HTMLElement;
  private readonly countBadgeEl: HTMLSpanElement;
  private readonly searchInput: HTMLInputElement;
  private readonly modeFilterSelect: HTMLSelectElement;
  private readonly errorFilterSelect: HTMLSelectElement;
  private readonly resetFilterBtn: HTMLButtonElement;
  private readonly listHeadRow: HTMLTableRowElement;
  private readonly listBody: HTMLElement;
  private readonly detailEl: HTMLElement;
  private readonly exportAllBtn: HTMLButtonElement;
  private readonly deleteFilteredBtn: HTMLButtonElement;
  private selectedMatchId: string | null = null;

  constructor(store: AppStore) {
    this.store = store;
    this.element = document.createElement('div');
    this.element.className = 'grid-2';

    // 左: 試合記録一覧＋フィルタツールバー
    const left = document.createElement('section');
    left.className = 'panel';

    const headerRow = document.createElement('div');
    headerRow.className = 'panel-header-bar';
    this.listTitleEl = document.createElement('h2');
    this.listTitleEl.className = 'panel-title';

    this.countBadgeEl = document.createElement('span');
    this.countBadgeEl.className = 'count-pill mono';

    this.exportAllBtn = document.createElement('button');
    this.exportAllBtn.type = 'button';
    this.exportAllBtn.className = 'fit';
    this.exportAllBtn.addEventListener('click', () =>
      this.downloadJson(this.store.records, 'all-matches.json'),
    );

    this.deleteFilteredBtn = document.createElement('button');
    this.deleteFilteredBtn.type = 'button';
    this.deleteFilteredBtn.className = 'fit danger';
    this.deleteFilteredBtn.addEventListener('click', () => this.handleDeleteFiltered());

    headerRow.append(
      this.listTitleEl,
      this.countBadgeEl,
      this.exportAllBtn,
      this.deleteFilteredBtn,
    );
    left.appendChild(headerRow);

    // フィルタバー
    const filterBar = document.createElement('div');
    filterBar.className = 'log-filter-bar';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'search-input-wrap';
    searchWrap.appendChild(createLucideIcon(Search, { size: 13, className: 'icon-muted' }));
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.className = 'mono';
    this.searchInput.addEventListener('input', () => this.render());
    searchWrap.appendChild(this.searchInput);

    this.modeFilterSelect = document.createElement('select');
    this.modeFilterSelect.addEventListener('change', () => this.render());

    this.errorFilterSelect = document.createElement('select');
    this.errorFilterSelect.addEventListener('change', () => this.render());

    this.resetFilterBtn = document.createElement('button');
    this.resetFilterBtn.type = 'button';
    this.resetFilterBtn.className = 'fit';
    this.resetFilterBtn.addEventListener('click', () => this.resetFilters());

    filterBar.append(searchWrap, this.modeFilterSelect, this.errorFilterSelect, this.resetFilterBtn);
    left.appendChild(filterBar);

    const table = document.createElement('table');
    table.className = 'log-list-table';
    const thead = document.createElement('thead');
    this.listHeadRow = document.createElement('tr');
    thead.appendChild(this.listHeadRow);
    this.listBody = document.createElement('tbody');
    table.append(thead, this.listBody);
    left.appendChild(table);

    // 右: 詳細・エラーログ
    const right = document.createElement('section');
    right.className = 'panel';
    this.detailEl = document.createElement('div');
    right.appendChild(this.detailEl);

    this.element.append(left, right);

    this.store.subscribe(() => this.render());
    this.applyLocale();
  }

  applyLocale(): void {
    setElementWithIcon(this.listTitleEl, ScrollText, t('logs.listTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    setElementWithIcon(this.exportAllBtn, Download, t('logs.exportAllBtn'), { size: 14 });
    setElementWithIcon(this.deleteFilteredBtn, Trash2, t('logs.deleteFilteredBtn'), { size: 14 });
    this.searchInput.placeholder = t('logs.filterSearchPlaceholder');
    this.searchInput.setAttribute('aria-label', t('logs.filterSearchPlaceholder'));
    setElementWithIcon(this.resetFilterBtn, RotateCcw, t('logs.filterResetBtn'), { size: 13 });

    this.populateFilterOptions();

    this.listHeadRow.innerHTML = `
      <th>${this.escapeHtml(t('logs.colMatchId'))}</th>
      <th>${this.escapeHtml(t('logs.colMode'))}</th>
      <th>${this.escapeHtml(t('logs.colWall'))}</th>
      <th>${this.escapeHtml(t('logs.colResult'))}</th>
      <th>${this.escapeHtml(t('logs.colTime'))}</th>
      <th>${this.escapeHtml(t('logs.colErrors'))}</th>
      <th style="width: 34px;"></th>
    `;
    this.render();
  }

  private populateFilterOptions(): void {
    const prevMode = this.modeFilterSelect.value || 'all';
    this.modeFilterSelect.innerHTML = '';
    const modeDefs: Array<{ val: 'all' | MatchMode; label: string }> = [
      { val: 'all', label: t('logs.filterModeAll') },
      { val: '1v1', label: getModeLabel('1v1') },
      { val: '3ffa', label: getModeLabel('3ffa') },
      { val: '4ffa', label: getModeLabel('4ffa') },
      { val: 'human_vs_ai', label: getModeLabel('human_vs_ai') },
    ];
    for (const d of modeDefs) {
      const opt = document.createElement('option');
      opt.value = d.val;
      opt.textContent = d.label;
      this.modeFilterSelect.appendChild(opt);
    }
    this.modeFilterSelect.value = modeDefs.some((d) => d.val === prevMode) ? prevMode : 'all';

    const prevErr = this.errorFilterSelect.value || 'all';
    this.errorFilterSelect.innerHTML = '';
    const errDefs: Array<{ val: LogErrorFilter; label: string }> = [
      { val: 'all', label: t('logs.filterErrAll') },
      { val: 'withErrors', label: t('logs.filterErrOnly') },
      { val: 'noErrors', label: t('logs.filterErrNone') },
    ];
    for (const d of errDefs) {
      const opt = document.createElement('option');
      opt.value = d.val;
      opt.textContent = d.label;
      this.errorFilterSelect.appendChild(opt);
    }
    this.errorFilterSelect.value = errDefs.some((d) => d.val === prevErr) ? prevErr : 'all';
  }

  private getFilterCriteria(): LogFilterCriteria {
    return {
      query: this.searchInput.value,
      mode: (this.modeFilterSelect.value || 'all') as 'all' | MatchMode,
      errorFilter: (this.errorFilterSelect.value || 'all') as LogErrorFilter,
    };
  }

  private isFilterActive(criteria: LogFilterCriteria): boolean {
    return (
      criteria.query.trim().length > 0 ||
      criteria.mode !== 'all' ||
      criteria.errorFilter !== 'all'
    );
  }

  private resetFilters(): void {
    this.searchInput.value = '';
    this.modeFilterSelect.value = 'all';
    this.errorFilterSelect.value = 'all';
    this.render();
  }

  private handleDeleteSingle(matchId: string): void {
    if (!window.confirm(t('logs.confirmDelete', { id: matchId }))) {
      return;
    }
    this.store.deleteRecord(matchId);
  }

  private handleDeleteFiltered(): void {
    const filtered = filterMatchRecords(this.store.records, this.getFilterCriteria());
    if (filtered.length === 0) return;
    if (!window.confirm(t('logs.confirmDeleteMany', { count: filtered.length }))) {
      return;
    }
    this.store.deleteRecords(new Set(filtered.map((r) => r.matchId)));
  }

  private createEmptyState(message: string, withResetButton = false): HTMLElement {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.append(
      createLucideIcon(Inbox, { size: 24, strokeWidth: 1.5, className: 'icon-muted' }),
      document.createTextNode(message),
    );
    if (withResetButton) {
      const btn = document.createElement('button');
      btn.type = 'button';
      setElementWithIcon(btn, RotateCcw, t('logs.filterResetBtn'), { size: 13 });
      btn.addEventListener('click', () => this.resetFilters());
      empty.appendChild(btn);
    }
    return empty;
  }

  private render(): void {
    this.listBody.innerHTML = '';
    const total = this.store.records.length;
    const criteria = this.getFilterCriteria();
    const filtered = filterMatchRecords(this.store.records, criteria);
    const hasFilter = this.isFilterActive(criteria);

    this.countBadgeEl.textContent = t('logs.filterCount', {
      shown: filtered.length,
      total,
    });
    this.exportAllBtn.disabled = total === 0;
    this.deleteFilteredBtn.disabled = filtered.length === 0;
    this.resetFilterBtn.disabled = !hasFilter;

    if (total === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 7;
      td.appendChild(this.createEmptyState(t('logs.emptyList')));
      tr.appendChild(td);
      this.listBody.appendChild(tr);
      this.detailEl.replaceChildren(this.createEmptyState(t('logs.emptyDetail')));
      return;
    }

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 7;
      td.appendChild(this.createEmptyState(t('logs.emptyFiltered'), true));
      tr.appendChild(td);
      this.listBody.appendChild(tr);
      this.detailEl.replaceChildren(this.createEmptyState(t('logs.emptySelect')));
      return;
    }

    if (!this.selectedMatchId || !filtered.some((r) => r.matchId === this.selectedMatchId)) {
      this.selectedMatchId = filtered[0].matchId;
    }

    for (const rec of filtered) {
      const tr = document.createElement('tr');
      const isSelected = rec.matchId === this.selectedMatchId;
      tr.className = `mono selectable-row${isSelected ? ' selected' : ''}`;
      tr.tabIndex = 0;
      tr.setAttribute('aria-selected', String(isSelected));

      const outcome = rec.aborted
        ? t('logs.outcomeAborted')
        : rec.isDraw
          ? t('logs.outcomeDraw')
          : t('logs.outcomeWin', { name: formatWinnerName(rec, t('common.unknown')) });
      tr.innerHTML = `
        <td>${this.escapeHtml(rec.matchId)}</td>
        <td>${this.escapeHtml(getModeLabel(rec.config.mode))}</td>
        <td>${rec.config.wallPresetId}</td>
        <td>${this.escapeHtml(outcome)}</td>
        <td>${rec.ticksElapsed}t</td>
        <td></td>
        <td></td>
      `;
      const errTd = tr.children[5] as HTMLElement;
      if (rec.errors.length > 0) {
        const badge = document.createElement('span');
        badge.className = 'error-badge';
        setElementWithIcon(badge, AlertTriangle, String(rec.errors.length), { size: 13 });
        errTd.appendChild(badge);
      } else {
        const badge = document.createElement('span');
        badge.className = 'ok-badge';
        badge.textContent = '0';
        errTd.appendChild(badge);
      }

      const delTd = tr.children[6] as HTMLElement;
      delTd.style.padding = '3px 4px';
      delTd.style.textAlign = 'center';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn-sm danger';
      delBtn.title = t('logs.deleteBtn');
      delBtn.setAttribute('aria-label', `${t('logs.deleteBtn')} ${rec.matchId}`);
      delBtn.appendChild(createLucideIcon(Trash2, { size: 13 }));
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handleDeleteSingle(rec.matchId);
      });
      delTd.appendChild(delBtn);

      const selectRow = () => {
        this.selectedMatchId = rec.matchId;
        this.render();
      };
      tr.addEventListener('click', selectRow);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectRow();
        }
      });
      this.listBody.appendChild(tr);
    }

    const selected = filtered.find((r) => r.matchId === this.selectedMatchId);
    if (selected) {
      this.renderDetail(selected);
    } else {
      this.detailEl.replaceChildren(this.createEmptyState(t('logs.emptySelect')));
    }
  }

  private renderDetail(rec: MatchRecord): void {
    const presetName = getWallPresetLabel(rec.config.wallPresetId);
    this.detailEl.innerHTML = '';

    const headRow = document.createElement('div');
    headRow.className = 'panel-header-bar';
    const title = document.createElement('h2');
    title.className = 'panel-title';
    setElementWithIcon(title, ScrollText, t('logs.detailTitle', { id: rec.matchId }), {
      size: 14,
      className: 'icon-muted',
    });

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'fit primary';
    setElementWithIcon(replayBtn, Play, t('logs.replayBtn'), { size: 14 });
    replayBtn.addEventListener('click', () => this.store.openReplay(rec));

    const videoShareBtn = document.createElement('button');
    videoShareBtn.type = 'button';
    videoShareBtn.className = 'fit';
    setElementWithIcon(videoShareBtn, Film, t('share.openBtn'), { size: 14 });
    videoShareBtn.addEventListener('click', () => openReplayShareModal(rec, videoShareBtn));

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'fit';
    setElementWithIcon(exportBtn, Download, t('logs.exportBtn'), { size: 14 });
    exportBtn.addEventListener('click', () => this.downloadJson(rec, `${rec.matchId}.json`));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'fit danger';
    setElementWithIcon(deleteBtn, Trash2, t('logs.deleteBtn'), { size: 14 });
    deleteBtn.addEventListener('click', () => this.handleDeleteSingle(rec.matchId));

    headRow.append(title, replayBtn, videoShareBtn, exportBtn, deleteBtn);
    this.detailEl.appendChild(headRow);

    const outcomeText = rec.aborted
      ? t('logs.outcomeAborted')
      : rec.isDraw
        ? t('logs.outcomeDrawFull')
        : t('logs.outcomeWinFull', { name: formatWinnerName(rec, t('common.unknown')) });

    const hasWarn = rec.aborted || rec.errors.length > 0;
    const meta = document.createElement('div');
    meta.className = `meta-summary-card mono${hasWarn ? ' is-warn' : ''}`;
    meta.innerHTML = `
      <div>${this.escapeHtml(
        t('logs.metaLine1', {
          mode: getModeLabel(rec.config.mode),
          presetId: rec.config.wallPresetId,
          presetName,
        }),
      )}</div>
      <div>${this.escapeHtml(
        t('logs.metaLine2', {
          seed: rec.config.seed,
          persist: rec.config.persistStateAcrossMatches ? t('common.on') : t('common.off'),
          outcome: outcomeText,
        }),
      )}</div>
      <div>${this.escapeHtml(
        t('logs.metaLine3', {
          ticks: rec.ticksElapsed,
          seconds: rec.durationSeconds.toFixed(2),
        }),
      )}</div>
    `;
    this.detailEl.appendChild(meta);

    // 順位表（途中中止時は participants から参加機体一覧を表示）
    const sTitle = document.createElement('h3');
    sTitle.className = 'panel-title';
    setElementWithIcon(sTitle, Trophy, t('logs.standingsTitle'), {
      size: 15,
      className: 'icon-ok',
    });
    this.detailEl.appendChild(sTitle);

    const sTable = document.createElement('table');
    sTable.innerHTML = `
      <thead><tr>
        <th>${this.escapeHtml(t('logs.colRank'))}</th>
        <th>${this.escapeHtml(t('logs.colSlot'))}</th>
        <th>${this.escapeHtml(t('logs.colParticipant'))}</th>
        <th>${this.escapeHtml(t('logs.colStatus'))}</th>
        <th>${this.escapeHtml(t('logs.colHp'))}</th>
        <th>${this.escapeHtml(t('logs.colElimTick'))}</th>
      </tr></thead>
      <tbody></tbody>
    `;
    const sBody = sTable.querySelector('tbody')!;
    if (rec.standings.length > 0) {
      const hasWinner = !rec.aborted && !rec.isDraw;
      for (const s of rec.standings) {
        const tr = document.createElement('tr');
        tr.className = hasWinner && s.rank === 1 ? 'mono winner-row' : 'mono';
        tr.innerHTML = `
          <td>${s.rank}</td>
          <td>${s.slotIndex + 1}</td>
          <td>${this.escapeHtml(s.name)} [${this.escapeHtml(s.aiId)}] (${this.escapeHtml(s.aiVersion)})</td>
          <td>${this.escapeHtml(s.alive ? t('logs.statusAlive') : t('logs.statusDead'))}</td>
          <td>${s.finalHp}</td>
          <td>${s.eliminatedTick ?? t('common.unknown')}</td>
        `;
        sBody.appendChild(tr);
      }
    } else {
      for (const p of rec.config.participants) {
        const tr = document.createElement('tr');
        tr.className = 'mono';
        tr.innerHTML = `
          <td>${this.escapeHtml(t('common.unknown'))}</td>
          <td>${p.slotIndex + 1}</td>
          <td>${this.escapeHtml(p.name)} [${this.escapeHtml(p.aiId)}] (${this.escapeHtml(p.aiVersion)})</td>
          <td>${this.escapeHtml(t('logs.statusAborted'))}</td>
          <td>${this.escapeHtml(t('common.unknown'))}</td>
          <td>${this.escapeHtml(t('common.unknown'))}</td>
        `;
        sBody.appendChild(tr);
      }
    }
    this.detailEl.appendChild(sTable);

    // エラーログ
    const eTitle = document.createElement('h3');
    eTitle.className = 'panel-title';
    eTitle.style.marginTop = '14px';
    setElementWithIcon(
      eTitle,
      rec.errors.length > 0 ? AlertTriangle : CheckCircle2,
      t('logs.errorsTitle', { count: rec.errors.length }),
      { size: 15, className: rec.errors.length > 0 ? 'icon-danger' : 'icon-ok' },
    );
    this.detailEl.appendChild(eTitle);

    if (rec.errors.length === 0) {
      const ok = document.createElement('div');
      ok.className = 'meta-summary-card mono ok-badge';
      setElementWithIcon(ok, CheckCircle2, t('logs.noErrors'), { size: 14 });
      this.detailEl.appendChild(ok);
    } else {
      const eTable = document.createElement('table');
      eTable.className = 'error-log-table';
      eTable.innerHTML = `
        <thead><tr>
          <th>${this.escapeHtml(t('logs.errColTank'))}</th>
          <th>${this.escapeHtml(t('logs.errColTick'))}</th>
          <th>${this.escapeHtml(t('logs.errColType'))}</th>
          <th>${this.escapeHtml(t('logs.errColMessage'))}</th>
        </tr></thead>
        <tbody></tbody>
      `;
      const eBody = eTable.querySelector('tbody')!;
      for (const err of rec.errors) {
        const tr = document.createElement('tr');
        tr.className = 'mono';
        tr.innerHTML = `
          <td>#${err.tankId} ${this.escapeHtml(err.tankName)}</td>
          <td>${err.tick}</td>
          <td class="error-badge">${this.escapeHtml(err.type)}</td>
          <td>${this.escapeHtml(err.message)}</td>
        `;
        eBody.appendChild(tr);
      }
      this.detailEl.appendChild(eTable);
    }
  }

  private downloadJson(data: unknown, filename: string): void {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
