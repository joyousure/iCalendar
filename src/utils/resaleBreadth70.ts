import { fetchWithTimeout } from './network';

export interface ResaleBreadth70Point {
  d: string; // YYYY-MM
  up: number;
  flat: number;
  down: number;
  topCity: string;
  topYoY: number;
}

export interface ResaleBreadth70Snapshot {
  ok: boolean;
  syncedAt: number;
  source: string;
  items: ResaleBreadth70Point[];
}

export interface ZeroUpStreakInfo {
  startIdx: number;
  endIdx: number;
  length: number;
  startLabel: string; // e.g. 2024.1
  endLabel: string;   // e.g. 2026.8
  breakIdx: number | null;
  breakPoint: ResaleBreadth70Point | null;
}

const CACHE_KEY = 'macro_resale_breadth_70_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

export function loadCachedResaleBreadth70(): ResaleBreadth70Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResaleBreadth70Snapshot;
    if (parsed && parsed.ok && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedResaleBreadth70(snapshot: ResaleBreadth70Snapshot): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {}
}

export async function fetchResaleBreadth70Live(
  forceRefresh: boolean = false
): Promise<ResaleBreadth70Snapshot | null> {
  const cached = loadCachedResaleBreadth70();
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < CACHE_TTL_MS) {
    return cached;
  }

  try {
    const url = forceRefresh
      ? '/api/macro/house-price-70-breadth?force=1'
      : '/api/macro/house-price-70-breadth';
    const res = await fetchWithTimeout(url, { cache: 'no-store' }, 10000);
    if (res.ok) {
      const data = (await res.json()) as ResaleBreadth70Snapshot;
      if (data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
        saveCachedResaleBreadth70(data);
        return data;
      }
    }
  } catch {}

  // Graceful static baseline fallback if backend endpoint is temporarily unreachable
  if (!cached) {
    try {
      const res = await fetchWithTimeout('/data/house_price_70_breadth.json', {}, 5000);
      if (res.ok) {
        const items = (await res.json()) as ResaleBreadth70Point[];
        if (Array.isArray(items) && items.length > 0) {
          const snap: ResaleBreadth70Snapshot = {
            ok: true,
            syncedAt: Date.now(),
            source: '国家统计局',
            items,
          };
          saveCachedResaleBreadth70(snap);
          return snap;
        }
      }
    } catch {}
  }

  return cached;
}

export function formatYmDot(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  return `${m[1]}.${Number(m[2])}`;
}

export function formatYmLabel(ym: string, isZh: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const yr = m[1];
  const mo = Number(m[2]);
  if (isZh) return `${yr}年${mo}月`;
  const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${enMonths[mo - 1] || mo} ${yr}`;
}

/**
 * Finds the most recent substantial streak (>= 6 months) where zero cities had positive YoY resale price growth,
 * along with the turning-point month that ended the streak (if any).
 */
export function findRecentZeroUpStreak(items: ResaleBreadth70Point[]): ZeroUpStreakInfo | null {
  let best: { startIdx: number; endIdx: number; length: number } | null = null;
  let i = items.length - 1;
  while (i >= 0) {
    if (items[i].up === 0) {
      const endIdx = i;
      while (i >= 0 && items[i].up === 0) i--;
      const startIdx = i + 1;
      const length = endIdx - startIdx + 1;
      if (length >= 6) {
        best = { startIdx, endIdx, length };
        break;
      }
    } else {
      i--;
    }
  }
  if (!best) return null;
  const breakIdx = best.endIdx + 1 < items.length ? best.endIdx + 1 : null;
  return {
    ...best,
    startLabel: formatYmDot(items[best.startIdx].d),
    endLabel: formatYmDot(items[best.endIdx].d),
    breakIdx,
    breakPoint: breakIdx !== null ? items[breakIdx] : null,
  };
}
