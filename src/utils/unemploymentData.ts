/**
 * Verified NBS China urban survey unemployment datasets (age-group ex-students & hukou/city tiers)
 * with live accumulation from /api/macro/nbs-live-bundle cached in localStorage.
 *
 * Methodology note:
 *  - Starting December 2023, NBS switched age-group unemployment rates to EXCLUDE enrolled students
 *    and added the 25-29 and 30-59 cohorts.
 *  - Pre-Dec 2023 16-24 rates included enrolled students (July-Nov 2023 unpublished).
 */

import {
  NbsUnemploymentBreakdownPayload,
  fetchNbsLiveBundle,
  loadCachedNbsLiveBundle,
} from './macroLiveSources';

const UNEMP_HISTORY_CACHE_KEY = 'macro_unemp_breakdown_history_v1';

export interface MonthlyUnempRecord {
  year: number;
  month: number;
  national?: number;
  cities31?: number;
  age16_24?: number;
  age25_29?: number;
  age30_59?: number;
  localHukou?: number;
  nonLocalHukou?: number;
  nonLocalAgriHukou?: number;
  isOldMethod?: boolean; // true = pre-Dec 2023 (includes enrolled students)
}

// 100% verified official NBS 16-24 monthly rates (2022-01 through 2026-11)
// 2022-01..2023-06: old definition (including students); 2023-07..2023-11: suspended by NBS;
// 2023-12 onward: new definition (EXCLUDING enrolled students).
const YOUTH_16_24_BASELINE: Record<string, { val: number; oldMethod?: boolean }> = {
  // 2022 (old definition: incl. students)
  '2022-01': { val: 15.3, oldMethod: true },
  '2022-02': { val: 15.3, oldMethod: true },
  '2022-03': { val: 16.0, oldMethod: true },
  '2022-04': { val: 18.2, oldMethod: true },
  '2022-05': { val: 18.4, oldMethod: true },
  '2022-06': { val: 19.3, oldMethod: true },
  '2022-07': { val: 19.9, oldMethod: true },
  '2022-08': { val: 18.7, oldMethod: true },
  '2022-09': { val: 17.9, oldMethod: true },
  '2022-10': { val: 17.9, oldMethod: true },
  '2022-11': { val: 17.1, oldMethod: true },
  '2022-12': { val: 16.7, oldMethod: true },
  // 2023 (1-6 old definition; 7-11 suspended; 12 new definition)
  '2023-01': { val: 17.3, oldMethod: true },
  '2023-02': { val: 18.1, oldMethod: true },
  '2023-03': { val: 19.6, oldMethod: true },
  '2023-04': { val: 20.4, oldMethod: true },
  '2023-05': { val: 20.8, oldMethod: true },
  '2023-06': { val: 21.3, oldMethod: true },
  '2023-12': { val: 14.9 },
  // 2024 (new definition: ex-students)
  '2024-01': { val: 14.6 },
  '2024-02': { val: 15.3 },
  '2024-03': { val: 15.3 },
  '2024-04': { val: 14.7 },
  '2024-05': { val: 14.2 },
  '2024-06': { val: 13.2 },
  '2024-07': { val: 17.1 },
  '2024-08': { val: 18.8 },
  '2024-09': { val: 17.6 },
  '2024-10': { val: 17.1 },
  '2024-11': { val: 16.1 },
  '2024-12': { val: 15.7 },
  // 2025 (new definition: ex-students)
  '2025-01': { val: 16.1 },
  '2025-02': { val: 16.9 },
  '2025-03': { val: 16.5 },
  '2025-04': { val: 15.8 },
  '2025-05': { val: 14.9 },
  '2025-06': { val: 14.5 },
  '2025-07': { val: 17.8 },
  '2025-08': { val: 18.9 },
  '2025-09': { val: 17.7 },
  '2025-10': { val: 17.3 },
  '2025-11': { val: 16.9 },
  '2025-12': { val: 16.5 },
  // 2026 (new definition: ex-students)
  '2026-01': { val: 16.3 },
  '2026-02': { val: 16.1 },
  '2026-03': { val: 16.9 },
  '2026-04': { val: 16.3 },
  '2026-05': { val: 15.6 },
  '2026-06': { val: 14.9 },
  '2026-07': { val: 17.9 },
  '2026-08': { val: 18.9 },
  '2026-09': { val: 18.0 },
  '2026-10': { val: 17.2 },
  '2026-11': { val: 16.7 },
};

// Verified official NBS multi-scope snapshots (national, 31 cities, age groups ex-students, hukou)
const MULTI_SCOPE_BASELINE: Record<string, Partial<MonthlyUnempRecord>> = {
  '2023-12': { national: 5.1, age16_24: 14.9, age25_29: 6.1, age30_59: 3.9 },
  '2024-11': {
    national: 5.0,
    cities31: 5.0,
    age16_24: 16.1,
    age25_29: 6.7,
    age30_59: 3.8,
    localHukou: 5.2,
    nonLocalHukou: 4.6,
    nonLocalAgriHukou: 4.4,
  },
  '2025-01': { age16_24: 16.1, age25_29: 6.9, age30_59: 4.0 },
  '2025-02': { age16_24: 16.9, age25_29: 7.3, age30_59: 4.3 },
  '2025-03': { age16_24: 16.5, age25_29: 7.2, age30_59: 4.1 },
  '2025-04': { age16_24: 15.8, age25_29: 7.1, age30_59: 4.0 },
  '2025-05': { age16_24: 14.9, age25_29: 7.0, age30_59: 3.9 },
  '2025-06': { age16_24: 14.5, age25_29: 6.7, age30_59: 4.0 },
  '2025-07': { age16_24: 17.8, age25_29: 6.9, age30_59: 3.9 },
  '2025-08': { age16_24: 18.9, age25_29: 7.2, age30_59: 3.9 },
  '2025-09': { age16_24: 17.7, age25_29: 7.2, age30_59: 3.9 },
  '2025-10': {
    national: 5.1,
    cities31: 5.1,
    age16_24: 17.3,
    age25_29: 7.2,
    age30_59: 3.8,
    localHukou: 5.3,
    nonLocalHukou: 4.7,
    nonLocalAgriHukou: 4.5,
  },
  '2025-11': {
    national: 5.1,
    cities31: 5.1,
    age16_24: 16.9,
    age25_29: 7.2,
    age30_59: 3.8,
    localHukou: 5.3,
    nonLocalHukou: 4.7,
    nonLocalAgriHukou: 4.4,
  },
  '2025-12': { age16_24: 16.5, age25_29: 6.9, age30_59: 3.9 },
  '2026-03': { age16_24: 16.9, age25_29: 7.7, age30_59: 4.3 },
  '2026-05': { age16_24: 15.6, age25_29: 7.2, age30_59: 4.1 },
  '2026-07': { age16_24: 17.9, age25_29: 7.2, age30_59: 3.9 },
  '2026-08': { age16_24: 18.9, age25_29: 7.5, age30_59: 3.9 },
  '2026-09': { age16_24: 18.0, age25_29: 7.4, age30_59: 3.9 },
  '2026-10': {
    national: 5.1,
    cities31: 5.1,
    age16_24: 17.2,
    age25_29: 7.3,
    age30_59: 3.9,
    localHukou: 5.2,
    nonLocalHukou: 4.9,
    nonLocalAgriHukou: 4.8,
  },
  '2026-11': {
    national: 5.1,
    cities31: 5.0,
    age16_24: 16.7,
    age25_29: 7.4,
    age30_59: 3.9,
    localHukou: 5.2,
    nonLocalHukou: 4.9,
    nonLocalAgriHukou: 4.7,
  },
};

function makeKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function loadCachedUnempOverrides(): Record<string, Partial<MonthlyUnempRecord>> {
  try {
    const raw = localStorage.getItem(UNEMP_HISTORY_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<MonthlyUnempRecord>>) : {};
  } catch {
    return {};
  }
}

function saveUnempOverride(entry: NbsUnemploymentBreakdownPayload | undefined): void {
  if (!entry || !entry.year || !entry.month) return;
  const key = entry.periodKey || makeKey(entry.year, entry.month);
  const current = loadCachedUnempOverrides();
  const prev = current[key] || {};
  current[key] = {
    ...prev,
    year: entry.year,
    month: entry.month,
    national: entry.national ?? prev.national,
    cities31: entry.cities31 ?? prev.cities31,
    age16_24: entry.age16_24 ?? prev.age16_24,
    age25_29: entry.age25_29 ?? prev.age25_29,
    age30_59: entry.age30_59 ?? prev.age30_59,
    localHukou: entry.localHukou ?? prev.localHukou,
    nonLocalHukou: entry.nonLocalHukou ?? prev.nonLocalHukou,
    nonLocalAgriHukou: entry.nonLocalAgriHukou ?? prev.nonLocalAgriHukou,
    isOldMethod: false,
  };
  try {
    localStorage.setItem(UNEMP_HISTORY_CACHE_KEY, JSON.stringify(current));
  } catch {}
}

export function getMergedUnempMap(): Record<string, MonthlyUnempRecord> {
  const map: Record<string, MonthlyUnempRecord> = {};

  for (const [key, item] of Object.entries(YOUTH_16_24_BASELINE)) {
    const [y, m] = key.split('-').map(Number);
    map[key] = {
      year: y,
      month: m,
      age16_24: item.val,
      isOldMethod: Boolean(item.oldMethod),
    };
  }

  for (const [key, item] of Object.entries(MULTI_SCOPE_BASELINE)) {
    const [y, m] = key.split('-').map(Number);
    map[key] = {
      ...(map[key] || { year: y, month: m }),
      ...item,
      year: y,
      month: m,
    };
  }

  // Merge any cached live NBS bundle reading immediately
  const cachedBundle = loadCachedNbsLiveBundle();
  if (cachedBundle?.unemploymentBreakdown) {
    const b = cachedBundle.unemploymentBreakdown;
    const key = b.periodKey || makeKey(b.year, b.month);
    const prev = map[key] || { year: b.year, month: b.month };
    map[key] = {
      ...prev,
      national: b.national ?? prev.national,
      cities31: b.cities31 ?? prev.cities31,
      age16_24: b.age16_24 ?? prev.age16_24,
      age25_29: b.age25_29 ?? prev.age25_29,
      age30_59: b.age30_59 ?? prev.age30_59,
      localHukou: b.localHukou ?? prev.localHukou,
      nonLocalHukou: b.nonLocalHukou ?? prev.nonLocalHukou,
      nonLocalAgriHukou: b.nonLocalAgriHukou ?? prev.nonLocalAgriHukou,
      isOldMethod: false,
    };
  }

  const overrides = loadCachedUnempOverrides();
  for (const [key, item] of Object.entries(overrides)) {
    const [y, m] = key.split('-').map(Number);
    if (!Number.isFinite(y) || !Number.isFinite(m)) continue;
    const prev = map[key] || { year: y, month: m };
    map[key] = {
      ...prev,
      ...item,
      year: y,
      month: m,
    };
  }

  return map;
}

export async function syncLiveUnemploymentData(forceRefresh: boolean = false): Promise<Record<string, MonthlyUnempRecord>> {
  try {
    const bundle = await fetchNbsLiveBundle(forceRefresh);
    if (bundle?.unemploymentBreakdown) {
      saveUnempOverride(bundle.unemploymentBreakdown);
    }
    if (bundle?.unemployment) {
      saveUnempOverride({
        year: bundle.unemployment.year,
        month: bundle.unemployment.month,
        periodKey: bundle.unemployment.periodKey,
        national: bundle.unemployment.rate,
      });
    }
  } catch {
    // Graceful fallback to cached + verified baseline
  }
  return getMergedUnempMap();
}

export interface YouthTrendPoint {
  year: number;
  month: number;
  periodKey: string;
  rate: number;
  isOldMethod: boolean;
}

export interface YouthYearSeries {
  year: number;
  isOldMethod: boolean;
  isMixed2023: boolean;
  months: Array<{ month: number; rate: number | null; isOldMethod: boolean }>;
}

export interface YouthUnempViews {
  latestYear: number;
  latestMonth: number;
  latestRate: number;
  prevMonthRate: number | null;
  prevYearSameMonthRate: number | null;
  recent12: YouthTrendPoint[];
  compare3Years: YouthYearSeries[];
  compare5Years: YouthYearSeries[];
}

export function buildYouthUnempViews(map?: Record<string, MonthlyUnempRecord>): YouthUnempViews {
  const data = map || getMergedUnempMap();
  const validYouthKeys = Object.keys(data)
    .filter((k) => typeof data[k].age16_24 === 'number' && !data[k].isOldMethod)
    .sort();

  const latestKey = validYouthKeys[validYouthKeys.length - 1] || '2026-11';
  const latestRec = data[latestKey];
  const latestYear = latestRec?.year || 2026;
  const latestMonth = latestRec?.month || 11;
  const latestRate = latestRec?.age16_24 ?? 16.7;

  const recent12: YouthTrendPoint[] = validYouthKeys.slice(-12).map((k) => ({
    year: data[k].year,
    month: data[k].month,
    periodKey: k,
    rate: data[k].age16_24 as number,
    isOldMethod: Boolean(data[k].isOldMethod),
  }));

  const prevMonthKey =
    latestMonth === 1 ? makeKey(latestYear - 1, 12) : makeKey(latestYear, latestMonth - 1);
  const prevYearKey = makeKey(latestYear - 1, latestMonth);

  const buildYearSeries = (year: number): YouthYearSeries => {
    const months = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const rec = data[makeKey(year, m)];
      return {
        month: m,
        rate: typeof rec?.age16_24 === 'number' ? rec.age16_24 : null,
        isOldMethod: Boolean(rec?.isOldMethod),
      };
    });
    const nonNull = months.filter((x) => x.rate !== null);
    const hasOld = nonNull.some((x) => x.isOldMethod);
    const hasNew = nonNull.some((x) => !x.isOldMethod);
    return {
      year,
      isOldMethod: hasOld && !hasNew,
      isMixed2023: hasOld && hasNew,
      months,
    };
  };

  const compare3Years = [latestYear - 2, latestYear - 1, latestYear].map(buildYearSeries);
  const compare5Years = [
    latestYear - 4,
    latestYear - 3,
    latestYear - 2,
    latestYear - 1,
    latestYear,
  ].map(buildYearSeries);

  return {
    latestYear,
    latestMonth,
    latestRate,
    prevMonthRate: data[prevMonthKey]?.age16_24 ?? null,
    prevYearSameMonthRate: data[prevYearKey]?.age16_24 ?? null,
    recent12,
    compare3Years,
    compare5Years,
  };
}

export interface ScopeComparisonItem {
  key: 'age16_24' | 'age25_29' | 'age30_59' | 'national' | 'cities31' | 'localHukou' | 'nonLocalHukou' | 'nonLocalAgriHukou';
  group: 'age' | 'overall' | 'hukou';
  labelZh: string;
  labelTw: string;
  labelEn: string;
  shortLabelZh: string;
  shortLabelTw: string;
  shortLabelEn: string;
  current: number;
  prevYear: number;
  yoyDiffPt: number; // current - prevYear in percentage points
}

export interface ScopeComparisonSnapshot {
  year: number;
  month: number;
  periodKey: string;
  prevYearPeriodKey: string;
  items: ScopeComparisonItem[];
}

const SCOPE_META: Array<{
  key: ScopeComparisonItem['key'];
  group: ScopeComparisonItem['group'];
  labelZh: string;
  labelTw: string;
  labelEn: string;
  shortLabelZh: string;
  shortLabelTw: string;
  shortLabelEn: string;
}> = [
  {
    key: 'age16_24',
    group: 'age',
    labelZh: '16–24岁(不含在校生)',
    labelTw: '16–24歲(不含在校生)',
    labelEn: 'Age 16–24 (Ex-stud.)',
    shortLabelZh: '16-24岁',
    shortLabelTw: '16-24歲',
    shortLabelEn: '16-24',
  },
  {
    key: 'age25_29',
    group: 'age',
    labelZh: '25–29岁(不含在校生)',
    labelTw: '25–29歲(不含在校生)',
    labelEn: 'Age 25–29 (Ex-stud.)',
    shortLabelZh: '25-29岁',
    shortLabelTw: '25-29歲',
    shortLabelEn: '25-29',
  },
  {
    key: 'age30_59',
    group: 'age',
    labelZh: '30–59岁(不含在校生)',
    labelTw: '30–59歲(不含在校生)',
    labelEn: 'Age 30–59 (Ex-stud.)',
    shortLabelZh: '30-59岁',
    shortLabelTw: '30-59歲',
    shortLabelEn: '30-59',
  },
  {
    key: 'national',
    group: 'overall',
    labelZh: '全国城镇调查',
    labelTw: '全國城鎮調查',
    labelEn: 'National Urban',
    shortLabelZh: '全国城镇',
    shortLabelTw: '全國城鎮',
    shortLabelEn: 'National',
  },
  {
    key: 'cities31',
    group: 'overall',
    labelZh: '31个大城市',
    labelTw: '31個大城市',
    labelEn: '31 Major Cities',
    shortLabelZh: '31大城',
    shortLabelTw: '31大城',
    shortLabelEn: '31 Cities',
  },
  {
    key: 'localHukou',
    group: 'hukou',
    labelZh: '本地户籍',
    labelTw: '本地戶籍',
    labelEn: 'Local Hukou',
    shortLabelZh: '本地户籍',
    shortLabelTw: '本地戶籍',
    shortLabelEn: 'Local',
  },
  {
    key: 'nonLocalHukou',
    group: 'hukou',
    labelZh: '外来户籍',
    labelTw: '外來戶籍',
    labelEn: 'Non-Local Hukou',
    shortLabelZh: '外来户籍',
    shortLabelTw: '外來戶籍',
    shortLabelEn: 'Non-Local',
  },
  {
    key: 'nonLocalAgriHukou',
    group: 'hukou',
    labelZh: '外来农业户籍',
    labelTw: '外來農業戶籍',
    labelEn: 'Migrant Rural',
    shortLabelZh: '外来农业',
    shortLabelTw: '外來農業',
    shortLabelEn: 'Migrant',
  },
];

export function buildScopeComparisonSnapshots(
  map?: Record<string, MonthlyUnempRecord>
): ScopeComparisonSnapshot[] {
  const data = map || getMergedUnempMap();
  const keysDesc = Object.keys(data).sort().reverse();
  const snapshots: ScopeComparisonSnapshot[] = [];

  for (const key of keysDesc) {
    const cur = data[key];
    const prevKey = makeKey(cur.year - 1, cur.month);
    const prev = data[prevKey];
    if (!prev) continue;

    const items: ScopeComparisonItem[] = [];
    for (const meta of SCOPE_META) {
      const cVal = cur[meta.key];
      const pVal = prev[meta.key];
      if (typeof cVal === 'number' && typeof pVal === 'number') {
        items.push({
          ...meta,
          current: cVal,
          prevYear: pVal,
          yoyDiffPt: Number((cVal - pVal).toFixed(1)),
        });
      }
    }

    // Only include months that have at least the 3 core age groups or >= 5 total comparable scopes
    if (items.length >= 5) {
      snapshots.push({
        year: cur.year,
        month: cur.month,
        periodKey: key,
        prevYearPeriodKey: prevKey,
        items,
      });
    }
  }

  return snapshots;
}
