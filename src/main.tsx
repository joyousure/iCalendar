import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { initSystemBack } from './utils/systemBack';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener(
    'error',
    (event) => {
      const isOpaqueCrossOriginScriptError =
        event.message === 'Script error.' &&
        !event.filename &&
        event.lineno === 0 &&
        event.colno === 0;
      if (isOpaqueCrossOriginScriptError) {
        event.preventDefault();
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    if (/AbortError|network|Failed to fetch|Load failed/i.test(msg)) {
      event.preventDefault();
    }
  });

  window.addEventListener('vite:preloadError', (event) => {
    const key = 'ical_vite_preload_reload_ts';
    try {
      const last = Number(sessionStorage.getItem(key) || '0');
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(key, String(Date.now()));
        event.preventDefault();
        window.location.reload();
      }
    } catch {
      // ignore storage errors in restricted iframes
    }
  });
}

initSystemBack();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);

const isCapacitorRuntime =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:' ||
    Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()));

if ((import.meta.env.DEV || isCapacitorRuntime) && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {});
}
