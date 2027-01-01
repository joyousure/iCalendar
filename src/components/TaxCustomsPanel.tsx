import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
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
  TrendingUp,
  UserRound,
  Users,
} from 'lucide-react';
import type { AppSettings, CalendarEvent } from '../types/calendar';
import { loadEventsFromStorage, saveEventsToStorage } from '../utils/storage';
import {
  fetchFourSourceForexDesk,
  loadOfflineForexDeskSnapshot,
} from '../utils/forexDeskService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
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
export type TaxTabAlias = 'personal' | 'self' | 'enterprise' | 'customs';

const TAB_ALIAS_MAP: Record<TaxTabAlias, TaxPersonaTab> = {
  personal: 'individual',
  self: 'self_employed',
  enterprise: 'boss',
  customs: 'cross_border',
};

export interface TaxCustomsPanelProps {
  settings?: AppSettings;
  onClose?: () => void;
  showToast?: (msg: string) => void;
  initialRole?: TaxPersonaTab;
  initialTab?: TaxTabAlias;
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
    invoicedSpecial: isZh ? '其中已开专票（如有）' : 'Issued Special (if any)',
    invoicedNormal: isZh ? '本季已开普票（元）' : 'Issued Normal (CNY)',
    seTaxRuleNote: isZh ? '普票免税 · 专票按1%计税' : 'Normal exempt · Special 1% VAT',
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
    fxDisclaimer: isZh
      ? '参考市场实时汇率（报关以海关计征汇率为准）'
      : 'Market reference rate (customs uses statutory FX rate)',
    fxLive: isZh ? '实时' : 'Live',
    fxCached: isZh ? '缓存' : 'Cached',
    fxFallback: isZh ? '参考' : 'Ref',
    declaredForeign: isZh ? '报关总价' : 'Declared',
    freightForeign: isZh ? '国际运费' : 'Freight',
    insuranceForeign: isZh ? '国际保费' : 'Insurance',
    actualEInvoice: isZh ? '实际出口数电票（元）' : 'Actual E-Invoice (CNY)',
    exportRebateRate: isZh ? '出口退税率（%）' : 'Rebate Rate (%)',
    syncLiveFxBtn: isZh ? '同步实时汇率' : 'Sync Live FX',
    quoteAboveFobBtn: isZh ? '引用上方核销 FOB' : 'Use Verified FOB',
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
    macroWindTitle: isZh ? '2026 宏观税策风向标' : '2026 Macro Tax Outlook',
    macroWindEnterprise: isZh
      ? '结合宏观扩内需与制造业升级窗口期，建议重点锁定研发费用加计扣除、小微优惠与留抵退税红利。'
      : 'During the 2026 domestic demand & manufacturing upgrade cycle, prioritize R&D super-deductions and VAT credit refunds.',
    macroWindCustoms: isZh
      ? '结合扩内需与外贸稳规模升级窗口期，建议重点锁定留抵退税、研发加计扣除与双边税收协定（DTA）红利。'
      : 'During the 2026 trade upgrade cycle, align VAT credit refunds, R&D deductions, and bilateral DTA treaty relief.',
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

const RECESSED_INPUT_CLASS =
  'w-full h-9 rounded-[10px] border border-transparent bg-black/[0.04] px-2.5 text-[13px] font-semibold text-[#1D1D1F] tabular-nums outline-none transition-all focus:bg-white focus:border-[#007AFF]/40 focus:ring-4 focus:ring-[#007AFF]/12 dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:focus:bg-[#1C1C1E] dark:focus:border-[#0A84FF]/50 dark:focus:ring-[#0A84FF]/15';

const PRIMARY_OPTICAL_BTN_CLASS =
  'rounded-full bg-[#007AFF] hover:bg-[#006BE6] dark:bg-[#0A84FF] dark:hover:bg-[#1A8CFF] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_rgba(0,122,255,0.22)] active:scale-[0.98] transition-all';

const SECONDARY_PILL_BTN_CLASS =
  'inline-flex items-center justify-center gap-1 rounded-full bg-black/[0.05] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-[#1D1D1F] dark:text-white text-[12px] font-medium px-3 py-1.5 transition-all active:scale-95 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';

const DISABLED_BTN_CLASS =
  'rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-black/25 dark:text-white/25 cursor-not-allowed shadow-none';

const GROOVE_WRAP_CLASS =
  'bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09] p-1 rounded-full';

const GROOVE_SUB_WRAP_CLASS =
  'bg-black/[0.045] dark:bg-white/[0.065] border border-black/[0.04] dark:border-white/[0.07] p-0.5 rounded-full';

const GROOVE_ACTIVE_CLASS =
  'bg-white text-[#1D1D1F] dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-semibold';

const GROOVE_IDLE_CLASS =
  'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium';

type RailTone = 'emerald' | 'amber' | 'red' | 'blue';

function railAlertClass(tone: RailTone): string {
  const base =
    'rounded-[14px] border border-black/[0.06] dark:border-white/[0.09] border-l-[3.5px]';
  switch (tone) {
    case 'emerald':
      return `${base} border-l-[#34C759] bg-[#34C759]/[0.04] dark:bg-[#30D158]/[0.06]`;
    case 'amber':
      return `${base} border-l-[#FF9500] bg-[#FF9500]/[0.04] dark:bg-[#FF9F0A]/[0.06]`;
    case 'red':
      return `${base} border-l-[#FF3B30] bg-[#FF3B30]/[0.04] dark:bg-[#FF453A]/[0.06]`;
    case 'blue':
    default:
      return `${base} border-l-[#007AFF] bg-[#007AFF]/[0.04] dark:border-l-[#0A84FF] dark:bg-[#0A84FF]/[0.06]`;
  }
}

interface DecimalFieldProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  suffix?: string;
}

const DecimalField: React.FC<DecimalFieldProps> = ({ label, value, onChange, suffix }) => (
  <label className="block space-y-0.5">
    <span className="block text-[10.5px] leading-tight font-medium text-[#6E6E73] dark:text-[#98989D] truncate">{label}</span>
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(sanitizeDecimal(e.target.value))}
        className={`${RECESSED_INPUT_CLASS} ${suffix ? 'pr-7' : ''}`}
      />
      {suffix ? (
        <span className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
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
  initialTab,
  todayStr,
}) => {
  const resolvedInitialRole = initialTab ? TAB_ALIAS_MAP[initialTab] : initialRole;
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
    onClose?.();
  }, [onClose]);

  // Navigation
  const [activeTab, setActiveTab] = useState<TaxPersonaTab>(resolvedInitialRole);

  // Calendar compliance layer state
  const [syncYear, setSyncYear] = useState<number>(defaultYear);
  const [isLayerFilterOpen, setIsLayerFilterOpen] = useState(false);

  useSystemBackLayer(
    Boolean(onClose) && !isLayerFilterOpen,
    handleBack,
    BACK_PRIORITY.MODAL,
    'tax-customs-panel',
    labels.title
  );
  useSystemBackLayer(
    isLayerFilterOpen,
    () => setIsLayerFilterOpen(false),
    BACK_PRIORITY.MODAL + 5,
    'tax-layer-filter'
  );
  const [selectedRoles, setSelectedRoles] = useState<ComplianceRole[]>(
    () => TAB_DEFAULT_ROLES[resolvedInitialRole]
  );
  const [syncedCount, setSyncedCount] = useState<number>(() => countStoredTaxEvents());

  useEffect(() => {
    const target = initialTab ? TAB_ALIAS_MAP[initialTab] : initialRole;
    setActiveTab(target);
    setSelectedRoles(TAB_DEFAULT_ROLES[target]);
  }, [initialTab, initialRole]);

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

  // --- Tab 2: Self-Employed (普票第一顺位默认 225000，专票第二顺位默认 0) ---
  const [invNormalStr, setInvNormalStr] = useState('225000');
  const [invSpecialStr, setInvSpecialStr] = useState('0');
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

  const mainCardClass =
    'rounded-[18px] border border-black/[0.05] bg-white p-2.5 sm:p-3 shadow-[0_2px_10px_rgba(0,0,0,0.026)] dark:border-white/[0.09] dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-[#1C1C1E] dark:shadow-[0_6px_22px_rgba(0,0,0,0.36)]';
  const subBlockClass =
    'rounded-[10px] bg-[#F8F8FA] p-2 dark:bg-[#2C2C2E]';

  const seProgressPct = Math.min(100, Math.round((seResult.projectedTotal / seResult.threshold) * 100));
  const seColorClass =
    seResult.status === 'red'
      ? 'bg-[#FF3B30]'
      : seResult.status === 'yellow'
      ? 'bg-[#FF9500]'
      : 'bg-[#34C759]';
  const seRailTone: RailTone =
    seResult.status === 'red' ? 'red' : seResult.status === 'yellow' ? 'amber' : 'emerald';

  const bonusNum = toNum(annualBonusStr);
  const isBonus36k = Math.abs(bonusNum - 36000) < 0.01;
  const isBonus37k = Math.abs(bonusNum - 37000) < 0.01;
  const isCopilotReady = copilotPrompt.trim().length > 0 && !copilotLoading;

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[#F2F2F7] dark:bg-[#000000] text-[#1D1D1F] dark:text-[#F5F5F7] antialiased">
      {/* iOS / macOS 27.3.1 Frosted Sticky Header */}
      <header
        className={`sticky top-0 shrink-0 -mx-3 sm:-mx-5 px-3 sm:px-5 pb-1 pt-0 space-y-1 bg-[#F2F2F7]/88 dark:bg-[#000000]/85 backdrop-blur-2xl border-b border-black/[0.06] dark:border-white/[0.09] ${
          isLayerFilterOpen ? 'z-50' : 'z-20'
        }`}
      >
        <div className="max-w-5xl mx-auto w-full min-h-[32px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[15px] sm:text-lg font-extrabold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 truncate">
              <Scale className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" strokeWidth={1.9} />
              <span className="truncate">{labels.title}</span>
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Compact Header Optical Compliance Calendar Micro-Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLayerFilterOpen((v) => !v)}
                aria-expanded={isLayerFilterOpen}
                aria-label={labels.syncBtn}
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap transition-all active:scale-95 cursor-pointer border backdrop-blur-md ${
                  syncedCount > 0
                    ? 'bg-[#007AFF]/10 border-[#007AFF]/20 text-[#007AFF] dark:bg-[#0A84FF]/18 dark:border-[#0A84FF]/30 dark:text-[#60A5FA]'
                    : 'bg-black/[0.05] border-transparent text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#F5F5F7]'
                }`}
              >
                <CalendarCheck2 className="h-3.5 w-3.5 shrink-0" />
                <span>{labels.isZh ? `${syncYear}守护(${syncedCount})` : `${syncYear} (${syncedCount})`}</span>
              </button>

              {isLayerFilterOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/[0.08] dark:bg-black/35 backdrop-blur-[1px]"
                    onClick={() => setIsLayerFilterOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[290px] sm:w-[320px] rounded-[20px] bg-white/98 dark:bg-[#1C1C1E]/98 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.14] shadow-2xl p-3.5 space-y-2.5 text-start">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5">
                        <CalendarCheck2 className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF]" />
                        <span>{labels.isZh ? '合规日历同步' : 'Compliance Sync'}</span>
                      </span>
                      <div className="relative flex items-center">
                        <select
                          aria-label={labels.yearLabel}
                          value={syncYear}
                          onChange={(e) => setSyncYear(Number(e.target.value))}
                          className="appearance-none h-7 rounded-[10px] border border-transparent bg-black/[0.04] pl-2.5 pr-6 text-[11.5px] font-bold text-[#1D1D1F] tabular-nums outline-none transition-all focus:bg-white focus:border-[#007AFF]/40 focus:ring-4 focus:ring-[#007AFF]/12 dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:focus:bg-[#1C1C1E] cursor-pointer"
                        >
                          <option value={2026}>2026</option>
                          <option value={2027}>2027</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                      </div>
                    </div>
                    <p className="text-[10.5px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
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
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 cursor-pointer ${
                              checked
                                ? 'bg-[#007AFF] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] dark:bg-[#0A84FF]'
                                : 'bg-black/[0.05] text-[#6E6E73] hover:bg-black/[0.08] hover:text-[#1D1D1F] dark:bg-white/[0.08] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
                            }`}
                          >
                            {labels.roles[role]}
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-[10.5px] font-medium text-[#6E6E73] tabular-nums dark:text-[#98989D]">
                      {labels.isZh
                        ? `当前将同步 ${plannedLayerEvents.length} 条 ${syncYear} 日程`
                        : `${plannedLayerEvents.length} events selected for ${syncYear}`}
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleSyncComplianceLayer();
                          setIsLayerFilterOpen(false);
                        }}
                        className={`flex-1 flex items-center justify-center gap-1 h-8 px-3 text-[12px] font-semibold whitespace-nowrap cursor-pointer ${PRIMARY_OPTICAL_BTN_CLASS}`}
                      >
                        <CalendarCheck2 className="h-3.5 w-3.5" />
                        <span>{labels.syncBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearComplianceLayer}
                        disabled={syncedCount === 0}
                        className="flex items-center justify-center gap-1 h-8 rounded-full bg-black/[0.05] hover:bg-[#FF3B30]/12 px-3 text-[12px] font-medium text-[#FF3B30] transition disabled:opacity-35 disabled:cursor-not-allowed active:scale-[0.98] dark:bg-white/[0.08] dark:hover:bg-[#FF453A]/18 dark:text-[#FF6961] cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{labels.clearBtn}</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {onClose ? (
              <CircleCloseButton onClick={handleBack} ariaLabel={labels.close} dataBack />
            ) : null}
          </div>
        </div>

        {/* Native Frosted Segmented Groove: 个人 | 个体 | 企业 | 关务 */}
        <div className="max-w-5xl mx-auto w-full shrink-0">
          <div
            role="tablist"
            className={`h-9 [@media(max-height:580px)]:h-8 grid grid-cols-4 items-center gap-0.5 w-full ${GROOVE_WRAP_CLASS}`}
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
                  className={`h-full flex items-center justify-center gap-1 px-2 sm:px-3 rounded-full text-xs sm:text-[13px] transition-all cursor-pointer whitespace-nowrap min-w-0 ${
                    active ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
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

      {/* Scrollable Body — Portrait First-Screen Stack / Landscape 7:5 Locked Dual-Column */}
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+18px)] landscape:overflow-hidden landscape:focus-within:overflow-y-auto landscape:pb-2">
        <div className="max-w-5xl mx-auto w-full landscape:h-full landscape:min-h-0 grid grid-cols-1 landscape:grid-cols-12 lg:grid-cols-12 gap-2 landscape:gap-3 lg:gap-4 items-start landscape:items-stretch pt-2 pb-16 landscape:py-2">
          {/* LEFT COLUMN (7/12): Active Calculator */}
          <div className="landscape:col-span-7 lg:col-span-7 landscape:h-full landscape:min-h-0 landscape:overflow-y-auto landscape:overscroll-contain landscape:pr-0.5 space-y-2 min-w-0">
            {/* TAB 1: INDIVIDUAL */}
            {activeTab === 'individual' && (
              <div className="space-y-2">
                <section className={mainCardClass}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.indTitle}
                    </h2>
                    <div className={`h-7 inline-flex items-center gap-0.5 ${GROOVE_SUB_WRAP_CLASS}`}>
                      <button
                        type="button"
                        onClick={() => setAnnualBonusStr('36000')}
                        className={`h-full flex items-center justify-center rounded-full px-2.5 text-[11px] transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                          isBonus36k ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                        }`}
                      >
                        3.6万
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnnualBonusStr('37000')}
                        className={`h-full flex items-center justify-center rounded-full px-2.5 text-[11px] transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                          isBonus37k
                            ? 'bg-white text-[#C93400] dark:bg-[#3A3A3C] dark:text-[#FF9F0A] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] font-semibold'
                            : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#98989D] dark:hover:text-[#F5F5F7] font-medium'
                        }`}
                      >
                        {labels.isZh ? '3.7万断层' : '37k Trap'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <DecimalField label={labels.annualIncome} value={annualIncomeStr} onChange={setAnnualIncomeStr} />
                    <DecimalField label={labels.annualBonus} value={annualBonusStr} onChange={setAnnualBonusStr} />
                    <DecimalField label={labels.specialDeduction} value={specialDeductStr} onChange={setSpecialDeductStr} />
                    <DecimalField label={labels.socialSecurity} value={socialSecStr} onChange={setSocialSecStr} />
                  </div>
                </section>

                <section className={`${mainCardClass} space-y-2`}>
                  <div className="grid grid-cols-2 gap-1.5">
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
                        className={`rounded-[14px] p-2.5 transition ${
                          opt.active
                            ? 'border border-[#007AFF]/25 bg-[#007AFF]/[0.05] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.1]'
                            : `${subBlockClass} border border-transparent`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {opt.title}
                          </span>
                          {opt.active ? (
                            <span className="rounded-full bg-[#007AFF] px-2 py-0.5 text-[9.5px] font-bold text-white dark:bg-[#0A84FF] shrink-0">
                              {labels.recommended}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1.5 space-y-0.5">
                          <div className="text-[10.5px] text-[#6E6E73] dark:text-[#98989D]">
                            {labels.taxPayable}
                          </div>
                          <div className="text-[17px] font-bold text-[#1D1D1F] tabular-nums dark:text-[#F5F5F7] leading-tight">
                            {formatCny(opt.tax)}
                          </div>
                          <div className="text-[10.5px] font-medium text-[#6E6E73] tabular-nums dark:text-[#98989D]">
                            {labels.netCash}: {formatCny(opt.net)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className={`p-2.5 text-[12px] font-medium leading-relaxed text-[#1D1D1F] dark:text-emerald-200 ${railAlertClass('emerald')}`}>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                      <span className="tabular-nums">
                        {labels.isZh &&
                        indResult.recommendedMethod === 'separate' &&
                        indResult.taxSaved >= 0.01
                          ? `推荐「年终奖单独计税」，直接少交个税 ¥${indResult.taxSaved.toLocaleString('zh-CN')}（多拿回 ¥${indResult.taxSaved.toLocaleString('zh-CN')} 现金）`
                          : indResult.advice}
                      </span>
                    </div>
                  </div>

                  {indResult.bonusTrapWarning ? (
                    <div className={`p-2.5 text-[12px] font-medium leading-relaxed text-[#1D1D1F] dark:text-amber-200 ${railAlertClass('amber')}`}>
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF9500] dark:text-[#FF9F0A]" />
                        <div>
                          <div className="font-bold">{labels.bonusTrapTitle}</div>
                          <div className="mt-0.5 text-[#6E6E73] dark:text-amber-200/90 tabular-nums">{indResult.bonusTrapWarning}</div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            )}

            {/* TAB 2: SELF-EMPLOYED */}
            {activeTab === 'self_employed' && (
              <div className="space-y-2">
                <section className={mainCardClass}>
                  <div className="mb-2">
                    <h2 className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.seTitle}
                    </h2>
                    <p className="mt-0.5 text-[10.5px] leading-tight text-[#6E6E73] dark:text-[#98989D]">{labels.seSub}</p>
                  </div>

                  {/* 普票第一顺位（默认 225000），专票第二顺位（默认 0） */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <DecimalField label={labels.invoicedNormal} value={invNormalStr} onChange={setInvNormalStr} />
                    <DecimalField label={labels.invoicedSpecial} value={invSpecialStr} onChange={setInvSpecialStr} />
                    <DecimalField label={labels.plannedInvoice} value={plannedInvStr} onChange={setPlannedInvStr} />
                    <div className="space-y-0.5">
                      <span className="block text-[10.5px] leading-tight font-medium text-[#6E6E73] dark:text-[#98989D] truncate">
                        {labels.plannedType}
                      </span>
                      <div className={`grid grid-cols-2 gap-0.5 h-9 items-center ${GROOVE_SUB_WRAP_CLASS}`}>
                        <button
                          type="button"
                          onClick={() => setIsPlannedSpecial(false)}
                          className={`h-full flex items-center justify-center rounded-full text-[12px] transition-all cursor-pointer whitespace-nowrap ${
                            !isPlannedSpecial ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                          }`}
                        >
                          {labels.normalInv}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsPlannedSpecial(true)}
                          className={`h-full flex items-center justify-center rounded-full text-[12px] transition-all cursor-pointer whitespace-nowrap ${
                            isPlannedSpecial ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                          }`}
                        >
                          {labels.specialInv}
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                <section className={`${mainCardClass} space-y-2`}>
                  {/* Left-Rail Traffic Light Meter */}
                  <div className={`p-2.5 ${railAlertClass(seRailTone)}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${seColorClass}`} />
                        <span className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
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
                      <span className="text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(seResult.projectedTotal)} / ¥300,000
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${seColorClass}`}
                        style={{ width: `${seProgressPct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-[11.5px] font-medium leading-relaxed text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                        {seResult.warning}
                      </p>
                      <span className="text-[10.5px] font-semibold text-[#007AFF] dark:text-[#60A5FA] whitespace-nowrap">
                        {labels.seTaxRuleNote}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className={subBlockClass}>
                      <div className="text-[10.5px] text-[#6E6E73] dark:text-[#98989D]">
                        {labels.remainingQuota}
                      </div>
                      <div className="mt-0.5 text-[14.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(seResult.remainingExemptQuota)}
                      </div>
                    </div>
                    <div className={subBlockClass}>
                      <div className="text-[10.5px] text-[#6E6E73] dark:text-[#98989D]">
                        {labels.vatPayable}
                      </div>
                      <div className="mt-0.5 text-[14.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(seResult.vatPayable)}
                      </div>
                    </div>
                    <div className={subBlockClass}>
                      <div className="text-[10.5px] text-[#6E6E73] dark:text-[#98989D]">
                        {labels.exemptSavings}
                      </div>
                      <div className="mt-0.5 text-[14.5px] font-bold tabular-nums text-[#248A3D] dark:text-[#30D158]">
                        {formatCny(seResult.normalExemptSavings)}
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* TAB 3: BOSS / SME */}
            {activeTab === 'boss' && (
              <div className="space-y-2">
                {/* 2026 宏观税策风向标 */}
                <div className={`px-2.5 py-1.5 text-[11px] leading-snug ${railAlertClass('blue')}`}>
                  <div className="flex items-start gap-2">
                    <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
                    <div>
                      <span className="font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mr-1.5">
                        {labels.macroWindTitle}
                      </span>
                      <span className="text-[#6E6E73] dark:text-[#98989D]">
                        {labels.macroWindEnterprise}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cashflow & Invoice Game */}
                <section className={mainCardClass}>
                  <h2 className="mb-2 text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {labels.bossSandTitle}
                  </h2>
                  <div className="grid grid-cols-3 gap-1.5">
                    <DecimalField label={labels.profit} value={profitStr} onChange={setProfitStr} />
                    <DecimalField label={labels.bossExtract} value={bossExtractStr} onChange={setBossExtractStr} />
                    <DecimalField label={labels.rdExpense} value={rdExpenseStr} onChange={setRdExpenseStr} />
                  </div>

                  <div className={`mt-2 grid grid-cols-3 gap-1.5 p-2 ${railAlertClass('blue')}`}>
                    <div>
                      <div className="text-[10px] font-medium text-[#6E6E73] dark:text-[#98989D] truncate">
                        {labels.optimalSplit} · {labels.salary}
                      </div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(bossResult.optimalSalary)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                        {labels.bonus}
                      </div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(bossResult.optimalBonus)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                        {labels.dividend}
                      </div>
                      <div className="mt-0.5 text-[14px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(bossResult.optimalDividend)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <div className={subBlockClass}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.totalTax}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(bossResult.totalTaxBurden)}
                      </div>
                    </div>
                    <div className={subBlockClass}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.effectiveRate}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {bossResult.effectiveTaxRate.toFixed(2)}%
                      </div>
                    </div>
                    <div className={subBlockClass}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.netCash}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(bossResult.bossNetCash)}
                      </div>
                    </div>
                    <div className={`p-2 ${railAlertClass('emerald')}`}>
                      <div className="text-[10px] text-[#248A3D] dark:text-[#30D158]">{labels.vsPureDiv}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-emerald-200">
                        +{formatCny(bossResult.savingsVsPureDividend)}
                      </div>
                    </div>
                  </div>

                  {/* Invoice Game */}
                  <div className="mt-2 border-t border-black/[0.06] pt-2 dark:border-white/[0.09]">
                    <h3 className="mb-1.5 text-[12.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.invGameTitle}
                    </h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      <DecimalField label={labels.vatRate} value={vatRateStr} onChange={setVatRateStr} suffix="%" />
                      <DecimalField label={labels.noInvDiscount} value={noInvDiscStr} onChange={setNoInvDiscStr} suffix="%" />
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      <div className={`${subBlockClass} !p-2`}>
                        <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.withInvCost}</div>
                        <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                          ¥{bossResult.invoiceComparison.withInvoiceNetCostPer100.toFixed(2)}
                        </div>
                      </div>
                      <div className={`${subBlockClass} !p-2`}>
                        <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.noInvCost}</div>
                        <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                          ¥{bossResult.invoiceComparison.noInvoiceNetCostPer100.toFixed(2)}
                        </div>
                      </div>
                      <div className={`${subBlockClass} !p-2`}>
                        <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.breakEven}</div>
                        <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#007AFF] dark:text-[#60A5FA]">
                          {(bossResult.invoiceComparison.breakEvenDiscountRate * 100).toFixed(2)}%
                        </div>
                      </div>
                    </div>
                    <p className={`mt-2 px-2.5 py-1.5 text-[11.5px] font-medium leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7] ${railAlertClass('blue')}`}>
                      {bossResult.invoiceComparison.verdict}（{labels.advPer100k}:{' '}
                      <span className="font-bold tabular-nums">
                        {formatCny(bossResult.invoiceComparison.netAdvantagePer100k)}
                      </span>
                      ）
                    </p>
                  </div>
                </section>

                {/* Social Security Cap & 30-Staff Disability Fund Cliff */}
                <section className={mainCardClass}>
                  <div className="mb-2 flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
                    <h2 className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.laborTitle}
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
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
                    className={`mt-2.5 p-2.5 text-[12px] font-medium leading-relaxed ${
                      laborResult.crossedExemptThreshold
                        ? `${railAlertClass('red')} text-[#1D1D1F] dark:text-rose-200`
                        : `${railAlertClass('emerald')} text-[#1D1D1F] dark:text-emerald-200`
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {laborResult.crossedExemptThreshold ? (
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF3B30] dark:text-[#FF453A]" />
                      ) : (
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                      )}
                      <span className="tabular-nums">{laborResult.summary}</span>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.cappedBase}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(laborResult.cappedBossBase)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.annualSavedByCap}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#248A3D] dark:text-[#30D158]">
                        {formatCny(laborResult.bossAnnualSavedByCap)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.annualDisability}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(laborResult.annualDisabilityFund)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.cliffCostPerHire}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#FF3B30] dark:text-[#FF453A]">
                        {formatCny(laborResult.marginalCliffCostPerHire)}
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* TAB 4: CROSS-BORDER & CUSTOMS */}
            {activeTab === 'cross_border' && (
              <div className="space-y-2">
                {/* 2026 宏观税策风向标 */}
                <div className={`px-2.5 py-1.5 text-[11px] leading-snug ${railAlertClass('blue')}`}>
                  <div className="flex items-start gap-2">
                    <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
                    <div>
                      <span className="font-bold text-[#1D1D1F] dark:text-[#F5F5F7] mr-1.5">
                        {labels.macroWindTitle}
                      </span>
                      <span className="text-[#6E6E73] dark:text-[#98989D]">
                        {labels.macroWindCustoms}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Reconciler */}
                <section className={mainCardClass}>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <h2 className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.reconcileTitle}
                    </h2>
                    <button
                      type="button"
                      onClick={() => void syncForexRates(true)}
                      disabled={fxLoading}
                      className={SECONDARY_PILL_BTN_CLASS}
                    >
                      <RefreshCw className={`h-3 w-3 ${fxLoading ? 'animate-spin' : ''}`} />
                      <span>{labels.syncLiveFxBtn}</span>
                    </button>
                  </div>

                  {/* Native Frosted Term & Currency selectors */}
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className={`h-7 inline-flex items-center gap-0.5 ${GROOVE_SUB_WRAP_CLASS}`}>
                      {TRADE_TERMS.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => setTradeTerm(term)}
                          className={`h-full flex items-center justify-center rounded-full px-2.5 text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                            tradeTerm === term ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                          }`}
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                    <div className={`h-7 inline-flex items-center gap-0.5 ${GROOVE_SUB_WRAP_CLASS}`}>
                      {FX_CURRENCIES.map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => handleCurrencyChange(cur)}
                          className={`h-full flex items-center justify-center rounded-full px-2 text-[10.5px] transition-all cursor-pointer whitespace-nowrap ${
                            fxCurrency === cur ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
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

                  <p className="mt-1 text-[10px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                    {labels.fxDisclaimer}
                  </p>

                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.restoredFob}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(reconcileResult.restoredFobCNY)}
                      </div>
                      <div className="text-[9.5px] tabular-nums text-[#6E6E73] dark:text-[#98989D] truncate">
                        {reconcileResult.restoredFobForeign.toLocaleString()} {fxCurrency}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.expectedRebate}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#248A3D] dark:text-[#30D158]">
                        {formatCny(reconcileResult.expectedRebateCNY)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.overClaimRisk}</div>
                      <div className="mt-0.5 text-[13.5px] font-bold tabular-nums text-[#FF3B30] dark:text-[#FF453A]">
                        {formatCny(reconcileResult.overClaimedRebateRiskCNY)}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`mt-1.5 p-2 text-[11px] font-medium leading-snug tabular-nums ${
                      reconcileResult.riskLevel === 'high'
                        ? `${railAlertClass('red')} text-[#1D1D1F] dark:text-rose-200`
                        : reconcileResult.riskLevel === 'warning'
                        ? `${railAlertClass('amber')} text-[#1D1D1F] dark:text-amber-200`
                        : `${railAlertClass('emerald')} text-[#1D1D1F] dark:text-emerald-200`
                    }`}
                  >
                    {reconcileResult.note}
                  </div>
                </section>

                {/* Import Duty Cascade */}
                <section className={mainCardClass}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                    <h2 className="text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {labels.customsCalcTitle}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        const nextFob = String(Math.max(0, Math.round(reconcileResult.restoredFobCNY)));
                        setFobOutCnyStr(nextFob);
                        notify(
                          labels.isZh
                            ? `已引用上方核销 FOB：¥${Number(nextFob).toLocaleString('zh-CN')}`
                            : `Imported FOB: ¥${Number(nextFob).toLocaleString('zh-CN')}`
                        );
                      }}
                      className={SECONDARY_PILL_BTN_CLASS}
                    >
                      <ArrowDownRight className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF]" />
                      <span>{labels.quoteAboveFobBtn}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <DecimalField label={labels.cifCNY} value={cifCnyStr} onChange={setCifCnyStr} />
                    <DecimalField label={labels.tariffRate} value={tariffRateStr} onChange={setTariffRateStr} suffix="%" />
                    <DecimalField label={labels.exciseRate} value={exciseRateStr} onChange={setExciseRateStr} suffix="%" />
                    <DecimalField label={labels.importVatRate} value={importVatRateStr} onChange={setImportVatRateStr} suffix="%" />
                    <DecimalField label={labels.fobExportCNY} value={fobOutCnyStr} onChange={setFobOutCnyStr} />
                    <DecimalField label={labels.exportRebateRate} value={customsRebateRateStr} onChange={setCustomsRebateRateStr} suffix="%" />
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.exciseComposite}</div>
                      <div className="mt-0.5 text-[13px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(customsResult.exciseCompositePriceCNY)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.totalImportTax}</div>
                      <div className="mt-0.5 text-[13px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(customsResult.totalImportTaxCNY)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.landedTotal}</div>
                      <div className="mt-0.5 text-[13px] font-bold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatCny(customsResult.landedTotalCNY)}
                      </div>
                    </div>
                    <div className={`${subBlockClass} !p-2`}>
                      <div className="text-[10px] text-[#6E6E73] dark:text-[#98989D]">{labels.nonRefundVat}</div>
                      <div
                        className={`mt-0.5 text-[13px] font-bold tabular-nums ${
                          customsResult.nonRefundableVatCostCNY > 0
                            ? 'text-[#FF3B30] dark:text-[#FF453A]'
                            : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                        }`}
                      >
                        {formatCny(customsResult.nonRefundableVatCostCNY)}
                      </div>
                    </div>
                  </div>
                </section>

                {/* DTA Withholding Shield */}
                <section className={mainCardClass}>
                  <h2 className="mb-2 text-[13.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {labels.dtaTitle}
                  </h2>
                  <div className={`mb-2 inline-flex flex-wrap items-center gap-0.5 max-w-full ${GROOVE_SUB_WRAP_CLASS}`}>
                    {JURISDICTIONS.map((jur) => (
                      <button
                        key={jur}
                        type="button"
                        onClick={() => setDtaJurisdiction(jur)}
                        className={`min-h-[26px] flex items-center justify-center rounded-full px-2.5 text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                          dtaJurisdiction === jur ? GROOVE_ACTIVE_CLASS : GROOVE_IDLE_CLASS
                        }`}
                      >
                        {jur}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block space-y-0.5 col-span-2">
                      <span className="block text-[10.5px] leading-tight font-medium text-[#6E6E73] dark:text-[#98989D]">
                        {labels.incomeType}
                      </span>
                      <div className="relative flex items-center">
                        <select
                          value={dtaIncomeType}
                          onChange={(e) => setDtaIncomeType(e.target.value as DtaIncomeType)}
                          className={`${RECESSED_INPUT_CLASS} appearance-none pr-8 cursor-pointer`}
                        >
                          <option value="dividend">{labels.incomeTypes.dividend}</option>
                          <option value="interest">{labels.incomeTypes.interest}</option>
                          <option value="royalty">{labels.incomeTypes.royalty}</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
                      </div>
                    </label>
                    <DecimalField label={labels.amountCNY} value={dtaAmountStr} onChange={setDtaAmountStr} />
                    <DecimalField label={labels.holdingRatio} value={holdingRatioStr} onChange={setHoldingRatioStr} suffix="%" />
                  </div>

                  <div className={`mt-2.5 p-2.5 ${railAlertClass('blue')}`}>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[12.5px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {dtaResult.treatyName}
                      </span>
                      <span className="text-[11.5px] font-bold tabular-nums text-[#007AFF] dark:text-[#60A5FA]">
                        {labels.statutoryVsTreaty}: {(dtaResult.statutoryRate * 100).toFixed(0)}% →{' '}
                        {(dtaResult.appliedRate * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">{dtaResult.summary}</span>
                      <span className="text-[15px] font-bold tabular-nums text-[#248A3D] dark:text-[#30D158]">
                        {labels.dtaSavings}: {formatCny(dtaResult.taxSavingsCNY)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1">
                    <div className="text-[11px] font-bold text-[#6E6E73] dark:text-[#98989D]">
                      {labels.boTitle}
                    </div>
                    {dtaResult.beneficialOwnerChecklist.map((item, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 !py-1.5 text-[11px] text-[#1D1D1F] dark:text-[#F5F5F7] ${subBlockClass}`}
                      >
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN (5/12): COPILOT REVIEW PANEL */}
          <section className={`${mainCardClass} landscape:col-span-5 lg:col-span-5 landscape:h-full landscape:min-h-0 landscape:flex landscape:flex-col landscape:overflow-y-auto landscape:overscroll-contain lg:sticky lg:top-2.5 min-w-0`}>
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" />
                <h2 className="text-[14px] font-bold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  {labels.copilotTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                className={SECONDARY_PILL_BTN_CLASS}
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>{labels.pasteBtn}</span>
              </button>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[#6E6E73] dark:text-[#98989D] shrink-0">{labels.copilotSub}</p>

            <textarea
              rows={4}
              maxLength={2000}
              value={copilotPrompt}
              onChange={(e) => setCopilotPrompt(e.target.value)}
              placeholder={labels.placeholder}
              className="mt-2 w-full resize-none rounded-[10px] border border-transparent bg-black/[0.04] px-3 py-2 text-[13px] leading-relaxed text-[#1D1D1F] outline-none transition-all placeholder:text-[#6E6E73]/75 focus:bg-white focus:border-[#007AFF]/40 focus:ring-4 focus:ring-[#007AFF]/12 dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:placeholder:text-[#98989D]/70 dark:focus:bg-[#1C1C1E] dark:focus:border-[#0A84FF]/50 dark:focus:ring-[#0A84FF]/15 landscape:flex-1 landscape:min-h-[110px]"
            />

            <div className="mt-2.5 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] tabular-nums text-[#6E6E73] dark:text-[#98989D]">
                {copilotPrompt.length} / 2000
              </span>
              <button
                type="button"
                onClick={() => void handleSubmitCopilot()}
                disabled={!isCopilotReady}
                className={`flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold whitespace-nowrap ${
                  isCopilotReady ? `${PRIMARY_OPTICAL_BTN_CLASS} cursor-pointer` : DISABLED_BTN_CLASS
                }`}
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
              <div className={`mt-3 p-3 text-[12.5px] font-medium text-[#1D1D1F] dark:text-rose-200 ${railAlertClass('red')}`}>
                {copilotError}
              </div>
            ) : null}

            {copilotResult ? (
              <div className={`mt-3 space-y-2.5 p-3.5 ${subBlockClass}`}>
                {copilotResult.warnings && copilotResult.warnings.length > 0 ? (
                  <div className={`space-y-1.5 p-3 text-[12px] font-medium leading-relaxed text-[#1D1D1F] dark:text-rose-200 ${railAlertClass('red')}`}>
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-[#FF3B30] dark:text-[#FF453A]" />
                      <span>{labels.warningsLabel}</span>
                    </div>
                    {copilotResult.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                  </div>
                ) : null}

                {copilotResult.answer ? (
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {copilotResult.answer}
                  </p>
                ) : null}

                {copilotResult.policyRefs && copilotResult.policyRefs.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-bold text-[#6E6E73] dark:text-[#98989D]">
                      {labels.policyRefsLabel}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {copilotResult.policyRefs.map((ref, i) => (
                        <span
                          key={i}
                          className="rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#1D1D1F] dark:bg-white/[0.09] dark:text-[#F5F5F7]"
                        >
                          {ref}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {copilotResult.disclaimer ? (
                  <p className="border-t border-black/[0.06] pt-2 text-[10.5px] leading-relaxed text-[#6E6E73] dark:border-white/[0.09] dark:text-[#98989D]">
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
