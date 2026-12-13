export type PiiKind =
  | "id_card"
  | "phone"
  | "bank_card"
  | "email"
  | "wechat"
  | "address"
  | "party_name"
  | "custom";

export interface PiiHit {
  kind: PiiKind;
  start: number;
  end: number;
  original: string;
  placeholder: string;
}

export const MAX_TEXT_CHARS = 30000;
export const MIN_TEXT_CHARS = 20;

const KIND_PRIORITY: Record<PiiKind, number> = {
  id_card: 0,
  phone: 1,
  bank_card: 2,
  email: 3,
  wechat: 4,
  party_name: 5,
  address: 6,
  custom: 7,
};

export function validateTextLength(text: string): { ok: boolean; message?: string } {
  const trimmed = text.trim();
  if (trimmed.length < MIN_TEXT_CHARS) {
    return { ok: false, message: `合同正文至少需要 ${MIN_TEXT_CHARS} 个字符，请补充内容。` };
  }
  if (text.length > MAX_TEXT_CHARS) {
    return {
      ok: false,
      message: `合同正文共 ${text.length} 字符，超出 ${MAX_TEXT_CHARS} 字符上限，请精简后再审查。`,
    };
  }
  return { ok: true };
}

/**
 * 校验银行卡号是否符合 Luhn 算法，过滤合同编号/日期等普通长数字误命中。
 */
export function luhn(digits: string): boolean {
  if (!/^\d+$/.test(digits)) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface RawMatch {
  kind: PiiKind;
  start: number;
  end: number;
  original: string;
  rolePrefix?: string;
}

/**
 * 扫描文本中的敏感个人信息（身份证、手机、Luhn 银行卡、邮箱、微信、地址、甲乙方姓名与自定义词）。
 */
export function detectPii(text: string, customTerms: string[] = []): PiiHit[] {
  const raw: RawMatch[] = [];

  const collect = (
    re: RegExp,
    kind: PiiKind,
    groupIdx = 0,
    extraFilter?: (val: string, m: RegExpExecArray) => boolean,
    roleGetter?: (m: RegExpExecArray) => string | undefined,
  ) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const full = m[0];
      const val = m[groupIdx];
      if (!val) {
        continue;
      }
      if (extraFilter && !extraFilter(val, m)) {
        continue;
      }
      const rel = groupIdx === 0 ? 0 : full.lastIndexOf(val);
      const start = m.index + (rel >= 0 ? rel : 0);
      const end = start + val.length;
      raw.push({
        kind,
        start,
        end,
        original: val,
        rolePrefix: roleGetter ? roleGetter(m) : undefined,
      });
    }
  };

  collect(
    /(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "id_card",
  );
  collect(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "phone");
  collect(/(?<!\d)\d{16,19}(?!\d)/g, "bank_card", 0, (val) => luhn(val));
  collect(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "email");
  collect(/微信(?:号)?[:：]\s*([A-Za-z][-_A-Za-z0-9]{5,19})/g, "wechat", 1);
  collect(/(?:地址|住址|坐落于|房屋位于)[:：]?\s*([^\n，。]{4,60})/g, "address", 1, (val) => !/^\[.+\]$/.test(val));
  collect(
    /(甲方|乙方|出租人|承租人|出租方|承租方|用人单位|劳动者|实习生)(?:（[^）]*）)?[:：]\s*([^\s，。\n]{2,20})/g,
    "party_name",
    2,
    (val) => !/^\[.+\]$/.test(val),
    (m) => m[1],
  );

  for (const term of customTerms) {
    const clean = term.trim();
    if (!clean) {
      continue;
    }
    collect(new RegExp(escapeRegExp(clean), "g"), "custom");
  }

  // 先按起点升序，再按跨度降序（更长保留），同跨度则按优先级（身份证 > 银行卡）保留
  raw.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
  });

  const nonOverlapping: RawMatch[] = [];
  for (const item of raw) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (!prev || item.start >= prev.end) {
      nonOverlapping.push(item);
      continue;
    }
    // 新区间完全覆盖且比前一个更长（非相同长度），替换前一个
    const prevLen = prev.end - prev.start;
    const curLen = item.end - item.start;
    if (curLen > prevLen && item.start === prev.start) {
      nonOverlapping[nonOverlapping.length - 1] = item;
    }
  }

  // 生成占位符，保证相同原文复用同一编号占位符
  const placeholderMap = new Map<string, string>();
  const counters: Record<PiiKind, number> = {
    id_card: 0,
    phone: 0,
    bank_card: 0,
    email: 0,
    wechat: 0,
    address: 0,
    party_name: 0,
    custom: 0,
  };

  return _assignPlaceholders(nonOverlapping, placeholderMap, counters);
}

const _LABEL_PREFIX: Record<Exclude<PiiKind, "party_name">, string> = {
  id_card: "身份证号",
  phone: "手机号",
  bank_card: "银行卡号",
  email: "邮箱",
  wechat: "微信号",
  address: "地址",
  custom: "自定义",
};

function _assignPlaceholders(
  rawList: RawMatch[],
  placeholderMap: Map<string, string>,
  counters: Record<PiiKind, number>,
): PiiHit[] {
  return rawList.map((m) => {
    const cacheKey =
      m.kind === "party_name"
        ? `${m.kind}:${m.rolePrefix ?? ""}:${m.original}`
        : `${m.kind}:${m.original}`;
    let placeholder = placeholderMap.get(cacheKey);
    if (!placeholder) {
      if (m.kind === "party_name") {
        placeholder =
          m.rolePrefix === "用人单位"
            ? "[用人单位名称]"
            : `[${m.rolePrefix ?? "当事人"}姓名]`;
      } else {
        counters[m.kind] += 1;
        placeholder = `[${_LABEL_PREFIX[m.kind]}_${counters[m.kind]}]`;
      }
      placeholderMap.set(cacheKey, placeholder);
    }
    return {
      kind: m.kind,
      start: m.start,
      end: m.end,
      original: m.original,
      placeholder,
    };
  });
}

function _detectRaw(text: string, customTerms: string[] = []): RawMatch[] {
  const raw: RawMatch[] = [];

  const collect = (
    re: RegExp,
    kind: PiiKind,
    groupIdx = 0,
    extraFilter?: (val: string, m: RegExpExecArray) => boolean,
    roleGetter?: (m: RegExpExecArray) => string | undefined,
  ) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const full = m[0];
      const val = m[groupIdx];
      if (!val) {
        continue;
      }
      if (extraFilter && !extraFilter(val, m)) {
        continue;
      }
      const rel = groupIdx === 0 ? 0 : full.lastIndexOf(val);
      const start = m.index + (rel >= 0 ? rel : 0);
      const end = start + val.length;
      raw.push({
        kind,
        start,
        end,
        original: val,
        rolePrefix: roleGetter ? roleGetter(m) : undefined,
      });
    }
  };

  collect(
    /(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "id_card",
  );
  collect(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "phone");
  collect(/(?<!\d)\d{16,19}(?!\d)/g, "bank_card", 0, (val) => luhn(val));
  collect(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "email");
  collect(/微信(?:号)?[:：]\s*([A-Za-z][-_A-Za-z0-9]{5,19})/g, "wechat", 1);
  collect(/(?:地址|住址|坐落于|房屋位于)[:：]?\s*([^\n，。]{4,60})/g, "address", 1, (val) => !/^\[.+\]$/.test(val));
  collect(
    /(甲方|乙方|出租人|承租人|出租方|承租方|用人单位|劳动者|实习生)(?:（[^）]*）)?[:：]\s*([^\s，。\n]{2,20})/g,
    "party_name",
    2,
    (val) => !/^\[.+\]$/.test(val),
    (m) => m[1],
  );

  for (const term of customTerms) {
    const clean = term.trim();
    if (!clean) {
      continue;
    }
    collect(new RegExp(escapeRegExp(clean), "g"), "custom");
  }

  raw.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
  });

  const nonOverlapping: RawMatch[] = [];
  for (const item of raw) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (!prev || item.start >= prev.end) {
      nonOverlapping.push(item);
      continue;
    }
    const prevLen = prev.end - prev.start;
    const curLen = item.end - item.start;
    if (curLen > prevLen && item.start === prev.start) {
      nonOverlapping[nonOverlapping.length - 1] = item;
    }
  }
  return nonOverlapping;
}

/**
 * 对对比两版合同共享同一张占位符映射表与编号计数器，避免后文相同 PII 编号漂移造成假 Diff。
 */
export function redactPair(
  v1Text: string,
  v2Text: string,
  enabledKinds: Set<PiiKind>,
  customTerms: string[] = [],
): {
  v1Redacted: string;
  v2Redacted: string;
  v1Hits: PiiHit[];
  v2Hits: PiiHit[];
  totalHits: number;
} {
  const placeholderMap = new Map<string, string>();
  const counters: Record<PiiKind, number> = {
    id_card: 0,
    phone: 0,
    bank_card: 0,
    email: 0,
    wechat: 0,
    address: 0,
    party_name: 0,
    custom: 0,
  };
  const v1Hits = _assignPlaceholders(_detectRaw(v1Text, customTerms), placeholderMap, counters);
  const v2Hits = _assignPlaceholders(_detectRaw(v2Text, customTerms), placeholderMap, counters);
  return {
    v1Redacted: applyRedaction(v1Text, v1Hits, enabledKinds),
    v2Redacted: applyRedaction(v2Text, v2Hits, enabledKinds),
    v1Hits,
    v2Hits,
    totalHits: v1Hits.length + v2Hits.length,
  };
}

/**
 * 按选中的脱敏类别将原文中命中的敏感片段替换为统一占位符。
 */
export function applyRedaction(
  text: string,
  hits: PiiHit[],
  enabledKinds: Set<PiiKind>,
): string {
  const active = hits
    .filter((h) => enabledKinds.has(h.kind))
    .sort((a, b) => a.start - b.start);
  if (active.length === 0) {
    return text;
  }

  let cursor = 0;
  let out = "";
  for (const hit of active) {
    if (hit.start < cursor) {
      continue;
    }
    out += text.slice(cursor, hit.start) + hit.placeholder;
    cursor = hit.end;
  }
  out += text.slice(cursor);
  return out;
}
