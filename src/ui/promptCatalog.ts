import { getLocale, type Locale, t, tForLocale } from '../i18n/index.ts';
import { getBuiltinPrompts } from '../i18n/promptTemplates.ts';

const STORAGE_KEY = 'ai-tank.prompts.v1';

/** GUI上で管理されるプロンプトテンプレート */
export interface PromptTemplateEntry {
  readonly id: string;
  readonly title: string;
  readonly targetLlm: string;
  readonly category: string;
  readonly description: string;
  readonly body: string;
  readonly isBuiltin: boolean;
  readonly isOverridden?: boolean;
  readonly updatedAt: string;
}

interface StoredPromptRecord {
  id: string;
  title: string;
  targetLlm: string;
  category: string;
  description: string;
  body: string;
  updatedAt: string;
}

/** プレースホルダ展開用の変数 */
export interface PromptRenderVars {
  readonly aiId: string;
  readonly aiName: string;
  readonly aiVersion: string;
  readonly extraNotes?: string;
  readonly currentCode?: string;
}

/**
 * テンプレート文字列内のプレースホルダを展開する。
 * 対応変数: {AI_ID}, {AI_NAME}, {AI_VERSION}, {EXTRA_NOTES}, {CURRENT_CODE}
 */
export function renderPromptTemplate(
  body: string,
  vars: PromptRenderVars,
  locale: Locale = getLocale(),
): string {
  return body
    .replaceAll('{AI_ID}', vars.aiId || 'my-ai')
    .replaceAll('{AI_NAME}', vars.aiName || 'My Tank AI')
    .replaceAll('{AI_VERSION}', vars.aiVersion || '1.0.0')
    .replaceAll(
      '{EXTRA_NOTES}',
      vars.extraNotes?.trim() || tForLocale(locale, 'promptManager.defaultExtraNotes'),
    )
    .replaceAll(
      '{CURRENT_CODE}',
      vars.currentCode?.trim() || tForLocale(locale, 'promptManager.defaultCurrentCode'),
    );
}

/**
 * 様々なLLM向けプロンプトのカタログ（localStorage永続化）。
 * 未編集の内蔵プロンプトは現在の表示言語（ja / en）を自動選択して返す。
 */
export class PromptCatalog {
  private readonly stored = new Map<string, StoredPromptRecord>();

  constructor() {
    this.loadFromStorage();
  }

  private getBuiltins(locale: Locale = getLocale()): readonly PromptTemplateEntry[] {
    return getBuiltinPrompts(locale).map((b) => ({
      ...b,
      isBuiltin: true,
    }));
  }

  private loadFromStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as StoredPromptRecord).id === 'string' &&
          typeof (item as StoredPromptRecord).title === 'string' &&
          typeof (item as StoredPromptRecord).body === 'string'
        ) {
          const rec = item as StoredPromptRecord;
          this.stored.set(rec.id, {
            id: rec.id,
            title: rec.title,
            targetLlm:
              typeof rec.targetLlm === 'string'
                ? rec.targetLlm
                : t('promptManager.newTplTarget'),
            category:
              typeof rec.category === 'string'
                ? rec.category
                : t('promptManager.newTplCategory'),
            description: typeof rec.description === 'string' ? rec.description : '',
            body: rec.body,
            updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
          });
        }
      }
    } catch {
      // フォールバック
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.stored.values())));
    } catch {
      // 無視
    }
  }

  list(locale: Locale = getLocale()): PromptTemplateEntry[] {
    const builtins = this.getBuiltins(locale);
    const result: PromptTemplateEntry[] = [];
    const builtinIds = new Set<string>();

    for (const b of builtins) {
      builtinIds.add(b.id);
      const override = this.stored.get(b.id);
      if (override) {
        result.push({
          ...override,
          isBuiltin: true,
          isOverridden: true,
        });
      } else {
        result.push(b);
      }
    }

    for (const rec of this.stored.values()) {
      if (!builtinIds.has(rec.id)) {
        result.push({
          ...rec,
          isBuiltin: false,
          isOverridden: false,
        });
      }
    }

    return result;
  }

  get(id: string, locale: Locale = getLocale()): PromptTemplateEntry | undefined {
    return this.list(locale).find((e) => e.id === id);
  }

  save(input: {
    id: string;
    title: string;
    targetLlm: string;
    category: string;
    description: string;
    body: string;
  }): { ok: boolean; entry?: PromptTemplateEntry; error?: string } {
    const id = input.id.trim();
    const title = input.title.trim();
    if (!id) return { ok: false, error: t('promptManager.errIdRequired') };
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      return { ok: false, error: t('promptManager.errIdPattern') };
    }
    if (!title) return { ok: false, error: t('promptManager.errTitleRequired') };
    if (!input.body.trim()) return { ok: false, error: t('promptManager.errBodyEmpty') };

    const rec: StoredPromptRecord = {
      id,
      title,
      targetLlm: input.targetLlm.trim() || t('promptManager.newTplTarget'),
      category: input.category.trim() || t('promptManager.newTplCategory'),
      description: input.description.trim(),
      body: input.body,
      updatedAt: new Date().toISOString(),
    };
    this.stored.set(id, rec);
    this.saveToStorage();
    return { ok: true, entry: this.get(id) };
  }

  duplicate(sourceId: string): PromptTemplateEntry {
    const src = this.get(sourceId);
    if (!src) throw new Error(t('promptManager.errDuplicateSource', { id: sourceId }));
    const existingIds = new Set(this.list().map((e) => e.id));
    let idx = 2;
    let newId = `${src.id}-${idx}`;
    while (existingIds.has(newId)) {
      idx += 1;
      newId = `${src.id}-${idx}`;
    }
    const rec: StoredPromptRecord = {
      id: newId,
      title: `${src.title} ${t('common.duplicateSuffix')}`,
      targetLlm: src.targetLlm,
      category: src.category,
      description: src.description,
      body: src.body,
      updatedAt: new Date().toISOString(),
    };
    this.stored.set(newId, rec);
    this.saveToStorage();
    return this.get(newId)!;
  }

  delete(id: string): boolean {
    if (this.getBuiltins().some((b) => b.id === id)) return false;
    const deleted = this.stored.delete(id);
    if (deleted) this.saveToStorage();
    return deleted;
  }

  resetBuiltin(id: string): boolean {
    if (!this.getBuiltins().some((b) => b.id === id)) return false;
    const deleted = this.stored.delete(id);
    if (deleted) this.saveToStorage();
    return deleted;
  }

  exportJson(): string {
    const data = this.list().map((e) => ({
      id: e.id,
      title: e.title,
      targetLlm: e.targetLlm,
      category: e.category,
      description: e.description,
      body: e.body,
      updatedAt: e.updatedAt,
    }));
    return JSON.stringify(data, null, 2);
  }

  importJson(jsonText: string): { imported: number; errors: string[] } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      return {
        imported: 0,
        errors: [
          t('promptManager.errJsonParse', {
            msg: err instanceof Error ? err.message : String(err),
          }),
        ],
      };
    }

    const list = Array.isArray(parsed) ? parsed : [parsed];
    let imported = 0;
    const errors: string[] = [];

    for (let i = 0; i < list.length; i++) {
      const item = list[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') {
        errors.push(t('promptManager.errNotObject', { index: i + 1 }));
        continue;
      }
      const res = this.save({
        id: typeof item.id === 'string' ? item.id : '',
        title: typeof item.title === 'string' ? item.title : '',
        targetLlm: typeof item.targetLlm === 'string' ? item.targetLlm : t('promptManager.newTplTarget'),
        category: typeof item.category === 'string' ? item.category : t('promptManager.newTplCategory'),
        description: typeof item.description === 'string' ? item.description : '',
        body: typeof item.body === 'string' ? item.body : '',
      });
      if (res.ok) {
        imported += 1;
      } else {
        errors.push(
          t('promptManager.errImportItem', {
            index: i + 1,
            msg: res.error ?? '-',
          }),
        );
      }
    }
    return { imported, errors };
  }
}
