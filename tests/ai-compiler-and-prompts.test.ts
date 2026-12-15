import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../src/core/engine.ts';
import type { MatchConfig } from '../src/core/types.ts';
import { compileAICode, stripMarkdownCodeFence } from '../src/runtime/aiCodeCompiler.ts';
import { NodeWorkerAIRunner } from '../src/runtime/nodeWorkerRunner.ts';
import { renderPromptTemplate } from '../src/ui/promptCatalog.ts';

describe('AIコードコンパイラとプロンプトテンプレート', () => {
  it('標準AIModuleDefinition（import type・interface・型注釈付き）をコンパイルしNodeWorker上で対戦完走できる', async () => {
    const code = `
import type { AIModuleDefinition, TankAPI } from '../../tank-api.d.ts';

interface LocalState {
  shots: number;
}

export const customSniper: AIModuleDefinition = {
  meta: {
    id: 'custom-sniper',
    name: 'Custom Sniper',
    version: '1.2.3',
    description: 'TS型付きテストAI',
  },
  createAI() {
    const st: LocalState = { shots: 0 };
    return {
      update(api: TankAPI) {
        const enemy = api.state.tanks.find((t) => t.id !== api.state.me.id && t.alive);
        if (!enemy) return;
        const ang = api.math.angleTo(api.state.me.x, api.state.me.y, enemy.x, enemy.y);
        const diff = api.math.angleDiff(api.state.me.turretAngle, ang);
        api.setTurretTurn(api.math.clamp(diff * 8, -1, 1));
        if (Math.abs(diff) < 0.1 && api.state.me.cooldown === 0) {
          st.shots += 1;
          api.shoot();
        }
      },
    };
  },
};
`;
    const compiled = await compileAICode(code);
    expect(compiled.ok).toBe(true);
    expect(compiled.factorySource).toBeDefined();
    expect(compiled.detectedMeta).toEqual({
      id: 'custom-sniper',
      name: 'Custom Sniper',
      version: '1.2.3',
      description: 'TS型付きテストAI',
    });

    const idleCode = `export function update() {}`;
    const compiledIdle = await compileAICode(idleCode);
    expect(compiledIdle.ok).toBe(true);

    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 1,
      seed: 42,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: 'custom-sniper', aiVersion: '1.2.3', name: 'Custom Sniper', isHuman: false },
        { slotIndex: 1, aiId: 'idle', aiVersion: '1.0.0', name: 'Idle', isHuman: false },
      ],
    };

    const engine = new SimulationEngine(config, (p) =>
      new NodeWorkerAIRunner(
        p.aiId,
        p.slotIndex === 0 ? compiled.factorySource! : compiledIdle.factorySource!,
      ),
    );

    try {
      const rec = await engine.runToCompletion();
      expect(rec.errors).toHaveLength(0);
      expect(rec.winnerTankId).toBe(1);
    } finally {
      await engine.disposeRunners();
    }
  }, 15000);

  it('マークダウンコードフェンス除去と default / createAI エクスポート形式に対応する', async () => {
    const fenced = '```typescript\nexport default {\n  createAI() {\n    return { update(api: any) { api.setMove(1); } };\n  }\n};\n```';
    expect(stripMarkdownCodeFence(fenced)).toContain('export default');

    const res1 = await compileAICode(fenced);
    expect(res1.ok).toBe(true);

    const res2 = await compileAICode('export function createAI() { return { update() {} }; }');
    expect(res2.ok).toBe(true);
  });

  it('外部ランタイムimport・構文エラー・update欠落を検出し、Math.random使用時は警告を返す', async () => {
    const badImport = await compileAICode(`import fs from 'node:fs';\nexport function update() {}`);
    expect(badImport.ok).toBe(false);
    expect(badImport.error).toContain('import');

    const syntaxErr = await compileAICode(`export function update( {`);
    expect(syntaxErr.ok).toBe(false);
    expect(syntaxErr.error).toContain('構文エラー');

    const noUpdate = await compileAICode(`export const x = 123;`);
    expect(noUpdate.ok).toBe(false);

    const warnMathRand = await compileAICode(
      `export function update(api: any) { if (Math.random() < 0.5) api.setMove(1); }`,
    );
    expect(warnMathRand.ok).toBe(true);
    expect(warnMathRand.warnings.length).toBeGreaterThan(0);

    // 隔離Worker内でプローブするため、トップレベル無限ループもメインスレッドを固まらせずタイムアウトする
    const infiniteLoop = await compileAICode(
      `while (true) {} export function update() {}`,
      'ja',
    );
    expect(infiniteLoop.ok).toBe(false);
    expect(infiniteLoop.error).toContain('timed out');
  });

  it('renderPromptTemplate は全プレースホルダを正確に展開する', () => {
    const tpl = 'ID={AI_ID};NAME={AI_NAME};VER={AI_VERSION};NOTES={EXTRA_NOTES};CODE={CURRENT_CODE}';
    const out = renderPromptTemplate(tpl, {
      aiId: 'gemini-bot',
      aiName: 'Gemini Bot',
      aiVersion: '2.1.0',
      extraNotes: '壁反射を優先',
      currentCode: 'export function update() {}',
    });
    expect(out).toBe(
      'ID=gemini-bot;NAME=Gemini Bot;VER=2.1.0;NOTES=壁反射を優先;CODE=export function update() {}',
    );
  });
});
