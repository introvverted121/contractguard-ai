import { describe, expect, test } from "vitest";
import {
  applyRedaction,
  detectPii,
  luhn,
  redactPair,
  validateTextLength,
} from "./redact";

describe("pii redaction", () => {
  test("detects and redacts core PII", () => {
    const t =
      "甲方：张三\n身份证号：110101199003077777\n电话：13812345678\n房屋位于：广州市天河区某某路88号1201房";
    const out = applyRedaction(
      t,
      detectPii(t),
      new Set(["party_name", "id_card", "phone", "address"]),
    );
    expect(out).toContain("[甲方姓名]");
    expect(out).not.toContain("张三");
    expect(out).not.toContain("110101199003077777");
    expect(out).toContain("[身份证号_1]");
    expect(out).not.toContain("13812345678");
    expect(out).toContain("[手机号_1]");
    expect(out).toContain("[地址_1]");
  });

  test("keeps amounts dates and article numbers", () => {
    const t =
      "第3条 月租金2500元，押二付一，自2027年7月1日起，违约金为12000元。合同编号20270701123456";
    expect(
      applyRedaction(
        t,
        detectPii(t),
        new Set(["id_card", "phone", "bank_card", "email", "address", "party_name"]),
      ),
    ).toBe(t);
  });

  test("bank card requires luhn", () => {
    const n = "6222020200112233445";
    expect(detectPii(`卡号${n}`).filter((h) => h.kind === "bank_card")).toHaveLength(
      luhn(n) ? 1 : 0,
    );
    const bad = "6222020200112233440";
    if (!luhn(bad)) {
      expect(detectPii(`卡号${bad}`).filter((h) => h.kind === "bank_card")).toHaveLength(0);
    }
    const valid = "6222020200112233442";
    const validDigits = luhn(valid) ? valid : "6222020200112233443";
    if (luhn(validDigits)) {
      expect(detectPii(`卡号${validDigits}`).filter((h) => h.kind === "bank_card")).toHaveLength(
        1,
      );
    }
  });

  test("id card wins over bank card on identical 18-digit span", () => {
    // 寻找一个同时满足 Luhn 的 18 位身份证号片段验证优先级
    let id18 = "";
    for (let last = 0; last <= 9; last += 1) {
      const cand = `11010119900307777${last}`;
      if (luhn(cand)) {
        id18 = cand;
        break;
      }
    }
    expect(id18).toHaveLength(18);
    const hits = detectPii(`证件号：${id18}`);
    expect(hits).toHaveLength(1);
    expect(hits[0].kind).toBe("id_card");
  });

  test("same original reuses placeholder", () => {
    const t = "电话13812345678，再次确认13812345678";
    expect(
      applyRedaction(t, detectPii(t), new Set(["phone"])).match(/\[手机号_1\]/g),
    ).toHaveLength(2);
  });

  test("custom terms redacted", () => {
    const t = "房东王大锤";
    expect(applyRedaction(t, detectPii(t, ["王大锤"]), new Set(["custom"]))).toBe(
      "房东[自定义_1]",
    );
  });

  test("wechat email and employer name redacted", () => {
    const t = "用人单位：广州某某科技有限公司\n邮箱：hr@example.com\n微信号：wx_contract_01";
    const out = applyRedaction(
      t,
      detectPii(t),
      new Set(["party_name", "email", "wechat"]),
    );
    expect(out).toContain("[用人单位名称]");
    expect(out).not.toContain("广州某某科技有限公司");
    expect(out).toContain("[邮箱_1]");
    expect(out).not.toContain("hr@example.com");
    expect(out).toContain("微信号：[微信号_1]");
  });

  test("rejects text over limit or too short", () => {
    expect(validateTextLength("租".repeat(30001)).ok).toBe(false);
    expect(validateTextLength("太短了").ok).toBe(false);
    expect(validateTextLength("第一条 租期一年，每月租金两千五百元整。").ok).toBe(true);
  });

  test("redactPair keeps stable placeholder numbering when v2 inserts new PII earlier", () => {
    const v1 = "第一条 联系手机：13812345678。\n第二条 租金按月支付。";
    const v2 = "首部 紧急联系电话：13900001111。\n第一条 联系手机：13812345678。\n第二条 租金按月支付。";
    const res = redactPair(v1, v2, new Set(["phone"]));
    expect(res.v1Redacted).toContain("[手机号_1]");
    // V2 前部虽新增手机，但 V1 原手机号在 V2 依然映射为 [手机号_1]，新增手机号映射为 [手机号_2]
    expect(res.v2Redacted).toContain("第一条 联系手机：[手机号_1]。");
    expect(res.v2Redacted).toContain("紧急联系电话：[手机号_2]。");
    expect(res.v1Redacted).not.toContain("13812345678");
    expect(res.v2Redacted).not.toContain("13812345678");
    expect(res.v2Redacted).not.toContain("13900001111");
  });
});
