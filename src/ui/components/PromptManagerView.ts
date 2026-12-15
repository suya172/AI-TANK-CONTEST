import {
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide';
import { formatNumber, t } from '../../i18n/index.ts';
import type { ManagedAIEntry } from '../aiCatalog.ts';
import { setElementWithIcon } from '../icons.ts';
import { type PromptTemplateEntry, renderPromptTemplate } from '../promptCatalog.ts';
import { copyTextToClipboard } from '../replayShare.ts';
import type { AppStore } from '../state.ts';
import { showToast, type ToastKind } from '../toast.ts';

/**
 * LLM向けプロンプト作成・管理・プレースホルダ展開＆コピー画面
 */
export class PromptManagerView {
  readonly element: HTMLElement;
  private readonly store: AppStore;

  private readonly listTitleEl: HTMLElement;
  private readonly editorTitleEl: HTMLElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly importBtn: HTMLButtonElement;
  private readonly exportBtn: HTMLButtonElement;
  private readonly listEl: HTMLElement;
  private readonly importInput: HTMLInputElement;

  // 差し込み変数入力
  private readonly paramsTitleEl: HTMLElement;
  private readonly varIdLabelEl: HTMLLabelElement;
  private readonly varNameLabelEl: HTMLLabelElement;
  private readonly varVerLabelEl: HTMLLabelElement;
  private readonly refAiLabelEl: HTMLLabelElement;
  private readonly refAiVerTag: HTMLSpanElement;
  private readonly extraNotesLabelEl: HTMLLabelElement;
  private readonly varAiIdInput: HTMLInputElement;
  private readonly varAiNameInput: HTMLInputElement;
  private readonly varAiVersionInput: HTMLInputElement;
  private readonly varExtraNotesInput: HTMLInputElement;
  private readonly refAiSelect: HTMLSelectElement;

  // モード切替 & アクション
  private readonly copyBtn: HTMLButtonElement;
  private readonly createAiDraftBtn: HTMLButtonElement;
  private readonly modeSegEl: HTMLElement;
  private readonly modePreviewBtn: HTMLButtonElement;
  private readonly modeEditBtn: HTMLButtonElement;
  private readonly saveTplBtn: HTMLButtonElement;
  private readonly dupTplBtn: HTMLButtonElement;
  private readonly resetOrDelBtn: HTMLButtonElement;

  // プレビュー / テンプレート編集ペイン
  private readonly previewPane: HTMLElement;
  private readonly previewPre: HTMLPreElement;
  private readonly previewCountEl: HTMLElement;

  private readonly editPane: HTMLElement;
  private readonly tplIdLabelEl: HTMLLabelElement;
  private readonly tplTargetLabelEl: HTMLLabelElement;
  private readonly tplCatLabelEl: HTMLLabelElement;
  private readonly tplTitleLabelEl: HTMLLabelElement;
  private readonly tplDescLabelEl: HTMLLabelElement;
  private readonly tplBodyLabelEl: HTMLLabelElement;
  private readonly tplBodyHintEl: HTMLElement;
  private readonly tplIdInput: HTMLInputElement;
  private readonly tplTitleInput: HTMLInputElement;
  private readonly tplTargetInput: HTMLInputElement;
  private readonly tplCategoryInput: HTMLInputElement;
  private readonly tplDescInput: HTMLInputElement;
  private readonly tplBodyTextarea: HTMLTextAreaElement;

  private selectedPromptId: string | null = null;
  private isNewTemplate = false;
  private isEditMode = false;

  constructor(store: AppStore) {
    this.store = store;
    this.element = document.createElement('div');
    this.element.className = 'arena-layout';

    // === 左ペイン: プロンプト一覧 ===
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
    this.newBtn.addEventListener('click', () => this.startNewTemplate());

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

    // === 右ペイン: 差し込み＆プレビュー / 編集 ===
    const right = document.createElement('section');
    right.className = 'panel';
    this.editorTitleEl = document.createElement('h2');
    this.editorTitleEl.className = 'panel-title';
    right.appendChild(this.editorTitleEl);

    // 差し込み変数設定（コントラストのあるサブパネル）
    const varPanel = document.createElement('div');
    varPanel.className = 'cad-subpanel';
    this.paramsTitleEl = document.createElement('div');
    this.paramsTitleEl.className = 'subpanel-title';
    varPanel.appendChild(this.paramsTitleEl);

    const varGrid = document.createElement('div');
    varGrid.className = 'form-grid-3';

    const gId = this.createGroup('prompt-var-id');
    this.varIdLabelEl = gId.label;
    this.varAiIdInput = document.createElement('input');
    this.varAiIdInput.id = 'prompt-var-id';
    this.varAiIdInput.type = 'text';
    this.varAiIdInput.className = 'mono';
    this.varAiIdInput.value = 'llm-tank-1';
    this.varAiIdInput.addEventListener('input', () => this.updatePreview());
    gId.wrap.appendChild(this.varAiIdInput);

    const gName = this.createGroup('prompt-var-name');
    this.varNameLabelEl = gName.label;
    this.varAiNameInput = document.createElement('input');
    this.varAiNameInput.id = 'prompt-var-name';
    this.varAiNameInput.type = 'text';
    this.varAiNameInput.value = 'LLM Tank 1';
    this.varAiNameInput.addEventListener('input', () => this.updatePreview());
    gName.wrap.appendChild(this.varAiNameInput);

    const gVer = this.createGroup('prompt-var-ver');
    this.varVerLabelEl = gVer.label;
    this.varAiVersionInput = document.createElement('input');
    this.varAiVersionInput.id = 'prompt-var-ver';
    this.varAiVersionInput.type = 'text';
    this.varAiVersionInput.className = 'mono';
    this.varAiVersionInput.value = '1.0.0';
    this.varAiVersionInput.addEventListener('input', () => this.updatePreview());
    gVer.wrap.appendChild(this.varAiVersionInput);

    varGrid.append(gId.wrap, gName.wrap, gVer.wrap);
    varPanel.appendChild(varGrid);

    const varRow2 = document.createElement('div');
    varRow2.className = 'grid-2';

    const gRef = document.createElement('div');
    gRef.className = 'form-group';
    const refLabelRow = document.createElement('div');
    refLabelRow.className = 'form-label-row';
    this.refAiLabelEl = document.createElement('label');
    this.refAiLabelEl.className = 'form-label';
    this.refAiLabelEl.htmlFor = 'prompt-ref-ai';
    this.refAiVerTag = document.createElement('span');
    this.refAiVerTag.className = 'version-tag';
    refLabelRow.append(this.refAiLabelEl, this.refAiVerTag);

    this.refAiSelect = document.createElement('select');
    this.refAiSelect.id = 'prompt-ref-ai';
    this.refAiSelect.addEventListener('change', () => {
      this.syncRefAiVersionTag();
      this.updatePreview();
    });
    gRef.append(refLabelRow, this.refAiSelect);

    const gNotes = this.createGroup('prompt-var-notes');
    this.extraNotesLabelEl = gNotes.label;
    this.varExtraNotesInput = document.createElement('input');
    this.varExtraNotesInput.id = 'prompt-var-notes';
    this.varExtraNotesInput.type = 'text';
    this.varExtraNotesInput.addEventListener('input', () => this.updatePreview());
    gNotes.wrap.appendChild(this.varExtraNotesInput);

    varRow2.append(gRef, gNotes.wrap);
    varPanel.appendChild(varRow2);
    right.appendChild(varPanel);

    // アクションバー
    const actionBar = document.createElement('div');
    actionBar.className = 'toolbar';

    this.copyBtn = document.createElement('button');
    this.copyBtn.type = 'button';
    this.copyBtn.className = 'primary';
    this.copyBtn.addEventListener('click', () => void this.copyRenderedPrompt());

    this.createAiDraftBtn = document.createElement('button');
    this.createAiDraftBtn.type = 'button';
    this.createAiDraftBtn.addEventListener('click', () => this.createAiDraftFromVars());

    this.modeSegEl = document.createElement('div');
    this.modeSegEl.className = 'segmented';
    this.modeSegEl.setAttribute('role', 'group');

    this.modePreviewBtn = document.createElement('button');
    this.modePreviewBtn.type = 'button';
    this.modePreviewBtn.addEventListener('click', () => this.setEditMode(false));

    this.modeEditBtn = document.createElement('button');
    this.modeEditBtn.type = 'button';
    this.modeEditBtn.addEventListener('click', () => this.setEditMode(true));

    this.modeSegEl.append(this.modePreviewBtn, this.modeEditBtn);

    this.saveTplBtn = document.createElement('button');
    this.saveTplBtn.type = 'button';
    this.saveTplBtn.addEventListener('click', () => this.handleSaveTemplate());

    this.dupTplBtn = document.createElement('button');
    this.dupTplBtn.type = 'button';
    this.dupTplBtn.addEventListener('click', () => this.handleDuplicateTemplate());

    this.resetOrDelBtn = document.createElement('button');
    this.resetOrDelBtn.type = 'button';
    this.resetOrDelBtn.className = 'danger';
    this.resetOrDelBtn.addEventListener('click', () => this.handleResetOrDelete());

    const spacer = document.createElement('span');
    spacer.className = 'toolbar-spacer';

    actionBar.append(
      this.copyBtn,
      this.createAiDraftBtn,
      this.modeSegEl,
      this.saveTplBtn,
      this.dupTplBtn,
      spacer,
      this.resetOrDelBtn,
    );
    right.appendChild(actionBar);

    // プレビューペイン
    this.previewPane = document.createElement('div');
    this.previewPane.className = 'preview-frame';
    const previewMetaBar = document.createElement('div');
    previewMetaBar.className = 'preview-meta-bar';
    this.previewCountEl = document.createElement('div');
    this.previewCountEl.className = 'mono';
    previewMetaBar.appendChild(this.previewCountEl);
    this.previewPre = document.createElement('pre');
    this.previewPre.className = 'prompt-preview mono';
    this.previewPane.append(previewMetaBar, this.previewPre);
    right.appendChild(this.previewPane);

    // テンプレート編集ペイン
    this.editPane = document.createElement('div');
    this.editPane.className = 'hidden';
    const editMetaSub = document.createElement('div');
    editMetaSub.className = 'cad-subpanel';

    const tplGrid = document.createElement('div');
    tplGrid.className = 'form-grid-3';

    const tgId = this.createGroup('prompt-tpl-id');
    this.tplIdLabelEl = tgId.label;
    this.tplIdInput = document.createElement('input');
    this.tplIdInput.id = 'prompt-tpl-id';
    this.tplIdInput.type = 'text';
    this.tplIdInput.className = 'mono';
    tgId.wrap.appendChild(this.tplIdInput);

    const tgTarget = this.createGroup('prompt-tpl-target');
    this.tplTargetLabelEl = tgTarget.label;
    this.tplTargetInput = document.createElement('input');
    this.tplTargetInput.id = 'prompt-tpl-target';
    this.tplTargetInput.type = 'text';
    tgTarget.wrap.appendChild(this.tplTargetInput);

    const tgCat = this.createGroup('prompt-tpl-cat');
    this.tplCatLabelEl = tgCat.label;
    this.tplCategoryInput = document.createElement('input');
    this.tplCategoryInput.id = 'prompt-tpl-cat';
    this.tplCategoryInput.type = 'text';
    tgCat.wrap.appendChild(this.tplCategoryInput);

    tplGrid.append(tgId.wrap, tgTarget.wrap, tgCat.wrap);

    const tgTitle = this.createGroup('prompt-tpl-title');
    this.tplTitleLabelEl = tgTitle.label;
    this.tplTitleInput = document.createElement('input');
    this.tplTitleInput.id = 'prompt-tpl-title';
    this.tplTitleInput.type = 'text';
    tgTitle.wrap.appendChild(this.tplTitleInput);

    const tgDesc = this.createGroup('prompt-tpl-desc');
    this.tplDescLabelEl = tgDesc.label;
    this.tplDescInput = document.createElement('input');
    this.tplDescInput.id = 'prompt-tpl-desc';
    this.tplDescInput.type = 'text';
    tgDesc.wrap.appendChild(this.tplDescInput);

    const tgBody = this.createGroup('prompt-tpl-body');
    this.tplBodyLabelEl = tgBody.label;
    this.tplBodyHintEl = document.createElement('div');
    this.tplBodyHintEl.className = 'field-hint mono';
    tgBody.wrap.appendChild(this.tplBodyHintEl);
    this.tplBodyTextarea = document.createElement('textarea');
    this.tplBodyTextarea.id = 'prompt-tpl-body';
    this.tplBodyTextarea.className = 'prompt-editor mono';
    this.tplBodyTextarea.addEventListener('input', () => this.updatePreview());
    tgBody.wrap.appendChild(this.tplBodyTextarea);

    editMetaSub.append(tplGrid, tgTitle.wrap, tgDesc.wrap);
    this.editPane.append(editMetaSub, tgBody.wrap);
    right.appendChild(this.editPane);

    this.element.append(left, right);

    this.renderRefAiSelect();
    this.setEditMode(false);
    this.applyLocale();

    const first = this.store.promptCatalog.list()[0];
    if (first) {
      this.selectPrompt(first.id);
    }

    this.store.subscribe(() => {
      this.renderRefAiSelect();
      this.renderList();
      this.updatePreview();
    });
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

  private setResetOrDelVisual(isBuiltin: boolean): void {
    if (isBuiltin) {
      setElementWithIcon(this.resetOrDelBtn, RotateCcw, t('promptManager.restoreBtn'), { size: 14 });
    } else {
      setElementWithIcon(this.resetOrDelBtn, Trash2, t('promptManager.deleteBtn'), { size: 14 });
    }
  }

  /** 言語切替時にUIテキスト・一覧・未編集内蔵プロンプトを更新する */
  applyLocale(): void {
    setElementWithIcon(this.listTitleEl, FileText, t('promptManager.listTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    setElementWithIcon(this.newBtn, Plus, t('promptManager.newBtn'), { size: 14 });
    setElementWithIcon(this.importBtn, Upload, t('promptManager.importBtn'), { size: 14 });
    setElementWithIcon(this.exportBtn, Download, t('promptManager.exportBtn'), { size: 14 });
    setElementWithIcon(this.editorTitleEl, Sparkles, t('promptManager.editorTitle'), {
      size: 15,
      className: 'icon-muted',
    });
    this.paramsTitleEl.textContent = t('promptManager.paramsSectionTitle');
    this.varIdLabelEl.textContent = t('promptManager.varIdLabel');
    this.varNameLabelEl.textContent = t('promptManager.varNameLabel');
    this.varVerLabelEl.textContent = t('promptManager.varVerLabel');
    this.refAiLabelEl.textContent = t('promptManager.refAiLabel');
    this.extraNotesLabelEl.textContent = t('promptManager.extraNotesLabel');
    this.varExtraNotesInput.placeholder = t('promptManager.extraNotesPlaceholder');
    setElementWithIcon(this.copyBtn, Copy, t('promptManager.copyBtn'), { size: 14 });
    setElementWithIcon(this.createAiDraftBtn, FilePlus2, t('promptManager.createDraftBtn'), {
      size: 14,
    });
    this.modeSegEl.setAttribute('aria-label', t('promptManager.displayModeAria'));
    setElementWithIcon(this.modePreviewBtn, Eye, t('promptManager.previewBtn'), { size: 13 });
    setElementWithIcon(this.modeEditBtn, Pencil, t('promptManager.editBtn'), { size: 13 });
    setElementWithIcon(this.saveTplBtn, Save, t('promptManager.saveTplBtn'), { size: 14 });
    setElementWithIcon(this.dupTplBtn, Copy, t('promptManager.dupTplBtn'), { size: 14 });
    this.tplIdLabelEl.textContent = t('promptManager.tplIdLabel');
    this.tplTargetLabelEl.textContent = t('promptManager.tplTargetLabel');
    this.tplCatLabelEl.textContent = t('promptManager.tplCatLabel');
    this.tplTitleLabelEl.textContent = t('promptManager.tplTitleLabel');
    this.tplDescLabelEl.textContent = t('promptManager.tplDescLabel');
    this.tplBodyLabelEl.textContent = t('promptManager.tplBodyLabel');
    this.tplBodyHintEl.textContent = t('promptManager.tplBodyHint');

    this.renderRefAiSelect();

    const currentEntry =
      !this.isNewTemplate && this.selectedPromptId
        ? this.store.promptCatalog.get(this.selectedPromptId)
        : undefined;
    if (currentEntry?.isBuiltin) {
      this.setResetOrDelVisual(true);
      // プレビュー表示中かつ未編集の内蔵プロンプトなら、新言語版の本文へ自動切替
      if (!this.isEditMode && !currentEntry.isOverridden) {
        this.tplTitleInput.value = currentEntry.title;
        this.tplTargetInput.value = currentEntry.targetLlm;
        this.tplCategoryInput.value = currentEntry.category;
        this.tplDescInput.value = currentEntry.description;
        this.tplBodyTextarea.value = currentEntry.body;
      }
    } else {
      this.setResetOrDelVisual(false);
    }

    this.renderList();
    this.updatePreview();
  }

  private syncRefAiVersionTag(): void {
    const picked = this.refAiSelect.value
      ? this.store.aiCatalog.get(this.refAiSelect.value)
      : undefined;
    this.refAiVerTag.textContent = picked ? `v${picked.version}` : '';
  }

  private renderRefAiSelect(): void {
    const prev = this.refAiSelect.value;
    this.refAiSelect.innerHTML = `<option value="">${this.escapeHtml(t('promptManager.refAiNone'))}</option>`;
    for (const ai of this.store.aiCatalog.list()) {
      const opt = document.createElement('option');
      opt.value = ai.id;
      opt.textContent = ai.name;
      this.refAiSelect.appendChild(opt);
    }
    if (prev && Array.from(this.refAiSelect.options).some((o) => o.value === prev)) {
      this.refAiSelect.value = prev;
    }
    this.syncRefAiVersionTag();
  }

  private renderList(): void {
    this.listEl.innerHTML = '';
    for (const item of this.store.promptCatalog.list()) {
      const card = document.createElement('button');
      card.type = 'button';
      const isSelected = !this.isNewTemplate && item.id === this.selectedPromptId;
      card.className = `item-card${isSelected ? ' selected' : ''}`;
      card.setAttribute('aria-pressed', String(isSelected));

      let badgeHtml = `<span class="badge custom">${this.escapeHtml(t('promptManager.badgeCustom'))}</span>`;
      if (item.isBuiltin && item.isOverridden) {
        badgeHtml = `<span class="badge overridden">${this.escapeHtml(t('promptManager.badgeOverridden'))}</span>`;
      } else if (item.isBuiltin) {
        badgeHtml = `<span class="badge builtin">${this.escapeHtml(t('promptManager.badgeBuiltin'))}</span>`;
      }

      card.innerHTML = `
        <div class="item-card-head">
          <span>${this.escapeHtml(item.title)}</span>
          ${badgeHtml}
        </div>
        <div class="item-card-sub mono">${this.escapeHtml(item.category)} | ${this.escapeHtml(item.targetLlm)}</div>
      `;
      card.addEventListener('click', () => this.selectPrompt(item.id));
      this.listEl.appendChild(card);
    }
  }

  private selectPrompt(id: string): void {
    const entry = this.store.promptCatalog.get(id);
    if (!entry) return;
    this.selectedPromptId = entry.id;
    this.isNewTemplate = false;

    this.tplIdInput.value = entry.id;
    this.tplIdInput.readOnly = entry.isBuiltin;
    this.tplTitleInput.value = entry.title;
    this.tplTargetInput.value = entry.targetLlm;
    this.tplCategoryInput.value = entry.category;
    this.tplDescInput.value = entry.description;
    this.tplBodyTextarea.value = entry.body;

    this.dupTplBtn.disabled = false;
    this.setResetOrDelVisual(entry.isBuiltin);
    if (entry.isBuiltin) {
      this.resetOrDelBtn.disabled = !entry.isOverridden;
    } else {
      this.resetOrDelBtn.disabled = false;
    }

    this.renderList();
    this.updatePreview();
  }

  private startNewTemplate(): void {
    const existing = new Set(this.store.promptCatalog.list().map((e) => e.id));
    let n = 1;
    let newId = `custom-prompt-${n}`;
    while (existing.has(newId)) {
      n += 1;
      newId = `custom-prompt-${n}`;
    }

    this.selectedPromptId = null;
    this.isNewTemplate = true;
    this.tplIdInput.value = newId;
    this.tplIdInput.readOnly = false;
    this.tplTitleInput.value = t('promptManager.newTplTitle', { n });
    this.tplTargetInput.value = t('promptManager.newTplTarget');
    this.tplCategoryInput.value = t('promptManager.newTplCategory');
    this.tplDescInput.value = '';
    const base = this.store.promptCatalog.get('standard-benchmark');
    this.tplBodyTextarea.value = base ? base.body : '';

    this.dupTplBtn.disabled = true;
    this.setResetOrDelVisual(false);
    this.resetOrDelBtn.disabled = true;

    this.setEditMode(true);
    this.setStatus('warn', t('promptManager.newTplStatus'));
    this.renderList();
    this.updatePreview();
  }

  loadForExistingAI(ai: ManagedAIEntry): void {
    this.varAiIdInput.value = `${ai.id}-v2`;
    this.varAiNameInput.value = `${ai.name} v2`;
    this.varAiVersionInput.value = '2.0.0';
    this.renderRefAiSelect();
    if (Array.from(this.refAiSelect.options).some((o) => o.value === ai.id)) {
      this.refAiSelect.value = ai.id;
      this.syncRefAiVersionTag();
    }
    if (this.store.promptCatalog.get('refine-existing')) {
      this.selectPrompt('refine-existing');
    }
    this.setEditMode(false);
    this.setStatus('ok', t('promptManager.loadedForAi', { name: ai.name }));
  }

  private setEditMode(edit: boolean): void {
    this.isEditMode = edit;
    this.modePreviewBtn.classList.toggle('active-toggle', !edit);
    this.modePreviewBtn.setAttribute('aria-pressed', String(!edit));
    this.modeEditBtn.classList.toggle('active-toggle', edit);
    this.modeEditBtn.setAttribute('aria-pressed', String(edit));
    this.previewPane.classList.toggle('hidden', edit);
    this.editPane.classList.toggle('hidden', !edit);
    this.saveTplBtn.classList.toggle('hidden', !edit);
  }

  private getRenderedText(): string {
    const refId = this.refAiSelect.value;
    const refAi = refId ? this.store.aiCatalog.get(refId) : undefined;
    return renderPromptTemplate(this.tplBodyTextarea.value, {
      aiId: this.varAiIdInput.value.trim(),
      aiName: this.varAiNameInput.value.trim(),
      aiVersion: this.varAiVersionInput.value.trim(),
      extraNotes: this.varExtraNotesInput.value,
      currentCode: refAi?.code,
    });
  }

  private updatePreview(): void {
    const rendered = this.getRenderedText();
    this.previewPre.textContent = rendered;
    this.previewCountEl.textContent = t('promptManager.previewCount', {
      chars: formatNumber(rendered.length),
    });
  }

  private async copyRenderedPrompt(): Promise<void> {
    const text = this.getRenderedText();
    const chars = formatNumber(text.length);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      this.setStatus('ok', t('promptManager.copyOk', { chars }));
    } else {
      this.setStatus('err', t('promptManager.copyErr'));
    }
  }

  private createAiDraftFromVars(): void {
    const id = this.varAiIdInput.value.trim() || 'llm-tank-1';
    const name = this.varAiNameInput.value.trim() || 'LLM Tank 1';
    const version = this.varAiVersionInput.value.trim() || '1.0.0';
    const notes = this.varExtraNotesInput.value.trim();
    this.store.openAIManagerWithDraft({
      id,
      name,
      version,
      description: notes,
      code: `${t('promptManager.draftComment')}\nimport type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';\n\nexport const aiModule: AIModuleDefinition = {\n  meta: {\n    id: '${id}',\n    name: '${name}',\n    version: '${version}',\n    description: '${notes.replaceAll("'", "\\'")}',\n  },\n  createAI() {\n    return {\n      update(api: TankAPI) {\n        // TODO: LLM generated code\n      },\n    };\n  },\n};\n`,
    });
  }

  private handleSaveTemplate(): void {
    const res = this.store.promptCatalog.save({
      id: this.tplIdInput.value,
      title: this.tplTitleInput.value,
      targetLlm: this.tplTargetInput.value,
      category: this.tplCategoryInput.value,
      description: this.tplDescInput.value,
      body: this.tplBodyTextarea.value,
    });
    if (!res.ok || !res.entry) {
      this.setStatus('err', res.error ?? t('promptManager.saveFailed'));
      return;
    }
    this.selectPrompt(res.entry.id);
    this.setEditMode(false);
    this.setStatus('ok', t('promptManager.saveOk', { title: res.entry.title }));
  }

  private handleDuplicateTemplate(): void {
    if (!this.selectedPromptId) return;
    const dup = this.store.promptCatalog.duplicate(this.selectedPromptId);
    this.selectPrompt(dup.id);
    this.setEditMode(true);
    this.setStatus('ok', t('promptManager.dupOk', { id: dup.id }));
  }

  private handleResetOrDelete(): void {
    if (!this.selectedPromptId) return;
    const entry: PromptTemplateEntry | undefined = this.store.promptCatalog.get(this.selectedPromptId);
    if (!entry) return;
    if (entry.isBuiltin) {
      this.store.promptCatalog.resetBuiltin(entry.id);
      this.selectPrompt(entry.id);
      this.setStatus('ok', t('promptManager.restoreOk'));
    } else {
      const deletedId = entry.id;
      if (!window.confirm(t('promptManager.confirmDelete', { title: entry.title, id: deletedId }))) {
        return;
      }
      this.store.promptCatalog.delete(deletedId);
      const first = this.store.promptCatalog.list()[0];
      if (first) this.selectPrompt(first.id);
      this.setStatus('ok', t('promptManager.deleteOk', { id: deletedId }));
    }
  }

  private exportAllJson(): void {
    const json = this.store.promptCatalog.exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-tank-prompts.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  private async handleImportFile(): Promise<void> {
    const file = this.importInput.files?.[0];
    this.importInput.value = '';
    if (!file) return;
    const text = await file.text();
    const res = this.store.promptCatalog.importJson(text);
    this.renderList();
    if (res.errors.length > 0) {
      this.setStatus(
        'warn',
        t('promptManager.importWarn', { imported: res.imported, errors: res.errors.join('; ') }),
      );
    } else {
      this.setStatus('ok', t('promptManager.importOk', { imported: res.imported }));
    }
  }

  private setStatus(kind: ToastKind, text: string): void {
    showToast(kind, text);
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
