import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  XCircle,
} from 'lucide';
import { getLocale, t } from '../../i18n/index.ts';
import { compileAICode } from '../../runtime/aiCodeCompiler.ts';
import type { ManagedAIEntry } from '../aiCatalog.ts';
import { setElementWithIcon, setStatusWithIcon } from '../icons.ts';
import type { AIDraftPayload, AppStore } from '../state.ts';
import { showToast, type ToastKind } from '../toast.ts';

function bumpPatchVersion(ver: string): string {
  const m = ver.trim().match(/^(\d+)\.(\d+)\.(\d+)(.*)$/);
  if (!m) return '1.0.1';
  const patch = Number.parseInt(m[3], 10) + 1;
  return `${m[1]}.${m[2]}.${patch}${m[4]}`;
}

function buildStarterCode(id: string, name: string, version: string): string {
  return `import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

export const aiModule: AIModuleDefinition = {
  meta: {
    id: '${id}',
    name: '${name}',
    version: '${version}',
    description: 'Custom AI',
  },
  createAI() {
    return {
      setup(_api: TankAPI) {
        // Optional initialization
      },
      update(api: TankAPI) {
        const { me, tanks } = api.state;
        const enemy = tanks.find((t) => t.id !== me.id && t.alive);
        if (!enemy) return;

        const targetAngle = api.math.angleTo(me.x, me.y, enemy.x, enemy.y);
        const turretDiff = api.math.angleDiff(me.turretAngle, targetAngle);
        const bodyDiff = api.math.angleDiff(me.bodyAngle, targetAngle);

        api.setTurretTurn(api.math.clamp(turretDiff * 8, -1, 1));
        api.setBodyTurn(api.math.clamp(bodyDiff * 3, -1, 1));
        api.setMove(0.6);

        if (Math.abs(turretDiff) < 0.15 && me.cooldown === 0) {
          api.shoot();
        }
      },
    };
  },
};
`;
}

/**
 * AI管理画面（名前・バージョン・コードの登録、編集、構文検証、複製、インポート/エクスポート）
 */
export class AIManagerView {
  readonly element: HTMLElement;
  private readonly store: AppStore;

  private readonly listTitleEl: HTMLElement;
  private readonly editorTitleEl: HTMLElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly importBtn: HTMLButtonElement;
  private readonly exportBtn: HTMLButtonElement;
  private readonly listEl: HTMLElement;

  private readonly idLabelEl: HTMLLabelElement;
  private readonly nameLabelEl: HTMLLabelElement;
  private readonly verLabelEl: HTMLLabelElement;
  private readonly descLabelEl: HTMLLabelElement;
  private readonly codeLabelEl: HTMLLabelElement;
  private readonly codeHintEl: HTMLElement;

  private readonly idInput: HTMLInputElement;
  private readonly nameInput: HTMLInputElement;
  private readonly versionInput: HTMLInputElement;
  private readonly bumpBtn: HTMLButtonElement;
  private readonly descInput: HTMLInputElement;
  private readonly codeTextarea: HTMLTextAreaElement;
  private readonly statusBox: HTMLElement;

  private readonly saveBtn: HTMLButtonElement;
  private readonly validateBtn: HTMLButtonElement;
  private readonly extractMetaBtn: HTMLButtonElement;
  private readonly duplicateBtn: HTMLButtonElement;
  private readonly toPromptBtn: HTMLButtonElement;
  private readonly resetOrDeleteBtn: HTMLButtonElement;
  private readonly importInput: HTMLInputElement;

  private selectedId: string | null = null;
  private isNewDraft = false;

  constructor(store: AppStore) {
    this.store = store;
    this.element = document.createElement('div');
    this.element.className = 'arena-layout';

    // === 左ペイン: AI一覧 ===
    const left = document.createElement('aside');
    left.className = 'panel';
    this.listTitleEl = document.createElement('h2');
    this.listTitleEl.className = 'panel-title';
    left.appendChild(this.listTitleEl);

    const leftToolbar = document.createElement('div');
    leftToolbar.className = 'toolbar';

    this.newBtn = document.createElement('button');
    this.newBtn.type = 'button';
    this.newBtn.className = 'primary';
    this.newBtn.addEventListener('click', () => this.startNewDraft());

    this.importBtn = document.createElement('button');
    this.importBtn.type = 'button';
    this.importInput = document.createElement('input');
    this.importInput.type = 'file';
    this.importInput.accept = '.json,application/json';
    this.importInput.className = 'hidden';
    this.importInput.addEventListener('change', () => void this.handleImportFile());
    this.importBtn.addEventListener('click', () => this.importInput.click());

    this.exportBtn = document.createElement('button');
    this.exportBtn.type = 'button';
    this.exportBtn.addEventListener('click', () => this.exportAllJson());

    leftToolbar.append(this.newBtn, this.importBtn, this.exportBtn, this.importInput);
    left.appendChild(leftToolbar);

    this.listEl = document.createElement('div');
    this.listEl.className = 'item-list';
    left.appendChild(this.listEl);

    // === 右ペイン: エディタ ===
    const right = document.createElement('section');
    right.className = 'panel';
    this.editorTitleEl = document.createElement('h2');
    this.editorTitleEl.className = 'panel-title';
    right.appendChild(this.editorTitleEl);

    const metaGrid = document.createElement('div');
    metaGrid.className = 'form-grid-3';

    const idGroup = this.createGroup('ai-mgr-id');
    this.idLabelEl = idGroup.label;
    this.idInput = document.createElement('input');
    this.idInput.id = 'ai-mgr-id';
    this.idInput.type = 'text';
    this.idInput.className = 'mono';
    idGroup.wrap.appendChild(this.idInput);

    const nameGroup = this.createGroup('ai-mgr-name');
    this.nameLabelEl = nameGroup.label;
    this.nameInput = document.createElement('input');
    this.nameInput.id = 'ai-mgr-name';
    this.nameInput.type = 'text';
    nameGroup.wrap.appendChild(this.nameInput);

    const verGroup = this.createGroup('ai-mgr-version');
    this.verLabelEl = verGroup.label;
    const verRow = document.createElement('div');
    verRow.className = 'input-addon-group';
    this.versionInput = document.createElement('input');
    this.versionInput.id = 'ai-mgr-version';
    this.versionInput.type = 'text';
    this.versionInput.className = 'mono';
    this.bumpBtn = document.createElement('button');
    this.bumpBtn.type = 'button';
    this.bumpBtn.className = 'addon-btn mono';
    this.bumpBtn.style.flex = '0 0 auto';
    this.bumpBtn.style.width = 'auto';
    this.bumpBtn.style.padding = '0 8px';
    this.bumpBtn.textContent = '+0.0.1';
    this.bumpBtn.addEventListener('click', () => {
      this.versionInput.value = bumpPatchVersion(this.versionInput.value);
    });
    verRow.append(this.versionInput, this.bumpBtn);
    verGroup.wrap.appendChild(verRow);

    metaGrid.append(idGroup.wrap, nameGroup.wrap, verGroup.wrap);
    right.appendChild(metaGrid);

    const descGroup = this.createGroup('ai-mgr-desc');
    this.descLabelEl = descGroup.label;
    this.descInput = document.createElement('input');
    this.descInput.id = 'ai-mgr-desc';
    this.descInput.type = 'text';
    descGroup.wrap.appendChild(this.descInput);
    right.appendChild(descGroup.wrap);

    const actionBar = document.createElement('div');
    actionBar.className = 'toolbar';

    this.saveBtn = document.createElement('button');
    this.saveBtn.type = 'button';
    this.saveBtn.className = 'primary';
    this.saveBtn.addEventListener('click', () => void this.handleSave());

    this.validateBtn = document.createElement('button');
    this.validateBtn.type = 'button';
    this.validateBtn.addEventListener('click', () => void this.handleValidateOnly());

    this.extractMetaBtn = document.createElement('button');
    this.extractMetaBtn.type = 'button';
    this.extractMetaBtn.addEventListener('click', () => void this.handleExtractMeta());

    this.duplicateBtn = document.createElement('button');
    this.duplicateBtn.type = 'button';
    this.duplicateBtn.addEventListener('click', () => void this.handleDuplicate());

    this.toPromptBtn = document.createElement('button');
    this.toPromptBtn.type = 'button';
    this.toPromptBtn.addEventListener('click', () => this.handleOpenPrompt());

    this.resetOrDeleteBtn = document.createElement('button');
    this.resetOrDeleteBtn.type = 'button';
    this.resetOrDeleteBtn.className = 'danger';
    this.resetOrDeleteBtn.addEventListener('click', () => this.handleResetOrDelete());

    const spacer = document.createElement('span');
    spacer.className = 'toolbar-spacer';

    actionBar.append(
      this.saveBtn,
      this.validateBtn,
      this.extractMetaBtn,
      this.duplicateBtn,
      this.toPromptBtn,
      spacer,
      this.resetOrDeleteBtn,
    );
    right.appendChild(actionBar);

    const codeGroup = this.createGroup('ai-mgr-code');
    this.codeLabelEl = codeGroup.label;
    this.codeHintEl = document.createElement('div');
    this.codeHintEl.className = 'field-hint';
    codeGroup.wrap.appendChild(this.codeHintEl);

    this.codeTextarea = document.createElement('textarea');
    this.codeTextarea.id = 'ai-mgr-code';
    this.codeTextarea.className = 'code-editor mono';
    this.codeTextarea.spellcheck = false;
    this.codeTextarea.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = this.codeTextarea.selectionStart;
        const end = this.codeTextarea.selectionEnd;
        const val = this.codeTextarea.value;
        this.codeTextarea.value = `${val.slice(0, start)}  ${val.slice(end)}`;
        this.codeTextarea.selectionStart = this.codeTextarea.selectionEnd = start + 2;
      }
    });
    codeGroup.wrap.appendChild(this.codeTextarea);
    right.appendChild(codeGroup.wrap);

    this.statusBox = document.createElement('div');
    this.statusBox.className = 'msg-box mono hidden';
    this.statusBox.setAttribute('role', 'status');
    this.statusBox.setAttribute('aria-live', 'polite');
    right.appendChild(this.statusBox);

    this.element.append(left, right);

    this.applyLocale();
    const first = this.store.aiCatalog.list()[0];
    if (first) {
      this.selectAI(first.id);
    } else {
      this.startNewDraft();
    }

    this.store.subscribe(() => this.renderList());
  }

  private createGroup(htmlFor?: string): { wrap: HTMLElement; label: HTMLLabelElement } {
    const wrap = document.createElement('div');
    wrap.className = 'form-group';
    const label = document.createElement('label');
    label.className = 'form-label';
    if (htmlFor) label.htmlFor = htmlFor;
    wrap.appendChild(label);
    return { wrap, label };
  }

  private setResetOrDeleteVisual(isBuiltin: boolean): void {
    if (isBuiltin) {
      setElementWithIcon(this.resetOrDeleteBtn, RotateCcw, t('aiManager.restoreBtn'), { size: 14 });
    } else {
      setElementWithIcon(this.resetOrDeleteBtn, Trash2, t('aiManager.deleteBtn'), { size: 14 });
    }
  }

  /** 言語切替時にフォーム編集内容を維持したままUIラベルと一覧を更新する */
  applyLocale(): void {
    setElementWithIcon(this.listTitleEl, Bot, t('aiManager.listTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    setElementWithIcon(this.newBtn, Plus, t('aiManager.newBtn'), { size: 14 });
    setElementWithIcon(this.importBtn, Upload, t('aiManager.importBtn'), { size: 14 });
    setElementWithIcon(this.exportBtn, Download, t('aiManager.exportBtn'), { size: 14 });
    setElementWithIcon(this.editorTitleEl, Code2, t('aiManager.editorTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.idLabelEl.textContent = t('aiManager.idLabel');
    this.nameLabelEl.textContent = t('aiManager.nameLabel');
    this.verLabelEl.textContent = t('aiManager.versionLabel');
    this.bumpBtn.title = t('aiManager.bumpTitle');
    this.descLabelEl.textContent = t('aiManager.descLabel');
    setElementWithIcon(this.saveBtn, Save, t('aiManager.saveBtn'), { size: 14 });
    setElementWithIcon(this.validateBtn, ShieldCheck, t('aiManager.validateBtn'), { size: 14 });
    setElementWithIcon(this.extractMetaBtn, Tag, t('aiManager.extractMetaBtn'), { size: 14 });
    this.extractMetaBtn.title = t('aiManager.extractMetaTitle');
    setElementWithIcon(this.duplicateBtn, Copy, t('aiManager.duplicateBtn'), { size: 14 });
    setElementWithIcon(this.toPromptBtn, Sparkles, t('aiManager.toPromptBtn'), { size: 14 });
    this.codeLabelEl.textContent = t('aiManager.codeLabel');
    this.codeHintEl.textContent = t('aiManager.codeHint');

    const currentEntry = !this.isNewDraft && this.selectedId ? this.store.aiCatalog.get(this.selectedId) : undefined;
    this.setResetOrDeleteVisual(Boolean(currentEntry?.isBuiltin));
    this.renderList();
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    const list = this.store.aiCatalog.list();

    for (const item of list) {
      const card = document.createElement('button');
      card.type = 'button';
      const isSelected = !this.isNewDraft && item.id === this.selectedId;
      card.className = `item-card${isSelected ? ' selected' : ''}`;
      card.setAttribute('aria-pressed', String(isSelected));

      let badgeHtml = `<span class="badge custom">${this.escapeHtml(t('aiManager.badgeCustom'))}</span>`;
      if (item.isBuiltin && item.isOverridden) {
        badgeHtml = `<span class="badge overridden">${this.escapeHtml(t('aiManager.badgeOverridden'))}</span>`;
      } else if (item.isBuiltin) {
        badgeHtml = `<span class="badge builtin">${this.escapeHtml(t('aiManager.badgeBuiltin'))}</span>`;
      }

      card.innerHTML = `
        <div class="item-card-head">
          <span>${this.escapeHtml(item.name)}</span>
          ${badgeHtml}
        </div>
        <div class="item-card-sub mono">${this.escapeHtml(item.id)} | v${this.escapeHtml(item.version)}</div>
      `;
      card.addEventListener('click', () => this.selectAI(item.id));
      this.listEl.appendChild(card);
    }
  }

  private selectAI(id: string): void {
    const entry = this.store.aiCatalog.get(id);
    if (!entry) return;
    this.selectedId = entry.id;
    this.isNewDraft = false;

    this.idInput.value = entry.id;
    this.idInput.readOnly = entry.isBuiltin;
    this.nameInput.value = entry.name;
    this.versionInput.value = entry.version;
    this.descInput.value = entry.description;
    this.codeTextarea.value = entry.code;

    this.duplicateBtn.disabled = false;
    this.toPromptBtn.disabled = false;
    this.setResetOrDeleteVisual(entry.isBuiltin);
    if (entry.isBuiltin) {
      this.resetOrDeleteBtn.disabled = !entry.isOverridden;
    } else {
      this.resetOrDeleteBtn.disabled = false;
    }

    this.clearStatus();
    this.renderList();
  }

  private startNewDraft(): void {
    const existing = new Set(this.store.aiCatalog.list().map((e) => e.id));
    let n = 1;
    let newId = `custom-ai-${n}`;
    while (existing.has(newId)) {
      n += 1;
      newId = `custom-ai-${n}`;
    }
    const name = t('aiManager.draftName', { n });
    this.loadDraft({
      id: newId,
      name,
      version: '1.0.0',
      description: '',
      code: buildStarterCode(newId, name, '1.0.0'),
    });
  }

  loadDraft(draft: AIDraftPayload): void {
    this.selectedId = null;
    this.isNewDraft = true;

    this.idInput.value = draft.id;
    this.idInput.readOnly = false;
    this.nameInput.value = draft.name;
    this.versionInput.value = draft.version;
    this.descInput.value = draft.description;
    this.codeTextarea.value = draft.code;

    this.duplicateBtn.disabled = true;
    this.toPromptBtn.disabled = false;
    this.setResetOrDeleteVisual(false);
    this.resetOrDeleteBtn.disabled = true;

    this.setStatus('warn', t('aiManager.draftStatus'));
    this.renderList();
  }

  private async handleValidateOnly(): Promise<void> {
    const res = await compileAICode(this.codeTextarea.value, getLocale());
    if (!res.ok) {
      const errMsg = res.error ?? t('aiManager.validateErr');
      this.setStatus('err', errMsg);
      showToast('err', errMsg.split('\n')[0] ?? errMsg);
      return;
    }
    const warnText =
      res.warnings.length > 0
        ? `\n${t('aiManager.warningsHeader')}\n- ${res.warnings.join('\n- ')}`
        : '';
    const metaInfo = res.detectedMeta
      ? t('aiManager.detectedMeta', {
          name: res.detectedMeta.name ?? t('common.unknown'),
          version: res.detectedMeta.version ?? t('common.unknown'),
        })
      : '';
    const msg = t('aiManager.validateOk', { meta: metaInfo, warnings: warnText });
    const kind: ToastKind = res.warnings.length > 0 ? 'warn' : 'ok';
    this.setStatus(kind, msg);
    showToast(kind, msg.split('\n')[0] ?? msg);
  }

  private async handleExtractMeta(): Promise<void> {
    const res = await compileAICode(this.codeTextarea.value, getLocale());
    if (!res.ok) {
      const errMsg = res.error ?? t('aiManager.extractFailed');
      this.setStatus('err', errMsg);
      showToast('err', errMsg.split('\n')[0] ?? errMsg);
      return;
    }
    if (!res.detectedMeta) {
      const warnMsg = t('aiManager.extractNotFound');
      this.setStatus('warn', warnMsg);
      showToast('warn', warnMsg);
      return;
    }
    if (res.detectedMeta.id && !this.idInput.readOnly) {
      this.idInput.value = res.detectedMeta.id;
    }
    if (res.detectedMeta.name) {
      this.nameInput.value = res.detectedMeta.name;
    }
    if (res.detectedMeta.version) {
      this.versionInput.value = res.detectedMeta.version;
    }
    if (res.detectedMeta.description !== undefined) {
      this.descInput.value = res.detectedMeta.description;
    }
    const okMsg = t('aiManager.extractOk');
    this.setStatus('ok', okMsg);
    showToast('ok', okMsg);
  }

  private async handleSave(): Promise<void> {
    const res = await this.store.aiCatalog.save({
      id: this.idInput.value,
      name: this.nameInput.value,
      version: this.versionInput.value,
      description: this.descInput.value,
      code: this.codeTextarea.value,
    });
    if (!res.ok || !res.entry) {
      const errMsg = res.error ?? t('aiManager.saveFailed');
      this.setStatus('err', errMsg);
      showToast('err', errMsg.split('\n')[0] ?? errMsg);
      return;
    }
    this.store.invalidatePersistentRunnerForAi(res.entry.id);
    this.store.notify();
    this.selectAI(res.entry.id);

    const warnText =
      res.warnings.length > 0
        ? `\n${t('aiManager.warningsHeader')}\n- ${res.warnings.join('\n- ')}`
        : '';
    const msg = t('aiManager.saveOk', {
      name: res.entry.name,
      version: res.entry.version,
      warnings: warnText,
    });
    const kind: ToastKind = res.warnings.length > 0 ? 'warn' : 'ok';
    this.setStatus(kind, msg);
    showToast(kind, msg.split('\n')[0] ?? msg);
  }

  private async handleDuplicate(): Promise<void> {
    if (!this.selectedId) return;
    const dup = await this.store.aiCatalog.duplicate(this.selectedId);
    this.store.notify();
    this.selectAI(dup.id);
    const msg = t('aiManager.duplicateOk', { id: dup.id });
    this.setStatus('ok', msg);
    showToast('ok', msg);
  }

  private handleOpenPrompt(): void {
    const entry: ManagedAIEntry = {
      id: this.idInput.value.trim() || 'my-ai',
      name: this.nameInput.value.trim() || 'My Tank AI',
      version: this.versionInput.value.trim() || '1.0.0',
      description: this.descInput.value.trim(),
      code: this.codeTextarea.value,
      isBuiltin: false,
      updatedAt: new Date().toISOString(),
    };
    this.store.openPromptManagerForAi(entry);
  }

  private handleResetOrDelete(): void {
    if (!this.selectedId) return;
    const entry = this.store.aiCatalog.get(this.selectedId);
    if (!entry) return;

    if (entry.isBuiltin) {
      this.store.aiCatalog.resetBuiltin(entry.id);
      this.store.invalidatePersistentRunnerForAi(entry.id);
      this.store.notify();
      this.selectAI(entry.id);
      const msg = t('aiManager.restoreOk');
      this.setStatus('ok', msg);
      showToast('ok', msg);
    } else {
      const deletedId = entry.id;
      if (!window.confirm(t('aiManager.confirmDelete', { name: entry.name, id: deletedId }))) {
        return;
      }
      this.store.aiCatalog.delete(deletedId);
      this.store.invalidatePersistentRunnerForAi(deletedId);
      this.store.notify();
      const first = this.store.aiCatalog.list()[0];
      if (first) {
        this.selectAI(first.id);
      } else {
        this.startNewDraft();
      }
      const msg = t('aiManager.deleteOk', { id: deletedId });
      this.setStatus('ok', msg);
      showToast('ok', msg);
    }
  }

  private exportAllJson(): void {
    const json = this.store.aiCatalog.exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-tank-ais.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  private async handleImportFile(): Promise<void> {
    const file = this.importInput.files?.[0];
    this.importInput.value = '';
    if (!file) return;
    const text = await file.text();
    const res = await this.store.aiCatalog.importJson(text);
    this.store.notify();
    if (res.errors.length > 0) {
      const warnMsg = t('aiManager.importWarn', {
        imported: res.imported,
        errors: res.errors.join('; '),
      });
      this.setStatus('warn', warnMsg);
      showToast('warn', warnMsg);
    } else {
      const okMsg = t('aiManager.importOk', { imported: res.imported });
      this.setStatus('ok', okMsg);
      showToast('ok', okMsg);
    }
  }

  private clearStatus(): void {
    this.statusBox.className = 'msg-box mono hidden';
    this.statusBox.replaceChildren();
  }

  private setStatus(kind: 'ok' | 'warn' | 'err', text: string): void {
    this.statusBox.className = `msg-box mono ${kind}`;
    const icon = kind === 'ok' ? CheckCircle2 : kind === 'warn' ? AlertTriangle : XCircle;
    setStatusWithIcon(this.statusBox, icon, text);
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
