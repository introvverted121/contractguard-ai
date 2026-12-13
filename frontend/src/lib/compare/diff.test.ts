import { describe, expect, test } from "vitest";
import { diffContracts, diffInline, splitLocalClauses } from "./diff";

describe("contract diff engine", () => {
  test("aligns clauses accurately when middle clause is added or removed without shifting rest", () => {
    const v1 = [
      "房屋租赁合同",
      "第一条 房屋坐落于测试路8号。",
      "第二条 月租金为3000元，押一付一。",
      "第三条 提前退租需赔三个月违约金。",
      "第四条 双方友好协商解决争议。",
    ].join("\n");

    const v2 = [
      "房屋租赁合同",
      "第一条 房屋坐落于测试路8号。",
      "第二条之二 房屋交付前由甲方完成深度保洁，确认设施完好后移交钥匙。",
      "第二条 月租金为3000元，押一付一。",
      "第三条 提前退租需提前三十日通知，违约金不超过半个月租金。",
      "第四条 双方友好协商解决争议。",
    ].join("\n");

    const res = diffContracts(v1, v2);
    expect(res.stats.added).toBe(1);
    expect(res.stats.removed).toBe(0);
    expect(res.stats.modified).toBe(1);
    expect(res.stats.unchanged).toBe(4);
    expect(res.changes.map((c) => c.change_type)).toEqual(["added", "modified"]);
  });

  test("computes character-level del/add tokens and handles long texts smoothly", () => {
    const tokens = diffInline(
      "乙方提前退租，押金不予退还。",
      "乙方提前三十日通知退租，押金按期退还。",
    );
    expect(tokens.some((t) => t.op === "del" && t.text.includes("不予"))).toBe(true);
    expect(tokens.some((t) => t.op === "add" && t.text.includes("三十日"))).toBe(true);

    const long1 = "第一条 " + "甲乙双方应当严格遵守合同约定事项。".repeat(20);
    const long2 = "第一条 " + "甲乙双方应当严格遵守合同补充约定事项。".repeat(20);
    const longTokens = diffInline(long1, long2);
    expect(longTokens.length).toBeGreaterThan(0);
  });

  test("splits empty and unnumbered contracts gracefully", () => {
    expect(splitLocalClauses("")).toEqual([]);
    const unnumbered = splitLocalClauses("第一段内容比较长。\n第二段补充约定事项。");
    expect(unnumbered).toHaveLength(2);
  });
});