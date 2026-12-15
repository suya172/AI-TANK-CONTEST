import { defineConfig, type Plugin } from 'vite';

// 公開パスを先頭・末尾スラッシュ付きの形式へ正規化する
function normalizeBasePath(rawBase?: string): string {
  const trimmed = rawBase?.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

// OGPメタタグ用の公開URLと画像URLをビルド時環境変数から解決する
function ogpMetaPlugin(): Plugin {
  const rawSiteUrl = process.env.VITE_SITE_URL?.trim();
  const normalizedSiteUrl = rawSiteUrl
    ? rawSiteUrl.endsWith('/')
      ? rawSiteUrl
      : `${rawSiteUrl}/`
    : '';
  const ogpSiteUrl = normalizedSiteUrl || './';
  const ogpImageUrl = normalizedSiteUrl ? `${normalizedSiteUrl}ogp.png` : './ogp.png';

  return {
    name: 'ai-tank-ogp-meta',
    transformIndexHtml(html) {
      return html
        .replaceAll('%OGP_SITE_URL%', ogpSiteUrl)
        .replaceAll('%OGP_IMAGE_URL%', ogpImageUrl);
    },
  };
}

export default defineConfig({
  base: normalizeBasePath(process.env.VITE_BASE_PATH),
  plugins: [ogpMetaPlugin()],
  worker: {
    format: 'es',
  },
});
