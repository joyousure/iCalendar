import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Globe2,
  Loader2,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import type { AppSettings, CalendarEvent } from '../types/calendar';
import { loadEventsFromStorage, saveEventsToStorage } from '../utils/storage';
import {
  fetchFourSourceForexDesk,
  loadOfflineForexDeskSnapshot,
} from '../utils/forexDeskService';
import { BACK_PRIORITY, triggerSystemBack, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  calcBossCashflowAndInvoiceGame,
  calcCrossBorderDTA2026,
  calcCustomsAndExportRebate2026,
  calcIndividualTax2026,
  calcLaborAndDisabilityFund2026,
  calcSelfEmployedTrafficLight2026,
  generateComplianceCalendarEvents,
  reconcileExportDeclarationAndEInvoice,
  type ComplianceRole,
  type DtaIncomeType,
  type DtaJurisdiction,
  type TradeTerm,
} from '../utils/taxCustomsEngine';

export type TaxPersonaTab = 'individual' | 'self_employed' | 'boss' | 'cross_border';

export interface TaxCustomsPanelProps {
  settings?: AppSettings;
  onClose?: () => void;
  showToast?: (msg: string) => void;
  initialRole?: TaxPersonaTab;
  todayStr?: string;
}

interface CopilotResponse {
  ok: boolean;
  configured?: boolean;
  model?: string | null;
  riskLevel?: 'green' | 'yellow' | 'red';
  warnings?: string[];
  answer?: string;
  policyRefs?: string[];
  disclaimer?: string;
  error?: string;
}

const TAX_LAYER_PREFIX = 'tax_layer_';
const TAX_TAG = '税关合规';
const COPILOT_TIMEOUT_MS = 15000;

const FALLBACK_USD_RATES: Record<string, number> = {
  USD: 1,
  CNY: 7.12,
  EUR: 0.92,
  HKD: 7.78,
  SGD: 1.34,
  JPY: 152,
};

const DEFAULT_USD_CNY = 7.12;

const TAB_DEFAULT_ROLES: Record<TaxPersonaTab, ComplianceRole[]> = {
  individual: ['individual'],
  self_employed: ['self_employed'],
  boss: ['corporate'],
  cross_border: ['exporter', 'cross_border'],
};

const FX_CURRENCIES = ['USD', 'EUR', 'HKD', 'SGD', 'JPY'] as const;
type FxCurrency = (typeof FX_CURRENCIES)[number];

const JURISDICTIONS: DtaJurisdiction[] = ['HK', 'SG', 'US', 'VN', 'TH', 'MX', 'EU'];
const TRADE_TERMS: TradeTerm[] = ['FOB', 'CFR', 'CIF'];
const COMPLIANCE_ROLES: ComplianceRole[] = [
  'individual',
  'self_employed',
  'corporate',
  'exporter',
  'cross_border',
];

function getLabels(lang?: string) {
  const isZh = !lang || lang.startsWith('zh');
  return {
    isZh,
    title: isZh ? '财税关务' : 'Tax & Customs',
    subtitle: isZh ? '2026 年 12 月现行政策 · 本地即时测算' : 'Dec 2026 PRC Policy · Local Engine',
    close: isZh ? '关闭' : 'Close',
    tabs: {
      individual: isZh ? '个人' : 'Personal',
      self_employed: isZh ? '个体' : 'Sole',
      boss: isZh ? '企业' : 'Business',
      cross_border: isZh ? '关务' : 'Customs',
    },
    layerTitle: isZh ? '日历合规图层' : 'Compliance Layer',
    layerDesc: isZh
      ? '勾选身份后写入全年大征期（节假日自动顺延）与单证备案红线，支持幂等覆盖与一键清除。'
      : 'Sync statutory filing dates (auto-shifted for holidays) & customs deadlines idempotently.',
    yearLabel: isZh ? '同步年份' : 'Year',
    syncedCount: (n: number) => (isZh ? `已同步 ${n} 条` : `${n} synced`),
    syncBtn: isZh ? '一键同步' : 'Sync',
    filterBtn: isZh ? '筛选' : 'Filter',
    clearBtn: isZh ? '一键清除' : 'Clear',
    roles: {
      individual: isZh ? '综合所得个税' : 'IIT Annual',
      self_employed: isZh ? '个体户季报' : 'Sole Trader VAT',
      corporate: isZh ? '企业税/残保金' : 'CIT & Disability',
      exporter: isZh ? '出口退税备案' : 'Export Rebate',
      cross_border: isZh ? '跨境 BO 复核' : 'DTA / BO Review',
    },
    // Individual
    indTitle: isZh ? '2026 年终奖筹划对比' : '2026 Bonus Tax Optimizer',
    annualIncome: isZh ? '税前综合年薪（元）' : 'Annual Salary (CNY)',
    annualBonus: isZh ? '年终奖总额（元）' : 'Annual Bonus (CNY)',
    specialDeduction: isZh ? '专项附加扣除/年（元）' : 'Special Deductions/yr',
    socialSecurity: isZh ? '个人五险一金/年（元）' : 'Personal Social/yr',
    separateMethod: isZh ? '单独计税' : 'Separate',
    combinedMethod: isZh ? '并入综合所得' : 'Combined',
    taxPayable: isZh ? '应缴个税' : 'Tax Payable',
    netCash: isZh ? '税后净到手' : 'Net Take-Home',
    recommended: isZh ? '推荐方案' : 'Recommended',
    bonusTrapTitle: isZh ? '税率跳档断层预警' : 'Bracket Cliff Alert',
    // Self-employed
    seTitle: isZh ? '小规模 30 万免征红绿灯' : '300k VAT Exemption Monitor',
    seSub: isZh
      ? '依据《增值税法》及财税公告 2026 年第 10 号（1% 征收率）'
      : 'Per 2026 VAT Law & MOF/STA Notice No. 10 (1% rate)',
    invoicedSpecial: isZh ? '本季已开专票（元）' : 'Issued Special Inv.',
    invoicedNormal: isZh ? '本季已开普票（元）' : 'Issued Normal Inv.',
    plannedInvoice: isZh ? '拟开新票金额（元）' : 'Planned Invoice',
    plannedType: isZh ? '拟开票种' : 'Invoice Type',
    specialInv: isZh ? '专票' : 'Special',
    normalInv: isZh ? '普票' : 'Normal',
    remainingQuota: isZh ? '剩余免税额度' : 'Remaining Quota',
    vatPayable: isZh ? '预计应纳增值税' : 'Est. VAT Payable',
    exemptSavings: isZh ? '普票免税节省' : 'Exempt Savings',
    // Boss
    bossSandTitle: isZh ? '薪酬分红净现金流沙盘' : 'Compensation & Dividend Optimizer',
    profit: isZh ? '税前经营利润（元）' : 'Pre-Tax Profit',
    bossExtract: isZh ? '老板拟提取总额（元）' : 'Target Extraction',
    rdExpense: isZh ? '研发加计扣除额（元）' : 'R&D Super Deduction',
    optimalSplit: isZh ? '最优发放配比' : 'Optimal Mix',
    salary: isZh ? '工资' : 'Salary',
    bonus: isZh ? '年终奖' : 'Bonus',
    dividend: isZh ? '分红' : 'Dividend',
    totalTax: isZh ? '企税+个税合计' : 'CIT + IIT Total',
    effectiveRate: isZh ? '综合税负率' : 'Effective Rate',
    vsPureDiv: isZh ? '较纯分红多到手' : 'Gain vs Pure Div.',
    invGameTitle: isZh ? '有票 / 无票采购博弈' : 'Special Invoice vs Discount',
    vatRate: isZh ? '专票增值税率（%）' : 'VAT Rate (%)',
    noInvDiscount: isZh ? '无票供应商折让（%）' : 'No-Inv Discount (%)',
    withInvCost: isZh ? '要专票净成本 / 百元' : 'With-Inv Cost / ¥100',
    noInvCost: isZh ? '无票净成本 / 百元' : 'No-Inv Cost / ¥100',
    breakEven: isZh ? '盈亏平衡折让率' : 'Break-Even Discount',
    advPer100k: isZh ? '每 10 万采购净差额' : 'Advantage / ¥100k',
    laborTitle: isZh ? '社保封顶 + 残保金 30 人临界点' : 'SS Cap & 30-Staff Disability Cliff',
    curHeadcount: isZh ? '当前在职人数' : 'Current Staff',
    plannedHires: isZh ? '计划新招人数' : 'Planned Hires',
    avgWage: isZh ? '年均工资（元）' : 'Avg Annual Wage',
    disabledCnt: isZh ? '已雇残疾人数' : 'Disabled Staff',
    disabledHint: isZh ? '（1名重度残疾按2人计）' : ' (1 severe = 2)',
    localRatio: isZh ? '当地安置比例（%）' : 'Local Quota (%)',
    bossMonthlySal: isZh ? '老板月薪（元）' : 'Owner Monthly Salary',
    ssCap: isZh ? '社保基数上限（元）' : 'SS Base Cap',
    compSsRate: isZh ? '单位社保费率（%）' : 'Employer SS Rate (%)',
    cappedBase: isZh ? '老板封顶基数' : 'Capped Owner Base',
    annualSavedByCap: isZh ? '封顶年省单位社保' : 'Annual Cap Savings',
    annualDisability: isZh ? '预计年缴残保金' : 'Annual Disability Fund',
    cliffCostPerHire: isZh ? '跨线人均隐性成本/年' : 'Cliff Cost / New Hire',
    // Cross-border
    reconcileTitle: isZh ? 'CIF / FOB 报关额与数电票核销器' : 'Export FOB & E-Invoice Reconciler',
    fxCurrency: isZh ? '报关币种' : 'Currency',
    fxRate: isZh ? '实时折算汇率' : 'FX Rate (→ CNY)',
    fxLive: isZh ? '实时' : 'Live',
    fxCached: isZh ? '缓存' : 'Cached',
    fxFallback: isZh ? '参考' : 'Ref',
    declaredForeign: isZh ? '报关总价' : 'Declared',
    freightForeign: isZh ? '国际运费' : 'Freight',
    insuranceForeign: isZh ? '国际保费' : 'Insurance',
    actualEInvoice: isZh ? '实际出口数电票（元）' : 'Actual E-Invoice (CNY)',
    exportRebateRate: isZh ? '出口退税率（%）' : 'Rebate Rate (%)',
    syncLiveFxBtn: isZh ? '同步实时汇率' : 'Sync Live FX',
    restoredFob: isZh ? '还原纯 FOB' : 'Restored FOB',
    expectedRebate: isZh ? '合规应退税额' : 'Expected Rebate',
    overClaimRisk: isZh ? '虚增退税风险' : 'Over-Claim Risk',
    customsCalcTitle: isZh ? '进口完税与退税速算' : 'Import Duty Cascade & Rebate',
    cifCNY: isZh ? '进口 CIF 完税价（元）' : 'Import CIF (CNY)',
    tariffRate: isZh ? '关税税率（%）' : 'Tariff (%)',
    exciseRate: isZh ? '消费税率（%）' : 'Excise (%)',
    importVatRate: isZh ? '进口增值税率（%）' : 'Import VAT (%)',
    fobExportCNY: isZh ? '同步测算出口 FOB（元）' : 'Export FOB (CNY)',
    exciseComposite: isZh ? '消费税组价' : 'Excise Composite',
    totalImportTax: isZh ? '进口综合税合计' : 'Total Import Tax',
    landedTotal: isZh ? '含税落地总成本' : 'Landed Total',
    nonRefundVat: isZh ? '征退税差额成本' : 'Unrefunded VAT Cost',
    dtaTitle: isZh ? '双边税收协定（DTA）税盾' : 'Bilateral DTA Withholding Shield',
    jurisdiction: isZh ? '对方税收管辖区' : 'Jurisdiction',
    incomeType: isZh ? '跨境所得类型' : 'Income Type',
    incomeTypes: {
      dividend: isZh ? '股息' : 'Dividend',
      interest: isZh ? '利息' : 'Interest',
      royalty: isZh ? '特许权使用费' : 'Royalty',
    },
    amountCNY: isZh ? '支付金额（元）' : 'Payment Amount (CNY)',
    holdingRatio: isZh ? '直接持股比例（%）' : 'Direct Holding (%)',
    statutoryVsTreaty: isZh ? '法定 vs 协定税率' : 'Statutory vs Treaty',
    dtaSavings: isZh ? '协定预计节税' : 'Treaty Savings',
    boTitle: isZh ? '受益所有人（BO）合规自检' : 'Beneficial Owner (BO) Checklist',
    // Copilot
    copilotTitle: isZh ? '合同与疑难合规审单' : 'Contract & Compliance Copilot',
    copilotSub: isZh
      ? '结合当前测算快照，调用后端专家顾问进行红线排查与政策依据标注。'
      : 'Submit clauses or questions with live calculation context for policy citations & risk checks.',
    pasteBtn: isZh ? '粘贴剪贴板' : 'Paste',
    placeholder: isZh
      ? '请粘贴合同结算条款、发票开具困境、跨境支付背景或进出口报价描述…'
      : 'Paste contract clauses, invoicing scenarios, or cross-border payment details...',
    submitBtn: isZh ? '提交专家诊断' : 'Run Diagnosis',
    submittingBtn: isZh ? '专家诊断中…' : 'Analyzing...',
    policyRefsLabel: isZh ? '引用现行政策与法规' : 'Cited Policies',
    warningsLabel: isZh ? '合规风险预警' : 'Risk Alerts',
  };
}

function sanitizeDecimal(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, '');
  if (!cleaned) return '';
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned;
  return `${cleaned.slice(0, dotIdx + 1)}${cleaned.slice(dotIdx + 1).replace(/\./g, '')}`;
}

function toNum(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function formatCny(val: number): string {
  return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function countStoredTaxEvents(): number {
  return loadEventsFromStorage().filter((ev) => ev.id.startsWith(TAX_LAYER_PREFIX)).length;
}

interface DecimalFieldProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  suffix?: string;
}

const DecimalField: React.FC<DecimalFieldProps> = ({ label, value, onChange, suffix }) => (
  <label className="block space-y-1">
    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">{label}</span>
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(sanitizeDecimal(e.target.value))}
        className="w-full rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 text-[14px] font-semibold text-zinc-900 tabular-nums outline-none transition focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 dark:border-white/[0.12] dark:bg-zinc-950/60 dark:text-zinc-50 dark:focus:border-[#0A84FF]"
      />
      {suffix ? (
        <span className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {suffix}
        </span>
      ) : null}
    </div>
  </label>
);

export const TaxCustomsPanel: React.FC<TaxCustomsPanelProps> = ({
  settings,
  onClose,
  showToast,
  initialRole = 'individual',
  todayStr,
}) => {
  const labels = useMemo(() => getLabels(settings?.language), [settings?.language]);
  const defaultYear = useMemo(() => {
    const now = new Date();
    let yr = now.getFullYear();
    let mo = now.getMonth() + 1;
    if (todayStr && /^\d{4}-\d{2}/.test(todayStr)) {
      const parsedY = Number(todayStr.slice(0, 4));
      const parsedM = Number(todayStr.slice(5, 7));
      if (Number.isFinite(parsedY) && parsedY >= 2026) yr = parsedY;
      if (Number.isFinite(parsedM) && parsedM >= 1 && parsedM <= 12) mo = parsedM;
    }
    const baseYear = yr >= 2026 ? yr : 2026;
    return mo >= 11 ? baseYear + 1 : baseYear;
  }, [todayStr]);

  const notify = useCallback(
    (msg: string) => {
      if (showToast) showToast(msg);
    },
    [showToast]
  );

  // Back interception registration
  const handleBack = useCallback(() => {
    if (onClose) {
      onClose();
      return;
    }
    triggerSystemBack('button');
  }, [onClose]);

  useSystemBackLayer(true, handleBack, BACK_PRIORITY.MODAL, 'tax-customs-panel', labels.title);

  // Navigation
  const [activeTab, setActiveTab] = useState<TaxPersonaTab>(initialRole);

  // Calendar compliance layer state
  const [syncYear, setSyncYear] = useState<number>(defaultYear);
  const [isLayerFilterOpen, setIsLayerFilterOpen] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<ComplianceRole[]>(
    () => TAB_DEFAULT_ROLES[initialRole]
  );
  const [syncedCount, setSyncedCount] = useState<number>(() => countStoredTaxEvents());

  const handleTabChange = useCallback((nextTab: TaxPersonaTab) => {
    setActiveTab(nextTab);
    setSelectedRoles(TAB_DEFAULT_ROLES[nextTab]);
  }, []);

  useEffect(() => {
    const refreshCount = () => setSyncedCount(countStoredTaxEvents());
    window.addEventListener('events-updated', refreshCount);
    window.addEventListener('calendar-events-updated', refreshCount);
    window.addEventListener('app-data-restored', refreshCount);
    return () => {
      window.removeEventListener('events-updated', refreshCount);
      window.removeEventListener('calendar-events-updated', refreshCount);
      window.removeEventListener('app-data-restored', refreshCount);
    };
  }, []);

  const plannedLayerEvents = useMemo(
    () => generateComplianceCalendarEvents(syncYear, selectedRoles),
    [syncYear, selectedRoles]
  );

  const toggleComplianceRole = (role: ComplianceRole) => {
    setSelectedRoles((prev) => {
      if (prev.includes(role)) {
        return prev.length > 1 ? prev.filter((r) => r !== role) : prev;
      }
      return [...prev, role];
    });
  };

  const dispatchCalendarRefresh = () => {
    window.dispatchEvent(new CustomEvent('events-updated'));
    window.dispatchEvent(new CustomEvent('calendar-events-updated'));
    window.dispatchEvent(new CustomEvent('app-data-restored'));
  };

  const handleSyncComplianceLayer = () => {
    const existing = loadEventsFromStorage().filter((ev) => !ev.id.startsWith(TAX_LAYER_PREFIX));
    const now = Date.now();
    const mapped: CalendarEvent[] = plannedLayerEvents.map((ev) => ({
      id: ev.id,
      title: `[${TAX_TAG}] ${ev.title}`,
      description: ev.shiftedDays > 0 ? `${ev.detail}（节假日顺延 ${ev.shiftedDays} 天）` : ev.detail,
      categoryId: 'cat-work',
      startDate: ev.date,
      endDate: ev.date,
      isAllDay: true,
      recurrence: 'none',
      reminder: ev.priority === 'high' ? '1d' : 'at_time',
      color: ev.priority === 'high' ? '#E11D48' : '#007AFF',
      priority: ev.priority,
      tags: [TAX_TAG, 'tax_layer', ev.category],
      createdAt: now,
      updatedAt: now,
    }));

    const ok = saveEventsToStorage([...existing, ...mapped]);
    if (!ok) {
      notify(labels.isZh ? '本地存储空间不足，同步失败' : 'Storage full, sync failed');
      return;
    }
    setSyncedCount(mapped.length);
    dispatchCalendarRefresh();
    notify(
      labels.isZh
        ? `已幂等同步 ${mapped.length} 条 ${syncYear} 合规日程`
        : `Synced ${mapped.length} compliance events for ${syncYear}`
    );
  };

  const handleClearComplianceLayer = () => {
    const existing = loadEventsFromStorage();
    const filtered = existing.filter((ev) => !ev.id.startsWith(TAX_LAYER_PREFIX));
    const removed = existing.length - filtered.length;
    saveEventsToStorage(filtered);
    setSyncedCount(0);
    dispatchCalendarRefresh();
    notify(
      labels.isZh
        ? removed > 0
          ? `已清除 ${removed} 条合规图层日程`
          : '当前无可清除的合规日程'
        : removed > 0
        ? `Cleared ${removed} compliance events`
        : 'No compliance events to clear'
    );
  };

  // --- Tab 1: Individual Tax ---
  const [annualIncomeStr, setAnnualIncomeStr] = useState('240000');
  const [annualBonusStr, setAnnualBonusStr] = useState('37000');
  const [specialDeductStr, setSpecialDeductStr] = useState('24000');
  const [socialSecStr, setSocialSecStr] = useState('32000');

  const indResult = useMemo(
    () =>
      calcIndividualTax2026(
        toNum(annualIncomeStr),
        toNum(annualBonusStr),
        toNum(specialDeductStr),
        toNum(socialSecStr)
      ),
    [annualIncomeStr, annualBonusStr, specialDeductStr, socialSecStr]
  );

  // --- Tab 2: Self-Employed ---
  const [invSpecialStr, setInvSpecialStr] = useState('40000');
  const [invNormalStr, setInvNormalStr] = useState('185000');
  const [plannedInvStr, setPlannedInvStr] = useState('60000');
  const [isPlannedSpecial, setIsPlannedSpecial] = useState(false);

  const seResult = useMemo(
    () =>
      calcSelfEmployedTrafficLight2026(
        toNum(invSpecialStr),
        toNum(invNormalStr),
        toNum(plannedInvStr),
        isPlannedSpecial
      ),
    [invSpecialStr, invNormalStr, plannedInvStr, isPlannedSpecial]
  );

  // --- Tab 3: Boss / SME ---
  const [profitStr, setProfitStr] = useState('1200000');
  const [bossExtractStr, setBossExtractStr] = useState('600000');
  const [rdExpenseStr, setRdExpenseStr] = useState('150000');
  const [noInvDiscStr, setNoInvDiscStr] = useState('8');
  const [vatRateStr, setVatRateStr] = useState('13');

  const bossResult = useMemo(
    () =>
      calcBossCashflowAndInvoiceGame(
        toNum(profitStr),
        toNum(bossExtractStr),
        toNum(rdExpenseStr),
        toNum(noInvDiscStr),
        toNum(vatRateStr)
      ),
    [profitStr, bossExtractStr, rdExpenseStr, noInvDiscStr, vatRateStr]
  );

  const [curHeadStr, setCurHeadStr] = useState('29');
  const [plannedHireStr, setPlannedHireStr] = useState('3');
  const [avgWageStr, setAvgWageStr] = useState('96000');
  const [disabledCntStr, setDisabledCntStr] = useState('0');
  const [localRatioStr, setLocalRatioStr] = useState('1.5');
  const [bossMonthlySalStr, setBossMonthlySalStr] = useState('45000');
  const [ssCapStr, setSsCapStr] = useState('36500');
  const [compSsRateStr, setCompSsRateStr] = useState('24');

  const laborResult = useMemo(
    () =>
      calcLaborAndDisabilityFund2026(
        toNum(curHeadStr),
        toNum(plannedHireStr),
        toNum(avgWageStr),
        toNum(disabledCntStr),
        toNum(localRatioStr),
        toNum(bossMonthlySalStr),
        toNum(ssCapStr),
        toNum(compSsRateStr)
      ),
    [
      curHeadStr,
      plannedHireStr,
      avgWageStr,
      disabledCntStr,
      localRatioStr,
      bossMonthlySalStr,
      ssCapStr,
      compSsRateStr,
    ]
  );

  // --- Tab 4: Cross-Border & Customs ---
  const [fxCurrency, setFxCurrency] = useState<FxCurrency>('USD');
  const [fxRateMap, setFxRateMap] = useState<Record<string, number>>({
    USD: DEFAULT_USD_CNY,
    EUR: 7.85,
    HKD: 0.928,
    SGD: 5.39,
    JPY: 0.0475,
  });
  const [fxLoading, setFxLoading] = useState(false);
  const [fxRateStr, setFxRateStr] = useState(String(DEFAULT_USD_CNY));

  const [tradeTerm, setTradeTerm] = useState<TradeTerm>('CIF');
  const [declaredForeignStr, setDeclaredForeignStr] = useState('100000');
  const [freightForeignStr, setFreightForeignStr] = useState('4200');
  const [insuranceForeignStr, setInsuranceForeignStr] = useState('650');
  const [actualEInvoiceStr, setActualEInvoiceStr] = useState('700000');
  const [exportRebateRateStr, setExportRebateRateStr] = useState('13');

  const [cifCnyStr, setCifCnyStr] = useState('500000');
  const [tariffRateStr, setTariffRateStr] = useState('8');
  const [exciseRateStr, setExciseRateStr] = useState('5');
  const [importVatRateStr, setImportVatRateStr] = useState('13');
  const [fobOutCnyStr, setFobOutCnyStr] = useState('680000');
  const [customsRebateRateStr, setCustomsRebateRateStr] = useState('9');

  const [dtaJurisdiction, setDtaJurisdiction] = useState<DtaJurisdiction>('HK');
  const [dtaIncomeType, setDtaIncomeType] = useState<DtaIncomeType>('dividend');
  const [dtaAmountStr, setDtaAmountStr] = useState('1000000');
  const [holdingRatioStr, setHoldingRatioStr] = useState('30');

  const syncForexRates = useCallback(
    async (force = false) => {
      setFxLoading(true);
      try {
        const offline = await loadOfflineForexDeskSnapshot();
        if (offline?.cnyRates) {
          setFxRateMap((prev) => ({
            ...prev,
            USD: offline.cnyRates.USD ?? prev.USD,
            EUR: offline.cnyRates.EUR ?? prev.EUR,
            HKD: offline.cnyRates.HKD ?? prev.HKD,
            SGD: offline.cnyRates.SGD ?? prev.SGD,
            JPY: offline.cnyRates.JPY ?? prev.JPY,
          }));
        }
        const live = await fetchFourSourceForexDesk(force, FALLBACK_USD_RATES);
        if (live?.cnyRates) {
          const nextMap = {
            USD: live.cnyRates.USD ?? DEFAULT_USD_CNY,
            EUR: live.cnyRates.EUR ?? 7.85,
            HKD: live.cnyRates.HKD ?? 0.928,
            SGD: live.cnyRates.SGD ?? 5.39,
            JPY: live.cnyRates.JPY ?? 0.0475,
          };
          setFxRateMap(nextMap);
          setFxRateStr((nextMap[fxCurrency] ?? DEFAULT_USD_CNY).toFixed(4));
        }
      } catch {
        // Keep current cached/ref rate silently
      } finally {
        setFxLoading(false);
      }
    },
    [fxCurrency]
  );

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const offline = await loadOfflineForexDeskSnapshot();
      if (!active) return;
      if (offline?.cnyRates) {
        const map = {
          USD: offline.cnyRates.USD ?? DEFAULT_USD_CNY,
          EUR: offline.cnyRates.EUR ?? 7.85,
          HKD: offline.cnyRates.HKD ?? 0.928,
          SGD: offline.cnyRates.SGD ?? 5.39,
          JPY: offline.cnyRates.JPY ?? 0.0475,
        };
        setFxRateMap(map);
        setFxRateStr(map.USD.toFixed(4));
      }
      const live = await fetchFourSourceForexDesk(false, FALLBACK_USD_RATES);
      if (!active || !live?.cnyRates) return;
      const liveMap = {
        USD: live.cnyRates.USD ?? DEFAULT_USD_CNY,
        EUR: live.cnyRates.EUR ?? 7.85,
        HKD: live.cnyRates.HKD ?? 0.928,
        SGD: live.cnyRates.SGD ?? 5.39,
        JPY: live.cnyRates.JPY ?? 0.0475,
      };
      setFxRateMap(liveMap);
      setFxRateStr(liveMap.USD.toFixed(4));
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const handleCurrencyChange = (cur: FxCurrency) => {
    setFxCurrency(cur);
    setFxRateStr((fxRateMap[cur] ?? DEFAULT_USD_CNY).toFixed(4));
  };

  const reconcileResult = useMemo(
    () =>
      reconcileExportDeclarationAndEInvoice(
        tradeTerm,
        toNum(declaredForeignStr),
        toNum(freightForeignStr),
        toNum(insuranceForeignStr),
        toNum(fxRateStr),
        toNum(actualEInvoiceStr),
        toNum(exportRebateRateStr)
      ),
    [
      tradeTerm,
      declaredForeignStr,
      freightForeignStr,
      insuranceForeignStr,
      fxRateStr,
      actualEInvoiceStr,
      exportRebateRateStr,
    ]
  );

  const customsResult = useMemo(
    () =>
      calcCustomsAndExportRebate2026({
        cifCNY: toNum(cifCnyStr),
        tariffRate: toNum(tariffRateStr),
        exciseRate: toNum(exciseRateStr),
        vatRate: toNum(importVatRateStr),
        fobExportCNY: toNum(fobOutCnyStr),
        exportRebateRate: toNum(customsRebateRateStr),
      }),
    [cifCnyStr, tariffRateStr, exciseRateStr, importVatRateStr, fobOutCnyStr, customsRebateRateStr]
  );

  const dtaResult = useMemo(
    () =>
      calcCrossBorderDTA2026(
        dtaIncomeType,
        toNum(dtaAmountStr),
        dtaJurisdiction,
        toNum(holdingRatioStr)
      ),
    [dtaIncomeType, dtaAmountStr, dtaJurisdiction, holdingRatioStr]
  );

  // --- Bottom Copilot Panel ---
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotResult, setCopilotResult] = useState<CopilotResponse | null>(null);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const buildCalcSnapshot = () => {
    if (activeTab === 'individual') {
      return { tab: 'individual', ...indResult };
    }
    if (activeTab === 'self_employed') {
      return { tab: 'self_employed', ...seResult };
    }
    if (activeTab === 'boss') {
      return { tab: 'boss', cashflow: bossResult, labor: laborResult };
    }
    return {
      tab: 'cross_border',
      fxCurrency,
      fxRate: toNum(fxRateStr),
      reconcile: reconcileResult,
      customs: customsResult,
      dta: dtaResult,
    };
  };

  const handlePasteClipboard = async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        notify(labels.isZh ? '当前环境不支持自动读取剪贴板，请长按手动粘贴' : 'Clipboard unavailable; please paste manually');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        notify(labels.isZh ? '剪贴板为空' : 'Clipboard is empty');
        return;
      }
      setCopilotPrompt((prev) => (prev ? `${prev}\n${text.trim()}` : text.trim()).slice(0, 2000));
      notify(labels.isZh ? '已粘贴剪贴板内容' : 'Pasted from clipboard');
    } catch {
      notify(labels.isZh ? '读取剪贴板受限，请直接手动粘贴' : 'Clipboard permission denied; paste manually');
    }
  };

  const handleSubmitCopilot = async () => {
    const q = copilotPrompt.trim();
    if (!q || submitLockRef.current || copilotLoading) {
      if (!q) notify(labels.isZh ? '请先输入合同条款或财税问题' : 'Enter a question first');
      return;
    }

    submitLockRef.current = true;
    setCopilotLoading(true);
    setCopilotError(null);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), COPILOT_TIMEOUT_MS);

    try {
      const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
      const baseUrl = envBase.trim().replace(/\/+$/, '');
      const endpoint = `${baseUrl}/api/tax-copilot`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          question: q,
          role: activeTab,
          calcSnapshot: buildCalcSnapshot(),
        }),
      });

      const data = (await res.json()) as CopilotResponse;
      if (!res.ok || !data.ok) {
        setCopilotResult(null);
        setCopilotError(
          data.error ||
            (labels.isZh ? '诊断服务响应异常，请稍后重试。' : 'Service error, please retry.')
        );
        return;
      }
      setCopilotResult(data);
    } catch (err: unknown) {
      setCopilotResult(null);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setCopilotError(
          labels.isZh
            ? '诊断请求超过 15 秒超时，请精简文本或稍后重试。'
            : 'Request timed out after 15s. Please try again.'
        );
      } else {
        setCopilotError(
          labels.isZh ? '网络连接失败，无法联系服务端审单接口。' : 'Network error reaching copilot API.'
        );
      }
    } finally {
      window.clearTimeout(timer);
      setCopilotLoading(false);
      submitLockRef.current = false;
    }
  };

  const tabItems: Array<{ id: TaxPersonaTab; icon: React.ReactNode; label: string }> = [
    { id: 'individual', icon: <UserRound className="h-3.5 w-3.5" />, label: labels.tabs.individual },
    { id: 'self_employed', icon: <Store className="h-3.5 w-3.5" />, label: labels.tabs.self_employed },
    { id: 'boss', icon: <Building2 className="h-3.5 w-3.5" />, label: labels.tabs.boss },
    { id: 'cross_border', icon: <Globe2 className="h-3.5 w-3.5" />, label: labels.tabs.cross_border },
  ];

  const glassCard =
    'rounded-3xl border border-black/[0.06] bg-white/90 p-4 shadow-[0_6px_24px_rgba(15,23,42,0.05)] backdrop-blur-2xl dark:border-white/[0.09] dark:bg-[#1C1C1E]/90 [.amoled-mode_&]:bg-[#1C1C1E]/95 dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)]';

  const seProgressPct = Math.min(100, Math.round((seResult.projectedTotal / seResult.threshold) * 100));
  const seColorClass =
    seResult.status === 'red'
      ? 'bg-rose-500'
      : seResult.status === 'yellow'
      ? 'bg-amber-500'
      : 'bg-emerald-500';
  const seBadgeStyle =
    seResult.status === 'red'
      ? 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300'
      : seResult.status === 'yellow'
      ? 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300'
      : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden text-neutral-900 dark:text-neutral-50 antialiased">
      {/* Apple-grade Frosted Sticky Navigation Header */}
      <header className="sticky top-0 z-20 shrink-0 -mx-1 px-1 pb-2 space-y-2 bg-white/85 backdrop-blur-md border-b border-slate-200/70 dark:bg-[#1C1C1E]/85 dark:border-white/[0.08]">
        <div className="min-h-[44px] [@media(max-height:580px)]:min-h-[38px] flex items-center justify-between gap-2 pb-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-neutral-950 dark:text-neutral-50 flex items-center gap-2 truncate">
              <Scale className="w-4 h-4 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
              <span className="truncate">{labels.title}</span>
            </h2>
          </div>

          {onClose ? (
            <CircleCloseButton onClick={handleBack} ariaLabel={labels.close} dataBack />
          ) : null}
        </div>

        {/* 4-Segment Mode Switcher: 个人 | 个体 | 企业 | 关务 */}
        <div className="max-w-6xl mx-auto w-full shrink-0">
          <div
            role="tablist"
            className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-black/50 border border-black/[0.06] dark:border-white/[0.08] w-full"
          >
            {tabItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(item.id)}
                  className={`min-h-[34px] [@media(max-height:580px)]:min-h-[30px] flex items-center justify-center gap-1.5 py-1 px-2 sm:px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
                    active
                      ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="max-w-4xl mx-auto w-full space-y-4 pt-3 pb-28">
          {/* Calendar Compliance Layer Compact Collapsible Card */}
          <section className={`${glassCard} !p-3 sm:!p-3.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarCheck2 className="h-4 w-4 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
                <select
                  aria-label={labels.yearLabel}
                  value={syncYear}
                  onChange={(e) => setSyncYear(Number(e.target.value))}
                  className="rounded-lg border border-black/[0.08] bg-white/85 px-2 py-1 text-[12px] font-bold text-zinc-800 tabular-nums outline-none dark:border-white/[0.12] dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value={2026}>2026</option>
                  <option value={2027}>2027</option>
                </select>
                <span className="rounded-full bg-[#007AFF]/10 px-2 py-0.5 text-[11px] font-semibold text-[#007AFF] tabular-nums whitespace-nowrap dark:bg-[#0A84FF]/15 dark:text-[#60A5FA]">
                  {labels.syncedCount(syncedCount)}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSyncComplianceLayer}
                  className="flex items-center justify-center gap-1 rounded-xl bg-zinc-900 px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-zinc-800 active:scale-[0.98] dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap"
                >
                  <CalendarCheck2 className="h-3.5 w-3.5" />
                  <span>{labels.syncBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsLayerFilterOpen((v) => !v)}
                  aria-expanded={isLayerFilterOpen}
                  className="flex items-center gap-0.5 rounded-xl border border-black/[0.08] bg-white/75 px-2.5 py-1.5 text-[12px] font-semibold text-zinc-700 transition active:scale-[0.98] dark:border-white/[0.12] dark:bg-zinc-800/80 dark:text-zinc-200 whitespace-nowrap"
                >
                  <span>{labels.filterBtn}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                      isLayerFilterOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            {isLayerFilterOpen ? (
              <div className="mt-3 space-y-2.5 border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
                <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {labels.layerDesc}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {COMPLIANCE_ROLES.map((role) => {
                    const checked = selectedRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleComplianceRole(role)}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold transition active:scale-95 ${
                          checked
                            ? 'border-[#007AFF]/40 bg-[#007AFF] text-white shadow-sm dark:border-[#0A84FF]/50 dark:bg-[#0A84FF]'
                            : 'border-black/[0.08] bg-white/60 text-zinc-600 dark:border-white/[0.1] dark:bg-zinc-800/60 dark:text-zinc-300'
                        }`}
                      >
                        {labels.roles[role]}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
                    {labels.isZh
                      ? `当前将同步 ${plannedLayerEvents.length} 条 ${syncYear} 日程`
                      : `${plannedLayerEvents.length} events selected for ${syncYear}`}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearComplianceLayer}
                    disabled={syncedCount === 0}
                    className="flex items-center justify-center gap-1 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-[11.5px] font-semibold text-rose-700 transition disabled:opacity-40 active:scale-[0.98] dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{labels.clearBtn}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* TAB 1: INDIVIDUAL */}
          {activeTab === 'individual' && (
            <section className={glassCard}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.indTitle}
                </h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAnnualBonusStr('36000')}
                    className="rounded-lg border border-black/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-zinc-700 dark:border-white/[0.12] dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    3.6万
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnnualBonusStr('37000')}
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10.5px] font-semibold text-amber-800 dark:text-amber-300"
                  >
                    {labels.isZh ? '3.7万断层' : '37k Trap'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <DecimalField label={labels.annualIncome} value={annualIncomeStr} onChange={setAnnualIncomeStr} />
                <DecimalField label={labels.annualBonus} value={annualBonusStr} onChange={setAnnualBonusStr} />
                <DecimalField label={labels.specialDeduction} value={specialDeductStr} onChange={setSpecialDeductStr} />
                <DecimalField label={labels.socialSecurity} value={socialSecStr} onChange={setSocialSecStr} />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                {(
                  [
                    {
                      key: 'separate' as const,
                      title: labels.separateMethod,
                      tax: indResult.separateTotalTax,
                      net: indResult.separateNetIncome,
                      active: indResult.recommendedMethod === 'separate',
                    },
                    {
                      key: 'combined' as const,
                      title: labels.combinedMethod,
                      tax: indResult.combinedTotalTax,
                      net: indResult.combinedNetIncome,
                      active: indResult.recommendedMethod === 'combined',
                    },
                  ] as const
                ).map((opt) => (
                  <div
                    key={opt.key}
                    className={`rounded-2xl border p-3.5 transition ${
                      opt.active
                        ? 'border-[#007AFF]/45 bg-[#007AFF]/[0.08] dark:border-[#0A84FF]/55 dark:bg-[#0A84FF]/[0.14]'
                        : 'border-black/[0.07] bg-white/55 dark:border-white/[0.09] dark:bg-zinc-950/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100">
                        {opt.title}
                      </span>
                      {opt.active ? (
                        <span className="rounded-md bg-[#007AFF] px-1.5 py-0.5 text-[10px] font-bold text-white dark:bg-[#0A84FF]">
                          {labels.recommended}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 space-y-1">
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {labels.taxPayable}
                      </div>
                      <div className="text-[17px] font-bold text-zinc-950 tabular-nums dark:text-white">
                        {formatCny(opt.tax)}
                      </div>
                      <div className="text-[11px] font-medium text-zinc-600 tabular-nums dark:text-zinc-300">
                        {labels.netCash}: {formatCny(opt.net)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-[12.5px] font-medium leading-relaxed text-emerald-900 dark:text-emerald-200">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {labels.isZh &&
                    indResult.recommendedMethod === 'separate' &&
                    indResult.taxSaved >= 0.01
                      ? `推荐「年终奖单独计税」，直接少交个税 ¥${indResult.taxSaved.toLocaleString('zh-CN')}（多拿回 ¥${indResult.taxSaved.toLocaleString('zh-CN')} 现金）`
                      : indResult.advice}
                  </span>
                </div>
              </div>

              {indResult.bonusTrapWarning ? (
                <div className="mt-3 rounded-2xl border border-amber-500/35 bg-amber-500/12 p-3 text-[12.5px] font-medium leading-relaxed text-amber-950 dark:text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div>
                      <div className="font-bold">{labels.bonusTrapTitle}</div>
                      <div className="mt-0.5">{indResult.bonusTrapWarning}</div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          )}

          {/* TAB 2: SELF-EMPLOYED */}
          {activeTab === 'self_employed' && (
            <section className={glassCard}>
              <div className="mb-3">
                <h2 className="text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.seTitle}
                </h2>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{labels.seSub}</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <DecimalField label={labels.invoicedSpecial} value={invSpecialStr} onChange={setInvSpecialStr} />
                <DecimalField label={labels.invoicedNormal} value={invNormalStr} onChange={setInvNormalStr} />
                <DecimalField label={labels.plannedInvoice} value={plannedInvStr} onChange={setPlannedInvStr} />
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    {labels.plannedType}
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-black/[0.08] bg-black/[0.04] p-1 dark:border-white/[0.1] dark:bg-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => setIsPlannedSpecial(false)}
                      className={`rounded-lg py-1.5 text-[12px] font-semibold transition ${
                        !isPlannedSpecial
                          ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {labels.normalInv}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPlannedSpecial(true)}
                      className={`rounded-lg py-1.5 text-[12px] font-semibold transition ${
                        isPlannedSpecial
                          ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {labels.specialInv}
                    </button>
                  </div>
                </div>
              </div>

              {/* Traffic Light Meter */}
              <div className={`mt-4 rounded-2xl border p-4 ${seBadgeStyle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`h-3.5 w-3.5 rounded-full ${seColorClass} shadow-sm`} />
                    <span className="text-[14px] font-bold">
                      {seResult.status === 'red'
                        ? labels.isZh
                          ? '红灯 · 已突破 30 万免征线'
                          : 'Red · Above 300k'
                        : seResult.status === 'yellow'
                        ? labels.isZh
                          ? '黄灯 · 逼近起征点预警'
                          : 'Yellow · Near 300k'
                        : labels.isZh
                        ? '绿灯 · 普票免征安全区'
                        : 'Green · Exempt Safe'}
                    </span>
                  </div>
                  <span className="text-[15px] font-bold tabular-nums">
                    {formatCny(seResult.projectedTotal)} / ¥300,000
                  </span>
                </div>
                <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${seColorClass}`}
                    style={{ width: `${seProgressPct}%` }}
                  />
                </div>
                <p className="mt-2.5 text-[12px] font-medium leading-relaxed">{seResult.warning}</p>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {labels.remainingQuota}
                  </div>
                  <div className="mt-1 text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                    {formatCny(seResult.remainingExemptQuota)}
                  </div>
                </div>
                <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {labels.vatPayable}
                  </div>
                  <div className="mt-1 text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                    {formatCny(seResult.vatPayable)}
                  </div>
                </div>
                <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {labels.exemptSavings}
                  </div>
                  <div className="mt-1 text-[15px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCny(seResult.normalExemptSavings)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 3: BOSS / SME */}
          {activeTab === 'boss' && (
            <div className="space-y-4">
              {/* Cashflow & Invoice Game */}
              <section className={glassCard}>
                <h2 className="mb-3 text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.bossSandTitle}
                </h2>
                <div className="grid grid-cols-3 gap-2.5">
                  <DecimalField label={labels.profit} value={profitStr} onChange={setProfitStr} />
                  <DecimalField label={labels.bossExtract} value={bossExtractStr} onChange={setBossExtractStr} />
                  <DecimalField label={labels.rdExpense} value={rdExpenseStr} onChange={setRdExpenseStr} />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[#007AFF]/25 bg-[#007AFF]/[0.07] p-3.5 dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.12]">
                  <div>
                    <div className="text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {labels.optimalSplit} · {labels.salary}
                    </div>
                    <div className="mt-0.5 text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(bossResult.optimalSalary)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {labels.bonus}
                    </div>
                    <div className="mt-0.5 text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(bossResult.optimalBonus)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {labels.dividend}
                    </div>
                    <div className="mt-0.5 text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(bossResult.optimalDividend)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.totalTax}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(bossResult.totalTaxBurden)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.effectiveRate}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {bossResult.effectiveTaxRate.toFixed(2)}%
                    </div>
                  </div>
                  <div className="rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.netCash}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(bossResult.bossNetCash)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3">
                    <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">{labels.vsPureDiv}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-emerald-800 dark:text-emerald-200">
                      +{formatCny(bossResult.savingsVsPureDividend)}
                    </div>
                  </div>
                </div>

                {/* Invoice Game */}
                <div className="mt-4 border-t border-black/[0.07] pt-4 dark:border-white/[0.09]">
                  <h3 className="mb-2.5 text-[13.5px] font-bold text-zinc-900 dark:text-white">
                    {labels.invGameTitle}
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <DecimalField label={labels.vatRate} value={vatRateStr} onChange={setVatRateStr} suffix="%" />
                    <DecimalField label={labels.noInvDiscount} value={noInvDiscStr} onChange={setNoInvDiscStr} suffix="%" />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                      <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.withInvCost}</div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                        ¥{bossResult.invoiceComparison.withInvoiceNetCostPer100.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                      <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.noInvCost}</div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                        ¥{bossResult.invoiceComparison.noInvoiceNetCostPer100.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                      <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.breakEven}</div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-[#007AFF] dark:text-[#60A5FA]">
                        {(bossResult.invoiceComparison.breakEvenDiscountRate * 100).toFixed(2)}%
                      </div>
                    </div>
                  </div>
                  <p className="mt-2.5 rounded-xl border border-black/[0.07] bg-white/55 px-3 py-2 text-[12px] font-medium leading-relaxed text-zinc-700 dark:border-white/[0.09] dark:bg-zinc-950/45 dark:text-zinc-200">
                    {bossResult.invoiceComparison.verdict}（{labels.advPer100k}:{' '}
                    <span className="font-bold tabular-nums">
                      {formatCny(bossResult.invoiceComparison.netAdvantagePer100k)}
                    </span>
                    ）
                  </p>
                </div>
              </section>

              {/* Social Security Cap & 30-Staff Disability Fund Cliff */}
              <section className={glassCard}>
                <div className="mb-3 flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
                  <h2 className="text-[15px] font-bold text-zinc-950 dark:text-white">
                    {labels.laborTitle}
                  </h2>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <DecimalField label={labels.curHeadcount} value={curHeadStr} onChange={setCurHeadStr} />
                  <DecimalField label={labels.plannedHires} value={plannedHireStr} onChange={setPlannedHireStr} />
                  <DecimalField label={labels.avgWage} value={avgWageStr} onChange={setAvgWageStr} />
                  <DecimalField
                    label={`${labels.disabledCnt}${labels.disabledHint}`}
                    value={disabledCntStr}
                    onChange={setDisabledCntStr}
                  />
                  <DecimalField label={labels.localRatio} value={localRatioStr} onChange={setLocalRatioStr} suffix="%" />
                  <DecimalField label={labels.bossMonthlySal} value={bossMonthlySalStr} onChange={setBossMonthlySalStr} />
                  <DecimalField label={labels.ssCap} value={ssCapStr} onChange={setSsCapStr} />
                  <DecimalField label={labels.compSsRate} value={compSsRateStr} onChange={setCompSsRateStr} suffix="%" />
                </div>

                <div
                  className={`mt-4 rounded-2xl border p-3.5 text-[12.5px] font-medium leading-relaxed ${
                    laborResult.crossedExemptThreshold
                      ? 'border-rose-500/35 bg-rose-500/12 text-rose-900 dark:text-rose-200'
                      : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {laborResult.crossedExemptThreshold ? (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span>{laborResult.summary}</span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.cappedBase}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(laborResult.cappedBossBase)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.annualSavedByCap}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCny(laborResult.bossAnnualSavedByCap)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.annualDisability}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(laborResult.annualDisabilityFund)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.cliffCostPerHire}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatCny(laborResult.marginalCliffCostPerHire)}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: CROSS-BORDER & CUSTOMS */}
          {activeTab === 'cross_border' && (
            <div className="space-y-4">
              {/* Reconciler */}
              <section className={glassCard}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-zinc-950 dark:text-white">
                    {labels.reconcileTitle}
                  </h2>
                  <button
                    type="button"
                    onClick={() => void syncForexRates(true)}
                    disabled={fxLoading}
                    className="flex items-center gap-1 rounded-full border border-black/[0.08] bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 transition active:scale-95 disabled:opacity-50 dark:border-white/[0.12] dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <RefreshCw className={`h-3 w-3 ${fxLoading ? 'animate-spin' : ''}`} />
                    <span>{labels.syncLiveFxBtn}</span>
                  </button>
                </div>

                {/* Term & Currency selectors */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1 rounded-xl border border-black/[0.08] bg-black/[0.04] p-1 dark:border-white/[0.1] dark:bg-white/[0.06]">
                    {TRADE_TERMS.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => setTradeTerm(term)}
                        className={`rounded-lg px-3 py-1 text-[12px] font-bold transition ${
                          tradeTerm === term
                            ? 'bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-white'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1">
                    {FX_CURRENCIES.map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => handleCurrencyChange(cur)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                          fxCurrency === cur
                            ? 'border-[#007AFF] bg-[#007AFF] text-white dark:border-[#0A84FF] dark:bg-[#0A84FF]'
                            : 'border-black/[0.08] bg-white/60 text-zinc-600 dark:border-white/[0.1] dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <DecimalField
                    label={`${labels.declaredForeign} (${fxCurrency})`}
                    value={declaredForeignStr}
                    onChange={setDeclaredForeignStr}
                  />
                  <DecimalField
                    label={`${labels.freightForeign} (${fxCurrency})`}
                    value={freightForeignStr}
                    onChange={setFreightForeignStr}
                  />
                  <DecimalField
                    label={`${labels.insuranceForeign} (${fxCurrency})`}
                    value={insuranceForeignStr}
                    onChange={setInsuranceForeignStr}
                  />
                  <DecimalField label={labels.fxRate} value={fxRateStr} onChange={setFxRateStr} />
                  <DecimalField label={labels.actualEInvoice} value={actualEInvoiceStr} onChange={setActualEInvoiceStr} />
                  <DecimalField label={labels.exportRebateRate} value={exportRebateRateStr} onChange={setExportRebateRateStr} suffix="%" />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.restoredFob}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(reconcileResult.restoredFobCNY)}
                    </div>
                    <div className="text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                      {reconcileResult.restoredFobForeign.toLocaleString()} {fxCurrency}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.expectedRebate}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCny(reconcileResult.expectedRebateCNY)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.overClaimRisk}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatCny(reconcileResult.overClaimedRebateRiskCNY)}
                    </div>
                  </div>
                </div>

                <div
                  className={`mt-3 rounded-2xl border p-3 text-[12px] font-medium leading-relaxed ${
                    reconcileResult.riskLevel === 'high'
                      ? 'border-rose-500/35 bg-rose-500/12 text-rose-900 dark:text-rose-200'
                      : reconcileResult.riskLevel === 'warning'
                      ? 'border-amber-500/30 bg-amber-500/12 text-amber-900 dark:text-amber-200'
                      : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {reconcileResult.note}
                </div>
              </section>

              {/* Import Duty Cascade */}
              <section className={glassCard}>
                <h2 className="mb-3 text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.customsCalcTitle}
                </h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <DecimalField label={labels.cifCNY} value={cifCnyStr} onChange={setCifCnyStr} />
                  <DecimalField label={labels.tariffRate} value={tariffRateStr} onChange={setTariffRateStr} suffix="%" />
                  <DecimalField label={labels.exciseRate} value={exciseRateStr} onChange={setExciseRateStr} suffix="%" />
                  <DecimalField label={labels.importVatRate} value={importVatRateStr} onChange={setImportVatRateStr} suffix="%" />
                  <DecimalField label={labels.fobExportCNY} value={fobOutCnyStr} onChange={setFobOutCnyStr} />
                  <DecimalField label={labels.exportRebateRate} value={customsRebateRateStr} onChange={setCustomsRebateRateStr} suffix="%" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.exciseComposite}</div>
                    <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(customsResult.exciseCompositePriceCNY)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.totalImportTax}</div>
                    <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(customsResult.totalImportTaxCNY)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.landedTotal}</div>
                    <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-zinc-950 dark:text-white">
                      {formatCny(customsResult.landedTotalCNY)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-black/[0.06] bg-white/60 p-2.5 dark:border-white/[0.08] dark:bg-zinc-950/45">
                    <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">{labels.nonRefundVat}</div>
                    <div
                      className={`mt-0.5 text-[13.5px] font-bold tabular-nums ${
                        customsResult.nonRefundableVatCostCNY > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-zinc-950 dark:text-white'
                      }`}
                    >
                      {formatCny(customsResult.nonRefundableVatCostCNY)}
                    </div>
                  </div>
                </div>
              </section>

              {/* DTA Withholding Shield */}
              <section className={glassCard}>
                <h2 className="mb-3 text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.dtaTitle}
                </h2>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {JURISDICTIONS.map((jur) => (
                    <button
                      key={jur}
                      type="button"
                      onClick={() => setDtaJurisdiction(jur)}
                      className={`rounded-xl border px-3 py-1.5 text-[12px] font-bold transition active:scale-95 ${
                        dtaJurisdiction === jur
                          ? 'border-[#007AFF] bg-[#007AFF] text-white dark:border-[#0A84FF] dark:bg-[#0A84FF]'
                          : 'border-black/[0.08] bg-white/65 text-zinc-700 dark:border-white/[0.1] dark:bg-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {jur}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                      {labels.incomeType}
                    </span>
                    <select
                      value={dtaIncomeType}
                      onChange={(e) => setDtaIncomeType(e.target.value as DtaIncomeType)}
                      className="w-full rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 text-[14px] font-semibold text-zinc-900 outline-none dark:border-white/[0.12] dark:bg-zinc-950/60 dark:text-zinc-50"
                    >
                      <option value="dividend">{labels.incomeTypes.dividend}</option>
                      <option value="interest">{labels.incomeTypes.interest}</option>
                      <option value="royalty">{labels.incomeTypes.royalty}</option>
                    </select>
                  </label>
                  <DecimalField label={labels.amountCNY} value={dtaAmountStr} onChange={setDtaAmountStr} />
                  <DecimalField label={labels.holdingRatio} value={holdingRatioStr} onChange={setHoldingRatioStr} suffix="%" />
                </div>

                <div className="mt-3 rounded-2xl border border-[#007AFF]/25 bg-[#007AFF]/[0.07] p-3.5 dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.12]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-zinc-950 dark:text-white">
                      {dtaResult.treatyName}
                    </span>
                    <span className="text-[12px] font-bold tabular-nums text-[#007AFF] dark:text-[#60A5FA]">
                      {labels.statutoryVsTreaty}: {(dtaResult.statutoryRate * 100).toFixed(0)}% →{' '}
                      {(dtaResult.appliedRate * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[12px] text-zinc-700 dark:text-zinc-300">{dtaResult.summary}</span>
                    <span className="text-[16px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {labels.dtaSavings}: {formatCny(dtaResult.taxSavingsCNY)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5">
                  <div className="text-[11.5px] font-bold text-zinc-700 dark:text-zinc-300">
                    {labels.boTitle}
                  </div>
                  {dtaResult.beneficialOwnerChecklist.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 rounded-xl border border-black/[0.05] bg-white/55 px-3 py-2 text-[11.5px] text-zinc-700 dark:border-white/[0.07] dark:bg-zinc-950/40 dark:text-zinc-300"
                    >
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* BOTTOM COPILOT REVIEW PANEL */}
          <section className={glassCard}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
                <h2 className="text-[15px] font-bold text-zinc-950 dark:text-white">
                  {labels.copilotTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                className="flex items-center gap-1 rounded-xl border border-black/[0.08] bg-white/80 px-2.5 py-1.5 text-[11.5px] font-semibold text-zinc-700 transition active:scale-95 dark:border-white/[0.12] dark:bg-zinc-800 dark:text-zinc-200"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>{labels.pasteBtn}</span>
              </button>
            </div>
            <p className="mt-1 text-[11.5px] text-zinc-500 dark:text-zinc-400">{labels.copilotSub}</p>

            <textarea
              rows={3}
              maxLength={2000}
              value={copilotPrompt}
              onChange={(e) => setCopilotPrompt(e.target.value)}
              placeholder={labels.placeholder}
              className="mt-3 w-full resize-none rounded-2xl border border-black/[0.08] bg-white/80 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 dark:border-white/[0.12] dark:bg-zinc-950/60 dark:text-zinc-50 dark:focus:border-[#0A84FF]"
            />

            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[11px] tabular-nums text-zinc-400">
                {copilotPrompt.length} / 2000
              </span>
              <button
                type="button"
                onClick={() => void handleSubmitCopilot()}
                disabled={copilotLoading}
                className="flex items-center gap-1.5 rounded-2xl bg-[#007AFF] px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#0066D6] disabled:opacity-60 active:scale-[0.98] dark:bg-[#0A84FF] dark:hover:bg-[#0077ED]"
              >
                {copilotLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{copilotLoading ? labels.submittingBtn : labels.submitBtn}</span>
              </button>
            </div>

            {copilotError ? (
              <div className="mt-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-[12.5px] font-medium text-rose-800 dark:text-rose-200">
                {copilotError}
              </div>
            ) : null}

            {copilotResult ? (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-black/[0.08] bg-white/70 p-3.5 dark:border-white/[0.1] dark:bg-zinc-950/60">
                {copilotResult.warnings && copilotResult.warnings.length > 0 ? (
                  <div className="space-y-1.5 rounded-xl border border-rose-500/35 bg-rose-500/12 p-3 text-[12px] font-medium leading-relaxed text-rose-900 dark:text-rose-200">
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <span>{labels.warningsLabel}</span>
                    </div>
                    {copilotResult.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                  </div>
                ) : null}

                {copilotResult.answer ? (
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-100">
                    {copilotResult.answer}
                  </p>
                ) : null}

                {copilotResult.policyRefs && copilotResult.policyRefs.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                      {labels.policyRefsLabel}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {copilotResult.policyRefs.map((ref, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-black/[0.07] bg-black/[0.04] px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-zinc-200"
                        >
                          {ref}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {copilotResult.disclaimer ? (
                  <p className="border-t border-black/[0.06] pt-2 text-[10.5px] leading-relaxed text-zinc-500 dark:border-white/[0.08] dark:text-zinc-400">
                    {copilotResult.disclaimer}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
};

export default TaxCustomsPanel;
