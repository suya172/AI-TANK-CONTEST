# AI TANK CONTEST（v1）

[docs/GAME_SPEC.md](docs/GAME_SPEC.md) および [docs/IMPLEMENTATION_BRIEF.md](docs/IMPLEMENTATION_BRIEF.md) に準拠した、決定論的物理エンジン・Web Worker隔離実行・総当たり集計・人間テストプレイを備えた2Dタンクバトル対戦プラットフォーム「AI TANK CONTEST」です。

## セットアップ・起動・検証

```bash
# 依存パッケージのインストール
npm install

# 開発サーバー起動（ブラウザで http://localhost:5173 を開く）
npm run dev

# 型チェック
npm run typecheck

# 自動単体テスト実行（Vitest）
npm test

# 本番ビルド（dist/ 出力）
npm run build
```

## ディレクトリ構成

```text
├── LICENSE                        # MIT License (Copyright (c) 2026 suya172)
├── README.md                      # プロジェクト概要・起動手順
├── tank-api.d.ts                  # AI参加者向け公式TypeScript型定義
├── docs/
│   ├── GAME_SPEC.md               # ゲーム規則・AI契約の単一情報源（SSOT）
│   ├── IMPLEMENTATION_BRIEF.md    # 実装要件・委任定義書
│   ├── SPEC_MAPPING.md            # 委任事項決定内容とGAME_SPEC対応表
│   └── AI_PROMPT_TEMPLATE.md      # AIへ渡す最終統一指示文テンプレート
├── public/                        # 静的アセット（logo.svg, ogp.png）
├── src/
│   ├── core/                      # 純粋TSコアエンジン（DOM・ブラウザAPI完全非依存）
│   ├── runtime/                   # Web Worker / Node worker_threads 隔離実行ランナー
│   ├── ais/                       # サンプルAIおよび登録レジストリ（registry.ts）
│   ├── i18n/                      # 多言語対応・UI内プロンプトテンプレート
│   ├── locales/                   # 翻訳リソース（ja / en / zh-CN / zh-TW）
│   └── ui/                        # HTML5 Canvas 2D 観戦・テストプレイ・総当たり・ログUI
└── tests/                         # Vitest 自動単体テスト一式
```

## ドキュメント

- ゲーム仕様書（SSOT）: [docs/GAME_SPEC.md](docs/GAME_SPEC.md)
- 実装要件・委任定義書: [docs/IMPLEMENTATION_BRIEF.md](docs/IMPLEMENTATION_BRIEF.md)
- 仕様・実装対応表: [docs/SPEC_MAPPING.md](docs/SPEC_MAPPING.md)
- AI向け統一プロンプトテンプレート: [docs/AI_PROMPT_TEMPLATE.md](docs/AI_PROMPT_TEMPLATE.md)

## 新しいAIの追加手順

1. `src/ais/<your-ai>.ts` を作成し、`tank-api.d.ts` の `AIModuleDefinition` を実装・エクスポートします（外部ライブラリや `Math.random()` / `Date.now()` / `performance.now()` は使用せず、`api.random()` 等を使用してください。LLMで生成する場合は [docs/AI_PROMPT_TEMPLATE.md](docs/AI_PROMPT_TEMPLATE.md) またはUI上の「プロンプト」タブを利用できます）。
2. [src/ais/registry.ts](src/ais/registry.ts) の `AI_REGISTRY` 配列へインポート・追加します。
3. `npm run typecheck` および `npm test` を実行して型エラーや実行エラーがないことを確認し、ブラウザUI上で対戦・総当たり戦を実行します。

## ライセンス

[MIT License](LICENSE) © 2026 suya172
