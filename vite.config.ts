import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function minifyDistJsonPlugin(): PluginOption {
  const minifyDir = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        minifyDir(fullPath);
      } else if (entry.name.endsWith('.json')) {
        try {
          const raw = fs.readFileSync(fullPath, 'utf8');
          const compact = JSON.stringify(JSON.parse(raw));
          if (compact.length < raw.length) {
            fs.writeFileSync(fullPath, compact, 'utf8');
          }
        } catch {
          // Leave unreadable/non-JSON files untouched
        }
      }
    }
  };
  return {
    name: 'minify-dist-data-json',
    apply: 'build',
    closeBundle() {
      minifyDir(path.resolve(process.cwd(), 'dist', 'data'));
    },
  };
}

export default defineConfig(async ({ command, mode }) => {
  const isCapacitorBuild = mode === 'capacitor' || process.env.CAPACITOR_BUILD === '1';
  const pwaPlugins: PluginOption[] = [];
  if (command === 'build' && !isCapacitorBuild) {
    const { VitePWA } = await import('vite-plugin-pwa');
    pwaPlugins.push(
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
          // Precache only the lightweight app shell & icons so PWA install finishes fast;
          // heavy lazy chunks and data packs are cached on demand via runtimeCaching.
          globPatterns: [
            'index.html',
            'assets/index-*.{js,css}',
            'assets/vendor-react-*.js',
            'assets/rolldown-runtime-*.js',
            'assets/icons-*.js',
            'assets/i18n-*.js',
            'assets/storage-*.js',
            'assets/lunar-weather-*.js',
            'assets/holidayCn-*.js',
          ],
          globIgnores: [
            'data/**',
            '**/data/**',
            'assets/MajorMacroMatrixModal-*.js',
            'assets/finance-core-*.js',
            'assets/i18n-extra-*.js',
          ],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /\/api\//,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/assets\/.*\.(?:js|css)$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ical-lazy-assets',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/data\/.*\.json$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ical-data-json',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
        devOptions: {
          enabled: false,
        },
      }),
    );
  }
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
      minifyDistJsonPlugin(),
      ...pwaPlugins,
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      entries: ['index.html', 'src/**/*.{ts,tsx}'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
      ],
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
