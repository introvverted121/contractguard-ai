import { describe, expect, test } from "vitest";
import rawEvents from "../../../backend/tests/fixtures/sample_events.json";
import { auditReducer, initialAuditState } from "./auditReducer";
import type { AuditEvent } from "../types/events";

describe("auditReducer", () => {
  test("replaying backend fixture yields done state", () => {
    const s = (rawEvents as unknown as AuditEvent[]).reduce(
      (st, e) => auditReducer(st, { type: "event", event: e }),
      auditReducer(initialAuditState, { type: "start" }),
    );
    expect(s.status).toBe("done");
    expect(s.clauses.length).toBeGreaterThan(0);
    expect(s.normalizedText.length).toBeGreaterThan(0);
    expect(Object.keys(s.results).length + s.safeIds.length).toBeGreaterThan(0);
    expect(s.summary?.overall_risk).toMatch(/high|medium|low/);
    expect(s.missing.length).toBeGreaterThan(0);
  });

  test("error event keeps streaming", () => {
    const s = auditReducer(
      { ...initialAuditState, status: "streaming" },
      {
        type: "event",
        event: {
          event: "error",
          data: { code: "clause_failed", message: "单条解析失败", clause_id: "c002" },
        },
      },
    );
    expect(s.status).toBe("streaming");
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0].clause_id).toBe("c002");
  });

  test("patch_negotiation updates clause negotiation", () => {
    const base = (rawEvents as unknown as AuditEvent[]).reduce(
      (st, e) => auditReducer(st, { type: "event", event: e }),
      auditReducer(initialAuditState, { type: "start" }),
    );
    const firstId = Object.keys(base.results)[0];
    const updated = auditReducer(base, {
      type: "patch_negotiation",
      clauseId: firstId,
      negotiation: {
        polite: "温和沟通",
        firm: "坚定维权",
        suggested_revision: "修改文本",
      },
    });
    expect(updated.results[firstId].negotiation?.polite).toBe("温和沟通");
  });
});
