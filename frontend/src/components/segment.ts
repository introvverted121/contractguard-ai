import type { Clause, ClauseAudit, ContractType, RiskLevel } from "../types/events";

export interface Segment {
  clauseId: string;
  text: string;
  level: RiskLevel | "pending";
  isQuote: boolean;
}

/**
 * 将规范化合同全文切分为保留间隙且精确标注证据引用区间的片段序列，拼接可无损还原原文。
 */
export function segmentText(
  normalizedText: string,
  clauses: Clause[],
  results: Record<string, ClauseAudit>,
  safeIds: string[] = [],
): Segment[] {
  if (!normalizedText) {
    return [];
  }
  if (clauses.length === 0) {
    return [{ clauseId: "", text: normalizedText, level: "pending", isQuote: false }];
  }

  const safeSet = new Set(safeIds);
  const segs: Segment[] = [];
  let cursor = 0;

  for (const c of clauses) {
    if (c.start > cursor) {
      segs.push({
        clauseId: "",
        text: normalizedText.slice(cursor, c.start),
        level: "pending",
        isQuote: false,
      });
    }

    const audit = results[c.clause_id];
    const level: RiskLevel | "pending" = audit
      ? audit.risk_level
      : safeSet.has(c.clause_id)
        ? "safe"
        : "pending";

    const qStart = audit?.quote_start ?? null;
    const qEnd = audit?.quote_end ?? null;
    const hasValidQuote =
      qStart !== null &&
      qEnd !== null &&
      qStart >= c.start &&
      qEnd <= c.end &&
      qEnd > qStart;

    if (hasValidQuote) {
      if (qStart > c.start) {
        segs.push({
          clauseId: c.clause_id,
          text: normalizedText.slice(c.start, qStart),
          level,
          isQuote: false,
        });
      }
      segs.push({
        clauseId: c.clause_id,
        text: normalizedText.slice(qStart, qEnd),
        level,
        isQuote: true,
      });
      if (qEnd < c.end) {
        segs.push({
          clauseId: c.clause_id,
          text: normalizedText.slice(qEnd, c.end),
          level,
          isQuote: false,
        });
      }
    } else {
      segs.push({
        clauseId: c.clause_id,
        text: normalizedText.slice(c.start, c.end),
        level,
        isQuote: false,
      });
    }

    cursor = c.end;
  }

  if (cursor < normalizedText.length) {
    segs.push({
      clauseId: "",
      text: normalizedText.slice(cursor),
      level: "pending",
      isQuote: false,
    });
  }

  return segs;
}

/**
 * 基于关键词启发式预选合同身份（进入脱敏确认台后仍可由用户显式修改）。
 */
export function guessContractType(text: string): ContractType {
  if (/租赁|出租人|出租方|承租人|承租方|押金|房租|租期/.test(text)) {
    return "rental";
  }
  if (/实习协议|实习生|实习补贴|实习期/.test(text)) {
    return "internship";
  }
  return "labor";
}
