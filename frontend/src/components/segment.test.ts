import { describe, expect, test } from "vitest";
import type { Clause, ClauseAudit } from "../types/events";
import { guessContractType, segmentText } from "./segment";

function fakeAudit(overrides: Partial<ClauseAudit>): ClauseAudit {
  return {
    clause_id: "c002",
    risk_level: "high",
    title: "测试风险",
    analysis: "测试分析",
    evidence_quote: "押金不予退还",
    quote_start: 14,
    quote_end: 20,
    citations: [],
    citation_verified: true,
    risk_tags: [],
    negotiation: null,
    trace: {
      retrieval_mode: "hybrid",
      retrieved: [],
      rule_findings: [],
      verifier: {
        passed: true,
        retried: false,
        issues: [],
        removed_citations: [],
        level_upgraded: false,
      },
      raw_citations: [],
      latency_ms: 10,
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    },
    ...overrides,
  };
}

describe("segmentText and guessContractType", () => {
  test("segments cover full text and mark quote", () => {
    const text = "第一条 租期一年。\n第二条 押金不予退还。";
    const clauses: Clause[] = [
      { clause_id: "c001", index: 1, title: null, text: "第一条 租期一年。", start: 0, end: 9 },
      { clause_id: "c002", index: 2, title: null, text: "第二条 押金不予退还。", start: 10, end: 21 },
    ];
    const segs = segmentText(
      text,
      clauses,
      { c002: fakeAudit({ risk_level: "high", quote_start: 14, quote_end: 20 }) },
      ["c001"],
    );
    expect(segs.map((s) => s.text).join("")).toBe(text);
    expect(segs.find((s) => s.isQuote)?.text).toBe("押金不予退还");
    expect(segs.find((s) => s.clauseId === "c001")?.level).toBe("safe");
  });

  test("guess contract type", () => {
    expect(guessContractType("房屋租赁合同 出租方 承租人")).toBe("rental");
    expect(guessContractType("大学生实习协议 实习生 实习补贴")).toBe("internship");
    expect(guessContractType("劳动合同书 甲方聘用乙方为全职员工")).toBe("labor");
  });
});
