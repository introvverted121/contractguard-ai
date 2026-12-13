import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, test, vi } from "vitest";
import demoRecording from "../../public/samples/compare_rental_v1_v2.json";
import { ComparePage } from "./ComparePage";

describe("ComparePage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("computes instant local diff stats and highlights changes when V1 and V2 are entered", () => {
    render(
      <MemoryRouter initialEntries={["/compare"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    const v1Box = screen.getByLabelText("V1 改前原版合同");
    const v2Box = screen.getByLabelText("V2 对方改后新版合同");

    fireEvent.change(v1Box, {
      target: {
        value: [
          "第一条 租期一年。",
          "第二条 提前退租押金全扣。",
          "第三条 双方友好协商。",
        ].join("\n"),
      },
    });
    fireEvent.change(v2Box, {
      target: {
        value: [
          "第一条 租期一年。",
          "第二条 提前三十日通知即可退租。",
          "第三条 双方友好协商。",
        ].join("\n"),
      },
    });

    expect(screen.getByText("修改 1")).toBeInTheDocument();
    expect(screen.getByText(/未改动 2 条/)).toBeInTheDocument();
    expect(screen.getByText("押金全扣")).toBeInTheDocument();
    expect(screen.getByText("三十日通知即可")).toBeInTheDocument();
  });

  test("pre-fills V1 from route state and warns when changes exceed 12", () => {
    const v1Lines = Array.from({ length: 14 }, (_, i) => `第${i + 1}条 原条款内容第${i + 1}款。`);
    const v2Lines = Array.from({ length: 14 }, (_, i) => `第${i + 1}条 新修订条款内容第${i + 1}款。`);

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/compare",
            state: {
              v1Text: v1Lines.join("\n"),
              contractType: "rental",
              sourceTitle: "已审查租房合同",
            },
          },
        ]}
      >
        <ComparePage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/已从审查工作台带入「已审查租房合同」/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("V2 对方改后新版合同"), {
      target: { value: v2Lines.join("\n") },
    });

    expect(screen.getByText(/本次变动共 14 条，已超过单次增量复审 12 条上限/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /用 V2 改走全量审查/ })).toBeInTheDocument();
  });

  test("replays 0-Key demo compare_rental_v1_v2 and renders verdict badges and savings", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(demoRecording), { status: 200 }),
      ),
    );

    render(
      <MemoryRouter initialEntries={["/compare"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /一键体验 0-Key 防暗坑演示/ }));

    await waitFor(
      () => {
        expect(screen.getByText(/节省约 75% 精审开销/)).toBeInTheDocument();
      },
      { timeout: 6000 },
    );

    expect(screen.getAllByText("暗改引入新坑").length).toBeGreaterThan(0);
    expect(screen.getAllByText("风险仍残留").length).toBeGreaterThan(0);
    expect(screen.getAllByText("风险已化解").length).toBeGreaterThan(0);
  }, 10000);
});