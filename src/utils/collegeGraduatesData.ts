export type GraduatePhaseId = 'climbing' | 'plateau' | 'retreat' | 'decline';

export interface CollegeGraduateYearPoint {
  year: number;
  graduatesWan: number; // 万人
  isActual: boolean; // true = 教育部官方已公布/2026官方预计, false = 出生人口队列推算
  phaseId: GraduatePhaseId;
  birthYearRef: number; // 对应约22年前出生人口年份
  milestoneZh?: string;
  milestoneTw?: string;
  milestoneEn?: string;
}

export interface GraduatePhaseMeta {
  id: GraduatePhaseId;
  startYear: number;
  endYear: number;
  anchorYear: number; // 点击阶段卡片时定位的重点年份
  labelZh: string;
  labelTw: string;
  labelEn: string;
  rangeLabel: string;
  summaryZh: string;
  summaryTw: string;
  summaryEn: string;
  accentHex: string;
  bandLightOpacity: number;
}

export const GRADUATE_PHASES: GraduatePhaseMeta[] = [
  {
    id: 'climbing',
    startYear: 2016,
    endYear: 2031,
    anchorYear: 2026,
    labelZh: '攀升期',
    labelTw: '攀升期',
    labelEn: 'Climbing',
    rangeLabel: '2016–2031',
    summaryZh: '规模由765万持续攀升至约1446万，受扩招与高等教育毛入学率提升驱动，2022年首次破千万，就业供给增量压力持续偏高。',
    summaryTw: '規模由765萬持續攀升至約1446萬，受擴招與高等教育毛入學率提升驅動，2022年首次破千萬，就業供給增量壓力持續偏高。',
    summaryEn: 'Rises steadily from 7.65M to ~14.46M on higher-ed expansion and enrollment gains, crossing 10M in 2022.',
    accentHex: '#0EA5E9',
    bandLightOpacity: 0.08,
  },
  {
    id: 'plateau',
    startYear: 2032,
    endYear: 2038,
    anchorYear: 2038,
    labelZh: '平台期',
    labelTw: '平台期',
    labelEn: 'Plateau',
    rangeLabel: '2032–2038',
    summaryZh: '维持1468万—1545万历史高位平台；2016年全面二孩出生高峰（1786万）传导至2038年触及约1545万绝对峰值。',
    summaryTw: '維持1468萬—1545萬歷史高位平台；2016年全面二孩出生高峰（1786萬）傳導至2038年觸及約1545萬絕對峰值。',
    summaryEn: 'Holds an elevated plateau of 14.7M–15.5M; the 2016 baby boom (17.86M births) peaks near 15.45M in 2038.',
    accentHex: '#D97706',
    bandLightOpacity: 0.11,
  },
  {
    id: 'retreat',
    startYear: 2039,
    endYear: 2041,
    anchorYear: 2040,
    labelZh: '回落期',
    labelTw: '回落期',
    labelEn: 'Retreat',
    rangeLabel: '2039–2041',
    summaryZh: '跨越2038年拐点后迎来方向性回落，对应2017—2019年出生人口逐年下台阶，年度规模由1518万回落至约1358万。',
    summaryTw: '跨越2038年拐點後迎來方向性回落，對應2017—2019年出生人口逐年下台階，年度規模由1518萬回落至約1358萬。',
    summaryEn: 'Turns lower past the 2038 inflection as 2017–2019 birth declines pull annual supply back toward 13.6M.',
    accentHex: '#8B5CF6',
    bandLightOpacity: 0.09,
  },
  {
    id: 'decline',
    startYear: 2042,
    endYear: 2050,
    anchorYear: 2047,
    labelZh: '下滑期',
    labelTw: '下滑期',
    labelEn: 'Decline',
    rangeLabel: '2042–2050',
    summaryZh: '2020年后出生人口骤降及2025年跌破800万逐层传导（2046年受龙年效应微幅翘尾），2050年或回落至775万左右，青年劳动力转向结构性稀缺。',
    summaryTw: '2020年後出生人口驟降及2025年跌破800萬逐層傳導（2046年受龍年效應微幅翹尾），2050年或回落至775萬左右，青年勞動力轉向結構性稀缺。',
    summaryEn: 'Steep contraction as post-2020 sub-10M cohorts graduate (brief 2046 Dragon-Year uptick), nearing ~7.75M by 2050.',
    accentHex: '#E11D48',
    bandLightOpacity: 0.08,
  },
];

export const GRADUATE_PHASE_MAP: Record<GraduatePhaseId, GraduatePhaseMeta> = {
  climbing: GRADUATE_PHASES[0],
  plateau: GRADUATE_PHASES[1],
  retreat: GRADUATE_PHASES[2],
  decline: GRADUATE_PHASES[3],
};

function resolvePhase(year: number): GraduatePhaseId {
  if (year <= 2031) return 'climbing';
  if (year <= 2038) return 'plateau';
  if (year <= 2041) return 'retreat';
  return 'decline';
}

const RAW_GRADUATES: Array<{
  year: number;
  graduatesWan: number;
  isActual: boolean;
  milestoneZh?: string;
  milestoneTw?: string;
  milestoneEn?: string;
}> = [
  // 教育部官方历年数据 (2016–2026)
  { year: 2016, graduatesWan: 765, isActual: true },
  { year: 2017, graduatesWan: 795, isActual: true },
  { year: 2018, graduatesWan: 820, isActual: true },
  { year: 2019, graduatesWan: 834, isActual: true },
  { year: 2020, graduatesWan: 874, isActual: true },
  { year: 2021, graduatesWan: 909, isActual: true },
  {
    year: 2022,
    graduatesWan: 1076,
    isActual: true,
    milestoneZh: '首次破千万',
    milestoneTw: '首次破千萬',
    milestoneEn: '>10M',
  },
  { year: 2023, graduatesWan: 1158, isActual: true },
  { year: 2024, graduatesWan: 1179, isActual: true },
  { year: 2025, graduatesWan: 1222, isActual: true },
  {
    year: 2026,
    graduatesWan: 1270,
    isActual: true,
    milestoneZh: '2026年 1270万',
    milestoneTw: '2026年 1270萬',
    milestoneEn: '2026: 12.70M',
  },
  // 基于国家统计局出生人口队列（滞后约22年）与高等教育升学率推算 (2027–2050)
  { year: 2027, graduatesWan: 1305, isActual: false },
  { year: 2028, graduatesWan: 1342, isActual: false },
  { year: 2029, graduatesWan: 1378, isActual: false },
  { year: 2030, graduatesWan: 1412, isActual: false },
  { year: 2031, graduatesWan: 1446, isActual: false },
  { year: 2032, graduatesWan: 1468, isActual: false },
  { year: 2033, graduatesWan: 1485, isActual: false },
  { year: 2034, graduatesWan: 1498, isActual: false },
  { year: 2035, graduatesWan: 1512, isActual: false },
  { year: 2036, graduatesWan: 1528, isActual: false },
  { year: 2037, graduatesWan: 1536, isActual: false },
  {
    year: 2038,
    graduatesWan: 1545,
    isActual: false,
    milestoneZh: '历史峰值 1545万',
    milestoneTw: '歷史峰值 1545萬',
    milestoneEn: 'Peak 15.45M',
  },
  { year: 2039, graduatesWan: 1518, isActual: false },
  { year: 2040, graduatesWan: 1430, isActual: false },
  { year: 2041, graduatesWan: 1358, isActual: false },
  {
    year: 2042,
    graduatesWan: 1162,
    isActual: false,
    milestoneZh: '加速下滑拐点',
    milestoneTw: '加速下滑拐點',
    milestoneEn: 'Steep drop',
  },
  { year: 2043, graduatesWan: 1055, isActual: false },
  { year: 2044, graduatesWan: 968, isActual: false },
  { year: 2045, graduatesWan: 924, isActual: false },
  { year: 2046, graduatesWan: 968, isActual: false }, // 2024龙年出生小高峰(954万)映射
  { year: 2047, graduatesWan: 838, isActual: false }, // 2025出生人口792万映射
  { year: 2048, graduatesWan: 818, isActual: false },
  { year: 2049, graduatesWan: 796, isActual: false },
  {
    year: 2050,
    graduatesWan: 775,
    isActual: false,
    milestoneZh: '约775万',
    milestoneTw: '約775萬',
    milestoneEn: '~7.75M',
  },
];

export const COLLEGE_GRADUATES_SERIES: CollegeGraduateYearPoint[] = RAW_GRADUATES.map((row) => ({
  ...row,
  phaseId: resolvePhase(row.year),
  birthYearRef: row.year - 22,
}));

export const COLLEGE_GRADUATES_OVERVIEW_NOTE = {
  zh: '整体呈“前高后低、排浪达峰”倒U型周期：2038年前后为未来30年高校毕业生就业压力最高点，2042年后随出生人口断层大幅缓解并转向高校学位优化与人才竞争。',
  tw: '整體呈「前高後低、排浪達峰」倒U型週期：2038年前後為未來30年高校畢業生就業壓力最高點，2042年後隨出生人口斷層大幅緩解並轉向高校學位優化與人才競爭。',
  en: 'Overall inverted-U demographic wave: graduate supply peaks around 2038 before easing sharply after 2042 into structural talent scarcity.',
};
