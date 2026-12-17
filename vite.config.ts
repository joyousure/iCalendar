import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command, mode }) => {
  const isCapacitorBuild = mode === 'capacitor' || process.env.CAPACITOR_BUILD === '1';
  return {
    base: './',
    plugins: [
      {
        name: 'isolate-server-from-client',
        enforce: 'pre' as const,
        resolveId(source: string, importer?: string) {
          if (
            importer &&
            (/(^|[\\/])server([\\/]|$)/.test(source) || /(^|[\\/])server\.ts$/.test(source))
          ) {
            throw new Error(
              `[vite] Client bundle must not import server module "${source}" (from "${importer}")`,
            );
          }
          return null;
        },
      },
      react(),
      tailwindcss(),
      ...(command === 'build' && !isCapacitorBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              includeAssets: [
                'icon.svg',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
              ],
              manifest: {
                id: './',
                name: 'iCalendar',
                short_name: 'iCalendar',
                description:
                  '高颜值智能日历与全功能待办应用，支持多维日程管理、跨时区世界时钟与本地离线数据存储。',
                theme_color: '#FAFBF8',
                background_color: '#FAFBF8',
                display: 'standalone',
                start_url: './',
                scope: './',
                icons: [
                  {
                    src: 'pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: 'pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: 'pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                globIgnores: [
                  'data/k12/**',
                  'data/life-guide/**',
                  '**/data/k12/**',
                  '**/data/life-guide/**',
                ],
                maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
                navigateFallback: 'index.html',
                navigateFallbackDenylist: [/^\/api\//],
                cleanupOutdatedCaches: true,
                clientsClaim: true,
                skipWaiting: true,
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : []),
    ],
    optimizeDeps: {
      entries: ['index.html', 'src/**/*.{ts,tsx}'],
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: false,
      ws: false,
      forwardConsole: false,
      fs: {
        deny: ['server/**', 'server.ts'],
      },
      watch: {
        ignored: [
          '**/public/data/**',
          '**/server/**',
          '**/server.ts',
          '**/dist/**',
          '**/services/**',
        ],
      },
    },
    build: {
      target: 'chrome79',
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons';
            }
            if (
              id.includes('src/utils/financeService') ||
              id.includes('src/utils/ratesCalculator') ||
              id.includes('src/utils/energyMarketService') ||
              id.includes('src/data/macroOfflineArchive')
            ) {
              return 'finance-core';
            }
            if (id.includes('src/utils/i18nExtra')) {
              return 'i18n-extra';
            }
            if (id.includes('src/utils/fabModalI18n')) {
              return 'i18n-fab';
            }
            if (id.includes('src/utils/lawsExploreExtraI18n')) {
              return 'i18n-laws-explore';
            }
            if (id.includes('src/utils/todoFocusI18n')) {
              return 'i18n-todo-focus';
            }
            if (id.includes('src/data/lawsData') || id.includes('src/data/lawsExpandedPack')) {
              return 'laws-data';
            }
            if (
              id.includes('src/data/ieltsData') ||
              id.includes('src/data/englishVaultData') ||
              id.includes('src/data/englishExpandedPack')
            ) {
              return 'explore-english-data';
            }
            if (id.includes('src/utils/lunarCalendar') || id.includes('src/utils/weatherService')) {
              return 'lunar-weather';
            }
            return undefined;
          },
        },
      },
    },
  };
});
