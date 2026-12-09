import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ByokConfig } from "../lib/byok/store";
import type { ClauseAudit, FollowUpEvent } from "../types/events";
import { FollowUpDrawer } from "./FollowUpDrawer";

const mockStreamFollowup = vi.fn();

vi.mock("../lib/api/client", () => ({
  ApiError: class ApiError extends Error {
    code: string;
    status: number;
    constructor(code: string, message: string, status: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
  streamFollowup: (...args: unknown[]) => mockStreamFollowup(...args),
}));

const sampleAudit: ClauseAudit = {
  clause_id: "c002",
  risk_level: "high",
  title: "无条件没收押金",
  analysis: "提前退租即全额没收押金缺乏合法依据。",
  evidence_quote: "押金不予退还",
  quote_start: 10,
  quote_end: 16,
  citations: [],
  citation_verified: true,
  risk_tags: ["deposit"],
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
    latency_ms: 100,
    usage: { prompt_tokens: 100, completion_tokens: 50 },
  },
};

const sampleByok: ByokConfig = {
  providerId: "siliconflow",
  baseUrl: "https://api.siliconflow.cn/v1",
  apiKey: "sk-test",
  chatModel: "Qwen/Qwen2.5-72B-Instruct",
};

describe("FollowUpDrawer", () => {
  beforeEach(() => {
    mockStreamFollowup.mockReset();
  });

  test("streams tool status, tokens, and sends conversation history on follow-up", async () => {
    mockStreamFollowup.mockImplementation(
      async (
        _body: unknown,
        _cfg: unknown,
        onEvent: (ev: FollowUpEvent) => void,
      ) => {
        onEvent({
          event: "tool_call",
          data: {
            name: "search_legal_kb",
            args: { query: "押金", domain: "rental" },
            result_preview: "住房租赁条例第十条",
          },
        });
        onEvent({ event: "token", data: { text: "可以" } });
        onEvent({ event: "token", data: { text: "主张退还" } });
        onEvent({ event: "done", data: { usage: { prompt_tokens: 10, completion_tokens: 5 } } });
      },
    );

    const onClose = vi.fn();
    render(
      <FollowUpDrawer
        open
        audit={sampleAudit}
        clauseText="第二条 提前退租押金不予退还。"
        contractType="rental"
        byokConfig={sampleByok}
        onOpenByok={vi.fn()}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("如果我签了这条，法律上真的有效吗？")).toBeInTheDocument();
    expect(screen.getByText("对方拒绝修改这条，我该怎么留证据？")).toBeInTheDocument();
    expect(screen.getByText("这条最坏情况下我要赔多少？")).toBeInTheDocument();

    fireEvent.click(screen.getByText("如果我签了这条，法律上真的有效吗？"));

    await waitFor(() => {
      expect(screen.getByText(/正在检索法条/)).toBeInTheDocument();
      expect(screen.getByText("可以主张退还")).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText("针对这条条款继续提问...");
    fireEvent.change(input, { target: { value: "具体怎么留证据？" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(mockStreamFollowup).toHaveBeenCalledTimes(2);
    });

    const secondCallBody = mockStreamFollowup.mock.calls[1][0] as {
      history: { role: string; content: string }[];
      question: string;
    };
    expect(secondCallBody.history).toHaveLength(2);
    expect(secondCallBody.question).toBe("具体怎么留证据？");
  });

  test("aborts in-flight stream on close", async () => {
    let capturedSignal: AbortSignal | undefined;
    mockStreamFollowup.mockImplementation(
      (_body: unknown, _cfg: unknown, _onEvent: unknown, signal: AbortSignal) => {
        capturedSignal = signal;
        return new Promise(() => {
          // 保持挂起以测试关闭抽屉中止请求
        });
      },
    );

    const onClose = vi.fn();
    render(
      <FollowUpDrawer
        open
        audit={sampleAudit}
        clauseText="第二条 提前退租押金不予退还。"
        contractType="rental"
        byokConfig={sampleByok}
        onOpenByok={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByText("这条最坏情况下我要赔多少？"));
    await waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "关闭追问抽屉" }));
    expect(capturedSignal?.aborted).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });
});
