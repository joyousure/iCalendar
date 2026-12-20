/**
 * Shared network fetch helpers with strict AbortController timeouts
 * plus transparent CapacitorHttp native transport in APK environments
 * so custom-header upstreams (Sina Referer, 12306 cookies, news outlets)
 * bypass WebView CORS cleanly while pure-web uses standard fetch.
 */

const DEFAULT_FETCH_TIMEOUT_MS = 8000;
const MAX_THROTTLE_CACHE_ENTRIES = 128;

interface ThrottleCacheEntry {
  value: unknown;
  expiresAt: number;
}

const throttleInFlightMap = new Map<string, Promise<unknown>>();
const throttleValueCache = new Map<string, ThrottleCacheEntry>();
const visibilityListeners = new Set<(visible: boolean) => void>();
let visibilityHookInstalled = false;

export function isPageHidden(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'hidden';
}

function ensureVisibilityHook(): void {
  if (visibilityHookInstalled || typeof document === 'undefined') return;
  visibilityHookInstalled = true;
  document.addEventListener('visibilitychange', () => {
    const visible = document.visibilityState !== 'hidden';
    visibilityListeners.forEach((listener) => {
      try {
        listener(visible);
      } catch {}
    });
  });
}

export function subscribeVisibilityChange(listener: (visible: boolean) => void): () => void {
  ensureVisibilityHook();
  visibilityListeners.add(listener);
  return () => {
    visibilityListeners.delete(listener);
  };
}

function setBoundedThrottleCache(key: string, value: unknown, ttlMs: number): void {
  if (ttlMs <= 0) return;
  if (throttleValueCache.has(key)) {
    throttleValueCache.delete(key);
  } else if (throttleValueCache.size >= MAX_THROTTLE_CACHE_ENTRIES) {
    const oldestKey = throttleValueCache.keys().next().value;
    if (oldestKey !== undefined) {
      throttleValueCache.delete(oldestKey);
    }
  }
  throttleValueCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export interface FetchWithThrottleOptions {
  /** Bypass TTL cache and start/reuse an active request. */
  force?: boolean;
  /** When document is hidden and cached data exists, return cached data instead of polling (default: true). */
  pauseWhenHidden?: boolean;
}

/**
 * Throttles and deduplicates concurrent async calls by `key`:
 * - Reuses any active in-flight Promise for the same `key`.
 * - Caches resolved results for `ttlMs`.
 * - Automatically pauses non-forced background refreshes when `document.visibilityState === 'hidden'` if cached data is available.
 */
export function fetchWithThrottle<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options: FetchWithThrottleOptions = {}
): Promise<T> {
  ensureVisibilityHook();
  const { force = false, pauseWhenHidden = true } = options;

  if (!force) {
    const cached = throttleValueCache.get(key);
    if (cached) {
      if (Date.now() < cached.expiresAt) {
        return Promise.resolve(cached.value as T);
      }
      if (pauseWhenHidden && isPageHidden()) {
        return Promise.resolve(cached.value as T);
      }
    }
  }

  const existing = throttleInFlightMap.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const flight = (async () => {
    const result = await fetcher();
    setBoundedThrottleCache(key, result, ttlMs);
    return result;
  })();

  throttleInFlightMap.set(key, flight as Promise<unknown>);

  return flight.finally(() => {
    if (throttleInFlightMap.get(key) === flight) {
      throttleInFlightMap.delete(key);
    }
  });
}

export function clearThrottleCache(key?: string): void {
  if (typeof key === 'string') {
    throttleValueCache.delete(key);
    return;
  }
  throttleValueCache.clear();
}

/**
 * Battery-friendly polling helper that listens to `visibilitychange`,
 * pauses timers while the app is backgrounded, and resumes when visible again.
 */
export function createVisibilityAwarePoller(
  task: () => void | Promise<void>,
  intervalMs: number,
  options: { runOnResume?: boolean } = {}
): () => void {
  ensureVisibilityHook();
  const { runOnResume = true } = options;
  let timerId: ReturnType<typeof globalThis.setInterval> | null = null;
  let disposed = false;
  let lastRunAt = Date.now();

  const invoke = () => {
    if (disposed || isPageHidden()) return;
    lastRunAt = Date.now();
    void Promise.resolve(task()).catch(() => {});
  };

  const startTimer = () => {
    if (disposed || timerId !== null || isPageHidden()) return;
    timerId = globalThis.setInterval(invoke, intervalMs);
  };

  const stopTimer = () => {
    if (timerId !== null) {
      globalThis.clearInterval(timerId);
      timerId = null;
    }
  };

  const unsubscribe = subscribeVisibilityChange((visible) => {
    if (disposed) return;
    if (!visible) {
      stopTimer();
      return;
    }
    if (runOnResume && Date.now() - lastRunAt >= intervalMs) {
      invoke();
    }
    startTimer();
  });

  if (!isPageHidden()) {
    startTimer();
  }

  return () => {
    disposed = true;
    stopTimer();
    unsubscribe();
  };
}

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.Capacitor?.isNativePlatform?.()) return true;
    const proto = window.location?.protocol || '';
    if (proto === 'capacitor:' || proto === 'file:') return true;
    const plat = window.Capacitor?.getPlatform?.();
    return Boolean(plat && plat !== 'web');
  } catch {
    return false;
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new Error(`Request timeout (${timeoutMs}ms): ${url}`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchJsonWithTimeout<T = unknown>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 7000
): Promise<T | null> {
  try {
    const res = await fetchWithTimeout(url, init, timeoutMs);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface NativeHttpTextOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseType?: 'text' | 'json';
}

export async function nativeHttpGetText(
  url: string,
  options: NativeHttpTextOptions = {}
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 7500;
  const headers = options.headers ?? {};
  const canUseCapHttp =
    isNativeCapacitor() &&
    typeof window !== 'undefined' &&
    typeof window.Capacitor?.Plugins?.CapacitorHttp?.request === 'function' &&
    !url.startsWith('/');

  if (canUseCapHttp) {
    try {
      const res = await window.Capacitor!.Plugins!.CapacitorHttp!.request!({
        url,
        method: 'GET',
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: options.responseType ?? 'text',
      });
      if (res && res.status >= 200 && res.status < 300) {
        if (typeof res.data === 'string') return res.data;
        if (res.data !== null && res.data !== undefined) {
          return JSON.stringify(res.data);
        }
      }
    } catch {
      // Fall through to standard browser fetch attempt
    }
  }

  try {
    const cleanHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      // Browser fetch forbids setting Referer / Origin / Cookie / User-Agent headers manually
      if (
        lower === 'referer' ||
        lower === 'origin' ||
        lower === 'cookie' ||
        lower === 'user-agent' ||
        lower === 'host'
      ) {
        continue;
      }
      cleanHeaders[k] = v;
    }
    const res = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        ...(Object.keys(cleanHeaders).length > 0 ? { headers: cleanHeaders } : {}),
        ...(headers.Referer || headers.referer ? { referrerPolicy: 'no-referrer' as ReferrerPolicy } : {}),
      },
      timeoutMs
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export async function nativeHttpGetJson<T = unknown>(
  url: string,
  options: Omit<NativeHttpTextOptions, 'responseType'> = {}
): Promise<T | null> {
  const timeoutMs = options.timeoutMs ?? 7500;
  const headers = options.headers ?? {};
  const canUseCapHttp =
    isNativeCapacitor() &&
    typeof window !== 'undefined' &&
    typeof window.Capacitor?.Plugins?.CapacitorHttp?.request === 'function' &&
    !url.startsWith('/');

  if (canUseCapHttp) {
    try {
      const res = await window.Capacitor!.Plugins!.CapacitorHttp!.request!({
        url,
        method: 'GET',
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: 'json',
      });
      if (res && res.status >= 200 && res.status < 300 && res.data !== null && res.data !== undefined) {
        if (typeof res.data === 'string') {
          return JSON.parse(res.data) as T;
        }
        return res.data as T;
      }
    } catch {
      // Fall through
    }
  }

  const text = await nativeHttpGetText(url, { ...options, responseType: 'text' });
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

let sharedJsonpCallbackSeq = 0;

/**
 * Generic CORS-free JSONP `<script>` loader for Android WebView & fallback environments.
 * Retains a temporary no-op window callback sink after timeout/error so delayed cross-origin
 * responses never throw an uncaught ReferenceError ("Script error.").
 */
export function fetchJsonp<T = unknown>(
  url: string,
  callbackParam: string = 'callback',
  timeoutMs: number = 6500
): Promise<T | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    sharedJsonpCallbackSeq += 1;
    const cbName = `__ical_jsonp_${sharedJsonpCallbackSeq}_${Date.now().toString(36)}`;
    let fullUrl = url;
    try {
      const parsed = new URL(url, window.location.href);
      parsed.searchParams.set(callbackParam, cbName);
      fullUrl = parsed.toString();
    } catch {
      const sep = url.includes('?') ? '&' : '?';
      fullUrl = `${url}${sep}${encodeURIComponent(callbackParam)}=${encodeURIComponent(cbName)}`;
    }

    const script = document.createElement('script');
    const win = window as unknown as Record<string, unknown>;
    let settled = false;
    let loadCheckTimer: ReturnType<typeof globalThis.setTimeout> | null = null;

    const releaseCallback = (immediate: boolean) => {
      if (immediate) {
        try {
          delete win[cbName];
        } catch {
          win[cbName] = undefined;
        }
        return;
      }
      // Keep a no-op absorber for 120s so any late-arriving <script> never throws ReferenceError
      win[cbName] = () => {};
      globalThis.setTimeout(() => {
        try {
          delete win[cbName];
        } catch {
          win[cbName] = undefined;
        }
      }, 120_000);
    };

    const detachScript = () => {
      script.onload = null;
      script.onerror = null;
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };

    const finish = (value: T | null, immediateDelete: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      if (loadCheckTimer !== null) {
        globalThis.clearTimeout(loadCheckTimer);
        loadCheckTimer = null;
      }
      detachScript();
      releaseCallback(immediateDelete);
      resolve(value);
    };

    const timer = globalThis.setTimeout(() => {
      finish(null, false);
    }, timeoutMs);

    win[cbName] = (payload: T) => {
      finish(payload, true);
    };

    script.async = true;
    script.dataset.icalJsonp = '1';
    script.onload = () => {
      if (settled) return;
      // Give synchronous execution one tick to invoke cbName before settling as null
      loadCheckTimer = globalThis.setTimeout(() => {
        finish(null, false);
      }, 50);
    };
    script.onerror = () => {
      finish(null, false);
    };
    script.src = fullUrl;
    (document.head || document.body || document.documentElement).appendChild(script);
  });
}

