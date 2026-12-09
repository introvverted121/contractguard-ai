import { describe, expect, test } from "vitest";
import rawEvents from "../../../../backend/tests/fixtures/sample_events.json";
import { auditReducer, initialAuditState } from "../../state/auditReducer";
import type { AuditEvent } from "../../types/events";
import { exportMarkdown } from "./exportMarkdown";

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
  });
});
