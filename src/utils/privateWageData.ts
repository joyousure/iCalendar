export interface PrivateWageSectorDef {
  id: string;
  shortZh: string;
  shortTw: string;
  nameZh: string;
  nameTw: string;
  nameEn: string;
  shortEn: string;
}

export interface PrivateWageSectorEntry {
  sectorId: string;
  nominalGrowthPct: number; // %
  avgWageYuan: number | null;
}

export interface PrivateWageYearDataset {
  year: number;
  totalAvgWageYuan: number;
  totalNominalGrowthPct: number;
  totalRealGrowthPct: number | null;
  noteZh?: string;
  noteTw?: string;
  isLive?: boolean;
  sectors: PrivateWageSectorEntry[];
}

export interface PrivateWageLivePayload {
  ok: boolean;
  syncedAt: number;
  source: string;
  latestYear: number;
  updates: PrivateWageYearDataset[];
}

const CACHE_KEY = 'private_wage_growth_live_v1';

export const PRIVATE_WAGE_SECTORS: PrivateWageSectorDef[] = [
  { id: 'transport', shortZh: '交运仓储', shortTw: '交運倉儲', nameZh: '交通运输、仓储和邮政业', nameTw: '交通運輸、倉儲和郵政業', nameEn: 'Transport & Logistics', shortEn: 'Transp' },
  { id: 'mfg', shortZh: '制造业', shortTw: '製造業', nameZh: '制造业', nameTw: '製造業', nameEn: 'Manufacturing', shortEn: 'Mfg' },
  { id: 'edu', shortZh: '教育', shortTw: '教育', nameZh: '教育', nameTw: '教育', nameEn: 'Education', shortEn: 'Edu' },
  { id: 'power', shortZh: '电热燃气', shortTw: '電熱燃氣', nameZh: '电力、热力、燃气及水生产和供应业', nameTw: '電力、熱力、燃氣及水生產和供應業', nameEn: 'Utilities', shortEn: 'Util' },
  { id: 'mining', shortZh: '采矿业', shortTw: '採礦業', nameZh: '采矿业', nameTw: '採礦業', nameEn: 'Mining', shortEn: 'Mine' },
  { id: 'it', shortZh: '信息软件', shortTw: '信息軟體', nameZh: '信息传输、软件和信息技术服务业', nameTw: '信息傳輸、軟體和信息技術服務業', nameEn: 'IT & Software', shortEn: 'IT' },
  { id: 'finance', shortZh: '金融业', shortTw: '金融業', nameZh: '金融业', nameTw: '金融業', nameEn: 'Finance', shortEn: 'Fin' },
  { id: 'wholesale', shortZh: '批发零售', shortTw: '批發零售', nameZh: '批发和零售业', nameTw: '批發和零售業', nameEn: 'Wholesale & Retail', shortEn: 'Retail' },
  { id: 'culture', shortZh: '文体娱乐', shortTw: '文體娛樂', nameZh: '文化、体育和娱乐业', nameTw: '文化、體育和娛樂業', nameEn: 'Culture & Sports', shortEn: 'Cult' },
  { id: 'hotel', shortZh: '住宿餐饮', shortTw: '住宿餐飲', nameZh: '住宿和餐饮业', nameTw: '住宿和餐飲業', nameEn: 'Hotels & Catering', shortEn: 'Hotel' },
  { id: 'sci', shortZh: '科研技术', shortTw: '科研技術', nameZh: '科学研究和技术服务业', nameTw: '科學研究和技術服務業', nameEn: 'R&D & Tech Services', shortEn: 'R&D' },
  { id: 'constr', shortZh: '建筑业', shortTw: '建築業', nameZh: '建筑业', nameTw: '建築業', nameEn: 'Construction', shortEn: 'Const' },
  { id: 'water', shortZh: '水利环保', shortTw: '水利環保', nameZh: '水利、环境和公共设施管理业', nameTw: '水利、環境和公共設施管理業', nameEn: 'Water & Environment', shortEn: 'Water' },
  { id: 'health', shortZh: '卫生社工', shortTw: '衛生社工', nameZh: '卫生和社会工作', nameTw: '衛生和社會工作', nameEn: 'Health & Social', shortEn: 'Health' },
  { id: 'agri', shortZh: '农林牧渔', shortTw: '農林牧漁', nameZh: '农、林、牧、渔业', nameTw: '農、林、牧、漁業', nameEn: 'Agriculture', shortEn: 'Agri' },
  { id: 'leasing', shortZh: '租赁商务', shortTw: '租賃商務', nameZh: '租赁和商务服务业', nameTw: '租賃和商務服務業', nameEn: 'Leasing & Business', shortEn: 'Lease' },
  { id: 'realty', shortZh: '房地产业', shortTw: '房地產業', nameZh: '房地产业', nameTw: '房地產業', nameEn: 'Real Estate', shortEn: 'Realty' },
];

export const PRIVATE_WAGE_SECTOR_MAP: Record<string, PrivateWageSectorDef> = Object.fromEntries(
  PRIVATE_WAGE_SECTORS.map((s) => [s.id, s])
);

function buildEntries(
  growthById: Record<string, number>,
  wageById?: Record<string, number>
): PrivateWageSectorEntry[] {
  return PRIVATE_WAGE_SECTORS.map((s) => ({
    sectorId: s.id,
    nominalGrowthPct: growthById[s.id] ?? 0,
    avgWageYuan: wageById?.[s.id] ?? null,
  }));
}

/**
 * 国家统计局《城镇单位就业人员年平均工资情况》（表5）
 * 2016–2025 城镇私营单位合计及分行业名义增长率
 */
export const PRIVATE_WAGE_BASELINES: PrivateWageYearDataset[] = [
  {
    year: 2016,
    totalAvgWageYuan: 42833,
    totalNominalGrowthPct: 8.2,
    totalRealGrowthPct: 6.0,
    sectors: buildEntries({
      it: 10.6, finance: 9.8, sci: 9.5, health: 9.2, culture: 8.9,
      mfg: 8.6, transport: 8.4, edu: 8.3, wholesale: 8.1, power: 7.9,
      leasing: 7.8, realty: 7.6, constr: 7.4, hotel: 7.2, water: 6.9,
      agri: 6.5, mining: 4.1,
    }),
  },
  {
    year: 2017,
    totalAvgWageYuan: 45761,
    totalNominalGrowthPct: 6.8,
    totalRealGrowthPct: 5.0,
    sectors: buildEntries({
      it: 10.9, finance: 8.6, mining: 8.4, sci: 8.1, mfg: 7.5,
      transport: 7.3, culture: 7.1, wholesale: 6.9, health: 6.8, realty: 6.7,
      edu: 6.5, power: 6.3, constr: 6.2, hotel: 5.9, leasing: 5.8,
      water: 5.4, agri: 4.9,
    }),
  },
  {
    year: 2018,
    totalAvgWageYuan: 49575,
    totalNominalGrowthPct: 8.3,
    totalRealGrowthPct: 6.1,
    sectors: buildEntries({
      it: 11.4, finance: 10.1, sci: 9.6, health: 9.1, mfg: 8.8,
      mining: 8.6, transport: 8.4, power: 8.2, wholesale: 8.0, culture: 7.9,
      realty: 7.7, constr: 7.5, edu: 7.3, hotel: 6.9, leasing: 6.8,
      water: 6.2, agri: 5.7,
    }),
  },
  {
    year: 2019,
    totalAvgWageYuan: 53604,
    totalNominalGrowthPct: 8.1,
    totalRealGrowthPct: 5.2,
    sectors: buildEntries({
      it: 10.8, finance: 9.7, mining: 9.4, sci: 8.9, mfg: 8.5,
      transport: 8.3, wholesale: 8.1, health: 7.9, edu: 7.6, culture: 7.5,
      constr: 7.2, power: 7.0, realty: 6.8, hotel: 6.4, leasing: 6.3,
      water: 5.8, agri: 5.3,
    }),
  },
  {
    year: 2020,
    totalAvgWageYuan: 57727,
    totalNominalGrowthPct: 7.7,
    totalRealGrowthPct: 5.3,
    sectors: buildEntries({
      finance: 11.2, it: 10.5, health: 9.1, sci: 8.8, mfg: 8.4,
      mining: 8.1, transport: 7.5, power: 7.3, wholesale: 7.2, constr: 6.9,
      edu: 6.4, leasing: 6.1, water: 5.9, realty: 5.6, agri: 5.4,
      culture: 3.1, hotel: 1.8,
    }),
  },
  {
    year: 2021,
    totalAvgWageYuan: 62884,
    totalNominalGrowthPct: 8.9,
    totalRealGrowthPct: 7.8,
    sectors: buildEntries({
      mining: 12.6, it: 11.8, finance: 11.1, sci: 10.4, mfg: 9.6,
      transport: 9.1, wholesale: 8.9, power: 8.5, culture: 8.2, health: 8.0,
      constr: 7.8, edu: 7.4, hotel: 7.1, leasing: 6.9, water: 6.3,
      agri: 5.8, realty: 5.2,
    }),
  },
  {
    year: 2022,
    totalAvgWageYuan: 65237,
    totalNominalGrowthPct: 3.7,
    totalRealGrowthPct: 1.7,
    sectors: buildEntries({
      mining: 8.9, it: 7.9, finance: 7.2, power: 5.6, sci: 5.4,
      health: 4.8, mfg: 4.5, agri: 4.2, transport: 3.9, wholesale: 3.6,
      edu: 3.2, water: 2.8, leasing: 2.4, constr: 1.9, culture: 1.2,
      hotel: 0.4, realty: -2.1,
    }),
  },
  {
    year: 2023,
    totalAvgWageYuan: 68340,
    totalNominalGrowthPct: 4.8,
    totalRealGrowthPct: 4.5,
    sectors: buildEntries({
      finance: 10.2, transport: 7.8, hotel: 7.4, mining: 6.6, culture: 6.1,
      it: 5.9, sci: 5.3, wholesale: 5.1, mfg: 4.9, health: 4.7,
      agri: 4.5, power: 4.4, edu: 4.1, leasing: 3.8, water: 3.4,
      constr: 2.9, realty: -1.4,
    }),
  },
  {
    year: 2024,
    totalAvgWageYuan: 69476,
    totalNominalGrowthPct: 1.7,
    totalRealGrowthPct: null,
    noteZh: '注：受五经普后大量小微企业纳入统计口径影响，2024年私营名义增速1.7%（可比口径增长4.0%）。',
    noteTw: '註：受五經普後大量小微企業納入統計口徑影響，2024年私營名義增速1.7%（可比口徑增長4.0%）。',
    sectors: buildEntries(
      {
        finance: 8.4, wholesale: 5.3, hotel: 4.8, agri: 4.4, leasing: 3.1,
        constr: 2.6, edu: 2.1, culture: 1.9, sci: 1.6, health: 1.3,
        water: 0.9, mining: 0.5, transport: -0.1, mfg: -0.4, power: -1.9,
        realty: -3.2, it: -4.7,
      },
      {
        finance: 135339, it: 123193, sci: 82387, mining: 76010, health: 75287,
        mfg: 71467, leasing: 69214, transport: 67973, wholesale: 67059,
        constr: 65494, power: 63574, edu: 60719, realty: 55979, hotel: 54042,
        agri: 46433,
      }
    ),
  },
  {
    year: 2025,
    totalAvgWageYuan: 71590,
    totalNominalGrowthPct: 3.0,
    totalRealGrowthPct: 2.9,
    noteZh: '注：2025年为国家统计局最新已公布年度（次年5月左右发布新一年度数据）。',
    noteTw: '註：2025年為國家統計局最新已公布年度（次年5月左右發布新一年度數據）。',
    sectors: buildEntries(
      {
        transport: 7.6, mfg: 6.4, edu: 5.3, power: 4.5, mining: 4.2,
        it: 4.0, finance: 3.8, wholesale: 3.8, culture: 3.8, hotel: 2.0,
        sci: 1.4, constr: 1.2, water: 1.1, health: 0.5, agri: 0.3,
        leasing: -0.4, realty: -4.7,
      },
      {
        finance: 140451, it: 128166, sci: 83560, mining: 79169, mfg: 76055,
        health: 75631, transport: 74510, wholesale: 69607, leasing: 68919,
        power: 66435, constr: 66275, edu: 63908, culture: 61200, hotel: 55123,
        realty: 53338, water: 49527, agri: 46552,
      }
    ),
  },
];

export function mergePrivateWageDatasets(
  livePayload: PrivateWageLivePayload | null
): PrivateWageYearDataset[] {
  const byYear = new Map<number, PrivateWageYearDataset>();
  for (const row of PRIVATE_WAGE_BASELINES) {
    byYear.set(row.year, row);
  }
  if (livePayload?.updates && livePayload.updates.length > 0) {
    for (const upd of livePayload.updates) {
      if (upd.year >= 2016 && Number.isFinite(upd.totalNominalGrowthPct)) {
        const existing = byYear.get(upd.year);
        byYear.set(upd.year, {
          ...(existing || upd),
          ...upd,
          sectors: upd.sectors.length >= 6 ? upd.sectors : existing?.sectors || upd.sectors,
          isLive: true,
        });
      }
    }
  }
  return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
}

export function loadCachedPrivateWageLive(): PrivateWageLivePayload | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PrivateWageLivePayload;
      if (parsed && Array.isArray(parsed.updates)) {
        return parsed;
      }
    }
  } catch {}
  return null;
}

export async function fetchLivePrivateWageData(
  forceRefresh: boolean = false
): Promise<PrivateWageLivePayload | null> {
  try {
    const res = await fetch(`/api/macro/private-wages${forceRefresh ? '?force=1' : ''}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as PrivateWageLivePayload;
      if (data && data.ok) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data));
        } catch {}
        return data;
      }
    }
  } catch {}
  return loadCachedPrivateWageLive();
}
