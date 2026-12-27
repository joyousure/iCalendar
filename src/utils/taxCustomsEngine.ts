import { getChineseHolidayDay } from './holidayCn';

export type TrafficLightStatus = 'green' | 'yellow' | 'red';
export type TradeTerm = 'FOB' | 'CFR' | 'CIF';
export type DtaIncomeType = 'dividend' | 'interest' | 'royalty';
export type DtaJurisdiction = 'US' | 'SG' | 'HK' | 'VN' | 'TH' | 'MX' | 'EU';
export type ComplianceRole = 'individual' | 'self_employed' | 'corporate' | 'exporter' | 'cross_border';

export interface IndividualTax2026Result {
  separateComprehensiveTax: number; separateBonusTax: number; separateTotalTax: number; separateNetIncome: number;
  combinedTotalTax: number; combinedNetIncome: number; recommendedMethod: 'separate' | 'combined';
  taxSaved: number; advice: string; bonusTrapWarning: string | null;
}
export interface SelfEmployedTrafficLightResult {
  threshold: number; projectedSpecial: number; projectedNormal: number; projectedTotal: number;
  status: TrafficLightStatus; isExemptNormal: boolean; vatPayable: number;
  normalExemptSavings: number; remainingExemptQuota: number; warning: string;
}
export interface BossCashflowGameResult {
  optimalSalary: number; optimalBonus: number; optimalDividend: number; citPayable: number;
  rdSuperDeduction: number; iitPayable: number; totalTaxBurden: number; effectiveTaxRate: number;
  bossNetCash: number; pureDividendNetCash: number; savingsVsPureDividend: number;
  invoiceComparison: {
    withInvoiceNetCostPer100: number; noInvoiceNetCostPer100: number; breakEvenDiscountRate: number;
    winner: 'with_invoice' | 'no_invoice' | 'tie'; netAdvantagePer100k: number; verdict: string;
  };
}
export interface LaborDisabilityFundResult {
  projectedHeadcount: number; cappedBossBase: number; bossMonthlyCompanySocial: number; bossAnnualSavedByCap: number;
  isCurrentExempt: boolean; isProjectedExempt: boolean; crossedExemptThreshold: boolean;
  shortfallDisabledHeads: number; collectionFactor: number; annualDisabilityFund: number;
  marginalCliffCostPerHire: number; summary: string;
}
export interface ExportReconcileResult {
  tradeTerm: TradeTerm; restoredFobForeign: number; restoredFobCNY: number; actualEInvoiceCNY: number;
  diffCNY: number; expectedRebateCNY: number; overClaimedRebateRiskCNY: number;
  riskLevel: 'safe' | 'warning' | 'high'; note: string;
}
export interface CustomsImportExportInput {
  cifCNY: number; tariffRate: number; exciseRate: number; vatRate: number;
  fobExportCNY?: number; exportRebateRate?: number;
}
export interface CustomsImportExportResult {
  tariffCNY: number; exciseCompositePriceCNY: number; exciseTaxCNY: number; importVatCNY: number;
  totalImportTaxCNY: number; landedTotalCNY: number; exportRebateCNY: number; nonRefundableVatCostCNY: number;
}
export interface CrossBorderDtaResult {
  jurisdiction: DtaJurisdiction; treatyName: string; incomeType: DtaIncomeType;
  statutoryRate: number; treatyRate: number; appliedRate: number; statutoryTaxCNY: number;
  appliedTaxCNY: number; taxSavingsCNY: number; holdingQualified: boolean;
  beneficialOwnerChecklist: string[]; summary: string;
}
export interface ComplianceCalendarEvent {
  id: string; date: string; originalDay15?: string; shiftedDays: number; title: string;
  category: 'vat_cit' | 'annual' | 'export' | 'cross_border' | 'disability';
  role: ComplianceRole; priority: 'high' | 'medium'; detail: string;
}

const r2 = (n: number): number => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0);
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
const normRate = (rate: number, maxRate = 0.99): number =>
  !Number.isFinite(rate) || rate <= 0 ? 0 : clamp(rate > 1 ? rate / 100 : rate, 0, maxRate);

const COMP_BRACKETS: ReadonlyArray<[number, number, number]> = [
  [36000, 0.03, 0], [144000, 0.1, 2520], [300000, 0.2, 16920], [420000, 0.25, 31920],
  [660000, 0.3, 52920], [960000, 0.35, 85920], [Infinity, 0.45, 181920],
];
const BONUS_BRACKETS: ReadonlyArray<[number, number, number]> = [
  [3000, 0.03, 0], [12000, 0.1, 210], [25000, 0.2, 1410], [35000, 0.25, 2660],
  [55000, 0.3, 4410], [80000, 0.35, 7160], [Infinity, 0.45, 15160],
];
const BONUS_TRAPS: ReadonlyArray<[number, number, number]> = [
  [36000, 38566.67, 36000], [144000, 160500, 144000], [300000, 318333.33, 300000],
  [420000, 447500, 420000], [660000, 706538.46, 660000], [960000, 1120000, 960000],
];

function progressiveTax(x: number, table: ReadonlyArray<[number, number, number]>): number {
  const v = Math.max(0, x);
  for (const [limit, rate, quick] of table) if (v <= limit) return r2(Math.max(0, v * rate - quick));
  return 0;
}
const calcCompTax = (taxable: number): number => progressiveTax(taxable, COMP_BRACKETS);
const calcBonusTax = (bonus: number): number => {
  const x = Math.max(0, bonus);
  if (x <= 0) return 0;
  const avg = x / 12;
  for (const [limit, rate, quick] of BONUS_BRACKETS) if (avg <= limit) return r2(Math.max(0, x * rate - quick));
  return 0;
};

export function calcIndividualTax2026(
  annualIncome: number, annualBonus: number, specialDeduction: number, socialSecurity: number
): IndividualTax2026Result {
  const inc = Math.max(0, annualIncome);
  const bonus = Math.max(0, annualBonus);
  const ss = Math.max(0, socialSecurity);
  const deduct = 60000 + Math.max(0, specialDeduction) + ss;

  const separateComprehensiveTax = calcCompTax(inc - deduct);
  const separateBonusTax = calcBonusTax(bonus);
  const separateTotalTax = r2(separateComprehensiveTax + separateBonusTax);
  const combinedTotalTax = calcCompTax(inc + bonus - deduct);
  const recommendedMethod: 'separate' | 'combined' = separateTotalTax <= combinedTotalTax ? 'separate' : 'combined';
  const taxSaved = r2(Math.abs(combinedTotalTax - separateTotalTax));
  const gross = inc + bonus;

  let bonusTrapWarning: string | null = null;
  for (const [lo, hi, cap] of BONUS_TRAPS) {
    if (bonus > lo && bonus <= hi) {
      const loss = r2(Math.max(0, (cap - calcBonusTax(cap)) - (bonus - separateBonusTax)));
      bonusTrapWarning = `年终奖 ${r2(bonus)} 元落入跳档无效断层（${lo.toLocaleString()}–${hi.toLocaleString()} 元），单独计税比发 ${cap.toLocaleString()} 元少到手 ${loss} 元；建议压至 ${cap.toLocaleString()} 元，差额 ${r2(bonus - cap)} 元并入工资发放。`;
      break;
    }
  }
  const advice = taxSaved < 0.01
    ? '单独计税与并入综合所得计税税负一致，任选其一即可。'
    : recommendedMethod === 'separate'
    ? `建议选「年终奖单独计税」，比并入综合所得少缴 ${taxSaved.toLocaleString()} 元，实际多到手同等现金。`
    : `建议选「并入综合所得计税」，可充分利用免征额与专项扣除，比单独计税少缴 ${taxSaved.toLocaleString()} 元。`;

  return {
    separateComprehensiveTax, separateBonusTax, separateTotalTax,
    separateNetIncome: r2(gross - separateTotalTax - ss), combinedTotalTax,
    combinedNetIncome: r2(gross - combinedTotalTax - ss), recommendedMethod, taxSaved, advice, bonusTrapWarning,
  };
}

export function calcSelfEmployedTrafficLight2026(
  invoicedSpecial: number, invoicedNormal: number, plannedInvoice: number, isPlannedSpecial: boolean
): SelfEmployedTrafficLightResult {
  const threshold = 300000;
  const vatRate = 0.01;
  const projectedSpecial = r2(Math.max(0, invoicedSpecial) + (isPlannedSpecial ? Math.max(0, plannedInvoice) : 0));
  const projectedNormal = r2(Math.max(0, invoicedNormal) + (isPlannedSpecial ? 0 : Math.max(0, plannedInvoice)));
  const projectedTotal = r2(projectedSpecial + projectedNormal);
  const isExemptNormal = projectedTotal <= threshold;
  const vatPayable = r2(isExemptNormal ? projectedSpecial * vatRate : projectedTotal * vatRate);
  const normalExemptSavings = r2(isExemptNormal ? projectedNormal * vatRate : 0);
  const remainingExemptQuota = r2(Math.max(0, threshold - projectedTotal));

  const status: TrafficLightStatus = !isExemptNormal ? 'red' : projectedTotal >= 240000 ? 'yellow' : 'green';
  const warning = status === 'red'
    ? `已突破 2026 财税 10 号公告季度 30 万元起征点（超额 ${r2(projectedTotal - threshold).toLocaleString()} 元），普票与专票须全额按 1% 计税，预计应纳增值税 ${vatPayable.toLocaleString()} 元。`
    : status === 'yellow'
    ? `季度开票已达起征点 ${Math.round((projectedTotal / threshold) * 100)}%（余 ${remainingExemptQuota.toLocaleString()} 元），谨防跨线触发普票全额补税；专票部分仍按 1% 计税。`
    : `预计季销 ${projectedTotal.toLocaleString()} 元，距 30 万免征起征点尚余 ${remainingExemptQuota.toLocaleString()} 元，普票免征增值税。`;

  return { threshold, projectedSpecial, projectedNormal, projectedTotal, status, isExemptNormal, vatPayable, normalExemptSavings, remainingExemptQuota, warning };
}

export function calcBossCashflowAndInvoiceGame(
  profit: number, bossTotalExtract: number, rdExpense: number, noInvoiceDiscountRate: number, vatRate: number
): BossCashflowGameResult {
  const safeProfit = Math.max(0, profit);
  const targetExtract = Math.min(safeProfit, Math.max(0, bossTotalExtract));
  const rdSuperDeduction = r2(Math.max(0, rdExpense));
  const citRateOf = (taxable: number): number => (taxable <= 3000000 ? 0.05 : 0.25);

  const evalSplit = (salary: number, bonus: number) => {
    const sal = Math.min(salary, targetExtract);
    const bon = Math.min(bonus, Math.max(0, targetExtract - sal));
    const corpTaxable = Math.max(0, safeProfit - sal - bon - rdSuperDeduction);
    const cit = r2(corpTaxable * citRateOf(corpTaxable));
    const div = Math.min(Math.max(0, targetExtract - sal - bon), Math.max(0, safeProfit - sal - bon - cit));
    const iit = r2(calcCompTax(sal - 60000) + calcBonusTax(bon) + div * 0.2);
    return { sal: r2(sal), bon: r2(bon), div: r2(div), cit, iit, totalTax: r2(cit + iit), netCash: r2(sal + bon + div - iit) };
  };

  let best = evalSplit(0, 0);
  const pureDividendNetCash = best.netCash;
  const step = targetExtract > 0 ? Math.max(12000, Math.round(targetExtract / 24)) : 12000;
  for (let s = 0; s <= targetExtract; s += step) {
    for (const b of [0, 36000, 144000, 300000, 420000]) {
      if (s + b <= targetExtract) {
        const cand = evalSplit(s, b);
        if (cand.totalTax < best.totalTax) best = cand;
      }
    }
  }
  const fullSal = evalSplit(targetExtract, 0);
  if (fullSal.totalTax < best.totalTax) best = fullSal;

  const baseCit = citRateOf(Math.max(0, safeProfit - rdSuperDeduction));
  const vRate = normRate(vatRate, 0.25);
  const dRate = normRate(noInvoiceDiscountRate, 0.6);
  const vatCredit = (100 * vRate) / (1 + vRate);
  const surchargeSaved = vatCredit * 0.12;
  const citShield = (100 / (1 + vRate)) * baseCit;
  const withInvoiceNetCostPer100 = r2(100 - vatCredit - surchargeSaved - citShield);
  const noInvoiceNetCostPer100 = r2(100 * (1 - dRate));
  const breakEvenDiscountRate = r2((vatCredit + surchargeSaved + citShield) / 100);
  const diff100 = r2(noInvoiceNetCostPer100 - withInvoiceNetCostPer100);
  const winner: 'with_invoice' | 'no_invoice' | 'tie' = Math.abs(diff100) < 0.05 ? 'tie' : diff100 > 0 ? 'with_invoice' : 'no_invoice';
  const verdict = winner === 'with_invoice'
    ? `要专票更划算：无票折让需至少达到 ${(breakEvenDiscountRate * 100).toFixed(2)}% 才打平（当前 ${(dRate * 100).toFixed(1)}%）。`
    : winner === 'no_invoice'
    ? `仅算现金账无票折让更低，但须承担稽查与成本不得扣除风险（盈亏平衡折让 ${(breakEvenDiscountRate * 100).toFixed(2)}%）。`
    : `两种方案净现金成本持平（盈亏平衡折让 ${(breakEvenDiscountRate * 100).toFixed(2)}%），合规优先索要专票。`;

  return {
    optimalSalary: best.sal, optimalBonus: best.bon, optimalDividend: best.div,
    citPayable: best.cit, rdSuperDeduction, iitPayable: best.iit, totalTaxBurden: best.totalTax,
    effectiveTaxRate: safeProfit > 0 ? r2((best.totalTax / safeProfit) * 100) : 0,
    bossNetCash: best.netCash, pureDividendNetCash, savingsVsPureDividend: r2(best.netCash - pureDividendNetCash),
    invoiceComparison: { withInvoiceNetCostPer100, noInvoiceNetCostPer100, breakEvenDiscountRate, winner, netAdvantagePer100k: r2(Math.abs(diff100) * 1000), verdict },
  };
}

export function calcLaborAndDisabilityFund2026(
  currentHeadcount: number, plannedNewHires: number, avgAnnualWageCNY: number, disabledEmployeesCount: number,
  localDisabilityRatio: number, bossMonthlySalaryCNY: number, socialSecurityBaseCap: number, companySocialRate: number
): LaborDisabilityFundResult {
  const curN = Math.max(0, Math.floor(currentHeadcount));
  const hires = Math.max(0, Math.floor(plannedNewHires));
  const projectedHeadcount = curN + hires;
  const ratio = localDisabilityRatio > 0.2 ? localDisabilityRatio / 100 : Math.max(0, localDisabilityRatio);
  const rate = normRate(companySocialRate, 0.5);
  const cap = Math.max(0, socialSecurityBaseCap);
  const bossSal = Math.max(0, bossMonthlySalaryCNY);
  const cappedBossBase = r2(Math.min(bossSal, cap > 0 ? cap : bossSal));
  const bossMonthlyCompanySocial = r2(cappedBossBase * rate);
  const bossAnnualSavedByCap = r2(Math.max(0, bossSal - cappedBossBase) * rate * 12);

  const isCurrentExempt = curN <= 30;
  const isProjectedExempt = projectedHeadcount <= 30;
  const crossedExemptThreshold = isCurrentExempt && !isProjectedExempt;
  const actualRatio = projectedHeadcount > 0 ? Math.max(0, disabledEmployeesCount) / projectedHeadcount : 0;
  const shortfallDisabledHeads = isProjectedExempt ? 0 : r2(Math.max(0, projectedHeadcount * ratio - Math.max(0, disabledEmployeesCount)));
  const collectionFactor = isProjectedExempt ? 0 : actualRatio >= 0.01 ? 0.5 : 0.9;
  const annualDisabilityFund = isProjectedExempt ? 0 : r2(shortfallDisabledHeads * Math.max(0, avgAnnualWageCNY) * collectionFactor);
  const marginalCliffCostPerHire = crossedExemptThreshold && hires > 0 ? r2(annualDisabilityFund / hires) : 0;

  const summary = crossedExemptThreshold
    ? `招聘 ${hires} 人后人数由 ${curN} 增至 ${projectedHeadcount} 人，跨过“30人（含）以下免征残保金”红线，将触发年缴残保金 ${annualDisabilityFund.toLocaleString()} 元（新增人均隐性成本 ${marginalCliffCostPerHire.toLocaleString()} 元/年）。`
    : isProjectedExempt
    ? `招聘后共 ${projectedHeadcount} 人，仍在 30 人免征范围内，残保金 0 元；老板社保基数封顶 ${cappedBossBase.toLocaleString()} 元。`
    : `预计年缴残保金 ${annualDisabilityFund.toLocaleString()} 元（按 ${Math.round(collectionFactor * 100)}% 减征）；老板社保封顶年省 ${bossAnnualSavedByCap.toLocaleString()} 元。`;

  return { projectedHeadcount, cappedBossBase, bossMonthlyCompanySocial, bossAnnualSavedByCap, isCurrentExempt, isProjectedExempt, crossedExemptThreshold, shortfallDisabledHeads, collectionFactor, annualDisabilityFund, marginalCliffCostPerHire, summary };
}

export function reconcileExportDeclarationAndEInvoice(
  tradeTerm: TradeTerm, customsDeclaredForeign: number, freightForeign: number,
  insuranceForeign: number, exchangeRate: number, actualEInvoiceCNY: number, exportRebateRate: number
): ExportReconcileResult {
  const declared = Math.max(0, customsDeclaredForeign);
  const restoredFobForeign = r2(
    tradeTerm === 'CIF' ? Math.max(0, declared - Math.max(0, freightForeign) - Math.max(0, insuranceForeign))
      : tradeTerm === 'CFR' ? Math.max(0, declared - Math.max(0, freightForeign))
      : declared
  );
  const restoredFobCNY = r2(restoredFobForeign * Math.max(0, exchangeRate));
  const einv = Math.max(0, actualEInvoiceCNY);
  const rebateR = normRate(exportRebateRate, 0.2);
  const diffCNY = r2(einv - restoredFobCNY);
  const expectedRebateCNY = r2(restoredFobCNY * rebateR);
  const overClaimedRebateRiskCNY = r2(Math.max(0, diffCNY) * rebateR);
  const relGap = restoredFobCNY > 0 ? Math.abs(diffCNY) / restoredFobCNY : einv > 0 ? 1 : 0;
  const riskLevel: 'safe' | 'warning' | 'high' = diffCNY > 500 || relGap > 0.03 ? 'high' : relGap > 0.005 ? 'warning' : 'safe';
  const note = riskLevel === 'high' && diffCNY > 0
    ? `出口数电票高于还原 FOB ${diffCNY.toLocaleString()} 元（虚增退税风险 ${overClaimedRebateRiskCNY.toLocaleString()} 元），须在单证备案前冲红重开。`
    : riskLevel === 'warning'
    ? `数电票与还原 FOB 存在小额汇差 ${diffCNY.toLocaleString()} 元，建议留存银行水单与运费发票备查。`
    : `核销匹配：${tradeTerm} 还原 FOB 与出口数电票差异在安全阈值内。`;
  return { tradeTerm, restoredFobForeign, restoredFobCNY, actualEInvoiceCNY: einv, diffCNY, expectedRebateCNY, overClaimedRebateRiskCNY, riskLevel, note };
}

export function calcCustomsAndExportRebate2026(input: CustomsImportExportInput): CustomsImportExportResult {
  const cif = Math.max(0, input.cifCNY);
  const tRate = normRate(input.tariffRate, 1);
  const eRate = normRate(input.exciseRate, 0.95);
  const vRate = normRate(input.vatRate, 0.3);
  const fobOut = Math.max(0, input.fobExportCNY ?? 0);
  const rRate = normRate(input.exportRebateRate ?? 0, vRate || 0.13);
  const tariffCNY = r2(cif * tRate);
  const exciseCompositePriceCNY = eRate > 0 ? r2((cif + tariffCNY) / (1 - eRate)) : r2(cif + tariffCNY);
  const exciseTaxCNY = eRate > 0 ? r2(exciseCompositePriceCNY * eRate) : 0;
  const importVatCNY = r2((cif + tariffCNY + exciseTaxCNY) * vRate);
  const totalImportTaxCNY = r2(tariffCNY + exciseTaxCNY + importVatCNY);
  return {
    tariffCNY, exciseCompositePriceCNY, exciseTaxCNY, importVatCNY, totalImportTaxCNY,
    landedTotalCNY: r2(cif + totalImportTaxCNY), exportRebateCNY: r2(fobOut * rRate),
    nonRefundableVatCostCNY: r2(fobOut * Math.max(0, vRate - rRate)),
  };
}

const DTA_TABLE: Record<DtaJurisdiction, { name: string; divQ: number; divG: number; interest: number; royalty: number }> = {
  HK: { name: '《内地和香港税收安排》', divQ: 0.05, divG: 0.1, interest: 0.07, royalty: 0.07 },
  SG: { name: '《中新税收协定》', divQ: 0.05, divG: 0.1, interest: 0.1, royalty: 0.1 },
  US: { name: '《中美税收协定》', divQ: 0.1, divG: 0.1, interest: 0.1, royalty: 0.1 },
  VN: { name: '《中越税收协定》', divQ: 0.1, divG: 0.1, interest: 0.1, royalty: 0.1 },
  TH: { name: '《中泰税收协定》', divQ: 0.15, divG: 0.2, interest: 0.1, royalty: 0.15 },
  MX: { name: '《中墨税收协定》', divQ: 0.05, divG: 0.1, interest: 0.1, royalty: 0.1 },
  EU: { name: '《中欧（德/荷基准）税收协定》', divQ: 0.05, divG: 0.1, interest: 0.1, royalty: 0.1 },
};

export function calcCrossBorderDTA2026(
  incomeType: DtaIncomeType, amountCNY: number, targetJurisdiction: DtaJurisdiction, holdingRatio: number
): CrossBorderDtaResult {
  const amt = Math.max(0, amountCNY);
  const holdingQualified = normRate(holdingRatio, 1) >= 0.25;
  const p = DTA_TABLE[targetJurisdiction];
  const statutoryRate = 0.1;
  const treatyRate = incomeType === 'dividend' ? (holdingQualified ? p.divQ : p.divG) : incomeType === 'interest' ? p.interest : p.royalty;
  const appliedRate = Math.min(statutoryRate, treatyRate);
  const statutoryTaxCNY = r2(amt * statutoryRate);
  const appliedTaxCNY = r2(amt * appliedRate);
  const taxSavingsCNY = r2(statutoryTaxCNY - appliedTaxCNY);
  const beneficialOwnerChecklist = [
    '受益所有人（BO）须具备实质性经营活动（避免无实质空壳导管平台）。',
    '股息适用 5% 协定优惠税率前，须连续直接持股满 12 个月且比例不低于 25%。',
    '受益所有人对所得及财产拥有所有权与独立支配权，无合同转付义务。',
  ];
  const summary = taxSavingsCNY > 0
    ? `适用${p.name}，预提税率由 ${(statutoryRate * 100).toFixed(0)}% 降至 ${(appliedRate * 100).toFixed(0)}%，节税 ${taxSavingsCNY.toLocaleString()} 元（须留存 BO 备查资料）。`
    : `适用${p.name}，按国内法定孰低税率 ${(appliedRate * 100).toFixed(0)}% 执行${incomeType === 'dividend' && !holdingQualified ? '（未达25%直接持股门槛）' : ''}。`;
  return { jurisdiction: targetJurisdiction, treatyName: p.name, incomeType, statutoryRate, treatyRate, appliedRate, statutoryTaxCNY, appliedTaxCNY, taxSavingsCNY, holdingQualified, beneficialOwnerChecklist, summary };
}

function shiftToWorkday(year: number, month1Based: number, day: number): { date: string; shiftedDays: number } {
  const c = new Date(year, month1Based - 1, day);
  for (let shift = 0; shift < 20; shift++) {
    const ds = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
    let h = null;
    try { h = getChineseHolidayDay(ds); } catch {}
    const dow = c.getDay();
    if (h ? !h.isOffDay : dow >= 1 && dow <= 5) return { date: ds, shiftedDays: shift };
    c.setDate(c.getDate() + 1);
  }
  return { date: `${year}-${String(month1Based).padStart(2, '0')}-${String(day).padStart(2, '0')}`, shiftedDays: 0 };
}

export function generateComplianceCalendarEvents(year: number, roles: ComplianceRole[]): ComplianceCalendarEvent[] {
  const active = new Set<ComplianceRole>(roles.length > 0 ? roles : ['corporate']);
  const events: ComplianceCalendarEvent[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const s = shiftToWorkday(year, m, 15);
    const isQ = m === 1 || m === 4 || m === 7 || m === 10;
    if (active.has('corporate') || active.has('self_employed')) {
      events.push({ id: `tax_layer_${year}_${mm}_deadline`, date: s.date, originalDay15: `${year}-${mm}-15`, shiftedDays: s.shiftedDays, title: isQ ? `${m}月大征期（季报+增值税）` : `${m}月大征期（月报申报）`, category: 'vat_cit', role: active.has('corporate') ? 'corporate' : 'self_employed', priority: isQ ? 'high' : 'medium', detail: s.shiftedDays > 0 ? `原定 ${m} 月 15 日遇节假日/周末顺延 ${s.shiftedDays} 天。` : '按期完成增值税、附加税、个税扣缴及企税预缴申报。' });
    }
    if (active.has('exporter')) {
      events.push({ id: `tax_layer_${year}_${mm}_export_docs`, date: s.date, originalDay15: `${year}-${mm}-15`, shiftedDays: s.shiftedDays, title: `${m}月出口退税单证备案红线`, category: 'export', role: 'exporter', priority: 'high', detail: '核对报关单还原 FOB、出口数电票、提单与结汇水单，确保申报后 15 日内归档。' });
    }
    if (active.has('cross_border') && isQ) {
      events.push({ id: `tax_layer_${year}_${mm}_dta_review`, date: s.date, shiftedDays: s.shiftedDays, title: `${m}月跨境预提税与 BO 备案复核`, category: 'cross_border', role: 'cross_border', priority: 'medium', detail: '核验对外支付备案与《受益所有人》实质性经营及 12 个月持股证据链。' });
    }
  }
  if (active.has('corporate')) {
    const citA = shiftToWorkday(year, 5, 31);
    events.push({ id: `tax_layer_${year}_05_cit_annual`, date: citA.date, shiftedDays: citA.shiftedDays, title: '企业所得税年度汇算清缴截止', category: 'annual', role: 'corporate', priority: 'high', detail: '确认小微优惠、研发加计扣除留存备查资料及亏损弥补。' });
    const disA = shiftToWorkday(year, 9, 30);
    events.push({ id: `tax_layer_${year}_09_disability`, date: disA.date, shiftedDays: disA.shiftedDays, title: '残保金年度申报与减征核对', category: 'disability', role: 'corporate', priority: 'medium', detail: '核对年度在职均值是否突破 30 人（含）免征临界点。' });
  }
  if (active.has('individual')) {
    const iitA = shiftToWorkday(year, 6, 30);
    events.push({ id: `tax_layer_${year}_06_iit_annual`, date: iitA.date, shiftedDays: iitA.shiftedDays, title: '个税综合所得年度汇算截止', category: 'annual', role: 'individual', priority: 'high', detail: '对比年终奖单独计税与并入综合所得方案，锁定退税红利。' });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
