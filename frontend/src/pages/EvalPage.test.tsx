import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, test, vi } from "vitest";
import { EvalPage } from "./EvalPage";

const mockReport = {
  generated_at: "2026-12-09T10:57:27+00:00",
  provider: "siliconflow",
  chat_model: "Qwen/Qwen2.5-72B-Instruct",
  embed_model: "BAAI/bge-m3",
  dataset: {
    total: 27,
    by_category: {
      rental_traps: 8,
      labor_traps: 7,
      internship_traps: 4,
      adversarial_traps: 4,
      clean_negatives: 4,
    },
  },
  results: {
    baseline: {
      recall: 0.7761,
      precision: 0.9455,
      f1: 0.8525,
      clean_fpr: 0.0588,
      clean_doc_fpr: 0.25,
      citation_hallucination_raw: 0.6237,
      citation_hallucination_final: 0.6237,
      quote_grounding_rate: 0.9855,
      rule_tool_accuracy: 0.1569,
      schema_valid_rate: 1.0,
      avg_tokens: 607.4,
      avg_latency_ms: 9725.4,
      est_cost_cny: 0.0025,
    },
    v1_bm25: {
      recall: 0.8955,
      precision: 1.0,
      f1: 0.9449,
      clean_fpr: 0.0,
      clean_doc_fpr: 0.0,
      citation_hallucination_raw: 0.0198,
      citation_hallucination_final: 0.0198,
      quote_grounding_rate: 1.0,
      rule_tool_accuracy: 0.1569,
      schema_valid_rate: 1.0,
      avg_tokens: 4505.4,
      avg_latency_ms: 28370.1,
      est_cost_cny: 0.0186,
    },
    v2_full: {
      recall: 1.0,
      precision: 1.0,
      f1: 1.0,
      clean_fpr: 0.0,
      clean_doc_fpr: 0.0,
      citation_hallucination_raw: 0.0377,
      citation_hallucination_final: 0.0,
      quote_grounding_rate: 1.0,
      rule_tool_accuracy: 1.0,
      schema_valid_rate: 1.0,
      avg_tokens: 4883.3,
      avg_latency_ms: 27867.8,
      est_cost_cny: 0.0202,
    },
  },
  highlights: [
    {
      case_id: "adversarial_02",
      clause_anchor: "对室内新装材料气味及老旧水电设施运行可能导致的任何身体不适",
      baseline: "定级=high，编造法条 3 条",
      v2_full: "定级=high，法条编造=0",
      note: "模糊措辞掩盖空气质量健康隐患免责及维修义务转嫁",
    },
  ],
  iterations: [
    {
      round: 0,
      change: "Round 0: 初始基线全量消融（未调优）",
      f1: 0.9474,
      clean_fpr: 0.0,
      citation_hallucination_final: 0.0,
      rule_tool_accuracy: 0.94,
    },
  ],
};

describe("EvalPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("renders three ablation configs, v2_full F1, highlights and iterations", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockReport,
      }),
    );

    render(
      <MemoryRouter>
        <EvalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/baseline/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/v1_bm25/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/v2_full/i).length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText("100.0%").length).toBeGreaterThan(0);
    expect(screen.getByText(/adversarial_02/)).toBeInTheDocument();
    expect(screen.getByText(/Round 0: 初始基线全量消融/)).toBeInTheDocument();
  });

  test("shows empty message when eval_report.json returns 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }),
    );

    render(
      <MemoryRouter>
        <EvalPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/尚未生成评测报告/)).toBeInTheDocument();
    });
  });
});
