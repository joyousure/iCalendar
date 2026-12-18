import { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { triggerHaptic } from './haptics';
import { consumeBackThrottle } from './portalLayer';

export interface SystemBackLayer {
  id: string;
  priority: number;
  seq: number;
  label?: string;
  handler: () => void;
}

export interface EdgeSwipeVisualState {
  active: boolean;
  progress: number;
  ready: boolean;
  isRtl: boolean;
  y: number;
}

export const BACK_PRIORITY = {
  VIEW_DRILLDOWN: 10,
  MAIN_TAB: 20,
  SUB_VIEW: 30,
  MENU_POPOVER: 40,
  MODAL: 50,
  NESTED_MODAL: 60,
  INNER_OVERLAY: 70,
} as const;

interface CapacitorAppPluginBridge {
  addListener?: (
    eventName: 'backButton' | 'appStateChange',
    listenerFunc: (event: { canGoBack?: boolean; isActive?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
  exitApp?: () => Promise<void> | void;
}

interface CapacitorRuntimeBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  registerPlugin?: (name: string) => CapacitorAppPluginBridge;
  Plugins?: {
    App?: CapacitorAppPluginBridge;
  };
}

const SENTINEL_KEY = '__calendarAppBackSentinel';
const SWIPE_EDGE_PX = 28;
const SWIPE_COMMIT_PX = 72;
const SWIPE_FLING_PX = 42;
const SWIPE_FLING_MS = 260;

let nextSeq = 1;
const layers = new Map<string, SystemBackLayer>();
const stackListeners = new Set<() => void>();
const swipeListeners = new Set<(state: EdgeSwipeVisualState) => void>();

let suppressPopCount = 0;
let suppressResetTimer: number | null = null;
let postPopResyncTimer: number | null = null;
let lastMouseBackTs = 0;
let lastUnifiedBackAt = 0;
let lastRootBackAt = 0;
let keepSentinelArmed = true;

let hostInitialized = false;
let capacitorListenerBound = false;
let capacitorListenerBinding = false;
let capacitorPollTimer: number | null = null;
let capacitorPollAttempts = 0;
let isAtHomeTab = true;

let hostOptions: { hapticsEnabled: boolean; isRtl: boolean } = {
  hapticsEnabled: true,
  isRtl: false,
};

let currentSwipeVisual: EdgeSwipeVisualState = {
  active: false,
  progress: 0,
  ready: false,
  isRtl: false,
  y: 240,
};

let cachedSortedSnapshot: SystemBackLayer[] = [];

function rebuildSnapshot(): void {
  cachedSortedSnapshot = Array.from(layers.values()).sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.seq - b.seq;
  });
}

function notifyStackListeners(): void {
  rebuildSnapshot();
  stackListeners.forEach((listener) => {
    try {
      listener();
    } catch {}
  });
}

function emitSwipeVisual(next: EdgeSwipeVisualState): void {
  currentSwipeVisual = next;
  swipeListeners.forEach((listener) => {
    try {
      listener(next);
    } catch {}
  });
}

function clearPostPopTimer(): void {
  if (postPopResyncTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(postPopResyncTimer);
    postPopResyncTimer = null;
  }
}

function isSentinelArmed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const state = window.history.state as Record<string, unknown> | null;
    return Boolean(state && (state.appSentinel || state[SENTINEL_KEY]));
  } catch {
    return false;
  }
}

function armSentinel(): void {
  if (typeof window === 'undefined') return;
  if (isSentinelArmed()) return;
  try {
    const prevState =
      window.history.state && typeof window.history.state === 'object'
        ? { ...(window.history.state as Record<string, unknown>) }
        : {};
    delete prevState.appSentinelAnchor;
    window.history.pushState(
      { ...prevState, appSentinel: true, [SENTINEL_KEY]: true },
      ''
    );
  } catch {}
}

function ensureInitialHistorySentinel(): void {
  if (typeof window === 'undefined') return;
  keepSentinelArmed = true;
  try {
    if (window.history.length <= 1 || !isSentinelArmed()) {
      const baseState =
        window.history.state && typeof window.history.state === 'object'
          ? { ...(window.history.state as Record<string, unknown>) }
          : {};
      delete baseState.appSentinel;
      delete baseState[SENTINEL_KEY];
      window.history.replaceState({ ...baseState, appSentinelAnchor: true }, '');
      window.history.pushState(
        { ...baseState, appSentinel: true, [SENTINEL_KEY]: true },
        ''
      );
    }
  } catch {}
}

function schedulePostPopResync(): void {
  if (typeof window === 'undefined') return;
  clearPostPopTimer();
  postPopResyncTimer = window.setTimeout(() => {
    postPopResyncTimer = null;
    if (keepSentinelArmed && !isSentinelArmed()) {
      armSentinel();
    }
  }, 48);
}

function resolveCapacitorAppPlugin(): CapacitorAppPluginBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { Capacitor?: CapacitorRuntimeBridge };
  const cap = w.Capacitor;
  if (!cap) return null;
  if (cap.Plugins?.App?.addListener) {
    return cap.Plugins.App;
  }
  if (cap.isNativePlatform?.() && typeof cap.registerPlugin === 'function') {
    try {
      const registered = cap.registerPlugin('App');
      if (registered?.addListener) {
        return registered;
      }
    } catch {}
  }
  return cap.Plugins?.App ?? null;
}

export function getTopSystemBackLayer(): SystemBackLayer | null {
  if (cachedSortedSnapshot.length === 0) return null;
  return cachedSortedSnapshot[cachedSortedSnapshot.length - 1];
}

export function canSystemBack(): boolean {
  return layers.size > 0;
}

export function registerSystemBackLayer(layer: Omit<SystemBackLayer, 'seq'>): void {
  const existing = layers.get(layer.id);
  if (existing) {
    existing.handler = layer.handler;
    existing.priority = layer.priority;
    existing.label = layer.label;
    notifyStackListeners();
    keepSentinelArmed = true;
    armSentinel();
    return;
  }

  layers.set(layer.id, {
    ...layer,
    seq: nextSeq++,
  });
  notifyStackListeners();
  keepSentinelArmed = true;
  armSentinel();
}

export function unregisterSystemBackLayer(id: string): void {
  if (!layers.has(id)) return;
  layers.delete(id);
  notifyStackListeners();
  keepSentinelArmed = true;
  armSentinel();
}

export type SystemBackTriggerSource =
  | 'escape'
  | 'keyboard'
  | 'mouse'
  | 'swipe'
  | 'button'
  | 'popstate';

export function triggerSystemBack(source: SystemBackTriggerSource = 'button'): boolean {
  const top = getTopSystemBackLayer();
  if (!top) {
    if (!isAtHomeTab) {
      if (!consumeBackThrottle(150)) return true;
      lastRootBackAt = 0;
      lastUnifiedBackAt = Date.now();
      if (source !== 'button') {
        triggerHaptic('selection', hostOptions.hapticsEnabled);
      }
      keepSentinelArmed = true;
      armSentinel();
      window.dispatchEvent(new CustomEvent('app:navigate-home'));
      return true;
    }
    return false;
  }
  if (!consumeBackThrottle(150)) return true;

  lastUnifiedBackAt = Date.now();
  layers.delete(top.id);
  notifyStackListeners();

  if (source !== 'button') {
    triggerHaptic('selection', hostOptions.hapticsEnabled);
  }

  try {
    top.handler();
  } finally {
    keepSentinelArmed = true;
    if (source === 'popstate') {
      armSentinel();
      schedulePostPopResync();
    } else {
      armSentinel();
    }
  }
  return true;
}

function handleRootOrLayerBack(source: SystemBackTriggerSource | 'native'): boolean {
  const now = Date.now();
  if (now - lastUnifiedBackAt < 150) {
    return true;
  }

  // ① 优先逐层关闭栈顶弹窗/抽屉/子视图
  if (canSystemBack()) {
    lastRootBackAt = 0;
    triggerSystemBack(source === 'native' ? 'popstate' : source);
    return true;
  }

  // ② 无弹窗且不在【日历】主 Tab 时，派发 app:navigate-home 切回【日历】主视图
  if (!isAtHomeTab) {
    lastRootBackAt = 0;
    lastUnifiedBackAt = now;
    if (source !== 'button') {
      triggerHaptic('selection', hostOptions.hapticsEnabled);
    }
    keepSentinelArmed = true;
    armSentinel();
    schedulePostPopResync();
    window.dispatchEvent(new CustomEvent('app:navigate-home'));
    return true;
  }

  // ③ 仅在主日历页且无弹窗时提示“2秒内再按一次退出应用”（2秒内再按退出）
  lastUnifiedBackAt = now;
  if (lastRootBackAt > 0 && now - lastRootBackAt < 2000) {
    lastRootBackAt = 0;
    return false;
  }

  lastRootBackAt = now;
  keepSentinelArmed = true;
  armSentinel();
  schedulePostPopResync();
  window.dispatchEvent(new CustomEvent('app-system-back-at-root'));
  return true;
}

function stopCapacitorBackPolling(): void {
  if (capacitorPollTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(capacitorPollTimer);
    capacitorPollTimer = null;
  }
}

function ensureCapacitorBackListener(): void {
  if (typeof window === 'undefined') return;
  if (capacitorListenerBound) {
    stopCapacitorBackPolling();
    return;
  }
  if (capacitorListenerBinding) return;

  const w = window as unknown as { Capacitor?: CapacitorRuntimeBridge };
  const directApp = w.Capacitor?.Plugins?.App;
  const capApp = directApp?.addListener ? directApp : resolveCapacitorAppPlugin();
  if (!capApp?.addListener) return;

  capacitorListenerBinding = true;
  const register = async () => {
    try {
      await Promise.resolve(
        capApp.addListener!('backButton', ({ canGoBack }: { canGoBack?: boolean } = {}) => {
          void canGoBack;
          const intercepted = handleRootOrLayerBack('native');
          if (!intercepted) {
            void Promise.resolve(capApp.exitApp?.()).catch(() => {});
          }
        })
      );
      capacitorListenerBound = true;
      stopCapacitorBackPolling();
    } catch {
      capacitorListenerBound = false;
    } finally {
      capacitorListenerBinding = false;
    }
  };
  void register();
}

function startCapacitorBackPolling(): void {
  if (typeof window === 'undefined') return;
  ensureCapacitorBackListener();
  if (capacitorListenerBound || capacitorPollTimer !== null) return;
  capacitorPollAttempts = 0;
  capacitorPollTimer = window.setInterval(() => {
    if (capacitorListenerBound || capacitorPollAttempts >= 25) {
      stopCapacitorBackPolling();
      return;
    }
    capacitorPollAttempts += 1;
    ensureCapacitorBackListener();
  }, 200);
}

export function initSystemBack(): void {
  if (typeof window === 'undefined') return;

  ensureInitialHistorySentinel();
  startCapacitorBackPolling();

  if (hostInitialized) return;
  hostInitialized = true;

  const handlePopState = () => {
    if (suppressPopCount > 0) {
      suppressPopCount -= 1;
      if (suppressResetTimer !== null) {
        window.clearTimeout(suppressResetTimer);
        suppressResetTimer = null;
      }
      keepSentinelArmed = true;
      armSentinel();
      schedulePostPopResync();
      return;
    }

    const now = Date.now();
    if (now - lastUnifiedBackAt < 150) {
      keepSentinelArmed = true;
      armSentinel();
      schedulePostPopResync();
      return;
    }

    const intercepted = handleRootOrLayerBack('popstate');
    if (intercepted) {
      keepSentinelArmed = true;
      armSentinel();
      schedulePostPopResync();
      return;
    }

    // Double-press back at Calendar root within 2000ms:
    const capApp = resolveCapacitorAppPlugin();
    if (capApp?.exitApp) {
      keepSentinelArmed = true;
      armSentinel();
      void Promise.resolve(capApp.exitApp()).catch(() => {});
    } else {
      // Allow browser/PWA exit on intentional second back press
      keepSentinelArmed = false;
      clearPostPopTimer();
    }
  };

  const handleHardwareBackButton = (e: Event) => {
    e.preventDefault?.();
    e.stopPropagation?.();
    const intercepted = handleRootOrLayerBack('native');
    if (!intercepted) {
      const capApp = resolveCapacitorAppPlugin();
      void Promise.resolve(capApp?.exitApp?.()).catch(() => {});
    }
  };

  const handlePointerDownSentinel = () => {
    if (keepSentinelArmed && !isSentinelArmed()) {
      armSentinel();
    }
  };

  (window as unknown as {
    __handleSystemBack?: () => boolean;
    __canAppSystemBack?: () => boolean;
  }).__handleSystemBack = () => handleRootOrLayerBack('native');
  (window as unknown as {
    __canAppSystemBack?: () => boolean;
  }).__canAppSystemBack = () => canSystemBack() || !isAtHomeTab;

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;

    const target = e.target as HTMLElement | null;
    const tag = (target?.tagName || '').toUpperCase();
    const isEditable =
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      Boolean(target?.isContentEditable);

    if (e.key === 'BrowserBack') {
      e.preventDefault();
      e.stopPropagation();
      const intercepted = handleRootOrLayerBack('keyboard');
      if (!intercepted) {
        const capApp = resolveCapacitorAppPlugin();
        void Promise.resolve(capApp?.exitApp?.()).catch(() => {});
      }
      return;
    }

    const isAltBack =
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      (hostOptions.isRtl ? e.key === 'ArrowRight' : e.key === 'ArrowLeft');
    if (isAltBack && !isEditable) {
      if (canSystemBack()) {
        e.preventDefault();
        e.stopPropagation();
        triggerSystemBack('keyboard');
      }
      return;
    }

    if (e.key === 'Escape') {
      if (tag === 'SELECT' || target?.closest('[data-no-escape-back="true"]')) {
        return;
      }
      if (canSystemBack()) {
        e.preventDefault();
        e.stopPropagation();
        triggerSystemBack('escape');
      }
    }
  };

  const handleMouseBack = (e: MouseEvent) => {
    if (e.button !== 3) return;
    if (!canSystemBack()) return;
    const now = Date.now();
    e.preventDefault();
    if (now - lastMouseBackTs < 80) return;
    lastMouseBackTs = now;
    triggerSystemBack('mouse');
  };

  // Edge-swipe gesture state
  let tracking = false;
  let lockedSwipe = false;
  let wasReady = false;
  let startX = 0;
  let startY = 0;
  let startTs = 0;
  let lastDx = 0;

  const resetSwipe = () => {
    if (lockedSwipe || currentSwipeVisual.active) {
      emitSwipeVisual({
        active: false,
        progress: 0,
        ready: false,
        isRtl: hostOptions.isRtl,
        y: startY || 240,
      });
    }
    tracking = false;
    lockedSwipe = false;
    wasReady = false;
    lastDx = 0;
  };

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || (!canSystemBack() && isAtHomeTab)) {
      tracking = false;
      return;
    }
    const touch = e.touches[0];
    const target = e.target as Element | null;
    if (target?.closest('canvas, [data-no-back-swipe="true"], input[type="range"]')) {
      tracking = false;
      return;
    }

    const nearEdge = hostOptions.isRtl
      ? touch.clientX >= window.innerWidth - SWIPE_EDGE_PX
      : touch.clientX <= SWIPE_EDGE_PX;

    if (!nearEdge) {
      tracking = false;
      return;
    }

    tracking = true;
    lockedSwipe = false;
    wasReady = false;
    startX = touch.clientX;
    startY = touch.clientY;
    startTs = Date.now();
    lastDx = 0;
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!tracking || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = hostOptions.isRtl ? startX - touch.clientX : touch.clientX - startX;
    const dy = Math.abs(touch.clientY - startY);

    if (!lockedSwipe) {
      if (dx < 0 || (dx < 14 && dy > 16)) {
        tracking = false;
        return;
      }
      if (dx >= 14 && dx > dy * 1.15) {
        lockedSwipe = true;
      } else {
        return;
      }
    }

    lastDx = Math.max(0, dx);
    const ready = lastDx >= SWIPE_COMMIT_PX;
    if (ready && !wasReady) {
      triggerHaptic('selection', hostOptions.hapticsEnabled);
    }
    wasReady = ready;

    emitSwipeVisual({
      active: true,
      progress: Math.min(1, lastDx / SWIPE_COMMIT_PX),
      ready,
      isRtl: hostOptions.isRtl,
      y: Math.max(72, Math.min(window.innerHeight - 72, touch.clientY)),
    });
  };

  const handleTouchEnd = () => {
    if (!tracking) return;
    const elapsed = Date.now() - startTs;
    const shouldCommit =
      lockedSwipe &&
      (lastDx >= SWIPE_COMMIT_PX || (lastDx >= SWIPE_FLING_PX && elapsed <= SWIPE_FLING_MS));
    resetSwipe();
    if (shouldCommit) {
      triggerSystemBack('swipe');
    }
  };

  document.addEventListener('backbutton', handleHardwareBackButton);
  document.addEventListener('deviceready', ensureCapacitorBackListener);
  window.addEventListener('load', ensureCapacitorBackListener);
  window.addEventListener('pointerdown', handlePointerDownSentinel, { passive: true, capture: true });
  window.addEventListener('popstate', handlePopState);
  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('auxclick', handleMouseBack, true);
  window.addEventListener('mouseup', handleMouseBack, true);
  window.addEventListener('touchstart', handleTouchStart, { passive: true });
  window.addEventListener('touchmove', handleTouchMove, { passive: true });
  window.addEventListener('touchend', handleTouchEnd, { passive: true });
  window.addEventListener('touchcancel', resetSwipe, { passive: true });
}

export function subscribeSystemBack(listener: () => void): () => void {
  stackListeners.add(listener);
  return () => {
    stackListeners.delete(listener);
  };
}

export function subscribeEdgeSwipe(listener: (state: EdgeSwipeVisualState) => void): () => void {
  swipeListeners.add(listener);
  listener(currentSwipeVisual);
  return () => {
    swipeListeners.delete(listener);
  };
}

export function getSystemBackDepthSnapshot(): number {
  return cachedSortedSnapshot.length;
}

export function getSystemBackStackSnapshot(): SystemBackLayer[] {
  return cachedSortedSnapshot;
}

export function useSystemBackDepth(): number {
  return useSyncExternalStore(
    subscribeSystemBack,
    getSystemBackDepthSnapshot,
    () => 0
  );
}

/**
 * Registers a layer in the global LIFO system back stack while `active` is true.
 * Higher `priority` always wins; within the same priority, most-recently-opened wins.
 */
export function useSystemBackLayer(
  active: boolean,
  onBack: () => void,
  priority: number = BACK_PRIORITY.MODAL,
  idPrefix: string = 'layer',
  label?: string
): () => void {
  const reactId = useId();
  const layerId = `${idPrefix}:${reactId}`;
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!active) {
      unregisterSystemBackLayer(layerId);
      return;
    }

    registerSystemBackLayer({
      id: layerId,
      priority,
      label,
      handler: () => handlerRef.current(),
    });

    return () => {
      unregisterSystemBackLayer(layerId);
    };
  }, [active, layerId, priority, label]);

  return useCallback(() => {
    unregisterSystemBackLayer(layerId);
  }, [layerId]);
}

/**
 * Syncs runtime haptics/RTL options and ensures global system back listeners are armed.
 */
export function useSystemBackHost(options: {
  hapticsEnabled: boolean;
  isRtl: boolean;
  isAtHome?: boolean;
}): void {
  hostOptions = {
    hapticsEnabled: options.hapticsEnabled,
    isRtl: options.isRtl,
  };
  if (typeof options.isAtHome === 'boolean') {
    isAtHomeTab = options.isAtHome;
  }

  useEffect(() => {
    if (typeof options.isAtHome === 'boolean') {
      isAtHomeTab = options.isAtHome;
    }
  }, [options.isAtHome]);

  useEffect(() => {
    initSystemBack();
  }, []);
}
