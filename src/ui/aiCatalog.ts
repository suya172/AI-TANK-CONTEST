import type { AIMetadata } from '../../tank-api.d.ts';
import chaserRaw from '../ais/chaser.ts?raw';
import evaderRaw from '../ais/evader.ts?raw';
import { AI_REGISTRY } from '../ais/registry.ts';
import ricochetRaw from '../ais/ricochet.ts?raw';
import { getLocale, t, type TranslationKey } from '../i18n/index.ts';
import { compileAICode } from '../runtime/aiCodeCompiler.ts';

const STORAGE_KEY = 'ai-tank.custom-ais.v1';

/** GUI上で管理されるAIエントリ */
export interface ManagedAIEntry {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly code: string;
  readonly compiledFactorySource?: string;
  readonly isBuiltin: boolean;
  readonly isOverridden?: boolean;
  readonly updatedAt: string;
}

interface StoredAIRecord {
  id: string;
  name: string;
  version: string;
  description: string;
  code: string;
  compiledFactorySource?: string;
  updatedAt: string;
}

const BUILTIN_SOURCES: Record<string, string> = {
  chaser: chaserRaw,
  ricochet: ricochetRaw,
  evader: evaderRaw,
};

/**
 * 同梱AIおよびGUIで作成・編集したカスタムAIのカタログ（localStorage永続化）。
 */
export class AICatalog {
  private readonly builtins: ManagedAIEntry[];
  private readonly stored = new Map<string, StoredAIRecord>();

  constructor() {
    this.builtins = AI_REGISTRY.map((m) => ({
      id: m.meta.id,
      name: m.meta.name,
      version: m.meta.version,
      description: m.meta.description ?? '',
      code: BUILTIN_SOURCES[m.meta.id] ?? '',
      isBuiltin: true,
      isOverridden: false,
      updatedAt: '2026-12-15T00:00:00.000Z',
    }));
    this.loadFromStorage();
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
          typeof (item as StoredAIRecord).id === 'string' &&
          typeof (item as StoredAIRecord).name === 'string' &&
          typeof (item as StoredAIRecord).version === 'string' &&
          typeof (item as StoredAIRecord).code === 'string'
        ) {
          const rec = item as StoredAIRecord;
          this.stored.set(rec.id, {
            id: rec.id,
            name: rec.name,
            version: rec.version,
            description: typeof rec.description === 'string' ? rec.description : '',
            code: rec.code,
            compiledFactorySource:
              typeof rec.compiledFactorySource === 'string' ? rec.compiledFactorySource : undefined,
            updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
          });
        }
      }
    } catch {
      // 読み込み失敗時はデフォルト状態で続行
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.stored.values())));
    } catch {
      // ストレージ容量超過等のエラーは無視
    }
  }

  list(): ManagedAIEntry[] {
    const result: ManagedAIEntry[] = [];
    const builtinIds = new Set<string>();

    for (const b of this.builtins) {
      builtinIds.add(b.id);
      const override = this.stored.get(b.id);
      if (override) {
        result.push({
          ...override,
          isBuiltin: true,
          isOverridden: true,
        });
      } else {
        const nameKey = `builtinAi.${b.id}.name` as TranslationKey;
        const descKey = `builtinAi.${b.id}.description` as TranslationKey;
        const localizedName = t(nameKey);
        const localizedDesc = t(descKey);
        result.push({
          ...b,
          name: localizedName !== nameKey ? localizedName : b.name,
          description: localizedDesc !== descKey ? localizedDesc : b.description,
        });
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

  listMetadata(): AIMetadata[] {
    return this.list().map((e) => ({
      id: e.id,
      name: e.name,
      version: e.version,
      description: e.description,
    }));
  }

  get(id: string): ManagedAIEntry | undefined {
    return this.list().find((e) => e.id === id);
  }

  async save(input: {
    id: string;
    name: string;
    version: string;
    description: string;
    code: string;
  }): Promise<{
    ok: boolean;
    entry?: ManagedAIEntry;
    warnings: readonly string[];
    error?: string;
  }> {
    const id = input.id.trim();
    const name = input.name.trim();
    const version = input.version.trim() || '1.0.0';
    if (!id) {
      return { ok: false, warnings: [], error: t('aiManager.errIdRequired') };
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      return {
        ok: false,
        warnings: [],
        error: t('aiManager.errIdPattern'),
      };
    }
    if (!name) {
      return { ok: false, warnings: [], error: t('aiManager.errNameRequired') };
    }

    const compiled = await compileAICode(input.code, getLocale());
    if (!compiled.ok || !compiled.factorySource) {
      return {
        ok: false,
        warnings: compiled.warnings,
        error: compiled.error ?? t('aiManager.errCompileFailed'),
      };
    }

    const rec: StoredAIRecord = {
      id,
      name,
      version,
      description: input.description.trim(),
      code: input.code,
      compiledFactorySource: compiled.factorySource,
      updatedAt: new Date().toISOString(),
    };
    this.stored.set(id, rec);
    this.saveToStorage();

    return {
      ok: true,
      entry: this.get(id),
      warnings: compiled.warnings,
    };
  }

  async duplicate(sourceId: string): Promise<ManagedAIEntry> {
    const src = this.get(sourceId);
    if (!src) {
      throw new Error(t('aiManager.errDuplicateSource', { id: sourceId }));
    }
    const existingIds = new Set(this.list().map((e) => e.id));
    let idx = 2;
    let newId = `${src.id}-v${idx}`;
    while (existingIds.has(newId)) {
      idx += 1;
      newId = `${src.id}-v${idx}`;
    }
    const compiled = await compileAICode(src.code, getLocale());
    const rec: StoredAIRecord = {
      id: newId,
      name: `${src.name} ${t('common.duplicateSuffix')}`,
      version: '1.0.0',
      description: src.description,
      code: src.code,
      compiledFactorySource: compiled.factorySource,
      updatedAt: new Date().toISOString(),
    };
    this.stored.set(newId, rec);
    this.saveToStorage();
    return this.get(newId)!;
  }

  delete(id: string): boolean {
    const isBuiltin = this.builtins.some((b) => b.id === id);
    if (isBuiltin) {
      return false;
    }
    const deleted = this.stored.delete(id);
    if (deleted) {
      this.saveToStorage();
    }
    return deleted;
  }

  resetBuiltin(id: string): boolean {
    const isBuiltin = this.builtins.some((b) => b.id === id);
    if (!isBuiltin) return false;
    const removed = this.stored.delete(id);
    if (removed) {
      this.saveToStorage();
    }
    return removed;
  }

  /**
   * ランナーへ渡す factorySource を返す。
   * 未編集のビルトインAIは undefined（バンドル済みレジストリを直接参照）、
   * カスタムAIおよび編集済みビルトインAIはコンパイル済み factorySource を返す。
   */
  async ensureCompiledForRunner(id: string): Promise<string | undefined> {
    const entry = this.get(id);
    if (!entry) {
      throw new Error(t('aiManager.errNotFound', { id }));
    }
    if (entry.isBuiltin && !entry.isOverridden) {
      return undefined;
    }
    if (entry.compiledFactorySource) {
      return entry.compiledFactorySource;
    }
    const compiled = await compileAICode(entry.code, getLocale());
    if (!compiled.ok || !compiled.factorySource) {
      throw new Error(compiled.error ?? t('aiManager.errCompileFailed'));
    }
    const existing = this.stored.get(id);
    if (existing) {
      existing.compiledFactorySource = compiled.factorySource;
      this.saveToStorage();
    }
    return compiled.factorySource;
  }

  exportJson(): string {
    const data = this.list().map((e) => ({
      id: e.id,
      name: e.name,
      version: e.version,
      description: e.description,
      code: e.code,
      updatedAt: e.updatedAt,
    }));
    return JSON.stringify(data, null, 2);
  }

  async importJson(jsonText: string): Promise<{ imported: number; errors: string[] }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      return {
        imported: 0,
        errors: [
          t('aiManager.errJsonParse', {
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
        errors.push(t('aiManager.errNotObject', { index: i + 1 }));
        continue;
      }
      const res = await this.save({
        id: typeof item.id === 'string' ? item.id : '',
        name: typeof item.name === 'string' ? item.name : '',
        version: typeof item.version === 'string' ? item.version : '1.0.0',
        description: typeof item.description === 'string' ? item.description : '',
        code: typeof item.code === 'string' ? item.code : '',
      });
      if (res.ok) {
        imported += 1;
      } else {
        errors.push(
          t('aiManager.errImportItem', {
            index: i + 1,
            id: String(item.id ?? ''),
            msg: res.error ?? '-',
          }),
        );
      }
    }

    return { imported, errors };
  }
}
