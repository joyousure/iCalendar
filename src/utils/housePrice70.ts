import { fetchWithTimeout } from './network';

export type HousePrice70Kind = 'resale' | 'new';

export interface HousePrice70Item {
  rank: number;
  city: string;
  yoyPct: number;
  momPct: number | null;
}

export interface HousePrice70Snapshot {
  ok: boolean;
  kind?: HousePrice70Kind;
  reportDate: string;
  periodLabel: string;
  syncedAt: number;
  source: string;
  medianRank: number;
  items: HousePrice70Item[];
}

const CACHE_KEYS: Record<HousePrice70Kind, string> = {
  resale: 'macro_house_price_70_resale_v1',
  new: 'macro_house_price_70_new_v1',
};
const LEGACY_RESALE_CACHE_KEY = 'macro_house_price_70_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

export function loadCachedHousePrice70(kind: HousePrice70Kind = 'resale'): HousePrice70Snapshot | null {
  try {
    const raw =
      localStorage.getItem(CACHE_KEYS[kind]) ??
      (kind === 'resale' ? localStorage.getItem(LEGACY_RESALE_CACHE_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HousePrice70Snapshot;
    if (parsed && parsed.ok && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedHousePrice70(kind: HousePrice70Kind, snapshot: HousePrice70Snapshot): void {
  try {
    localStorage.setItem(CACHE_KEYS[kind], JSON.stringify({ ...snapshot, kind }));
  } catch {}
}

export async function fetchHousePrice70Live(
  forceRefresh: boolean = false,
  kind: HousePrice70Kind = 'resale'
): Promise<HousePrice70Snapshot | null> {
  const cached = loadCachedHousePrice70(kind);
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < CACHE_TTL_MS) {
    return cached;
  }
  try {
    const params = new URLSearchParams();
    params.set('type', kind);
    if (forceRefresh) params.set('force', '1');
    const res = await fetchWithTimeout(
      `/api/macro/house-price-70?${params.toString()}`,
      { cache: 'no-store' },
      15000
    );
    if (res.ok) {
      const data = (await res.json()) as HousePrice70Snapshot;
      if (data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
        const normalized: HousePrice70Snapshot = { ...data, kind };
        saveCachedHousePrice70(kind, normalized);
        return normalized;
      }
    }
  } catch {}
  return cached && (!cached.kind || cached.kind === kind) ? cached : null;
}

export function formatSignedPct(val: number, withPercentSign = false): string {
  const normalized = Object.is(val, -0) ? 0 : val;
  const fixed = Math.abs(normalized).toFixed(1);
  if (normalized > 0) return `+${fixed}${withPercentSign ? '%' : ''}`;
  if (normalized < 0) return `-${fixed}${withPercentSign ? '%' : ''}`;
  return `0.0${withPercentSign ? '%' : ''}`;
}
