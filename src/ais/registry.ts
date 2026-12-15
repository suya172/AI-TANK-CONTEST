import type { AIMetadata, AIModuleDefinition } from '../../tank-api.d.ts';
import { chaserAI } from './chaser.ts';
import { evaderAI } from './evader.ts';
import { ricochetAI } from './ricochet.ts';

/**
 * 登録済みAIモジュール一覧
 */
export const AI_REGISTRY: readonly AIModuleDefinition[] = [
  chaserAI,
  ricochetAI,
  evaderAI,
];

/** IDからAIモジュール定義を取得する */
export function getAIModule(id: string): AIModuleDefinition | undefined {
  return AI_REGISTRY.find((m) => m.meta.id === id);
}

/** 登録済みAIメタデータ一覧を取得する */
export function listAIMetadata(): AIMetadata[] {
  return AI_REGISTRY.map((m) => m.meta);
}
