# iCalendar Architecture Specification

## 1. Core Platform & Build Targets
- **App Identity**: `com.joyousure.icalendar` (`iCalendar`), `webDir: "dist"`.
- **Android 9+ WebView Baseline**: Vite compiles to `chrome79` (`build.target: 'chrome79'`) with Capacitor v6 (`@capacitor/*` aligned on v6) and `CapacitorHttp` enabled for native direct-fetch capability.
- **PWA vs. Native Runtime Isolation**: Web builds register Workbox PWA offline precaching; Capacitor native launches automatically unregister Service Workers and clear SW caches via `cleanupNativeServiceWorkersIfNeeded()` so WebView never serves stale bundles.
- **Automated Gate**: `npm run build` executes `node scripts/verify-arch.mjs && tsc && vite build`. Any relative `/api/` client fetch, legacy `SimpleCalendar` branding, Capacitor version skew, missing lazy-loaded modals, invalid runtime JSON packs, or leftover template artifacts fails the build immediately.

## 2. Client-Direct & Dual-Mode Data Architecture
- **Zero Same-Origin `/api/` Coupling**: All client modules fetch authoritative third-party/cloud endpoints directly (`CapacitorHttp` on native Android, CORS-enabled endpoints or cloud JSON mirrors on web) with IndexedDB/localStorage offline snapshots as fallback.
- **《观点荟萃》 Modular Scraper (`src/services/opinions/`)**:
  - `types.ts`: Article, fetch diagnostics, and extractor contracts.
  - `http.ts`: Native/Web resilient transport with timeout and charset decoding.
  - `interceptor.ts`: Domain-aware header, referer, and anti-bot fallback policies.
  - `parser.ts`: DOM/HTML readability extraction and paragraph sanitization.
  - `scraper.ts`: Multi-source orchestrator synced with `joyousure/iCalendar@data/opinions.json` cloud archive.
  - `src/utils/opinionsNativeScraper.ts`: Backward-compatible facade re-exporting from `src/services/opinions/*`.

## 3. First-Screen Performance & Data Externalization
- **Code Splitting**: `MonthView` loads eagerly; `WeekView`, `DayView`, `AgendaView`, `ExploreLearningView`, `YearView`, `ToolsView`, `SettingsView`, and all secondary modals (`DateScheduleModal`, `EventModal`, `EventDetailModal`, `SearchModal`, `SettingsModal`, `PrivacyBadgeModal`, `VoiceModal`, etc.) load lazily via `React.lazy()` and mount conditionally on demand.
- **Runtime Data Packs (`public/data/`, `public/k12-data/`)**: Large static corpora (`lifeGuideBook.json`, `lifeGuideDocs.json`, K12 taxonomy mappings) live under `public/` and are fetched lazily on demand rather than bundled into JS chunks.

## 4. Adaptive Multi-Device Layout & Navigation Contract
- **Viewport Shell**: Root shell uses `min-h-screen h-[100dvh] overflow-hidden` with dynamic `--safe-top` and `env(safe-area-inset-*)` padding.
- **Phone Portrait & Tablet**: Bottom floating capsule dock (`BottomDock`) paired with `Header`. Dialogs center cleanly within `max-w-md`/`max-w-lg`/`max-w-2xl` bounds.
- **Phone Landscape (`orientation: landscape` and `max-height: 500px`)**: `BottomDock` transforms into a compact left vertical Navigation Rail (`w-16`), `Header` compacts to `h-10`, and the main shell applies matching leading inset (`ps-16`).
- **Tool Sub-Page Navigation Standard**: All tool detail screens hide the global floating `+` FAB, enforce `pb-24` bottom scroll clearance, and unify modal/drawer dismissal on top-right `X` buttons carrying `data-back="true"` and `aria-label="关闭"` synchronized with `systemBack`.
