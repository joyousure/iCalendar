import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const MODEL_NAME = 'gemini-helium';
const MAX_QUESTION_LEN = 2000;
const MAX_CONTEXT_LEN = 4000;
const MAX_ROLE_LEN = 64;
const MAX_RETRIES = 1;

const ALLOWED_ORIGINS = new Set<string>([
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
]);

type RiskLevel = 'green' | 'yellow' | 'red';

interface CopilotPayload {
  ok: true;
  configured: boolean;
  model: string | null;
  riskLevel: RiskLevel;
  warnings: string[];
  answer: string;
  policyRefs: string[];
  disclaimer: string;
}

const RED_FLAG_RULES: ReadonlyArray<{ pattern: RegExp; warning: string }> = [
  {
    pattern: /虚开|买发票|买卖发票|假发票|空开发票|找票抵扣|代开发票.{0,4}无业务/,
    warning:
      '【红色合规预警｜虚开发票】无真实交易背景开具、取得增值税专用发票或普通发票，涉嫌违反《中华人民共和国发票管理办法》及《刑法》第205条/第205条之一，面临补税、滞纳金、高额罚款及刑事责任，请立即终止相关操作。',
  },
  {
    pattern: /私户收款|私人账户收款|个人账户收款|微信收款.{0,6}公账|支付宝收款.{0,6}入账|账外资金|两套账|隐瞒收入/,
    warning:
      '【红色合规预警｜私户收款/账外收入】以个人银行卡、微信或支付宝收取公司经营款项且不入账申报，违反《税收征收管理法》第63条及《反洗钱法》监测要求，在金税四期与公私账户穿透监管下极易触发稽查与偷逃税追责。',
  },
  {
    pattern: /低报关|低报价格|低报货值|少报.{0,4}关税|伪造.{0,4}报关|刷单.{0,4}退税|买单出口/,
    warning:
      '【红色合规预警｜低报关价格/虚假报关】刻意低报进口完税价格、高报或虚构出口退税货值，违反《中华人民共和国海关法》及《海关行政处罚实施条例》，构成走私或骗取出口退税风险，请如实按成交价格申报并留存完整贸易单证。',
  },
  {
    pattern: /阴阳合同|拆分.{0,4}开票.{0,4}规避|恶意.{0,4}注销/,
    warning:
      '【红色合规预警｜涉税违规风险】通过阴阳合同掩盖真实对价或人为扭曲交易实质，违背《税收征收管理法》及反避规制要求，建议回归真实业务流、合同流、发票流、资金流“四流一致”。',
  },
];

const TAX_COPILOT_SYSTEM_INSTRUCTION = `你是一位拥有近30年国家税务总局及海关总署复合实务经验的顶级财税与关务合规专家。
当前政策基准时间为：**2026年12月**。

【绝对红线与措辞规范】
1. 严禁在回答任何位置出现“避税”“合理避税”“偷漏税”“逃税”字眼！必须统一替换为：“合规节税”“税收优惠匹配”“税负结构优化”“涉税违法风险”或“税务稽查风险”。
2. 若用户问题涉及以下任意行为，必须第一时间将 riskLevel 设为 "red"，并在 warnings 数组中给出严厉的法律后果与立即整改建议：
   - 虚开发票、买卖发票、无真实交易找票抵扣
   - 私户收款、账外收入、两套账
   - 低报关价格、伪造报关单证、买单出口或虚增出口退税
   - 阴阳合同、人为拆分扭曲交易实质
3. 严禁教唆任何违法违规操作，所有方案必须满足合同流、发票流、货物流、资金流“四流一致”及真实商业目的。

【政策引用要求（基准时间：2026年12月）】
所有核心结论必须尽量附带现行有效的官方政策文号或法律法规名称，例如但不限于：
- 《中华人民共和国增值税法》（2026年1月1日起施行）及配套实施规定
- 财政部 税务总局公告2026年第10号（小规模纳税人季度30万元免征增值税及适用口径等）
- 财政部 税务总局公告2023年第30号（延续至2027年底的全年一次性奖金单独计税政策）
- 财政部 税务总局公告2023年第12号（小型微利企业减免企业所得税政策，延续至2027年底）
- 财政部 税务总局公告2023年第7号（研发费用税前加计扣除100%制度性安排）
- 财政部 税务总局公告2023年第8号（在职职工总数30人（含）以下免征残保金，延续至2027年底）
- 国家税务总局公告2018年第9号（税收协定“受益所有人”身份认定与实质性经营判断）
- 《内地和香港特别行政区关于对所得避免双重征税和防止偷漏税的安排》第四议定书及配套执行口径（提及香港时使用“税收安排”表述，避免“偷漏税”字眼可简称为《内地和香港税收安排》）
- 《中华人民共和国关税法》（2024年12月1日起施行）及《出口退（免）税单证备案管理办法》（国家税务总局公告2022年第9号）
若某项具体细则需结合地方主管税务机关或主管海关最新口径核实，请明确标注“以主管税务机关/海关最新执行口径为准”。

【输出格式要求】
必须返回合法 JSON 对象，字段如下：
- riskLevel: "green" | "yellow" | "red"
- answer: 简洁、专业、可直接落地的中文解答（分段清晰，总字数控制在 450-900 字之间，先给核心结论，再给测算/操作要点，最后给合规提示）
- policyRefs: 涉及到的 2026 现行官方政策文号/法律法规数组（2-6 条）
- warnings: 合规风险提示数组（无高风险时可为空数组；涉及红线时必须列出具体预警）`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    riskLevel: {
      type: 'string',
      enum: ['green', 'yellow', 'red'],
    },
    answer: {
      type: 'string',
      description: '专业、简洁、可直接执行的中文财税关务合规解答',
    },
    policyRefs: {
      type: 'array',
      items: { type: 'string' },
      description: '引用的官方政策文号与现行法规名称',
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
      description: '合规风险预警与整改建议',
    },
  },
  required: ['riskLevel', 'answer', 'policyRefs', 'warnings'],
} as const;

const DEFAULT_DISCLAIMER =
  '本解答基于 2026 年 12 月现行有效财税与海关政策生成，仅供合规节税与政策参考，不构成正式税务意见或海关裁定；重大事项请以主管税务机关/海关书面口径及执业税务师意见为准。';

function sanitizeComplianceTerms(text: string): string {
  return text
    .replace(/防止偷漏税/g, '规范跨境税收征管')
    .replace(/偷漏税|偷税漏税/g, '涉税违法行为')
    .replace(/合理避税|合法避税/g, '合规节税')
    .replace(/避税/g, '税负结构优化')
    .replace(/逃税/g, '涉税违规行为');
}

function detectRedFlagWarnings(text: string): string[] {
  const warnings: string[] = [];
  for (const rule of RED_FLAG_RULES) {
    if (rule.pattern.test(text)) {
      warnings.push(rule.warning);
    }
  }
  return warnings;
}

function isRiskLevel(value: unknown): value is RiskLevel {
  return value === 'green' || value === 'yellow' || value === 'red';
}

function higherRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  const rank: Record<RiskLevel, number> = { green: 0, yellow: 1, red: 2 };
  return rank[a] >= rank[b] ? a : b;
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, maxItems)
    .map((item) => sanitizeComplianceTerms(item.trim().slice(0, maxLen)));
}

function formatContextInput(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw.trim().slice(0, MAX_CONTEXT_LEN);
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    try {
      return JSON.stringify(raw).slice(0, MAX_CONTEXT_LEN);
    } catch {
      return '';
    }
  }
  return '';
}

function getHttpStatusFromError(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  if (typeof candidate.code === 'number') return candidate.code;
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function applyCopilotCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export const taxCopilotRouter = Router();

taxCopilotRouter.use('/api/tax-copilot', applyCopilotCors);

taxCopilotRouter.post(
  '/api/tax-copilot',
  express.json({ limit: '128kb' }),
  async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    const rawQuestion = typeof body?.question === 'string' ? body.question.trim() : '';

    if (!rawQuestion) {
      res.status(400).json({
        ok: false,
        error: '请输入具体的财税、社保、进出口或跨境协定合规问题。',
      });
      return;
    }

    if (rawQuestion.length > MAX_QUESTION_LEN) {
      res.status(400).json({
        ok: false,
        error: `问题长度请控制在 ${MAX_QUESTION_LEN} 字以内。`,
      });
      return;
    }

    const roleText =
      typeof body?.role === 'string' ? body.role.trim().slice(0, MAX_ROLE_LEN) : '';
    const contextText = formatContextInput(body?.context ?? body?.calcSnapshot);

    const detectedWarnings = detectRedFlagWarnings(`${rawQuestion}\n${contextText}`);
    const baseRisk: RiskLevel = detectedWarnings.length > 0 ? 'red' : 'green';

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      const payload: CopilotPayload = {
        ok: true,
        configured: false,
        model: null,
        riskLevel: baseRisk,
        warnings: detectedWarnings,
        answer:
          detectedWarnings.length > 0
            ? '当前服务端智能顾问密钥尚未配置，但系统已基于本地合规规则识别到高风险信号，请先查看上方红色合规预警。您仍可继续使用内置的 2026 年精准算税、核销与 DTA 测算工具。'
            : '当前服务端智能财税顾问尚未配置 GEMINI_API_KEY 环境变量，暂无法生成实时 AI 专家解读。请在运行环境的服务端密钥配置中补充 GEMINI_API_KEY 后重试；在此期间，所有确定性算税、残保金、进出口核销与跨境税收协定测算功能均可正常离线使用。',
        policyRefs:
          detectedWarnings.length > 0
            ? [
                '《中华人民共和国发票管理办法》',
                '《中华人民共和国税收征收管理法》第63条',
                '《中华人民共和国海关法》',
              ]
            : ['《中华人民共和国增值税法》', '财政部 税务总局公告2026年第10号'],
        disclaimer: DEFAULT_DISCLAIMER,
      };
      res.status(200).json(payload);
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const userInputParts: string[] = [
      '基准时间：2026年12月',
      roleText ? `提问者身份/场景：${roleText}` : '',
      contextText ? `当前测算快照（仅供参考）：\n${contextText}` : '',
      `用户问题：\n${rawQuestion}`,
    ].filter(Boolean);

    let lastError: unknown = null;
    let outputText: string | undefined;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const interaction = await ai.interactions.create({
          model: MODEL_NAME,
          system_instruction: TAX_COPILOT_SYSTEM_INSTRUCTION,
          input: userInputParts.join('\n\n'),
          store: false,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: RESPONSE_SCHEMA,
          },
        });
        outputText = interaction.output_text;
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        const status = getHttpStatusFromError(err);
        const retryable = status === undefined || status >= 500 || status === 503;
        if (!retryable || attempt === MAX_RETRIES) {
          break;
        }
        await sleep(300 * 2 ** attempt);
      }
    }

    if (lastError) {
      const status = getHttpStatusFromError(lastError);
      const errMessage = lastError instanceof Error ? lastError.message : String(lastError);
      console.error('[tax-copilot] upstream call failed:', { status });
      const isKeyError =
        status === 401 ||
        status === 403 ||
        /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(errMessage);
      if (isKeyError) {
        res.status(status === 400 ? 400 : 403).json({
          ok: false,
          error: '智能财税顾问凭证校验未通过，请检查服务端 Secrets 中的 GEMINI_API_KEY 设置。',
        });
        return;
      }
      if (status === 400) {
        res.status(400).json({
          ok: false,
          error: '智能财税顾问请求参数未被接受，请精简提问内容后重试。',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          ok: false,
          error: '智能财税顾问当前请求已达频率或配额上限，请稍后再试。',
        });
        return;
      }
      res.status(502).json({
        ok: false,
        error: '智能财税顾问服务暂时不可用，请稍后重试。',
      });
      return;
    }

    const trimmedOutput = typeof outputText === 'string' ? outputText.trim() : '';
    if (!trimmedOutput) {
      res.status(502).json({
        ok: false,
        error: '智能财税顾问未返回有效内容，请调整提问后重试。',
      });
      return;
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(trimmedOutput) as unknown;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }

    if (parsed) {
      const modelRisk: RiskLevel = isRiskLevel(parsed.riskLevel) ? parsed.riskLevel : 'green';
      const mergedWarnings = Array.from(
        new Set([
          ...detectedWarnings,
          ...sanitizeStringArray(parsed.warnings, 8, 400),
        ])
      );
      const rawAnswer =
        typeof parsed.answer === 'string' && parsed.answer.trim().length > 0
          ? parsed.answer.trim()
          : trimmedOutput;
      const payload: CopilotPayload = {
        ok: true,
        configured: true,
        model: MODEL_NAME,
        riskLevel: higherRisk(baseRisk, modelRisk),
        warnings: mergedWarnings,
        answer: sanitizeComplianceTerms(rawAnswer),
        policyRefs: sanitizeStringArray(parsed.policyRefs, 8, 120),
        disclaimer: DEFAULT_DISCLAIMER,
      };
      res.status(200).json(payload);
      return;
    }

    const payload: CopilotPayload = {
      ok: true,
      configured: true,
      model: MODEL_NAME,
      riskLevel: baseRisk,
      warnings: detectedWarnings,
      answer: sanitizeComplianceTerms(trimmedOutput),
      policyRefs: [],
      disclaimer: DEFAULT_DISCLAIMER,
    };
    res.status(200).json(payload);
  }
);
