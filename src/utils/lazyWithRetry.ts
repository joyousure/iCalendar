import React, { lazy } from 'react';

const TRANSIENT_IMPORT_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|NetworkError|Load failed/i;

const LAZY_RELOAD_GUARD_KEY = 'ical_lazy_import_reload_ts';

/**
 * Retries a dynamic module import on transient network/proxy failures,
 * with a safe sessionStorage-guarded one-shot page reload fallback.
 */
export async function retryDynamicImport<T>(
  factory: () => Promise<T>,
  retries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await factory();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err || '');
      if (!TRANSIENT_IMPORT_ERROR_RE.test(msg)) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 250 : 650));
      }
    }
  }
  try {
    const last = Number(sessionStorage.getItem(LAZY_RELOAD_GUARD_KEY) || '0');
    if (Date.now() - last > 15_000) {
      sessionStorage.setItem(LAZY_RELOAD_GUARD_KEY, String(Date.now()));
      window.location.reload();
      return new Promise<T>(() => {});
    }
  } catch {
    // fall through to ErrorBoundary when storage is unavailable
  }
  throw lastError;
}

/**
 * Convenience wrapper around React.lazy using retryDynamicImport.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
): React.LazyExoticComponent<T> {
  return lazy(() => retryDynamicImport(factory, retries));
}
