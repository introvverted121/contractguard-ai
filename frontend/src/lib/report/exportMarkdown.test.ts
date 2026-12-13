import { describe, expect, test } from "vitest";
import rawEvents from "../../../../backend/tests/fixtures/sample_events.json";
import { auditReducer, initialAuditState } from "../../state/auditReducer";
import type { AuditEvent } from "../../types/events";
import {
  exportCompareMarkdown,
  exportMarkdown,
  exportNegotiationChecklist,
} from "./exportMarkdown";

describe("exportMarkdown", () => {
  test("export starts with disclaimer and groups risks", () => {
    const state = (rawEvents as unknown as AuditEvent[]).reduce(
      (st, e) => auditReducer(st, { type: "event", event: e }),
      auditReducer(initialAuditState, { type: "start" }),
    );
    const md = exportMarkdown(state, "rental");
    const lines = md.split("\n");
    expect(lines[0]).toContain("本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见");
    expect(md).toContain("高风险条款");
    expect(md).toContain("缺失必备条款");

    const checklist = exportNegotiationChecklist(state, "rental");
    expect(checklist).toContain("签约前待谈修改清单");
    expect(checklist).toContain("本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见");

    const compareMd = exportCompareMarkdown({
      contractType: "rental",
      unboundFindings: [],
      results: {},
      diffItems: [
        {
          change_id: "chg_1",
          change_type: "modified",
          title: "第六条",
          v1_text: "旧",
          v2_text: "新",
          tokens: [],
        },
      ],
    });
    expect(compareMd.split("\n")[0]).toContain(
      "本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见",
    );
  });
});
