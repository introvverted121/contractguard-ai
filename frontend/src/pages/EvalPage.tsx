import { useEffect, useState } from "react";
import { AppShell } from "../components/AppShell";
import { MetricBars, type MetricBarItem } from "../components/MetricBars";

interface EvalMetrics {
  recall: number;
  precision: number;
  f1: number;
  clean_fpr: number;
  clean_doc_fpr: number;
  citation_hallucination_raw: number;
  citation_hallucination_final: number;
  quote_grounding_rate: number;
  rule_tool_accuracy: number;
  schema_valid_rate: number;
  avg_tokens: number;
  avg_latency_ms: number;
  est_cost_cny: number;
}

interface HighlightItem {
  case_id: string;
  clause_anchor: string;
  baseline: string;
  v2_full: string;
  note: string;
}

interface IterationItem {
  round: number;
  change: string;
  f1: number;
  clean_fpr: number;
  citation_hallucination_final: number;
  rule_tool_accuracy?: number;
}

interface EvalReport {
  generated_at: string;
  provider: string;
  chat_model: string;
  embed_model: string | null;
  dataset: {
    total: number;
    by_category: Record<string, number>;
  };
  results: Record<string, EvalMetrics>;
  highlights: HighlightItem[];
  iterations: IterationItem[];
}

const CATEGORY_LABELS: Record<string, string> = {
  rental_traps: "租房合同陷阱",
  labor_traps: "正式劳动陷阱",
  internship_traps: "在校生实习陷阱",
  adversarial_traps: "对抗样本（跨条款/模糊/长文）",
  clean_negatives: "合规负样本对照",
};

const CONFIG_LABELS: Record<string, string> = {
  baseline: "纯 Prompt 基线",
  v1_bm25: "BM25 RAG（无规则/校验）",
  v2_full: "完整系统（Hybrid + 规则 + Verifier）",
};

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtDeltaPp(after: number, before: number): string {
  const diff = (after - before) * 100;
  return `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}pp`;
}

export function EvalPage() {
  const [report, setReport] = useState<EvalReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "empty">("loading");

  useEffect(() => {
    let active = true;
    fetch("/eval/eval_report.json")
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as EvalReport;
      })
      .then((data) => {
        if (active) {
          setReport(data);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (active) {
          setStatus("empty");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const configNames = report ? Object.keys(report.results) : [];
  const v2 = report?.results.v2_full;
  const base = report?.results.baseline;

  const barItems: MetricBarItem[] = report
    ? [
        {
          label: "条款风险检出 F1",
          hint: "Precision 与 Recall 调和平均（越高越好）",
          values: configNames.map((name) => ({
            config: name,
            label: CONFIG_LABELS[name] ?? name,
            value: report.results[name].f1,
          })),
        },
        {
          label: "风险条款召回率 (Recall)",
          hint: "漏检越少越接近 100%（越高越好）",
          values: configNames.map((name) => ({
            config: name,
            label: CONFIG_LABELS[name] ?? name,
            value: report.results[name].recall,
          })),
        },
        {
          label: "确定性规则工具准确率",
          hint: "法定红线计算与法理边界隔离（越高越好）",
          values: configNames.map((name) => ({
            config: name,
            label: CONFIG_LABELS[name] ?? name,
            value: report.results[name].rule_tool_accuracy,
          })),
        },
        {
          label: "最终法条编造率 (Citation Hallucination)",
          hint: "引用知识库外虚假或不存在条号的比例（越低越好，目标 0%）",
          lowerIsBetter: true,
          values: configNames.map((name) => ({
            config: name,
            label: CONFIG_LABELS[name] ?? name,
            value: report.results[name].citation_hallucination_final,
          })),
        },
        {
          label: "负样本条款误报率 (Clean FPR)",
          hint: "完全合规合同中被误标为中/高危的比例（越低越好）",
          lowerIsBetter: true,
          values: configNames.map((name) => ({
            config: name,
            label: CONFIG_LABELS[name] ?? name,
            value: report.results[name].clean_fpr,
          })),
        },
      ]
    : [];

  return (
    <AppShell title="契盾 AI · 自动化评测基准（Eval）" maxWidthClass="max-w-6xl">
      <div className="space-y-6">
        {status === "loading" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            正在加载评测报告…
          </div>
        )}

        {status === "empty" && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <h1 className="text-lg font-semibold text-slate-900">尚未生成评测报告</h1>
            <p className="mt-2 text-sm text-slate-600">
              请在后端运行{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                uv run python -m eval.run --publish ../frontend/public/eval/eval_report.json
              </code>{" "}
              生成并发布消融评测数据。
            </p>
          </div>
        )}

        {status === "ready" && report && (
          <>
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 px-5 py-5 text-white">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">
                      Automated LLM Evaluation & Ablation Benchmark
                    </div>
                    <h1 className="mt-1 text-xl font-bold text-white">
                      黄金 / 对抗评测集与三组消融对比基准
                    </h1>
                    <p className="mt-1.5 text-xs text-slate-300">
                      厂商：<span className="font-medium text-white">{report.provider}</span> · Chat：
                      <span className="font-mono text-emerald-200">{report.chat_model}</span> · Embed：
                      <span className="font-mono text-emerald-200">
                        {report.embed_model ?? "BM25 降级"}
                      </span>{" "}
                      · 生成时间：<span className="font-mono">{report.generated_at}</span>
                    </p>
                  </div>
                  <span className="rounded-xl border border-emerald-400/30 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200">
                    共 {report.dataset.total} 份标注合同
                  </span>
                </div>

                {base && v2 && (
                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[11px] text-slate-300">F1 消融跃升</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                        {fmtPct(base.f1)} → {fmtPct(v2.f1)} ({fmtDeltaPp(v2.f1, base.f1)})
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[11px] text-slate-300">最终法条编造率</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                        {fmtPct(base.citation_hallucination_final)} →{" "}
                        {fmtPct(v2.citation_hallucination_final)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[11px] text-slate-300">规则校验准确率</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                        {fmtPct(base.rule_tool_accuracy)} → {fmtPct(v2.rule_tool_accuracy)} (
                        {fmtDeltaPp(v2.rule_tool_accuracy, base.rule_tool_accuracy)})
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[11px] text-slate-300">负样本条款误报</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                        {fmtPct(base.clean_fpr)} → {fmtPct(v2.clean_fpr)}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-5">
                {Object.entries(report.dataset.by_category).map(([cat, count]) => (
                  <div
                    key={cat}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                  >
                    <p className="text-xs text-slate-500">{CATEGORY_LABELS[cat] ?? cat}</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">{count} 份</p>
                  </div>
                ))}
              </div>
            </section>

            {v2 && (
              <section>
                <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-600">
                  完整系统（v2_full）核心质量指标
                </h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <p className="text-xs text-emerald-800">综合 F1 分数</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-900">{fmtPct(v2.f1)}</p>
                    <p className="mt-1 text-xs text-emerald-700">
                      Precision {fmtPct(v2.precision)} · Recall {fmtPct(v2.recall)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <p className="text-xs text-emerald-800">最终法条编造率</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-900">
                      {fmtPct(v2.citation_hallucination_final)}
                    </p>
                    <p className="mt-1 text-xs text-emerald-700">
                      拦截原始编造 {fmtPct(v2.citation_hallucination_raw)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs text-slate-500">负样本误报率 (Clean FPR)</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {fmtPct(v2.clean_fpr)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      整篇误报率 {fmtPct(v2.clean_doc_fpr)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs text-slate-500">规则工具准确率</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {fmtPct(v2.rule_tool_accuracy)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Schema 合规 {fmtPct(v2.schema_valid_rate)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs text-slate-500">原文引用忠实度</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {fmtPct(v2.quote_grounding_rate)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs text-slate-500">单份平均 Token</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {Math.round(v2.avg_tokens).toLocaleString()}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      约 ¥{v2.est_cost_cny.toFixed(4)} / 份
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 sm:col-span-2">
                    <p className="text-xs text-slate-500">端到端平均耗时</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {(v2.avg_latency_ms / 1000).toFixed(1)} 秒
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      两阶段粗筛 + 并发深审（并发度 5，流式逐卡输出）
                    </p>
                  </div>
                </div>
              </section>
            )}

            <section className="space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                三组消融对照可视化
              </h2>
              <MetricBars items={barItems} />

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-semibold">配置</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Precision</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Recall</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">F1</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">负样本误报</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">原始编造</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">最终编造</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">规则准确率</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">平均 Token</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">平均耗时</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {configNames.map((name) => {
                      const m = report.results[name];
                      return (
                        <tr key={name} className={name === "v2_full" ? "bg-emerald-50/40" : ""}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {name}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{fmtPct(m.precision)}</td>
                          <td className="px-3 py-2.5 font-mono">{fmtPct(m.recall)}</td>
                          <td className="px-3 py-2.5 font-mono font-bold text-slate-900">
                            {fmtPct(m.f1)}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{fmtPct(m.clean_fpr)}</td>
                          <td className="px-3 py-2.5 font-mono">
                            {fmtPct(m.citation_hallucination_raw)}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold">
                            {fmtPct(m.citation_hallucination_final)}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{fmtPct(m.rule_tool_accuracy)}</td>
                          <td className="px-3 py-2.5 font-mono">{m.avg_tokens.toFixed(1)}</td>
                          <td className="px-3 py-2.5 font-mono">
                            {(m.avg_latency_ms / 1000).toFixed(1)}s
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {report.highlights.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  典型 Badcase 改进案例（Baseline vs v2_full）
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {report.highlights.map((h) => (
                    <div
                      key={`${h.case_id}-${h.clause_anchor}`}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                          {h.case_id}
                        </span>
                        <span className="text-xs text-slate-500">{h.note}</span>
                      </div>
                      <p className="mt-2 line-clamp-2 rounded bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                        “{h.clause_anchor}”
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-md bg-rose-50 px-2 py-1 text-rose-800">
                          Baseline：{h.baseline}
                        </span>
                        <span className="rounded-md bg-emerald-50 px-2 py-1 font-medium text-emerald-800">
                          v2_full：{h.v2_full}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {report.iterations.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  Badcase 归因与迭代记录
                </h2>
                <ol className="space-y-3">
                  {report.iterations.map((it) => (
                    <li
                      key={it.round}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-md bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                          Round {it.round}
                        </span>
                        <div className="flex flex-wrap gap-2 font-mono text-xs">
                          <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                            F1 {fmtPct(it.f1)}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                            负样本误报 {fmtPct(it.clean_fpr)}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                            编造率 {fmtPct(it.citation_hallucination_final)}
                          </span>
                          {it.rule_tool_accuracy !== undefined && (
                            <span className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-800">
                              规则准确率 {fmtPct(it.rule_tool_accuracy)}
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-700">{it.change}</p>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}