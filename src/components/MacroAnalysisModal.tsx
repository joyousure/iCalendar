import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  MacroIndicator,
  HouseholdLoanSubIndicator,
  HOUSEHOLD_LOAN_SUB_INDICATORS,
  MacroChartSeries,
  MacroTimeframeKey,
  MatrixSiblingPeer,
  fetchLiveMacroIndicators,
  fetchMacroChartSeries,
  formatMacroChangeMoM,
  formatMacroDisplaySource,
  getHouseholdLoanLatestMeta,
  syncLiveHouseholdLoanSheet,
} from '../utils/financeService';
import { getExtraLabels, isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';
import type { MacroComparisonMode } from './MacroComparisonModal';
import { HouseholdMonthlyChangeModal } from './HouseholdMonthlyChangeModal';
import { ConsumptionExpenditureModal } from './ConsumptionExpenditureModal';
import { RetailContributionModal } from './RetailContributionModal';
import { MajorBondYieldsModal } from './MajorBondYieldsModal';
import { PrivateInvShareModal } from './PrivateInvShareModal';
import { OnlineRetailCategoriesModal } from './OnlineRetailCategoriesModal';
import { SecondHandHomePrice70Modal } from './SecondHandHomePrice70Modal';
import { ResaleBreadth70Modal } from './ResaleBreadth70Modal';
import { IndustrialReceivablesModal } from './IndustrialReceivablesModal';
import { FranchiseProfitModal } from './FranchiseProfitModal';
import { YouthUnemploymentModal } from './YouthUnemploymentModal';
import { UnemploymentBreakdownModal } from './UnemploymentBreakdownModal';
import { IndustrialProfitModal } from './IndustrialProfitModal';
import { BankNimModal } from './BankNimModal';
import { LprPricingModal } from './LprPricingModal';
import { CollegeGraduatesModal } from './CollegeGraduatesModal';
import { PrivateWageGrowthModal } from './PrivateWageGrowthModal';
import { PmiPanoramaModal } from './PmiPanoramaModal';

export type MacroTaxTargetTab = 'personal' | 'self' | 'enterprise' | 'customs';

const TAX_TAB_TO_LEGACY: Record<
  MacroTaxTargetTab,
  'individual' | 'self_employed' | 'boss' | 'cross_border'
> = {
  personal: 'individual',
  self: 'self_employed',
  enterprise: 'boss',
  customs: 'cross_border',
};

interface MacroAnalysisModalProps {
  indicator: MacroIndicator | null;
  language: Language;
  onClose: () => void;
  onRefreshMacro?: () => void;
  onOpenComparison?: (mode: MacroComparisonMode) => void;
  onOpenHouseholdLoans?: () => void;
  onNavigateToTaxCustoms?: (targetTab: MacroTaxTargetTab) => void;
  unpublishedNotice?: string;
  siblingPeers?: MatrixSiblingPeer[];
  onSelectSibling?: (rowId: string) => void;
  isNested?: boolean;
  zIndexClass?: string;
  suspendBackLayer?: boolean;
  backPriority?: number;
}

const MACRO_TIMEFRAMES: MacroTimeframeKey[] = ['6M', '1Y', '2Y', '5Y', 'MAX'];

interface MacroCopy {
  latestReading: string;
  momChange: string;
  yoyChange: string;
  periodHigh: string;
  periodLow: string;
  periodAvg: string;
  publishDateLabel: string;
  publishPeriod: string;
  sourceLabel: string;
  periodStartRef: string;
  unitPctPts: string;
  tfLabels: Record<MacroTimeframeKey, string>;
  periodContext: Record<MacroTimeframeKey, string>;
}

function getMacroCopy(language: Language, uiAllTime: string): MacroCopy {
  const isZh = isChineseLocale(language);
  if (language === 'zh-TW') {
    return {
      latestReading: '最新讀數',
      momChange: '環比變動',
      yoyChange: '同比變動',
      periodHigh: '區間最高',
      periodLow: '區間最低',
      periodAvg: '區間均值',
      publishDateLabel: '公布日期',
      publishPeriod: '統計週期',
      sourceLabel: '數據來源',
      periodStartRef: '期初基準',
      unitPctPts: '百分點',
      tfLabels: { '6M': '6個月', '1Y': '1年', '2Y': '2年', '5Y': '5年', MAX: '全部' },
      periodContext: { '6M': '近6個月', '1Y': '近1年', '2Y': '近2年', '5Y': '近5年', MAX: uiAllTime },
    };
  }
  if (isZh) {
    return {
      latestReading: '最新读数',
      momChange: '环比变化',
      yoyChange: '同比变化',
      periodHigh: '区间最高',
      periodLow: '区间最低',
      periodAvg: '区间均值',
      publishDateLabel: '公布日期',
      publishPeriod: '统计周期',
      sourceLabel: '发布机构',
      periodStartRef: '期初基准',
      unitPctPts: '百分点',
      tfLabels: { '6M': '6个月', '1Y': '1年', '2Y': '2年', '5Y': '5年', MAX: '全部' },
      periodContext: { '6M': '近6个月', '1Y': '近1年', '2Y': '近2年', '5Y': '近5年', MAX: uiAllTime },
    };
  }
  if (language === 'ja') {
    return {
      latestReading: '最新値',
      momChange: '前月比',
      yoyChange: '前年比',
      periodHigh: '期間高値',
      periodLow: '期間安値',
      periodAvg: '期間平均',
      publishDateLabel: '公表日',
      publishPeriod: '統計月',
      sourceLabel: '公表元',
      periodStartRef: '期初基準',
      unitPctPts: 'pt',
      tfLabels: { '6M': '6ヶ月', '1Y': '1年', '2Y': '2年', '5Y': '5年', MAX: 'すべて' },
      periodContext: { '6M': '過去6ヶ月', '1Y': '過去1年', '2Y': '過去2年', '5Y': '過去5年', MAX: uiAllTime },
    };
  }
  if (language === 'ko') {
    return {
      latestReading: '최신 수치',
      momChange: '전월 대비',
      yoyChange: '전년 대비',
      periodHigh: '기간 최고',
      periodLow: '기간 최저',
      periodAvg: '기간 평균',
      publishDateLabel: '발표일',
      publishPeriod: '통계 기간',
      sourceLabel: '발표 기관',
      periodStartRef: '기초 기준',
      unitPctPts: 'pt',
      tfLabels: { '6M': '6개월', '1Y': '1년', '2Y': '2년', '5Y': '5년', MAX: '전체' },
      periodContext: { '6M': '최근 6개월', '1Y': '최근 1년', '2Y': '최근 2년', '5Y': '최근 5년', MAX: uiAllTime },
    };
  }
  if (language === 'fr') {
    return {
      latestReading: 'Dernière valeur',
      momChange: 'Var. mensuelle',
      yoyChange: 'Var. annuelle',
      periodHigh: 'Plus haut',
      periodLow: 'Plus bas',
      periodAvg: 'Moyenne',
      publishDateLabel: 'Date de pub.',
      publishPeriod: 'Période',
      sourceLabel: 'Source',
      periodStartRef: 'Début',
      unitPctPts: 'pts',
      tfLabels: { '6M': '6M', '1Y': '1A', '2Y': '2A', '5Y': '5A', MAX: 'MAX' },
      periodContext: { '6M': '6 derniers mois', '1Y': '1 an', '2Y': '2 ans', '5Y': '5 ans', MAX: uiAllTime },
    };
  }
  if (language === 'ru') {
    return {
      latestReading: 'Последнее знач.',
      momChange: 'М/м изм.',
      yoyChange: 'Г/г изм.',
      periodHigh: 'Макс. периода',
      periodLow: 'Мин. периода',
      periodAvg: 'Среднее',
      publishDateLabel: 'Дата публ.',
      publishPeriod: 'Период',
      sourceLabel: 'Источник',
      periodStartRef: 'Начало',
      unitPctPts: 'п.п.',
      tfLabels: { '6M': '6М', '1Y': '1Г', '2Y': '2Г', '5Y': '5Л', MAX: 'ВСЁ' },
      periodContext: { '6M': 'За 6 мес.', '1Y': 'За 1 год', '2Y': 'За 2 года', '5Y': 'За 5 лет', MAX: uiAllTime },
    };
  }
  if (language === 'fa') {
    return {
      latestReading: 'آخرین مقدار',
      momChange: 'تغییر ماهانه',
      yoyChange: 'تغییر سالانه',
      periodHigh: 'بیشینه دوره',
      periodLow: 'کمینه دوره',
      periodAvg: 'میانگین دوره',
      publishDateLabel: 'تاریخ انتشار',
      publishPeriod: 'دوره آماری',
      sourceLabel: 'منبع',
      periodStartRef: 'شروع دوره',
      unitPctPts: 'واحد',
      tfLabels: { '6M': '۶م', '1Y': '۱س', '2Y': '۲س', '5Y': '۵س', MAX: 'کل' },
      periodContext: { '6M': '۶ ماه اخیر', '1Y': '۱ سال اخیر', '2Y': '۲ سال اخیر', '5Y': '۵ سال اخیر', MAX: uiAllTime },
    };
  }
  if (language === 'mn') {
    return {
      latestReading: 'Сүүлийн утга',
      momChange: 'Сарын өөрчлөлт',
      yoyChange: 'Жилийн өөрчлөлт',
      periodHigh: 'Дээд утга',
      periodLow: 'Доод утга',
      periodAvg: 'Дундаж',
      publishDateLabel: 'Нийтэлсэн',
      publishPeriod: 'Хугацаа',
      sourceLabel: 'Эх сурвалж',
      periodStartRef: 'Эхлэл',
      unitPctPts: 'нэгж',
      tfLabels: { '6M': '6С', '1Y': '1Ж', '2Y': '2Ж', '5Y': '5Ж', MAX: 'БҮХ' },
      periodContext: { '6M': 'Сүүлийн 6 сар', '1Y': 'Сүүлийн 1 жил', '2Y': 'Сүүлийн 2 жил', '5Y': 'Сүүлийн 5 жил', MAX: uiAllTime },
    };
  }
  if (language === 'ug') {
    return {
      latestReading: 'ئەڭ يېڭى قىممەت',
      momChange: 'ئايلىق ئۆزگىرىش',
      yoyChange: 'يىللىق ئۆزگىرىش',
      periodHigh: 'ئەڭ يۇقىرى',
      periodLow: 'ئەڭ تۆۋەن',
      periodAvg: 'ئوتتۇرىچە',
      publishDateLabel: 'ئېلان ۋاقتى',
      publishPeriod: 'ئىستاتىستىكا دەۋرى',
      sourceLabel: 'مەنبە',
      periodStartRef: 'باشلىنىش',
      unitPctPts: 'پىرسەنت نۇقتىسى',
      tfLabels: { '6M': '6 ئاي', '1Y': '1 يىل', '2Y': '2 يىل', '5Y': '5 يىل', MAX: 'ھەممىسى' },
      periodContext: { '6M': 'يېقىنقى 6 ئاي', '1Y': 'يېقىنقى 1 يىل', '2Y': 'يېقىنقى 2 يىل', '5Y': 'يېقىنقى 5 يىل', MAX: uiAllTime },
    };
  }
  return {
    latestReading: 'Latest Reading',
    momChange: 'MoM Change',
    yoyChange: 'YoY Change',
    periodHigh: 'Period High',
    periodLow: 'Period Low',
    periodAvg: 'Period Avg',
    publishDateLabel: 'Release Date',
    publishPeriod: 'Stat Period',
    sourceLabel: 'Source',
    periodStartRef: 'Period Start',
    unitPctPts: 'pts',
    tfLabels: { '6M': '6M', '1Y': '1Y', '2Y': '2Y', '5Y': '5Y', MAX: 'MAX' },
    periodContext: { '6M': 'Past 6M', '1Y': 'Past 1Y', '2Y': 'Past 2Y', '5Y': 'Past 5Y', MAX: uiAllTime },
  };
}

function buildMacroTaxMapping(
  indicator: MacroIndicator,
  isUp: boolean,
  language: Language
): { targetTab: MacroTaxTargetTab; badge: string; hint: string } {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const key = `${indicator.id} ${indicator.code} ${indicator.officialName}`.toLowerCase();

  if (/(export|import|trade|fx|usd|cny|rmb|customs|出口|进口|貿易|贸易|汇率|匯率|关税|關稅)/.test(key)) {
    return {
      targetTab: 'customs',
      badge: isTw ? '關務退稅' : isZh ? '关务退税' : 'Customs',
      hint: isUp
        ? isTw
          ? '出口高增期：核對 RCEP 原產地降稅與出口退稅單證備案，鎖定政策紅利。'
          : isZh
          ? '出口高增期：核对 RCEP 原产地降税与出口退税单证备案，锁定政策红利。'
          : 'Export uptrend: check RCEP origin rules & export VAT rebate filing.'
        : isTw
        ? '外貿匯率波動期：測算保稅核銷與完稅成本，做好匯率計徵與單證合規。'
        : isZh
        ? '外贸汇率波动期：测算保税核销与完税成本，做好汇率计征与单证合规。'
        : 'Trade/FX pressure: review bonded reconciliation & customs duty costs.',
    };
  }

  if (['ppi', 'pmi', 'ind_va', 'priv_inv'].includes(indicator.id)) {
    return {
      targetTab: 'enterprise',
      badge: isTw ? '企業減稅' : isZh ? '企业减税' : 'Enterprise',
      hint: isUp
        ? isTw
          ? '製造業景氣修復：統籌先進製造加計抵減與薪酬分紅結構優化。'
          : isZh
          ? '制造业景气修复：统筹先进制造加计抵减与薪酬分红结构优化。'
          : 'Manufacturing rebound: optimize VAT super-credit & comp/dividend mix.'
        : isTw
        ? 'PPI/製造業承壓期：善用研發費用加計扣除與增值稅留抵退稅窗口。'
        : isZh
        ? 'PPI/制造业承压期：善用研发费用加计扣除与增值税留抵退税窗口。'
        : 'PPI/PMI pressure: leverage R&D super-deduction & VAT credit refund.',
    };
  }

  if (indicator.id === 'rscg') {
    return {
      targetTab: 'self',
      badge: isTw ? '個體免徵' : isZh ? '个体免征' : 'Self-Employed',
      hint: isUp
        ? isTw
          ? '消費回暖期：監控季銷 30 萬免徵紅線，合理規劃普專票開具結構。'
          : isZh
          ? '消费回暖期：监控季销 30 万免征红线，合理规划普专票开具结构。'
          : 'Retail recovery: track ¥300k quarterly VAT threshold & invoice mix.'
        : isTw
        ? '零售承壓期：優先用足小規模季度 30 萬普票免稅政策，緩釋現金流壓力。'
        : isZh
        ? '零售承压期：优先用足小规模季度 30 万普票免税政策，缓释现金流压力。'
        : 'Retail softness: use ¥300k small-scale VAT exemption to protect cash.',
    };
  }

  if (
    indicator.id === 'cpi' ||
    indicator.id === 'home_sales' ||
    indicator.id === 'urban_unemp' ||
    indicator.id.startsWith('hh_')
  ) {
    return {
      targetTab: 'personal',
      badge: isTw ? '個稅扣除' : isZh ? '个税扣除' : 'Personal Tax',
      hint: isUp
        ? isTw
          ? '居民收支邊際回升：測算年終獎單獨計稅與併入綜合所得，避開跳檔斷層。'
          : isZh
          ? '居民收支边际回升：测算年终奖单独计税与并入综合所得，避开跳档断层。'
          : 'Rising activity: compare bonus tax regimes to avoid bracket traps.'
        : isTw
        ? '生活與就業承壓期：復核房貸/子女/養老專項附加扣除，直接增厚到手現金。'
        : isZh
        ? '生活与就业承压期：复核房贷/子女/养老专项附加扣除，直接增厚到手现金。'
        : 'Household pressure: review special tax deductions to boost net cash.',
    };
  }

  if (indicator.id === 'tsf' || indicator.id === 'cn10y' || indicator.id === 'us10y') {
    return isUp
      ? {
          targetTab: 'enterprise',
          badge: isTw ? '企業結構' : isZh ? '企业结构' : 'Enterprise',
          hint: isTw
            ? '利率/社融上行期：對比小微所得稅優惠與成本票據管理，穩住淨現金流。'
            : isZh
            ? '利率/社融上行期：对比小微所得税优惠与成本票据管理，稳住净现金流。'
            : 'Tighter credit/yields: align small-biz tax breaks & invoice compliance.',
        }
      : {
          targetTab: 'personal',
          badge: isTw ? '存貸節稅' : isZh ? '存贷节税' : 'Personal Tax',
          hint: isTw
            ? '低利率寬鬆窗口：同步檢視房貸利息抵扣與年終獎分拆節稅方案。'
            : isZh
            ? '低利率宽松窗口：同步检视房贷利息抵扣与年终奖分拆节税方案。'
            : 'Low-rate window: review mortgage interest deduction & bonus split.',
        };
  }

  return {
    targetTab: 'enterprise',
    badge: isTw ? '合規測算' : isZh ? '合规测算' : 'Tax & Customs',
    hint: isTw
      ? '結合當前宏觀週期，一鍵對比 2026 所得稅、增值稅與關務合規方案。'
      : isZh
      ? '结合当前宏观周期，一键对比 2026 所得税、增值税与关务合规方案。'
      : 'Map this macro cycle to 2026 tax & customs optimization calculators.',
  };
}

export const MacroAnalysisModal: React.FC<MacroAnalysisModalProps> = ({
  indicator,
  language,
  onClose,
  onRefreshMacro,
  onOpenComparison,
  onOpenHouseholdLoans,
  onNavigateToTaxCustoms,
  unpublishedNotice,
  siblingPeers,
  onSelectSibling,
  isNested = false,
  zIndexClass,
  suspendBackLayer = false,
  backPriority,
}) => {
  const ui = getExtraLabels(language);
  const isZh = isChineseLocale(language);
  const isRtl = isRtlLanguage(language);
  const marketPalette = useMarketColorPalette(language);
  const copy = useMemo(() => getMacroCopy(language, ui.gfAllTime), [language, ui.gfAllTime]);

  const [timeframe, setTimeframe] = useState<MacroTimeframeKey>('2Y');
  const [series, setSeries] = useState<MacroChartSeries | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [showMonthlyChange, setShowMonthlyChange] = useState(false);
  const [showConsumptionExp, setShowConsumptionExp] = useState(false);
  const [showRetailContrib, setShowRetailContrib] = useState(false);
  const [showMajorBondYields, setShowMajorBondYields] = useState(false);
  const [showPrivInvShare, setShowPrivInvShare] = useState(false);
  const [showOnlineRetailCats, setShowOnlineRetailCats] = useState(false);
  const [housePrice70Kind, setHousePrice70Kind] = useState<'new' | 'resale' | null>(null);
  const [showResaleBreadth, setShowResaleBreadth] = useState(false);
  const [showReceivables, setShowReceivables] = useState(false);
  const [showIndProfit, setShowIndProfit] = useState(false);
  const [showFranchiseProfit, setShowFranchiseProfit] = useState(false);
  const [showYouthUnemp, setShowYouthUnemp] = useState(false);
  const [showUnempBreakdown, setShowUnempBreakdown] = useState(false);
  const [showBankNim, setShowBankNim] = useState(false);
  const [showLprPricing, setShowLprPricing] = useState(false);
  const [showCollegeGrads, setShowCollegeGrads] = useState(false);
  const [showPrivateWages, setShowPrivateWages] = useState(false);
  const [showPmiPanorama, setShowPmiPanorama] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [capsuleMode, setCapsuleMode] = useState<'macro' | 'tax'>('macro');
  const [viewpointIdx, setViewpointIdx] = useState(0);
  const [isCapsulePaused, setIsCapsulePaused] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeIndicator = useMemo<MacroIndicator | null>(() => {
    void syncTick;
    if (!indicator) return null;
    if (indicator.id.startsWith('hh_')) {
      const liveSub = HOUSEHOLD_LOAN_SUB_INDICATORS.find((h) => h.id === indicator.id);
      if (liveSub) {
        return {
          ...indicator,
          ...liveSub,
        };
      }
    }
    return indicator;
  }, [indicator, syncTick]);

  const hhLatestMonth = useMemo(() => {
    void syncTick;
    return getHouseholdLoanLatestMeta().month;
  }, [syncTick]);

  useEffect(() => {
    if (!indicator) return;
    setTimeframe(indicator.id.startsWith('hh_') ? 'MAX' : '2Y');
    setHoverIdx(null);
    setShowDisclaimer(false);
    setShowMonthlyChange(false);
    setShowConsumptionExp(false);
    setShowRetailContrib(false);
    setShowMajorBondYields(false);
    setShowPrivInvShare(false);
    setShowOnlineRetailCats(false);
    setHousePrice70Kind(null);
    setShowResaleBreadth(false);
    setShowReceivables(false);
    setShowFranchiseProfit(false);
    setShowYouthUnemp(false);
    setShowUnempBreakdown(false);
    setShowBankNim(false);
    setShowLprPricing(false);
    setShowCollegeGrads(false);
    setShowPrivateWages(false);
    setShowPmiPanorama(false);
    setViewpointIdx(0);
    setIsCapsulePaused(false);
    if (indicator.id.startsWith('hh_')) {
      let active = true;
      void syncLiveHouseholdLoanSheet(false).then(() => {
        if (active) setSyncTick((n) => n + 1);
      });
      return () => {
        active = false;
      };
    }
  }, [indicator?.id]);

  useEffect(() => {
    if (!activeIndicator) return;
    let active = true;
    setIsLoading(true);
    fetchMacroChartSeries(activeIndicator, timeframe, true)
      .then((res) => {
        if (active) setSeries(res);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeIndicator, timeframe, syncTick]);

  const handleSyncLive = async () => {
    setIsLoading(true);
    try {
      await Promise.all([
        fetchLiveMacroIndicators(true),
        activeIndicator?.id.startsWith('hh_') ? syncLiveHouseholdLoanSheet(true) : Promise.resolve(null),
      ]);
      setSyncTick((n) => n + 1);
      onRefreshMacro?.();
    } finally {
      setIsLoading(false);
    }
  };

  const unregisterBackSync = useSystemBackLayer(
    Boolean(activeIndicator) && !suspendBackLayer,
    onClose,
    backPriority ?? (isNested ? BACK_PRIORITY.INNER_OVERLAY : BACK_PRIORITY.NESTED_MODAL),
    'macro-analysis-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const macroViewpoints = useMemo<string[]>(() => {
    if (!activeIndicator) return [];
    const tw = language === 'zh-TW';
    const items: string[] = [];
    const cleanSummary = (activeIndicator.summary || '').replace(/\s+/g, ' ').trim();
    if (cleanSummary) {
      const firstSentence = cleanSummary.split(/[。！？；;.!?]/)[0]?.trim();
      items.push(firstSentence && firstSentence.length >= 6 ? firstSentence : cleanSummary);
    }
    const pulse = tw
      ? `最新 ${activeIndicator.latestVal} · 同比 ${activeIndicator.changeYoY} · 狀態「${activeIndicator.statusTag}」`
      : isZh
      ? `最新 ${activeIndicator.latestVal} · 同比 ${activeIndicator.changeYoY} · 状态「${activeIndicator.statusTag}」`
      : `Latest ${activeIndicator.latestVal} · YoY ${activeIndicator.changeYoY} · ${activeIndicator.statusTag}`;
    items.push(pulse);
    if (series) {
      const delta = series.periodDelta;
      const sign = delta > 0 ? '+' : '';
      const dirLabel =
        delta >= 0
          ? tw
            ? '階段上行修復'
            : isZh
            ? '阶段上行修复'
            : 'Upswing'
          : tw
          ? '階段承壓震盪'
          : isZh
          ? '阶段承压震荡'
          : 'Under pressure';
      items.push(
        tw
          ? `${copy.periodContext[timeframe]}變動 ${sign}${delta.toFixed(activeIndicator.decimals)}${activeIndicator.unit === '%' ? 'pt' : activeIndicator.unit}（${dirLabel}）`
          : isZh
          ? `${copy.periodContext[timeframe]}变动 ${sign}${delta.toFixed(activeIndicator.decimals)}${activeIndicator.unit === '%' ? 'pt' : activeIndicator.unit}（${dirLabel}）`
          : `${copy.periodContext[timeframe]} Δ ${sign}${delta.toFixed(activeIndicator.decimals)}${activeIndicator.unit === '%' ? 'pt' : activeIndicator.unit} (${dirLabel})`
      );
    }
    return items.slice(0, 3);
  }, [activeIndicator, series, timeframe, copy.periodContext, isZh, language]);

  useEffect(() => {
    if (!activeIndicator || capsuleMode !== 'macro' || isCapsulePaused || macroViewpoints.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      setViewpointIdx((prev) => (prev + 1) % macroViewpoints.length);
    }, 4800);
    return () => window.clearInterval(timer);
  }, [activeIndicator, capsuleMode, isCapsulePaused, macroViewpoints.length]);

  const handleStepViewpoint = useCallback(
    (step: -1 | 1) => {
      if (macroViewpoints.length <= 1) return;
      setViewpointIdx((prev) => (prev + step + macroViewpoints.length) % macroViewpoints.length);
    },
    [macroViewpoints.length]
  );

  const handleJumpToTaxCustoms = useCallback(
    (targetTab: MacroTaxTargetTab) => {
      if (onNavigateToTaxCustoms) {
        onNavigateToTaxCustoms(targetTab);
        return;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('navigate-to-tax-customs', {
            detail: { tab: TAX_TAB_TO_LEGACY[targetTab] },
          })
        );
        handleClose();
      }
    },
    [onNavigateToTaxCustoms, handleClose]
  );

  if (!activeIndicator) return null;

  const isRscgYoY = activeIndicator.id === 'rscg';
  const isTsfYoY = activeIndicator.id === 'tsf';
  const isYoYChart = isRscgYoY || isTsfYoY;
  const chartUnit = isYoYChart ? '%' : activeIndicator.unit;
  const chartDecimals = isYoYChart ? 1 : activeIndicator.decimals;
  const chartSigned = isRscgYoY ? true : isTsfYoY ? false : activeIndicator.signed;
  const chartBenchmarkValue = isRscgYoY ? 0 : isTsfYoY ? undefined : activeIndicator.benchmarkValue;
  const chartBenchmarkLabel = isRscgYoY
    ? language === 'zh-TW'
      ? '零增長線'
      : isZh
      ? '零增长线'
      : '0% Baseline'
    : isTsfYoY
    ? undefined
    : activeIndicator.benchmarkLabel;

  const formatMetricValue = (val: number, forceSigned = chartSigned) => {
    const sign = forceSigned && val > 0 ? '+' : '';
    return `${sign}${val.toFixed(chartDecimals)}${chartUnit}`;
  };

  const trillionUnit =
    language === 'zh-TW'
      ? '萬億'
      : isZh
      ? '万亿'
      : language === 'ja'
      ? '兆'
      : language === 'ko'
      ? '조'
      : language === 'ru'
      ? 'трлн'
      : language === 'fa'
      ? 'تریلیون'
      : language === 'mn'
      ? 'их наяд'
      : language === 'ug'
      ? 'تىرىليون'
      : 'T';

  const formatDelta = (delta: number) => {
    const sign = delta > 0 ? '+' : '';
    return `${sign}${delta.toFixed(chartDecimals)}${chartUnit === '%' ? ` ${copy.unitPctPts}` : chartUnit}`;
  };

  const points = series?.points || [];
  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const fallbackYoy = parseFloat(String(activeIndicator.changeYoY || '').replace(/[^0-9.-]/g, ''));
  const defaultLatestNumeric = isYoYChart
    ? Number.isFinite(fallbackYoy)
      ? fallbackYoy
      : isTsfYoY
      ? 7.2
      : 0.4
    : activeIndicator.numericValue;
  const startPointVal = points[0]?.value ?? defaultLatestNumeric;
  const displayNumeric = activePoint ? activePoint.value : (series?.latestValue ?? defaultLatestNumeric);

  const periodDelta = activePoint
    ? Number((activePoint.value - startPointVal).toFixed(chartDecimals))
    : (series?.periodDelta ?? 0);

  const isHouseholdSub = activeIndicator.id.startsWith('hh_');
  const hhAccentHex = isHouseholdSub
    ? (activeIndicator as Partial<HouseholdLoanSubIndicator>).accentHex
    : undefined;
  const isUp = periodDelta >= 0;
  // Strictly follow regional market color convention (red-up/green-down, red-up/blue-down, or green-up/red-down)
  const dirTone = isUp ? marketPalette.up : marketPalette.down;
  const trendTheme = {
    scheme: marketPalette.scheme,
    schemeLabel: marketPalette.schemeLabel,
    strokeHex: dirTone.hex,
    textClass: dirTone.textClass,
    badgeClass: dirTone.badgeClass,
    iconBgClass: dirTone.iconBgClass,
  };
  const strokeColor = hhAccentHex || trendTheme.strokeHex;
  const trendTextClass = trendTheme.textClass;

  // Compact Chart Geometry for single-page fit
  const VB_W = 540;
  const VB_H = 172;
  const PAD_L = 54;
  const PAD_R = isZh ? 84 : 96;
  const PAD_T = 16;
  const PAD_B = 22;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const allVals = points.map((p) => p.value);
  if (typeof chartBenchmarkValue === 'number') {
    allVals.push(chartBenchmarkValue);
  }
  const rawMin = allVals.length > 0 ? Math.min(...allVals) : defaultLatestNumeric - 1;
  const rawMax = allVals.length > 0 ? Math.max(...allVals) : defaultLatestNumeric + 1;
  const rawSpan = Math.max(rawMax - rawMin, Math.abs(defaultLatestNumeric) * 0.05, 0.4);
  const yMin = rawMin - rawSpan * 0.16;
  const yMax = rawMax + rawSpan * 0.16;
  const ySpan = Math.max(yMax - yMin, 0.01);

  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;
  const mapX = (idx: number) =>
    points.length <= 1 ? PAD_L : PAD_L + (idx / (points.length - 1)) * PLOT_W;

  const polylineStr = points
    .map((p, idx) => `${mapX(idx).toFixed(1)},${mapY(p.value).toFixed(1)}`)
    .join(' ');

  const areaPathStr = (() => {
    if (points.length < 2) return '';
    const bottomY = (PAD_T + PLOT_H).toFixed(1);
    const firstX = mapX(0).toFixed(1);
    const lastX = mapX(points.length - 1).toFixed(1);
    const linePts = points
      .map((p, idx) => `L ${mapX(idx).toFixed(1)} ${mapY(p.value).toFixed(1)}`)
      .join(' ');
    return `M ${firstX} ${bottomY} ${linePts} L ${lastX} ${bottomY} Z`;
  })();

  const yTicks = [yMax - ySpan * 0.08, (yMax + yMin) / 2, yMin + ySpan * 0.08];
  const refLineVal =
    typeof chartBenchmarkValue === 'number' ? chartBenchmarkValue : startPointVal;
  const refLineLabel = chartBenchmarkLabel || copy.periodStartRef;
  const refLineY = mapY(refLineVal);
  const showRefLine = refLineY >= PAD_T + 4 && refLineY <= PAD_T + PLOT_H - 4;
  const lastIdx = points.length - 1;
  const midIdx = Math.floor(points.length / 2);

  const handlePointerMove = (clientX: number) => {
    if (!svgRef.current || points.length < 2) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * VB_W;
    let closestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(mapX(i) - relX);
      if (dist < bestDist) {
        bestDist = dist;
        closestIdx = i;
      }
    }
    setHoverIdx(closestIdx);
  };

  const modalContent = (
    <div
      className={`fixed inset-0 ${zIndexClass || (isNested ? 'z-[60]' : 'z-50')} flex items-center justify-center overflow-y-auto landscape:overflow-hidden px-2.5 sm:px-5 pt-[max(1.15rem,calc(env(safe-area-inset-top)+0.6rem))] pb-[max(1.15rem,calc(env(safe-area-inset-bottom)+0.6rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] [@media(max-height:560px)]:py-2.5 [@media(max-height:560px)]:px-3 landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop`}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={activeIndicator.officialName}
        className="econ-modal-cq my-auto landscape:my-0 w-full max-w-xl sm:max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:max-w-[min(96vw,1240px)] max-h-[calc(100dvh-2.4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[min(860px,calc(100dvh-3.2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2.5 sm:p-3.5 lg:p-4 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 sm:gap-2 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
      >
        {/* Top Title Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 landscape:pb-1 border-b border-black/[0.08] dark:border-white/[0.1]">
          <div className="min-w-0">
            <h2 className="econ-modal-title [@media(max-height:560px)]:text-sm font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {activeIndicator.officialName}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] sm:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 landscape:hidden">
              <span className="font-mono tracking-wide">{activeIndicator.code}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{formatMacroDisplaySource(activeIndicator.source)}</span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleSyncLive()}
              disabled={isLoading}
              className="w-8 h-8 sm:w-9 sm:h-9 [@media(max-height:560px)]:w-8 [@media(max-height:560px)]:h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              title={ui.toolRefreshLive}
              aria-label={ui.toolRefreshLive}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton
              onClick={handleClose}
              dataBack={
                !suspendBackLayer &&
                !showMonthlyChange &&
                !showConsumptionExp &&
                !showRetailContrib &&
                !showMajorBondYields &&
                !showPrivInvShare &&
                !showOnlineRetailCats &&
                housePrice70Kind === null &&
                !showResaleBreadth &&
                !showReceivables &&
                !showIndProfit &&
                !showFranchiseProfit &&
                !showYouthUnemp &&
                !showUnempBreakdown &&
                !showBankNim &&
                !showLprPricing &&
                !showCollegeGrads &&
                !showPrivateWages &&
                !showPmiPanorama
              }
              ariaLabel="关闭"
            />
          </div>
        </div>

        {/* Main Compact Card Container (Single-Column Portrait / Container-Query Split Panel) */}
        <div className="econ-split-panel flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-3 lg:p-3.5 landscape:p-2 lg:landscape:p-3.5 flex flex-col justify-between gap-1.5 sm:gap-2 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch overflow-y-auto overscroll-contain landscape:overflow-hidden">
          {/* Left Pane: Hero Readout + Timeframe Switcher + Chart */}
          <div className="econ-split-main min-w-0 flex-1 min-h-0 flex flex-col justify-between gap-1.5 landscape:col-span-6 lg:landscape:col-span-7 landscape:h-full landscape:overflow-hidden">
            {/* Hero Value + Period Delta + Release Date (portrait only; landscape lives inside right pane) */}
            <div className="space-y-1 landscape:hidden">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="econ-hero-val [@media(max-height:560px)]:text-xl font-extrabold tracking-tight text-neutral-950 dark:text-white font-mono tabular-nums leading-none">
                  {formatMetricValue(displayNumeric)}
                </span>

                <div className={`flex items-center gap-1.5 text-xs sm:text-sm font-bold font-mono tabular-nums ${trendTextClass}`}>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] sm:text-xs font-extrabold ${trendTheme.badgeClass}`}>
                    {isUp ? (
                      <ArrowUp className="w-3 h-3 stroke-[2.75]" />
                    ) : (
                      <ArrowDown className="w-3 h-3 stroke-[2.75]" />
                    )}
                    <span>{formatDelta(periodDelta)}</span>
                  </span>
                  {(activePoint || !(isHouseholdSub && timeframe === 'MAX')) && (
                    <span className="font-sans text-[11px] sm:text-xs font-medium opacity-85">
                      {activePoint
                        ? isYoYChart && typeof activePoint.secondaryValue === 'number'
                          ? `${activePoint.fullTimeLabel} · ${activePoint.secondaryValue.toFixed(2)} ${trillionUnit}`
                          : activePoint.fullTimeLabel
                        : copy.periodContext[timeframe]}
                    </span>
                  )}
                  {activePoint && (
                    <button
                      type="button"
                      onClick={() => setHoverIdx(null)}
                      className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-700/80 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors cursor-pointer"
                    >
                      {isZh ? '还原' : 'Reset'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="font-semibold text-neutral-700 dark:text-neutral-200 tabular-nums">
                  {copy.publishDateLabel}：{activeIndicator.publishDate || activeIndicator.updateDate}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {copy.publishPeriod}：{activeIndicator.statPeriod || activeIndicator.updateDate}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeIndicator.statusTag}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setShowDisclaimer((v) => !v)}
                  className="underline decoration-neutral-400 underline-offset-2 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer inline-flex items-center gap-0.5"
                >
                  <span>{ui.gfDisclaimer}</span>
                  <Info className="w-3 h-3" />
                </button>
              </div>

              {unpublishedNotice && (
                <div className="text-[10px] sm:text-[10.5px] font-medium text-amber-700 dark:text-amber-300/90 tabular-nums leading-snug">
                  {unpublishedNotice}
                </div>
              )}

              {showDisclaimer && (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 bg-[#F2F2F7] dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black rounded-xl px-2.5 py-1.5 border border-black/[0.06] dark:border-white/[0.09]">
                  {ui.gfDisclaimerText}
                </p>
              )}
            </div>

            {/* Timeframe Selector Row */}
            <div className="grid grid-cols-5 gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09] w-full">
              {MACRO_TIMEFRAMES.map((tf) => {
                const isActive = timeframe === tf;
                return (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => {
                      setTimeframe(tf);
                      setHoverIdx(null);
                    }}
                    className={`px-1 sm:px-2 py-1.5 [@media(max-height:560px)]:py-1 rounded-full text-[11px] whitespace-nowrap text-center truncate transition-all cursor-pointer ${
                      isActive
                        ? 'bg-white text-[#1D1D1F] dark:bg-[#3A3A3C] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                    }`}
                  >
                    {copy.tfLabels[tf]}
                  </button>
                );
              })}
            </div>

            {/* Interactive SVG Area Chart */}
            <div className="econ-chart-cq relative w-full flex-1 min-h-[116px] sm:min-h-[144px] [@media(max-height:560px)]:min-h-[96px] flex items-center justify-center overflow-hidden landscape:min-h-0">
              {isLoading && points.length === 0 ? (
                <div className="w-full h-28 sm:h-36 [@media(max-height:560px)]:h-24 flex flex-col items-center justify-center gap-1.5 text-xs text-neutral-400">
                  <RefreshCw className="w-4 h-4 animate-spin text-blue-500" />
                  <span>{ui.gfSyncing}</span>
                </div>
              ) : (
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${VB_W} ${VB_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="econ-svg-responsive econ-svg-area touch-none cursor-crosshair"
                  onMouseMove={(e) => handlePointerMove(e.clientX)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onTouchStart={(e) => {
                    if (e.touches[0]) handlePointerMove(e.touches[0].clientX);
                  }}
                  onTouchMove={(e) => {
                    if (e.touches[0]) handlePointerMove(e.touches[0].clientX);
                  }}
                >
                  <defs>
                    <linearGradient id={`macroArea_${activeIndicator.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Gridlines & Left Y-Axis Labels */}
                  {yTicks.map((tickVal, idx) => {
                    const yPos = mapY(tickVal);
                    return (
                      <g key={idx}>
                        <line
                          x1={PAD_L}
                          x2={VB_W - PAD_R}
                          y1={yPos}
                          y2={yPos}
                          stroke="currentColor"
                          className="text-neutral-300/70 dark:text-neutral-700/60"
                          strokeWidth="1"
                        />
                        <text
                          x={PAD_L - 8}
                          y={yPos + 4}
                          textAnchor="end"
                          className="fill-neutral-500 dark:fill-neutral-400 text-[11px] font-mono tabular-nums"
                        >
                          {tickVal.toFixed(chartDecimals)}
                          {chartUnit === '%' ? '%' : ''}
                        </text>
                      </g>
                    );
                  })}

                  {/* Benchmark / Baseline Reference Line + Right Label */}
                  {showRefLine && (
                    <g>
                      <line
                        x1={PAD_L}
                        x2={VB_W - PAD_R + 4}
                        y1={refLineY}
                        y2={refLineY}
                        stroke="currentColor"
                        className={
                          isHouseholdSub && refLineVal === 0
                            ? 'text-neutral-700 dark:text-neutral-300'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }
                        strokeWidth="1.25"
                        strokeDasharray={isHouseholdSub && refLineVal === 0 ? undefined : '3 5'}
                      />
                      <text
                        x={VB_W - PAD_R + 10}
                        y={refLineY - 6}
                        className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-medium"
                      >
                        {refLineLabel}
                      </text>
                      <text
                        x={VB_W - PAD_R + 10}
                        y={refLineY + 8}
                        className="fill-neutral-700 dark:fill-neutral-200 text-[11px] font-mono font-semibold tabular-nums"
                      >
                        {formatMetricValue(refLineVal, false)}
                      </text>
                    </g>
                  )}

                  {/* Combined History Transition Marker (2016-2017 existing + 2018+ first page) */}
                  {isHouseholdSub && timeframe === 'MAX' && (() => {
                    const idx2018 = points.findIndex((p) => p.timeLabel === '18/01');
                    if (idx2018 <= 0 || idx2018 >= points.length - 2) return null;
                    const x2018 = mapX(idx2018);
                    return (
                      <g>
                        <line
                          x1={x2018}
                          x2={x2018}
                          y1={PAD_T}
                          y2={PAD_T + PLOT_H}
                          stroke="currentColor"
                          className="text-neutral-400/60 dark:text-neutral-500/60"
                          strokeWidth="1"
                          strokeDasharray="2 3"
                        />
                        <text
                          x={x2018 + 3}
                          y={PAD_T + 10}
                          className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                        >
                          2018+
                        </text>
                      </g>
                    );
                  })()}

                  {/* Area Fill & Stroke */}
                  {points.length >= 2 && (
                    <>
                      <path d={areaPathStr} fill={`url(#macroArea_${activeIndicator.id})`} />
                      <polyline
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={polylineStr}
                      />
                    </>
                  )}

                  {/* Terminal Latest Dot */}
                  {lastIdx >= 0 && points[lastIdx] && (
                    <circle
                      cx={mapX(lastIdx)}
                      cy={mapY(points[lastIdx].value)}
                      r="4"
                      fill={strokeColor}
                      className="stroke-white dark:stroke-[#2C2C2E]"
                      strokeWidth="1.5"
                    />
                  )}

                  {/* Bottom Baseline & X-Axis Labels */}
                  <line
                    x1={PAD_L}
                    x2={VB_W - PAD_R}
                    y1={PAD_T + PLOT_H}
                    y2={PAD_T + PLOT_H}
                    stroke="currentColor"
                    className="text-neutral-400 dark:text-neutral-600"
                    strokeWidth="1"
                  />

                  {points.length >= 3 && (
                    <>
                      <text
                        x={PAD_L + 6}
                        y={PAD_T + PLOT_H + 16}
                        textAnchor="start"
                        className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                      >
                        {points[0].timeLabel}
                      </text>
                      <text
                        x={PAD_L + PLOT_W / 2}
                        y={PAD_T + PLOT_H + 16}
                        textAnchor="middle"
                        className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                      >
                        {points[midIdx].timeLabel}
                      </text>
                      <text
                        x={VB_W - PAD_R}
                        y={PAD_T + PLOT_H + 16}
                        textAnchor="end"
                        className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                      >
                        {points[lastIdx].timeLabel}
                      </text>
                    </>
                  )}

                  {/* Interactive Hover / Touch Crosshair */}
                  {hoverIdx !== null && points[hoverIdx] && (
                    <g>
                      <line
                        x1={mapX(hoverIdx)}
                        x2={mapX(hoverIdx)}
                        y1={PAD_T}
                        y2={PAD_T + PLOT_H}
                        stroke="currentColor"
                        className="text-neutral-400 dark:text-neutral-500"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                      <circle
                        cx={mapX(hoverIdx)}
                        cy={mapY(points[hoverIdx].value)}
                        r="5"
                        fill={strokeColor}
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                    </g>
                  )}
                </svg>
              )}
            </div>
          </div>

          {/* Right Pane: Hero Readout (landscape) + Key Stats Grid + Macro Interpretation + Drill-Down Comparison */}
          <div className="econ-split-side min-w-0 shrink-0 flex flex-col justify-between landscape:justify-start gap-1.5 lg:landscape:gap-2.5 landscape:col-span-6 lg:landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1 landscape:border-s landscape:border-neutral-200/80 dark:landscape:border-neutral-700/70 [.amoled-mode_&]:landscape:border-white/12 landscape:ps-3 landscape:max-h-full">
            {/* Landscape-only Hero Readout + Delta + Release Date + Period Range */}
            <div className="hidden landscape:flex flex-col gap-1 pb-2 border-b border-neutral-200/80 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                <span className="font-mono tracking-wide">{activeIndicator.code}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{formatMacroDisplaySource(activeIndicator.source)}</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="econ-hero-val [@media(max-height:560px)]:text-xl font-extrabold tracking-tight text-neutral-950 dark:text-white font-mono tabular-nums leading-none">
                  {formatMetricValue(displayNumeric)}
                </span>
                <div className={`flex flex-wrap items-center gap-1.5 text-xs font-bold font-mono tabular-nums ${trendTextClass}`}>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${trendTheme.badgeClass}`}>
                    {isUp ? (
                      <ArrowUp className="w-3 h-3 stroke-[2.75]" />
                    ) : (
                      <ArrowDown className="w-3 h-3 stroke-[2.75]" />
                    )}
                    <span>{formatDelta(periodDelta)}</span>
                  </span>
                  {(activePoint || !(isHouseholdSub && timeframe === 'MAX')) && (
                    <span className="font-sans text-[11px] font-medium opacity-85">
                      {activePoint
                        ? isYoYChart && typeof activePoint.secondaryValue === 'number'
                          ? `${activePoint.fullTimeLabel} · ${activePoint.secondaryValue.toFixed(2)} ${trillionUnit}`
                          : activePoint.fullTimeLabel
                        : copy.periodContext[timeframe]}
                    </span>
                  )}
                  {activePoint && (
                    <button
                      type="button"
                      onClick={() => setHoverIdx(null)}
                      className="font-sans text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-700/80 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors cursor-pointer"
                    >
                      {isZh ? '还原' : 'Reset'}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                <span className="font-semibold text-neutral-700 dark:text-neutral-200 tabular-nums">
                  {copy.publishDateLabel}：{activeIndicator.publishDate || activeIndicator.updateDate}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {copy.publishPeriod}：{activeIndicator.statPeriod || activeIndicator.updateDate}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeIndicator.statusTag}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setShowDisclaimer((v) => !v)}
                  className="underline decoration-neutral-400 underline-offset-2 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer inline-flex items-center gap-0.5"
                >
                  <span>{ui.gfDisclaimer}</span>
                  <Info className="w-3 h-3" />
                </button>
              </div>
              {unpublishedNotice && (
                <div className="text-[10px] font-medium text-amber-700 dark:text-amber-300/90 tabular-nums leading-snug">
                  {unpublishedNotice}
                </div>
              )}
              {showDisclaimer && (
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400 bg-[#F2F2F7] dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black rounded-xl px-2.5 py-1.5 border border-black/[0.06] dark:border-white/[0.09]">
                  {ui.gfDisclaimerText}
                </p>
              )}
            </div>
            {/* Bottom / Right 2-Column Key Stats Grid */}
            <div className="pt-1.5 border-t border-neutral-200/90 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 landscape:pt-0 landscape:border-t-0 grid grid-cols-2 gap-x-2.5 sm:gap-x-4 gap-y-0.5 text-[10px] sm:text-xs">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.latestReading}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {activeIndicator.latestVal}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.momChange}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {formatMacroChangeMoM(activeIndicator.changeMoM, language)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.yoyChange}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {activeIndicator.changeYoY}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.publishDateLabel}</span>
                  <span className="font-semibold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
                    {activeIndicator.publishDate || activeIndicator.updateDate}
                  </span>
                </div>
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.periodHigh}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {series ? formatMetricValue(series.periodHigh) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.periodLow}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {series ? formatMetricValue(series.periodLow) : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">
                    {activeIndicator.secondaryLabel || copy.periodAvg}
                  </span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {activeIndicator.secondaryVal || (series ? formatMetricValue(series.periodAvg) : '--')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">{copy.publishPeriod}</span>
                  <span className="font-semibold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 shrink-0">
                    {activeIndicator.statPeriod || activeIndicator.updateDate}
                  </span>
                </div>
              </div>
            </div>

            {/* Macro Interpretation Summary */}
            <div className="pt-1.5 border-t border-neutral-200/80 dark:border-neutral-800 [.amoled-mode_&]:border-white/10 text-[10.5px] sm:text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed line-clamp-3 lg:line-clamp-6 [@media(max-height:560px)]:line-clamp-3">
              {activeIndicator.summary}
            </div>

            {/* Contextual Comparison Drill-Down Triggers */}
            {activeIndicator.id === 'pmi' && (
              <div
                className={`pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 ${
                  onOpenComparison ? 'econ-action-grid grid grid-cols-2 gap-1.5' : 'flex justify-center'
                }`}
              >
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={() => onOpenComparison('pmi_compare')}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/18 active:scale-[0.99] border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? '官方與民間口徑對比'
                        : isZh
                        ? '官方与民间口径对比'
                        : 'Official vs Private'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPmiPanorama(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '分項全景'
                      : isZh
                      ? '分项全景'
                      : 'Components'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'cpi' && (
              <div
                className={`pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 ${
                  onOpenComparison ? 'econ-action-grid grid grid-cols-2 gap-1.5' : 'flex justify-center'
                }`}
              >
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={() => onOpenComparison('ppi_cpi_compare')}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/18 active:scale-[0.99] border border-orange-500/25 text-orange-700 dark:text-orange-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? 'PPI與CPI同比'
                        : isZh
                        ? 'PPI与CPI同比'
                        : 'PPI vs CPI YoY'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowConsumptionExp(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '人均消費支出分項名義增速'
                      : isZh
                      ? '人均消费支出分项名义增速'
                      : 'Per Capita Spending YoY'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'ppi' && onOpenComparison && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 flex justify-center">
                <button
                  type="button"
                  onClick={() => onOpenComparison('ppi_cpi_compare')}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-3 py-1.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/18 active:scale-[0.99] border border-orange-500/25 text-orange-700 dark:text-orange-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <span>
                    {language === 'zh-TW'
                      ? 'PPI與CPI同比'
                      : isZh
                      ? 'PPI与CPI同比'
                      : 'PPI vs CPI YoY Trend'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'rscg' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 econ-action-grid grid grid-cols-2 gap-1.5">
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={() => onOpenComparison('industrial_retail_compare')}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/18 active:scale-[0.99] border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? '工業增加值與社零月度同比'
                        : isZh
                        ? '工业增加值与社零月度同比'
                        : 'Output vs Retail YoY'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowRetailContrib(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '同比拉動拆分圖'
                      : isZh
                      ? '同比拉动拆分图'
                      : 'YoY Contribution Split'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowOnlineRetailCats(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/18 active:scale-[0.99] border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '網上吃穿用增速'
                      : isZh
                      ? '网上吃穿用增速'
                      : 'Online Goods YoY'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowFranchiseProfit(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '零售加盟店盈利'
                      : isZh
                      ? '零售加盟店盈利'
                      : 'Franchise Store Profit'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrivateWages(true)}
                  className="col-span-2 w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/18 active:scale-[0.99] border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '行業工資'
                      : isZh
                      ? '行业工资'
                      : 'Industry Wages'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'priv_inv' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowPrivInvShare(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-3 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/18 active:scale-[0.99] border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '民間與非民間投資佔固投比重'
                      : isZh
                      ? '民间与非民间投资占固投比重'
                      : 'Private vs Non-Private FAI Share'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'home_sales' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 econ-action-grid grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setHousePrice70Kind('new')}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '70城房價對比'
                      : isZh
                      ? '70城房价对比'
                      : '70-City Price Compare'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowResaleBreadth(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '二手房漲跌城市'
                      : isZh
                      ? '二手房涨跌城市'
                      : 'Resale Up/Down'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'ind_va' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 econ-action-grid grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowReceivables(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '應收帳款規模與回收期'
                      : isZh
                      ? '应收账款规模与回收期'
                      : 'Receivables & Days'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowIndProfit(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '營收與利潤同比'
                      : isZh
                      ? '营收与利润同比'
                      : 'Revenue & Profit YoY'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'urban_unemp' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 econ-action-grid grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowYouthUnemp(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-0.5 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '青年失業率'
                      : isZh
                      ? '青年失业率'
                      : 'Youth'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowUnempBreakdown(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/18 active:scale-[0.99] border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-0.5 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '各口徑失業率'
                      : isZh
                      ? '各口径失业率'
                      : 'By Scope'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCollegeGrads(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-0.5 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '高校畢業生'
                      : isZh
                      ? '高校毕业生'
                      : 'Graduates'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {activeIndicator.id === 'tsf' && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 econ-action-grid grid grid-cols-2 gap-1.5">
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={() => onOpenComparison('tsf_sectors_compare')}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/18 active:scale-[0.99] border border-blue-500/25 text-blue-700 dark:text-blue-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? '各部門規模'
                        : isZh
                        ? '各部门规模'
                        : 'Sector Breakdown'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                {onOpenHouseholdLoans && (
                  <button
                    type="button"
                    onClick={onOpenHouseholdLoans}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/18 active:scale-[0.99] border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? '住戶貸款'
                        : isZh
                        ? '住户贷款'
                        : 'Household Loans'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowBankNim(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/18 active:scale-[0.99] border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '銀行淨息差'
                      : isZh
                      ? '银行净息差'
                      : 'Bank NIM'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowLprPricing(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? 'LPR定價'
                      : isZh
                      ? 'LPR定价'
                      : 'LPR Pricing'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {(activeIndicator.id === 'cn10y' || activeIndicator.id === 'us10y') && (
              <div
                className={`pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 ${
                  onOpenComparison ? 'econ-action-grid grid grid-cols-2 gap-1.5' : 'flex justify-center'
                }`}
              >
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={() => onOpenComparison('bond_10y_compare')}
                    className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/18 active:scale-[0.99] border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                  >
                    <span className="truncate">
                      {language === 'zh-TW'
                        ? '中美10年期收益率'
                        : isZh
                        ? '中美10年期收益率'
                        : 'CN vs US 10Y Yields'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMajorBondYields(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <span className="truncate">
                    {language === 'zh-TW'
                      ? '主要經濟體10年期國債收益率'
                      : isZh
                      ? '主要经济体10年期国债收益率'
                      : 'Major 10Y Bond Yields'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {isHouseholdSub && (
              <div className="pt-1 border-t border-neutral-200/75 dark:border-neutral-700/70 [.amoled-mode_&]:border-white/10 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowMonthlyChange(true)}
                  className="w-full min-h-[38px] sm:min-h-[42px] [@media(max-height:560px)]:min-h-[32px] px-3 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/18 active:scale-[0.99] border border-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <span>
                    {language === 'zh-TW'
                      ? `${hhLatestMonth}月當月變動`
                      : isZh
                      ? `${hhLatestMonth}月当月变动`
                      : `${hhLatestMonth}M Monthly Change`}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* iOS 27.3.1 Floating Optical Glass Capsule: Macro Cycle / Tax-Customs Dual View */}
        {(() => {
          const taxMapping = buildMacroTaxMapping(activeIndicator, isUp, language);
          const safeIdx = macroViewpoints.length > 0 ? viewpointIdx % macroViewpoints.length : 0;
          const activeViewpoint = macroViewpoints[safeIdx] || activeIndicator.summary;
          const railColor = isUp ? '#FF3B30' : '#007AFF';
          const tw = language === 'zh-TW';
          return (
            <div
              onMouseEnter={() => setIsCapsulePaused(true)}
              onMouseLeave={() => setIsCapsulePaused(false)}
              onTouchStart={() => setIsCapsulePaused(true)}
              onTouchEnd={() => setIsCapsulePaused(false)}
              className="shrink-0 rounded-[22px] landscape:rounded-2xl bg-white/88 dark:bg-[#1C1C1E]/88 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.10] shadow-[0_8px_30px_rgba(0,0,0,0.07)] overflow-hidden flex items-stretch"
            >
              <div
                aria-hidden="true"
                className="w-[3.5px] shrink-0"
                style={{ backgroundColor: railColor }}
              />
              <div className="flex-1 min-w-0 px-2.5 sm:px-3 py-2 landscape:py-1 flex flex-col sm:flex-row landscape:flex-row sm:items-center landscape:items-center gap-2 landscape:gap-2">
                {/* Minimal Segmented Capsule Switcher */}
                <div className="shrink-0 inline-flex self-start sm:self-auto items-center p-[2px] rounded-full bg-black/[0.05] dark:bg-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setCapsuleMode('macro')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      capsuleMode === 'macro'
                        ? 'bg-white dark:bg-[#2C2C2E] text-neutral-900 dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.09)]'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                    }`}
                  >
                    {tw ? '宏觀週期研判' : isZh ? '宏观周期研判' : 'Macro Cycle'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCapsuleMode('tax')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                      capsuleMode === 'tax'
                        ? 'bg-white dark:bg-[#2C2C2E] text-neutral-900 dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.09)]'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                    }`}
                  >
                    {tw ? '財稅關務映射' : isZh ? '财税关务映射' : 'Tax & Customs'}
                  </button>
                </div>

                {/* Single-line Viewpoint / Policy Hint */}
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  {capsuleMode === 'macro' ? (
                    <>
                      <p
                        title={activeViewpoint}
                        className="min-w-0 flex-1 text-[11px] sm:text-xs font-medium text-neutral-800 dark:text-neutral-100 truncate leading-snug"
                      >
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full me-1.5 align-middle"
                          style={{ backgroundColor: railColor }}
                        />
                        {activeViewpoint}
                      </p>
                      <div className="shrink-0 flex items-center gap-1">
                        {macroViewpoints.length > 1 && (
                          <div className="inline-flex items-center gap-0.5 rounded-full bg-black/[0.04] dark:bg-white/[0.07] p-0.5">
                            <button
                              type="button"
                              onClick={() => handleStepViewpoint(-1)}
                              aria-label={isZh ? '上一条观点' : 'Previous'}
                              className="w-5 h-5 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              <ChevronLeft className="w-3 h-3" strokeWidth={2.2} />
                            </button>
                            <span className="px-0.5 text-[9.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                              {safeIdx + 1}/{macroViewpoints.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStepViewpoint(1)}
                              aria-label={isZh ? '下一条观点' : 'Next'}
                              className="w-5 h-5 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-white dark:hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              <ChevronRight className="w-3 h-3" strokeWidth={2.2} />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setCapsuleMode('tax')}
                          className="px-2.5 py-1 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white text-[10.5px] font-semibold inline-flex items-center gap-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_rgba(0,122,255,0.22)] hover:brightness-105 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
                        >
                          <span>{tw ? '看映射' : isZh ? '看映射' : 'Map'}</span>
                          <ChevronRight className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p
                        title={taxMapping.hint}
                        className="min-w-0 flex-1 text-[11px] sm:text-xs font-medium text-neutral-800 dark:text-neutral-100 truncate leading-snug"
                      >
                        <span className="font-semibold text-[#007AFF] dark:text-[#0A84FF] me-1.5">
                          {taxMapping.badge}
                        </span>
                        <span>{taxMapping.hint}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => handleJumpToTaxCustoms(taxMapping.targetTab)}
                        className="shrink-0 px-3 py-1 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white text-[10.5px] font-semibold inline-flex items-center gap-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_rgba(0,122,255,0.22)] hover:brightness-105 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
                      >
                        <span>{tw ? '去測算' : isZh ? '去测算' : 'Calculate'}</span>
                        <ChevronRight className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Same-Category Sibling Hyperlinks Footer for Seamless In-Modal Switching */}
        {siblingPeers && siblingPeers.length > 0 && onSelectSibling && (
          <div className="shrink-0 flex flex-wrap landscape:flex-nowrap items-center justify-between gap-x-3 gap-y-1 px-1 pt-0.5 landscape:pt-0 text-[11px] sm:text-xs landscape:overflow-x-auto landscape:no-scrollbar">
            <span className="text-neutral-500 dark:text-neutral-400 font-medium shrink-0 whitespace-nowrap">
              {language === 'zh-TW'
                ? '同分類指標'
                : isZh
                ? '同分类指标'
                : 'Same Category'}
            </span>
            <div className="flex flex-wrap landscape:flex-nowrap items-center justify-end gap-x-3 gap-y-1 min-w-0">
              {siblingPeers.map((peer) => (
                <button
                  key={peer.rowId}
                  type="button"
                  onClick={() => onSelectSibling(peer.rowId)}
                  className="inline-flex items-center gap-1 text-[var(--ios-accent)] hover:opacity-80 font-semibold font-mono tabular-nums underline decoration-[var(--ios-accent)]/50 underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
                >
                  <span className="font-sans">{peer.name}</span>
                  <span>{peer.formattedVal}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {isHouseholdSub && (
        <HouseholdMonthlyChangeModal
          open={showMonthlyChange}
          indicatorId={activeIndicator.id}
          language={language}
          onClose={() => setShowMonthlyChange(false)}
        />
      )}

      {activeIndicator.id === 'cpi' && (
        <ConsumptionExpenditureModal
          open={showConsumptionExp}
          language={language}
          onClose={() => setShowConsumptionExp(false)}
        />
      )}

      {activeIndicator.id === 'rscg' && (
        <>
          <RetailContributionModal
            open={showRetailContrib}
            language={language}
            onClose={() => setShowRetailContrib(false)}
          />
          <OnlineRetailCategoriesModal
            open={showOnlineRetailCats}
            language={language}
            onClose={() => setShowOnlineRetailCats(false)}
          />
          <FranchiseProfitModal
            open={showFranchiseProfit}
            language={language}
            latestRetailVal={formatMetricValue(series?.latestValue ?? defaultLatestNumeric)}
            latestRetailPeriod={activeIndicator.statPeriod}
            onRefreshMacro={handleSyncLive}
            onClose={() => setShowFranchiseProfit(false)}
          />
          <PrivateWageGrowthModal
            open={showPrivateWages}
            language={language}
            onClose={() => setShowPrivateWages(false)}
          />
        </>
      )}

      {activeIndicator.id === 'priv_inv' && (
        <PrivateInvShareModal
          open={showPrivInvShare}
          language={language}
          onClose={() => setShowPrivInvShare(false)}
        />
      )}

      {activeIndicator.id === 'home_sales' && (
        <>
          <SecondHandHomePrice70Modal
            open={housePrice70Kind !== null}
            kind={housePrice70Kind ?? 'new'}
            language={language}
            onKindChange={setHousePrice70Kind}
            onClose={() => setHousePrice70Kind(null)}
          />
          <ResaleBreadth70Modal
            open={showResaleBreadth}
            language={language}
            onClose={() => setShowResaleBreadth(false)}
          />
        </>
      )}

      {activeIndicator.id === 'ind_va' && (
        <>
          <IndustrialReceivablesModal
            open={showReceivables}
            language={language}
            onClose={() => setShowReceivables(false)}
          />
          <IndustrialProfitModal
            open={showIndProfit}
            language={language}
            onClose={() => setShowIndProfit(false)}
          />
        </>
      )}

      {activeIndicator.id === 'urban_unemp' && (
        <>
          <YouthUnemploymentModal
            open={showYouthUnemp}
            language={language}
            onClose={() => setShowYouthUnemp(false)}
          />
          <UnemploymentBreakdownModal
            open={showUnempBreakdown}
            language={language}
            onClose={() => setShowUnempBreakdown(false)}
          />
          <CollegeGraduatesModal
            open={showCollegeGrads}
            language={language}
            onClose={() => setShowCollegeGrads(false)}
          />
        </>
      )}

      {activeIndicator.id === 'tsf' && (
        <>
          <BankNimModal
            open={showBankNim}
            language={language}
            onClose={() => setShowBankNim(false)}
          />
          <LprPricingModal
            open={showLprPricing}
            language={language}
            onClose={() => setShowLprPricing(false)}
          />
        </>
      )}

      {activeIndicator.id === 'pmi' && (
        <PmiPanoramaModal
          open={showPmiPanorama}
          language={language}
          onClose={() => setShowPmiPanorama(false)}
        />
      )}

      {(activeIndicator.id === 'cn10y' || activeIndicator.id === 'us10y') && (
        <MajorBondYieldsModal
          open={showMajorBondYields}
          language={language}
          onClose={() => setShowMajorBondYields(false)}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
