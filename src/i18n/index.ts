import type { WallPresetId } from '../core/presets.ts';
import type { MatchMode } from '../core/types.ts';
import enJson from '../locales/en.json';
import jaJson from '../locales/ja.json';
import zhCNJson from '../locales/zh-CN.json';
import zhTWJson from '../locales/zh-TW.json';

export type Locale = 'ja' | 'en' | 'zh-CN' | 'zh-TW';

type LocaleSchema = typeof jaJson;

// 全ロケールが ja.json と同一キー構造であることをコンパイル時に検証
const enDict: LocaleSchema = enJson;
const zhCNDict: LocaleSchema = zhCNJson;
const zhTWDict: LocaleSchema = zhTWJson;
const dicts: Record<Locale, LocaleSchema> = {
  ja: jaJson,
  en: enDict,
  'zh-CN': zhCNDict,
  'zh-TW': zhTWDict,
};

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? `${K}.${NestedKeyOf<T[K]>}`
    : K;
}[keyof T & string];

/** 存在する翻訳キーのみを許可する型 */
export type TranslationKey = NestedKeyOf<LocaleSchema>;

const LOCALE_STORAGE_KEY = 'ai-tank.locale.v1';

/**
 * 保存値およびブラウザ言語設定から初期ロケールを決定する。
 * 非対応言語の場合は 'en' へフォールバックする。
 */
export function detectLocaleFromEnv(
  stored: string | null | undefined,
  navigatorLanguage: string | null | undefined,
): Locale {
  if (stored === 'ja' || stored === 'en' || stored === 'zh-CN' || stored === 'zh-TW') {
    return stored;
  }
  if (typeof navigatorLanguage === 'string') {
    const lang = navigatorLanguage.trim();
    if (/^ja\b/i.test(lang)) {
      return 'ja';
    }
    if (/^zh\b/i.test(lang)) {
      if (/(?:^|[-_])(tw|hk|mo|hant)(?:$|[-_])/i.test(lang)) {
        return 'zh-TW';
      }
      return 'zh-CN';
    }
  }
  return 'en';
}

function readInitialLocale(): Locale {
  let stored: string | null = null;
  let navLang: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    }
  } catch {
    stored = null;
  }
  if (typeof navigator !== 'undefined') {
    navLang = navigator.language;
  }
  return detectLocaleFromEnv(stored, navLang);
}

let currentLocale: Locale = readInitialLocale();
const listeners = new Set<(locale: Locale) => void>();

function syncDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

syncDocumentLang(currentLocale);

/** 現在の表示言語を取得する */
export function getLocale(): Locale {
  return currentLocale;
}

/** 表示言語を切り替え、localStorage と <html lang> を更新し購読者へ通知する */
export function setLocale(locale: Locale): void {
  if (currentLocale === locale) return;
  currentLocale = locale;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // ストレージ書き込み不可環境では無視
  }
  syncDocumentLang(locale);
  for (const fn of listeners) {
    fn(locale);
  }
}

/** 言語変更イベントを購読する（戻り値は解除関数） */
export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function resolvePath(dict: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split('.');
  let cur: unknown = dict;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

/** 指定ロケールで翻訳文字列を取得し、{{param}} を補間する */
export function tForLocale(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const raw =
    resolvePath(dicts[locale] as unknown as Record<string, unknown>, key) ??
    resolvePath(dicts.en as unknown as Record<string, unknown>, key) ??
    key;

  if (!params) return raw;
  return raw.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : `{{${name}}}`,
  );
}

/** 現在の表示言語で翻訳文字列を取得する */
export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return tForLocale(currentLocale, key, params);
}

/** ロケールに応じた数値フォーマット */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat(currentLocale).format(value);
}

/** 壁プリセットIDから表示名を取得する（既定は現在言語） */
export function getWallPresetLabel(id: WallPresetId, locale: Locale = currentLocale): string {
  return tForLocale(locale, `wallPreset.${id}` as TranslationKey);
}

/** 対戦モードから表示名を取得する（既定は現在言語） */
export function getModeLabel(mode: MatchMode, locale: Locale = currentLocale): string {
  return tForLocale(locale, `mode.${mode}` as TranslationKey);
}
