import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { VitePWA } from 'vite-plugin-pwa';

// BUILD_TARGET=pwa  → 설치형 PWA(오프라인+자동업데이트, dist-pwa/)
// (기본)            → 단일 HTML 파일(dist/index.html)
const isPwa = process.env.BUILD_TARGET === 'pwa';

// GitHub Pages 프로젝트 사이트는 https://<user>.github.io/<repo>/ 하위에서 열림.
// 배포 워크플로가 BASE_PATH=/<repo>/ 를 넣어주면 자산 경로가 맞춰짐. (로컬은 '/')
const base = isPwa ? (process.env.BASE_PATH || '/') : './';

export default defineConfig({
  base,
  plugins: isPwa
    ? [
        VitePWA({
          registerType: 'autoUpdate',        // 새 버전 배포 시 자동 갱신
          includeAssets: ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png'],
          manifest: {
            name: '사진 보정기 — 하우스룩',
            short_name: '사진보정기',
            description: '폰 사진을 프로젝트별 통일된 룩으로 자동 보정 (오프라인)',
            lang: 'ko',
            theme_color: '#0c0d0c',
            background_color: '#121312',
            display: 'standalone',
            start_url: '.',                    // base 하위 어디에 배포돼도 동작하도록 상대경로
            scope: '.',
            icons: [
              { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
          workbox: {
            globPatterns: ['**/*.{html,js,css,png,svg,ico,woff2}'],
            cleanupOutdatedCaches: true,
          },
        }),
      ]
    : [viteSingleFile()],
  build: {
    target: 'es2020',
    outDir: isPwa ? 'dist-pwa' : 'dist',
    assetsInlineLimit: isPwa ? 4096 : 100000000,
    cssCodeSplit: !isPwa ? false : true,
    reportCompressedSize: false,
  },
});
