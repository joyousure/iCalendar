import { useEffect, useMemo, useState } from 'react';
import { Language } from '../types/calendar';
import {
  MarketColorPalette,
  getMarketColorPalette,
  resolveSystemRegionCode,
} from './financeService';

/**
 * Reactive hook returning the unified regional market color palette
 * ("红涨绿跌" / "红涨蓝跌" / "绿涨红跌") synced to the device's OS
 * Language & Region settings across mobile, portrait, landscape, tablet, and desktop.
 * Re-evaluates automatically on languagechange, orientationchange, resize, and visibilitychange.
 */
export function useMarketColorPalette(language: Language): MarketColorPalette {
  const [regionKey, setRegionKey] = useState<string>(() => resolveSystemRegionCode() ?? '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const next = resolveSystemRegionCode() ?? '';
      setRegionKey((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('languagechange', sync);
    window.addEventListener('orientationchange', sync);
    window.addEventListener('resize', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.removeEventListener('languagechange', sync);
      window.removeEventListener('orientationchange', sync);
      window.removeEventListener('resize', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return useMemo(() => {
    void regionKey;
    return getMarketColorPalette(language);
  }, [language, regionKey]);
}
