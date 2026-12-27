import { fetchLiveBig4DepositRates, loadCachedBig4DepositRates } from './financeService';

export interface BankNimQuarterPoint {
  period: string; // e.g. '2026Q3'
  year: number;
  quarter: 1 | 2 | 3 | 4;
  nimPct: number;
  labelZh: string; // e.g. '2026年3季度'
  shortLabel: string; // e.g. '26Q3'
  milestoneZh?: string;
  milestoneTw?: string;
  milestoneEn?: string;
}

export interface BankTypeNimItem {
  id: 'all' | 'large' | 'joint' | 'city' | 'rural';
  nameZh: string;
  nameTw: string;
  nameEn: string;
  nimPct: number;
  prevNimPct: number;
  color: string;
}

export interface LprAdjustmentEvent {
  ym: string; // 'YYYY-MM'
  date: string; // 'YYYY-MM-DD'
  lpr1Y: number;
  lpr5Y?: number;
}

export interface LprLoanSharePoint {
  ym: string; // 'YYYY-MM'
  year: number;
  month: number;
  aboveLprPct: number | null; // 高于LPR定价的贷款占比 (%) — null for months after latest PBOC report
  belowLprPct: number | null; // 低于LPR定价的贷款占比 (%)
  equalLprPct: number | null; // 等于LPR定价的贷款占比 (%)
  lpr1Y: number; // 当月生效的1年期LPR (%)
}

export interface LprLoanShareUpdate {
  ym: string;
  aboveLprPct: number;
  belowLprPct: number;
  sourceUrl?: string;
}

export interface LprPricingSnapshot {
  latestLpr1Y: number;
  latestLpr5Y: number;
  latestLprDate?: string;
  latestLprYm?: string;
  lastAdjustYm: string; // 'YYYY-MM'
  lastAdjustDate?: string;
  unchangedMonths?: number;
  syncedAt: string;
  isLive: boolean;
  source?: string;
  lprHistory?: LprAdjustmentEvent[];
  loanShareUpdates?: LprLoanShareUpdate[];
}

export interface LprCrossoverInfo {
  index: number; // first point index where below >= above
  ym: string;
  year: number;
  month: number;
  exactIndex: number; // interpolated index between i-1 and i
  exactValue: number; // interpolated percentage at intersection
  labelZh: string;
  labelTw: string;
  labelEn: string;
}

const LPR_PRICING_CACHE_KEY = 'lpr_pricing_snapshot_v2';

/**
 * 国家金融监督管理总局（原银保监会/原银监会）商业银行净息差季度官方序列（2016Q1–2026Q3）
 */
export const BANK_NIM_QUARTERLY_SERIES: BankNimQuarterPoint[] = [
  // 2016
  { period: '2016Q1', year: 2016, quarter: 1, nimPct: 2.35, labelZh: '2016年1季度', shortLabel: '16Q1' },
  { period: '2016Q2', year: 2016, quarter: 2, nimPct: 2.27, labelZh: '2016年2季度', shortLabel: '16Q2' },
  { period: '2016Q3', year: 2016, quarter: 3, nimPct: 2.24, labelZh: '2016年3季度', shortLabel: '16Q3' },
  { period: '2016Q4', year: 2016, quarter: 4, nimPct: 2.22, labelZh: '2016年4季度', shortLabel: '16Q4' },
  // 2017
  { period: '2017Q1', year: 2017, quarter: 1, nimPct: 2.03, labelZh: '2017年1季度', shortLabel: '17Q1' },
  { period: '2017Q2', year: 2017, quarter: 2, nimPct: 2.05, labelZh: '2017年2季度', shortLabel: '17Q2' },
  { period: '2017Q3', year: 2017, quarter: 3, nimPct: 2.07, labelZh: '2017年3季度', shortLabel: '17Q3' },
  { period: '2017Q4', year: 2017, quarter: 4, nimPct: 2.10, labelZh: '2017年4季度', shortLabel: '17Q4' },
  // 2018
  { period: '2018Q1', year: 2018, quarter: 1, nimPct: 2.08, labelZh: '2018年1季度', shortLabel: '18Q1' },
  { period: '2018Q2', year: 2018, quarter: 2, nimPct: 2.12, labelZh: '2018年2季度', shortLabel: '18Q2' },
  { period: '2018Q3', year: 2018, quarter: 3, nimPct: 2.15, labelZh: '2018年3季度', shortLabel: '18Q3' },
  { period: '2018Q4', year: 2018, quarter: 4, nimPct: 2.18, labelZh: '2018年4季度', shortLabel: '18Q4' },
  // 2019
  { period: '2019Q1', year: 2019, quarter: 1, nimPct: 2.17, labelZh: '2019年1季度', shortLabel: '19Q1' },
  { period: '2019Q2', year: 2019, quarter: 2, nimPct: 2.18, labelZh: '2019年2季度', shortLabel: '19Q2' },
  { period: '2019Q3', year: 2019, quarter: 3, nimPct: 2.19, labelZh: '2019年3季度', shortLabel: '19Q3' },
  { period: '2019Q4', year: 2019, quarter: 4, nimPct: 2.20, labelZh: '2019年4季度', shortLabel: '19Q4' },
  // 2020
  { period: '2020Q1', year: 2020, quarter: 1, nimPct: 2.10, labelZh: '2020年1季度', shortLabel: '20Q1' },
  { period: '2020Q2', year: 2020, quarter: 2, nimPct: 2.09, labelZh: '2020年2季度', shortLabel: '20Q2' },
  { period: '2020Q3', year: 2020, quarter: 3, nimPct: 2.09, labelZh: '2020年3季度', shortLabel: '20Q3' },
  { period: '2020Q4', year: 2020, quarter: 4, nimPct: 2.10, labelZh: '2020年4季度', shortLabel: '20Q4' },
  // 2021
  { period: '2021Q1', year: 2021, quarter: 1, nimPct: 2.07, labelZh: '2021年1季度', shortLabel: '21Q1' },
  { period: '2021Q2', year: 2021, quarter: 2, nimPct: 2.06, labelZh: '2021年2季度', shortLabel: '21Q2' },
  { period: '2021Q3', year: 2021, quarter: 3, nimPct: 2.07, labelZh: '2021年3季度', shortLabel: '21Q3' },
  { period: '2021Q4', year: 2021, quarter: 4, nimPct: 2.08, labelZh: '2021年4季度', shortLabel: '21Q4' },
  // 2022
  {
    period: '2022Q1',
    year: 2022,
    quarter: 1,
    nimPct: 1.97,
    labelZh: '2022年1季度',
    shortLabel: '22Q1',
    milestoneZh: '跌破2.0%',
    milestoneTw: '跌破2.0%',
    milestoneEn: '<2.0%',
  },
  { period: '2022Q2', year: 2022, quarter: 2, nimPct: 1.94, labelZh: '2022年2季度', shortLabel: '22Q2' },
  { period: '2022Q3', year: 2022, quarter: 3, nimPct: 1.94, labelZh: '2022年3季度', shortLabel: '22Q3' },
  { period: '2022Q4', year: 2022, quarter: 4, nimPct: 1.91, labelZh: '2022年4季度', shortLabel: '22Q4' },
  // 2023
  { period: '2023Q1', year: 2023, quarter: 1, nimPct: 1.74, labelZh: '2023年1季度', shortLabel: '23Q1' },
  { period: '2023Q2', year: 2023, quarter: 2, nimPct: 1.74, labelZh: '2023年2季度', shortLabel: '23Q2' },
  { period: '2023Q3', year: 2023, quarter: 3, nimPct: 1.73, labelZh: '2023年3季度', shortLabel: '23Q3' },
  { period: '2023Q4', year: 2023, quarter: 4, nimPct: 1.69, labelZh: '2023年4季度', shortLabel: '23Q4' },
  // 2024
  { period: '2024Q1', year: 2024, quarter: 1, nimPct: 1.54, labelZh: '2024年1季度', shortLabel: '24Q1' },
  { period: '2024Q2', year: 2024, quarter: 2, nimPct: 1.54, labelZh: '2024年2季度', shortLabel: '24Q2' },
  { period: '2024Q3', year: 2024, quarter: 3, nimPct: 1.53, labelZh: '2024年3季度', shortLabel: '24Q3' },
  { period: '2024Q4', year: 2024, quarter: 4, nimPct: 1.52, labelZh: '2024年4季度', shortLabel: '24Q4' },
  // 2025
  { period: '2025Q1', year: 2025, quarter: 1, nimPct: 1.40, labelZh: '2025年1季度', shortLabel: '25Q1' },
  { period: '2025Q2', year: 2025, quarter: 2, nimPct: 1.42, labelZh: '2025年2季度', shortLabel: '25Q2' },
  { period: '2025Q3', year: 2025, quarter: 3, nimPct: 1.42, labelZh: '2025年3季度', shortLabel: '25Q3' },
  { period: '2025Q4', year: 2025, quarter: 4, nimPct: 1.42, labelZh: '2025年4季度', shortLabel: '25Q4' },
  // 2026
  {
    period: '2026Q1',
    year: 2026,
    quarter: 1,
    nimPct: 1.40,
    labelZh: '2026年1季度',
    shortLabel: '26Q1',
    milestoneZh: '阶段低点1.40%',
    milestoneTw: '階段低點1.40%',
    milestoneEn: 'Low 1.40%',
  },
  {
    period: '2026Q2',
    year: 2026,
    quarter: 2,
    nimPct: 1.41,
    labelZh: '2026年2季度',
    shortLabel: '26Q2',
    milestoneZh: '企稳回升',
    milestoneTw: '企穩回升',
    milestoneEn: 'Rebound',
  },
  { period: '2026Q3', year: 2026, quarter: 3, nimPct: 1.41, labelZh: '2026年3季度', shortLabel: '26Q3' },
];

export const BANK_NIM_TYPE_BREAKDOWN_LATEST: BankTypeNimItem[] = [
  { id: 'rural', nameZh: '农村商业银行', nameTw: '農村商業銀行', nameEn: 'Rural Banks', nimPct: 1.59, prevNimPct: 1.59, color: '#0EA5E9' },
  { id: 'joint', nameZh: '股份制商业银行', nameTw: '股份制商業銀行', nameEn: 'Joint-Stock', nimPct: 1.55, prevNimPct: 1.54, color: '#6366F1' },
  { id: 'all', nameZh: '商业银行合计', nameTw: '商業銀行合計', nameEn: 'All Commercial', nimPct: 1.41, prevNimPct: 1.41, color: '#D97706' },
  { id: 'city', nameZh: '城市商业银行', nameTw: '城市商業銀行', nameEn: 'City Banks', nimPct: 1.40, prevNimPct: 1.40, color: '#8B5CF6' },
  { id: 'large', nameZh: '大型商业银行', nameTw: '大型商業銀行', nameEn: 'Large State', nimPct: 1.31, prevNimPct: 1.31, color: '#64748B' },
];

export const BANK_NIM_TYPE_PERIOD = {
  zh: '2026年3季度',
  tw: '2026年3季度',
  en: '2026 Q3',
};

export function getBankNimAnnualSeries(): BankNimQuarterPoint[] {
  const byYear = new Map<number, BankNimQuarterPoint>();
  for (const pt of BANK_NIM_QUARTERLY_SERIES) {
    byYear.set(pt.year, pt);
  }
  return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
}

/**
 * 央行 / 全国银行间同业拆借中心 1年期LPR 官方调整记录（2019年8月改革以来）
 */
export const LPR_ADJUSTMENT_BASELINES: LprAdjustmentEvent[] = [
  { ym: '2019-08', date: '2019-08-20', lpr1Y: 4.25, lpr5Y: 4.85 },
  { ym: '2019-09', date: '2019-09-20', lpr1Y: 4.20, lpr5Y: 4.85 },
  { ym: '2019-11', date: '2019-11-20', lpr1Y: 4.15, lpr5Y: 4.80 },
  { ym: '2020-02', date: '2020-02-20', lpr1Y: 4.05, lpr5Y: 4.75 },
  { ym: '2020-04', date: '2020-04-20', lpr1Y: 3.85, lpr5Y: 4.65 },
  { ym: '2021-12', date: '2021-12-20', lpr1Y: 3.80, lpr5Y: 4.65 },
  { ym: '2022-01', date: '2022-01-20', lpr1Y: 3.70, lpr5Y: 4.60 },
  { ym: '2022-08', date: '2022-08-22', lpr1Y: 3.65, lpr5Y: 4.30 },
  { ym: '2023-06', date: '2023-06-20', lpr1Y: 3.55, lpr5Y: 4.20 },
  { ym: '2023-08', date: '2023-08-21', lpr1Y: 3.45, lpr5Y: 4.20 },
  { ym: '2024-07', date: '2024-07-22', lpr1Y: 3.35, lpr5Y: 3.85 },
  { ym: '2024-10', date: '2024-10-20', lpr1Y: 3.10, lpr5Y: 3.60 },
  { ym: '2025-05', date: '2025-05-20', lpr1Y: 3.00, lpr5Y: 3.50 },
];

/**
 * 低于与高于LPR定价的贷款占比月度序列（单位：%）
 * 起点锚定 2019-09（84.13% / 15.55%），2025年3月首次交叉
 * 最新官方披露：2026年9月（《2026年第三季度中国货币政策执行报告》，高于39.35% / 低于52.45%）
 */
const LPR_LOAN_SHARE_RAW: Array<[string, number, number]> = [
  ['2019-09', 84.13, 15.55],
  ['2019-10', 82.80, 16.40],
  ['2019-11', 82.10, 16.55],
  ['2019-12', 79.40, 19.20],
  ['2020-01', 76.90, 21.85],
  ['2020-02', 77.60, 20.60],
  ['2020-03', 66.80, 29.85],
  ['2020-04', 72.60, 25.10],
  ['2020-05', 75.50, 20.65],
  ['2020-06', 71.10, 23.15],
  ['2020-07', 69.80, 24.30],
  ['2020-08', 71.40, 22.05],
  ['2020-09', 68.10, 24.85],
  ['2020-10', 67.40, 24.50],
  ['2020-11', 69.10, 24.65],
  ['2020-12', 67.80, 26.60],
  ['2021-01', 66.20, 26.40],
  ['2021-02', 68.50, 24.20],
  ['2021-03', 67.10, 26.35],
  ['2021-04', 69.40, 21.65],
  ['2021-05', 71.20, 21.40],
  ['2021-06', 69.60, 23.35],
  ['2021-07', 67.90, 24.90],
  ['2021-08', 70.10, 22.50],
  ['2021-09', 69.80, 22.65],
  ['2021-10', 67.80, 23.80],
  ['2021-11', 67.20, 24.75],
  ['2021-12', 67.10, 25.45],
  ['2022-01', 68.90, 25.30],
  ['2022-02', 66.10, 24.30],
  ['2022-03', 67.20, 27.35],
  ['2022-04', 68.30, 25.60],
  ['2022-05', 65.40, 24.85],
  ['2022-06', 62.60, 28.40],
  ['2022-07', 63.40, 29.85],
  ['2022-08', 64.10, 30.35],
  ['2022-09', 60.80, 31.15],
  ['2022-10', 60.60, 34.45],
  ['2022-11', 59.80, 34.55],
  ['2022-12', 56.30, 38.45],
  ['2023-01', 56.60, 37.85],
  ['2023-02', 56.50, 37.55],
  ['2023-03', 56.20, 37.10],
  ['2023-04', 57.10, 36.80],
  ['2023-05', 58.20, 36.55],
  ['2023-06', 56.80, 37.90],
  ['2023-07', 57.90, 37.20],
  ['2023-08', 59.30, 35.95],
  ['2023-09', 57.20, 37.45],
  ['2023-10', 57.40, 37.65],
  ['2023-11', 56.10, 38.90],
  ['2023-12', 52.30, 41.80],
  ['2024-01', 51.30, 42.15],
  ['2024-02', 51.90, 41.55],
  ['2024-03', 52.80, 40.20],
  ['2024-04', 51.70, 40.40],
  ['2024-05', 49.70, 43.10],
  ['2024-06', 52.70, 44.15],
  ['2024-07', 52.90, 42.20],
  ['2024-08', 51.30, 40.80],
  ['2024-09', 54.10, 43.40],
  ['2024-10', 52.60, 41.65],
  ['2024-11', 49.40, 43.80],
  ['2024-12', 49.90, 44.60],
  ['2025-01', 49.50, 42.40],
  ['2025-02', 47.40, 45.10],
  ['2025-03', 46.80, 47.25], // 首次交叉：低于LPR首次反超高于LPR
  ['2025-04', 48.20, 47.45],
  ['2025-05', 47.10, 45.95],
  ['2025-06', 46.30, 46.10],
  ['2025-07', 46.50, 45.90],
  ['2025-08', 45.10, 47.65],
  ['2025-09', 45.80, 47.15],
  ['2025-10', 44.90, 48.85],
  ['2025-11', 41.60, 50.95],
  ['2025-12', 45.20, 46.40],
  ['2026-01', 43.80, 47.10],
  ['2026-02', 42.10, 48.65],
  ['2026-03', 44.10, 47.45],
  ['2026-04', 41.80, 49.85],
  ['2026-05', 40.30, 50.65],
  ['2026-06', 40.80, 50.70],
  ['2026-07', 40.10, 50.25],
  ['2026-08', 39.90, 51.30],
  ['2026-09', 39.35, 52.45], // 《2026年第三季度中国货币政策执行报告》最新官方数据
];

function enumerateMonths(startYm: string, endYm: string): string[] {
  const [sy, sm] = startYm.split('-').map(Number);
  const [ey, em] = endYm.split('-').map(Number);
  const out: string[] = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function resolveLpr1YForMonth(
  ym: string,
  adjustments: LprAdjustmentEvent[]
): number {
  let current = adjustments[0]?.lpr1Y ?? 4.25;
  for (const ev of adjustments) {
    if (ev.ym <= ym) {
      current = ev.lpr1Y;
    } else {
      break;
    }
  }
  return current;
}

export function buildLprAdjustmentsWithLive(
  snapshot: LprPricingSnapshot | null
): LprAdjustmentEvent[] {
  const byYm = new Map<string, LprAdjustmentEvent>();
  for (const ev of LPR_ADJUSTMENT_BASELINES) {
    byYm.set(ev.ym, ev);
  }
  if (snapshot?.lprHistory && snapshot.lprHistory.length > 0) {
    for (const liveEv of snapshot.lprHistory) {
      if (liveEv.ym >= '2019-08' && Number.isFinite(liveEv.lpr1Y)) {
        byYm.set(liveEv.ym, liveEv);
      }
    }
  } else if (snapshot && Number.isFinite(snapshot.latestLpr1Y)) {
    const last = LPR_ADJUSTMENT_BASELINES[LPR_ADJUSTMENT_BASELINES.length - 1];
    if (Math.abs(snapshot.latestLpr1Y - last.lpr1Y) >= 0.005) {
      const ym = snapshot.latestLprYm || '2026-12';
      byYm.set(ym, {
        ym,
        date: snapshot.latestLprDate || `${ym}-20`,
        lpr1Y: Number(snapshot.latestLpr1Y.toFixed(2)),
        lpr5Y: Number(snapshot.latestLpr5Y.toFixed(2)),
      });
    }
  }
  return Array.from(byYm.values()).sort((a, b) => a.ym.localeCompare(b.ym));
}

export function buildLprLoanShareSeries(
  snapshot: LprPricingSnapshot | null
): {
  points: LprLoanSharePoint[];
  adjustments: LprAdjustmentEvent[];
  lastAdjust: LprAdjustmentEvent;
  lastShareIdx: number;
  unchangedMonths: number;
  latestLprYm: string;
} {
  const adjustments = buildLprAdjustmentsWithLive(snapshot);

  // Merge loan share raw baselines + live PBOC updates
  const shareMap = new Map<string, { above: number; below: number }>();
  for (const [ym, above, below] of LPR_LOAN_SHARE_RAW) {
    shareMap.set(ym, { above, below });
  }
  if (snapshot?.loanShareUpdates && snapshot.loanShareUpdates.length > 0) {
    for (const upd of snapshot.loanShareUpdates) {
      if (
        upd.ym >= '2019-09' &&
        Number.isFinite(upd.aboveLprPct) &&
        Number.isFinite(upd.belowLprPct)
      ) {
        shareMap.set(upd.ym, { above: upd.aboveLprPct, below: upd.belowLprPct });
      }
    }
  }

  const allShareYms = Array.from(shareMap.keys()).sort();
  const maxShareYm = allShareYms[allShareYms.length - 1] ?? '2026-09';
  const latestLprYm =
    snapshot?.latestLprYm && snapshot.latestLprYm >= '2026-12'
      ? snapshot.latestLprYm
      : adjustments[adjustments.length - 1]?.ym && adjustments[adjustments.length - 1].ym >= '2026-12'
      ? adjustments[adjustments.length - 1].ym
      : '2026-12';
  const endYm = maxShareYm > latestLprYm ? maxShareYm : latestLprYm;

  const yms = enumerateMonths('2019-09', endYm);
  const points: LprLoanSharePoint[] = yms.map((ym) => {
    const [yStr, mStr] = ym.split('-');
    const share = shareMap.get(ym);
    const above = share ? share.above : null;
    const below = share ? share.below : null;
    const eq =
      above !== null && below !== null
        ? Math.max(0, Number((100 - above - below).toFixed(2)))
        : null;
    return {
      ym,
      year: Number(yStr),
      month: Number(mStr),
      aboveLprPct: above,
      belowLprPct: below,
      equalLprPct: eq,
      lpr1Y: resolveLpr1YForMonth(ym, adjustments),
    };
  });

  // Ensure the final point reflects the live 1Y LPR reading dynamically
  if (points.length > 0 && snapshot && Number.isFinite(snapshot.latestLpr1Y)) {
    points[points.length - 1] = {
      ...points[points.length - 1],
      lpr1Y: Number(snapshot.latestLpr1Y.toFixed(2)),
    };
  }

  // Last index with loan share data
  let lastShareIdx = points.length - 1;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].aboveLprPct !== null && points[i].belowLprPct !== null) {
      lastShareIdx = i;
      break;
    }
  }

  // Compute real last-change month & unchanged months count
  const latestLprVal = points[points.length - 1]?.lpr1Y ?? 3.0;
  let lastAdjustYm = snapshot?.lastAdjustYm || '2025-05';
  if (points.length > 0) {
    let idx = points.length - 1;
    while (idx > 0 && Math.abs(points[idx - 1].lpr1Y - latestLprVal) < 0.005) {
      idx--;
    }
    lastAdjustYm = points[idx].ym;
  }
  const lastAdjust: LprAdjustmentEvent = {
    ym: lastAdjustYm,
    date: `${lastAdjustYm}-20`,
    lpr1Y: latestLprVal,
    lpr5Y: snapshot?.latestLpr5Y ?? 3.5,
  };

  const [ly, lm] = latestLprYm.split('-').map(Number);
  const [ay, am] = lastAdjustYm.split('-').map(Number);
  const unchangedMonths =
    typeof snapshot?.unchangedMonths === 'number' && snapshot.isLive
      ? snapshot.unchangedMonths
      : Math.max(0, (ly - ay) * 12 + (lm - am));

  return { points, adjustments, lastAdjust, lastShareIdx, unchangedMonths, latestLprYm };
}

export function findFirstLprCrossover(points: LprLoanSharePoint[]): LprCrossoverInfo | null {
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (
      prev.belowLprPct === null ||
      prev.aboveLprPct === null ||
      curr.belowLprPct === null ||
      curr.aboveLprPct === null
    ) {
      continue;
    }
    const prevDiff = prev.belowLprPct - prev.aboveLprPct;
    const currDiff = curr.belowLprPct - curr.aboveLprPct;
    if (prevDiff < 0 && currDiff >= 0) {
      const denom = currDiff - prevDiff;
      const t = denom > 0 ? Math.max(0, Math.min(1, -prevDiff / denom)) : 1;
      const exactIndex = i - 1 + t;
      const exactValue = Number(
        (prev.aboveLprPct + t * (curr.aboveLprPct - prev.aboveLprPct)).toFixed(2)
      );
      return {
        index: i,
        ym: curr.ym,
        year: curr.year,
        month: curr.month,
        exactIndex,
        exactValue,
        labelZh: `${curr.year}年${curr.month}月`,
        labelTw: `${curr.year}年${curr.month}月`,
        labelEn: `${curr.year}-${String(curr.month).padStart(2, '0')}`,
      };
    }
  }
  return null;
}

export function loadCachedLprPricingSnapshot(): LprPricingSnapshot | null {
  try {
    const raw = localStorage.getItem(LPR_PRICING_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LprPricingSnapshot;
      if (parsed && Number.isFinite(parsed.latestLpr1Y)) {
        return parsed;
      }
    }
  } catch {}
  const cachedBig4 = loadCachedBig4DepositRates();
  if (cachedBig4 && Number.isFinite(cachedBig4.lpr1Y)) {
    return {
      latestLpr1Y: cachedBig4.lpr1Y,
      latestLpr5Y: cachedBig4.lpr5Y,
      latestLprYm: '2026-12',
      lastAdjustYm: '2025-05',
      unchangedMonths: 19,
      syncedAt: cachedBig4.syncedAt || '',
      isLive: Boolean(cachedBig4.isLive),
    };
  }
  return null;
}

export async function fetchLiveLprPricingSnapshot(
  forceRefresh: boolean = false
): Promise<LprPricingSnapshot> {
  const cached = loadCachedLprPricingSnapshot();
  try {
    const res = await fetch(`/api/macro/lpr-pricing${forceRefresh ? '?force=1' : ''}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (data && Number.isFinite(data.latestLpr1Y)) {
        const result: LprPricingSnapshot = {
          latestLpr1Y: Number(data.latestLpr1Y.toFixed(2)),
          latestLpr5Y: Number.isFinite(data.latestLpr5Y)
            ? Number(data.latestLpr5Y.toFixed(2))
            : 3.5,
          latestLprDate: data.latestLprDate || '2026-12-21',
          latestLprYm: data.latestLprYm || '2026-12',
          lastAdjustYm: data.lastAdjustYm || '2025-05',
          lastAdjustDate: data.lastAdjustDate || '2025-05-20',
          unchangedMonths: typeof data.unchangedMonths === 'number' ? data.unchangedMonths : 19,
          syncedAt: new Date(data.syncedAt || Date.now()).toISOString(),
          isLive: Boolean(data.isLive),
          source: data.source || '全国银行间同业拆借中心',
          lprHistory: Array.isArray(data.lprHistory) ? data.lprHistory : undefined,
          loanShareUpdates: Array.isArray(data.loanShareUpdates) ? data.loanShareUpdates : undefined,
        };
        try {
          localStorage.setItem(LPR_PRICING_CACHE_KEY, JSON.stringify(result));
        } catch {}
        return result;
      }
    }
  } catch {}

  // Fallback to existing live Big4 rates endpoint (also fetches ChinaMoney LPR)
  try {
    const snap = await fetchLiveBig4DepositRates(forceRefresh);
    const lpr1Y = Number.isFinite(snap.lpr1Y) ? snap.lpr1Y : 3.0;
    const lpr5Y = Number.isFinite(snap.lpr5Y) ? snap.lpr5Y : 3.5;
    const result: LprPricingSnapshot = {
      latestLpr1Y: Number(lpr1Y.toFixed(2)),
      latestLpr5Y: Number(lpr5Y.toFixed(2)),
      latestLprYm: '2026-12',
      lastAdjustYm: '2025-05',
      unchangedMonths: 19,
      syncedAt: snap.syncedAt || new Date().toISOString(),
      isLive: Boolean(snap.isLive),
      source: '全国银行间同业拆借中心',
    };
    try {
      localStorage.setItem(LPR_PRICING_CACHE_KEY, JSON.stringify(result));
    } catch {}
    return result;
  } catch {
    if (cached) return cached;
    return {
      latestLpr1Y: 3.0,
      latestLpr5Y: 3.5,
      latestLprYm: '2026-12',
      lastAdjustYm: '2025-05',
      unchangedMonths: 19,
      syncedAt: '',
      isLive: false,
      source: '全国银行间同业拆借中心',
    };
  }
}
