import { describe, expect, it } from 'vitest';
import {
  detectLocaleFromEnv,
  formatNumber,
  getLocale,
  onLocaleChange,
  setLocale,
  t,
  tForLocale,
} from '../src/i18n/index.ts';
import { getBuiltinPrompts } from '../src/i18n/promptTemplates.ts';
import enJson from '../src/locales/en.json';
import jaJson from '../src/locales/ja.json';
import zhCNJson from '../src/locales/zh-CN.json';
import zhTWJson from '../src/locales/zh-TW.json';
import { compileAICode } from '../src/runtime/aiCodeCompiler.ts';
import { renderPromptTemplate } from '../src/ui/promptCatalog.ts';

function collectLeafEntries(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [subK, subV] of collectLeafEntries(v as Record<string, unknown>, path)) {
        out.set(subK, subV);
      }
    } else if (typeof v === 'string') {
      out.set(path, v);
    }
  }
  return out;
}

function extractPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{(\w+)\}\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

describe('多言語対応（i18n: ja / en / zh-CN / zh-TW）', () => {
  it('ja.json / en.json / zh-CN.json / zh-TW.json の全リーフキーおよびプレースホルダ変数が完全一致する', () => {
    const jaMap = collectLeafEntries(jaJson as unknown as Record<string, unknown>);
    const jaKeys = Array.from(jaMap.keys()).sort();
    expect(jaMap.size).toBeGreaterThan(100);

    const others = [
      { name: 'en.json', map: collectLeafEntries(enJson as unknown as Record<string, unknown>) },
      { name: 'zh-CN.json', map: collectLeafEntries(zhCNJson as unknown as Record<string, unknown>) },
      { name: 'zh-TW.json', map: collectLeafEntries(zhTWJson as unknown as Record<string, unknown>) },
    ];

    for (const other of others) {
      expect(Array.from(other.map.keys()).sort(), `keys mismatch in ${other.name}`).toEqual(jaKeys);
      for (const [key, jaVal] of jaMap) {
        const val = other.map.get(key)!;
        expect(val.length, `empty value in ${other.name} at ${key}`).toBeGreaterThan(0);
        expect(extractPlaceholders(val), `placeholder mismatch in ${other.name} at ${key}`).toEqual(
          extractPlaceholders(jaVal),
        );
      }
    }
  });

  it('detectLocaleFromEnv は保存値を最優先し、中国語地域別判定と非対応言語の en フォールバックを行う', () => {
    expect(detectLocaleFromEnv('ja', 'en-US')).toBe('ja');
    expect(detectLocaleFromEnv('en', 'ja-JP')).toBe('en');
    expect(detectLocaleFromEnv('zh-CN', 'en-US')).toBe('zh-CN');
    expect(detectLocaleFromEnv('zh-TW', 'zh-CN')).toBe('zh-TW');
    expect(detectLocaleFromEnv('fr', 'ja-JP')).toBe('ja');
    expect(detectLocaleFromEnv(null, 'ja')).toBe('ja');
    expect(detectLocaleFromEnv(null, 'ja-JP')).toBe('ja');
    expect(detectLocaleFromEnv(null, 'zh-CN')).toBe('zh-CN');
    expect(detectLocaleFromEnv(null, 'zh-Hans')).toBe('zh-CN');
    expect(detectLocaleFromEnv(null, 'zh')).toBe('zh-CN');
    expect(detectLocaleFromEnv(null, 'zh-TW')).toBe('zh-TW');
    expect(detectLocaleFromEnv(null, 'zh-HK')).toBe('zh-TW');
    expect(detectLocaleFromEnv(null, 'zh-Hant-TW')).toBe('zh-TW');
    expect(detectLocaleFromEnv(null, 'en-US')).toBe('en');
    expect(detectLocaleFromEnv(null, 'fr-FR')).toBe('en');
    expect(detectLocaleFromEnv(null, '')).toBe('en');
    expect(detectLocaleFromEnv(undefined, undefined)).toBe('en');
  });

  it('setLocale / onLocaleChange / t / formatNumber が正しく連動する', () => {
    const prev = getLocale();
    const events: string[] = [];
    const unsub = onLocaleChange((loc) => events.push(loc));

    try {
      setLocale('ja');
      expect(t('tournament.running', { done: 3, total: 10, pct: 30 })).toBe(
        '実行中: 3/10 (30%)',
      );
      expect(formatNumber(1234)).toBe('1,234');

      setLocale('en');
      expect(getLocale()).toBe('en');
      expect(t('tournament.running', { done: 3, total: 10, pct: 30 })).toBe(
        'Running: 3/10 (30%)',
      );
      expect(tForLocale('ja', 'nav.arena')).toBe('対戦');
      expect(tForLocale('en', 'nav.arena')).toBe('Battle');
      expect(tForLocale('zh-CN', 'nav.arena')).toBe('对战');
      expect(tForLocale('zh-TW', 'nav.arena')).toBe('對戰');
      expect(events).toContain('en');

      setLocale('zh-TW');
      expect(getLocale()).toBe('zh-TW');
      expect(t('nav.logs')).toBe('比賽紀錄');
      expect(events).toContain('zh-TW');
    } finally {
      unsub();
      setLocale(prev);
    }
  });

  it('compileAICode は指定ロケールに応じたエラー・警告メッセージを返す', async () => {
    const resJa = await compileAICode('export function update( {', 'ja');
    expect(resJa.ok).toBe(false);
    expect(resJa.error).toContain('構文エラー');

    const resEn = await compileAICode('export function update( {', 'en');
    expect(resEn.ok).toBe(false);
    expect(resEn.error).toContain('Syntax error');

    const resZhCn = await compileAICode('export function update( {', 'zh-CN');
    expect(resZhCn.ok).toBe(false);
    expect(resZhCn.error).toContain('语法错误');

    const resZhTw = await compileAICode('export function update( {', 'zh-TW');
    expect(resZhTw.ok).toBe(false);
    expect(resZhTw.error).toContain('語法錯誤');

    const warnEn = await compileAICode(
      'export function update(api: any) { if (Math.random() < 0.5) api.setMove(1); }',
      'en',
    );
    expect(warnEn.ok).toBe(true);
    expect(warnEn.warnings[0]).toContain('api.random()');
  });

  it('内蔵LLMプロンプト5件が 4言語で同一ID・件数を持ち、renderPromptTemplate が言語別デフォルト値を使う', () => {
    const jaPrompts = getBuiltinPrompts('ja');
    const enPrompts = getBuiltinPrompts('en');
    const zhCnPrompts = getBuiltinPrompts('zh-CN');
    const zhTwPrompts = getBuiltinPrompts('zh-TW');
    expect(jaPrompts).toHaveLength(5);
    expect(enPrompts.map((p) => p.id)).toEqual(jaPrompts.map((p) => p.id));
    expect(zhCnPrompts.map((p) => p.id)).toEqual(jaPrompts.map((p) => p.id));
    expect(zhTwPrompts.map((p) => p.id)).toEqual(jaPrompts.map((p) => p.id));

    const outJa = renderPromptTemplate('{EXTRA_NOTES}', { aiId: 'a', aiName: 'A', aiVersion: '1.0.0' }, 'ja');
    const outEn = renderPromptTemplate('{EXTRA_NOTES}', { aiId: 'a', aiName: 'A', aiVersion: '1.0.0' }, 'en');
    const outZhCn = renderPromptTemplate('{EXTRA_NOTES}', { aiId: 'a', aiName: 'A', aiVersion: '1.0.0' }, 'zh-CN');
    const outZhTw = renderPromptTemplate('{EXTRA_NOTES}', { aiId: 'a', aiName: 'A', aiVersion: '1.0.0' }, 'zh-TW');
    expect(outJa).toContain('特になし');
    expect(outEn).toContain('None');
    expect(outZhCn).toContain('无（');
    expect(outZhTw).toContain('無（');
  });
});
