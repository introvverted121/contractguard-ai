import { describe, expect, test } from "vitest";
import { htmlToContractText } from "./docx";
import { joinPdfTextItems } from "./pdf";

describe("local document parsers", () => {
  test("html table to markdown", () => {
    const out = htmlToContractText(
      "<p>第一条</p><table><tr><td>租金</td><td>2500</td></tr><tr><td>押金</td><td>5000</td></tr></table>",
    );
    expect(out).toContain("第一条");
    expect(out).toContain("| 租金 | 2500 |");
    expect(out).toContain("| 押金 | 5000 |");
  });

  test("pdf items joined by EOL", () => {
    expect(
      joinPdfTextItems([
        { str: "第一条", hasEOL: true },
        { str: "租期", hasEOL: false },
      ]),
    ).toBe("第一条\n租期");
  });
});
