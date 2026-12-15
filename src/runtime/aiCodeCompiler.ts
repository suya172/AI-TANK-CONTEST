import type * as TSNamespace from 'typescript';
import { type Locale, tForLocale } from '../i18n/index.ts';
import type { WorkerResponse } from './protocol.ts';

/** AIコードから抽出されたメタ情報 */
export interface DetectedAIMeta {
  readonly id?: string;
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
}

/** AIコードコンパイル・検証結果 */
export interface CompileAIResult {
  readonly ok: boolean;
  readonly factorySource?: string;
  readonly detectedMeta?: DetectedAIMeta;
  readonly warnings: readonly string[];
  readonly error?: string;
}

let cachedTs: typeof TSNamespace | null = null;

async function getTypeScript(): Promise<typeof TSNamespace> {
  if (!cachedTs) {
    const mod = await import('typescript');
    cachedTs = (mod as unknown as { default?: typeof TSNamespace }).default ?? mod;
  }
  return cachedTs;
}

/**
 * LLM出力によく含まれるマークダウンのコードフェンス（```ts ... ```）を除去する。
 */
export function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:ts|typescript|js|javascript)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (match) {
    return match[1];
  }
  return raw;
}

/**
 * 文字列を安全に検証し、非決定APIや外部依存の警告を収集する。
 */
function collectStaticWarnings(source: string, locale: Locale): string[] {
  const warnings: string[] = [];
  if (/\bMath\.random\b/.test(source)) {
    warnings.push(tForLocale(locale, 'compiler.warnMathRandom'));
  }
  if (/\b(?:Date\.now|performance\.now)\b/.test(source)) {
    warnings.push(tForLocale(locale, 'compiler.warnRealtime'));
  }
  if (/\b(?:window|document|fetch)\b/.test(source)) {
    warnings.push(tForLocale(locale, 'compiler.warnBrowserApi'));
  }
  return warnings;
}

/**
 * 外部ランタイム import（import type を除く）が含まれていないか検証する。
 */
function findForbiddenRuntimeImport(
  ts: typeof TSNamespace,
  source: string,
  locale: Locale,
): string | null {
  const sf = ts.createSourceFile('ai.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const clause = stmt.importClause;
      if (clause?.isTypeOnly) {
        continue;
      }
      // すべての名前付きインポートが type-only の場合も許可
      if (
        clause &&
        !clause.name &&
        clause.namedBindings &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.length > 0 &&
        clause.namedBindings.elements.every((el) => el.isTypeOnly)
      ) {
        continue;
      }
      const modText = stmt.moduleSpecifier.getText(sf);
      return tForLocale(locale, 'compiler.forbiddenImport', { mod: modText });
    }
  }
  return null;
}

/**
 * TypeScript で記述された AI モジュールソースをトランスパイル・検証し、
 * Web Worker / Node Worker で実行可能な factorySource 関数文字列を生成する。
 */
export async function compileAICode(
  rawCode: string,
  locale: Locale = 'ja',
): Promise<CompileAIResult> {
  const cleaned = stripMarkdownCodeFence(rawCode);
  if (!cleaned.trim()) {
    return {
      ok: false,
      warnings: [],
      error: tForLocale(locale, 'compiler.emptyCode'),
    };
  }

  const warnings = collectStaticWarnings(cleaned, locale);
  const ts = await getTypeScript();

  const forbiddenImportErr = findForbiddenRuntimeImport(ts, cleaned, locale);
  if (forbiddenImportErr) {
    return {
      ok: false,
      warnings,
      error: forbiddenImportErr,
    };
  }

  const transpiled = ts.transpileModule(cleaned, {
    fileName: 'custom-ai.ts',
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      strict: false,
      removeComments: false,
    },
    reportDiagnostics: true,
  });

  const errors = (transpiled.diagnostics ?? []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    const first = errors[0];
    const msg = ts.flattenDiagnosticMessageText(first.messageText, '\n');
    if (first.file && first.start !== undefined) {
      const lc = first.file.getLineAndCharacterOfPosition(first.start);
      return {
        ok: false,
        warnings,
        error: tForLocale(locale, 'compiler.syntaxError', {
          line: lc.line + 1,
          col: lc.character + 1,
          msg,
        }),
      };
    }
    return {
      ok: false,
      warnings,
      error: tForLocale(locale, 'compiler.syntaxErrorNoLoc', { msg }),
    };
  }

  // Worker 内で CommonJS 出力を実行し、AIModuleDefinition / default / createAI / update を統一解決するラッパー
  const factorySource = `() => {
  const exports = {};
  const module = { exports };
  const require = (id) => {
    throw new Error('外部モジュール require("' + id + '") は許可されていません');
  };
  ${transpiled.outputText}
  const modExports = module.exports;
  const resolveAI = (candidate) => {
    if (!candidate) return null;
    if (typeof candidate.createAI === 'function') {
      return candidate.createAI();
    }
    if (typeof candidate.update === 'function') {
      return candidate;
    }
    return null;
  };
  if (modExports && typeof modExports === 'object') {
    const direct = resolveAI(modExports.default) || resolveAI(modExports);
    if (direct) return direct;
    for (const key of Object.keys(modExports)) {
      const resolved = resolveAI(modExports[key]);
      if (resolved) return resolved;
    }
  }
  throw new Error('有効な AIModuleDefinition（createAI() または update()）がエクスポートされていません');
}`;

  // 隔離Worker内で試し評価してメタデータ抽出と update() 存在確認を行う（メインスレッドでの new Function 実行を回避）
  try {
    const moduleProbeSource = `() => {
      const exports = {};
      const module = { exports };
      const require = (id) => {
        throw new Error('外部モジュール require("' + id + '") は許可されていません');
      };
      ${transpiled.outputText}
      const modExports = module.exports;
      let meta = null;
      const pickMeta = (c) => (c && typeof c === 'object' && c.meta && typeof c.meta === 'object' ? c.meta : null);
      if (modExports && typeof modExports === 'object') {
        meta = pickMeta(modExports.default) || pickMeta(modExports);
        if (!meta) {
          for (const key of Object.keys(modExports)) {
            const m = pickMeta(modExports[key]);
            if (m) { meta = m; break; }
          }
        }
      }
      const factory = ${factorySource};
      const instance = factory();
      return { meta, instance };
    }`;

    const probeResult = await runProbeInIsolation(moduleProbeSource);
    if (!probeResult.ok) {
      return {
        ok: false,
        warnings,
        error: tForLocale(locale, 'compiler.evalFailed', {
          msg: probeResult.error ?? 'Unknown error',
        }),
      };
    }

    if (!probeResult.hasUpdate) {
      return {
        ok: false,
        warnings,
        error: tForLocale(locale, 'compiler.noUpdateMethod'),
      };
    }

    return {
      ok: true,
      factorySource,
      detectedMeta: probeResult.meta,
      warnings,
    };
  } catch (err) {
    return {
      ok: false,
      warnings,
      error: tForLocale(locale, 'compiler.evalFailed', {
        msg: err instanceof Error ? err.message : String(err),
      }),
    };
  }
}

type ProbeOutcome = Extract<WorkerResponse, { type: 'probe_result' }>;

/**
 * 構造プローブをメインスレッドから隔離された Worker（ブラウザ Web Worker または Node worker_threads）で実行する。
 */
async function runProbeInIsolation(probeSource: string, timeoutMs = 1000): Promise<ProbeOutcome> {
  if (typeof Worker !== 'undefined') {
    return new Promise<ProbeOutcome>((resolve) => {
      const worker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' });
      let settled = false;
      const finish = (outcome: ProbeOutcome) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.terminate();
        resolve(outcome);
      };
      const timer = setTimeout(() => {
        finish({
          reqId: 1,
          type: 'probe_result',
          ok: false,
          error: `Validation timed out (${timeoutMs} ms)`,
        });
      }, timeoutMs);
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        if (msg.type === 'probe_result') {
          finish(msg);
        }
      };
      worker.onerror = (ev) => {
        finish({
          reqId: 1,
          type: 'probe_result',
          ok: false,
          error: ev.message || 'Worker probe error',
        });
      };
      worker.postMessage({ reqId: 1, type: 'probe', probeSource });
    });
  }

  const workerThreadsSpecifier = 'node:worker_threads';
  const { Worker: NodeWorker } = (await import(/* @vite-ignore */ workerThreadsSpecifier)) as {
    Worker: typeof import('node:worker_threads').Worker;
  };
  return new Promise<ProbeOutcome>((resolve) => {
    const worker = new NodeWorker(new URL('./nodeWorker.mjs', import.meta.url));
    let settled = false;
    const finish = (outcome: ProbeOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      finish({
        reqId: 1,
        type: 'probe_result',
        ok: false,
        error: `Validation timed out (${timeoutMs} ms)`,
      });
    }, timeoutMs);
    worker.on('message', (msg: WorkerResponse) => {
      if (msg.type === 'probe_result') {
        finish(msg);
      }
    });
    worker.on('error', (err: Error) => {
      finish({
        reqId: 1,
        type: 'probe_result',
        ok: false,
        error: err.message,
      });
    });
    worker.postMessage({ reqId: 1, type: 'probe', probeSource });
  });
}
