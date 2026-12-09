import { downloadMarkdown, exportMarkdown } from "../lib/report/exportMarkdown";
import type { AuditState } from "../state/auditReducer";
import type { ContractType } from "../types/events";

interface SummaryBarProps {
  state: AuditState;
  contractType: ContractType;
  isReplay: boolean;
  replayTitle?: string;
  onStopStream?: () => void;
  onResetToInput: () => void;
}

const TYPE_LABEL: Record<ContractType, string> = {
  rental: "租房合同",
  labor: "正式劳动合同",
  internship: "在校生实习协议",
};

const OVERALL_BADGE: Record<string, string> = {
  high: "bg-red-600 text-white",
  medium: "bg-orange-500 text-white",
  low: "bg-sky-600 text-white",
};

export function SummaryBar({
  state,
  contractType,
  isReplay,
  replayTitle,
  onStopStream,
  onResetToInput,
}: SummaryBarProps) {
  const resultsList = Object.values(state.results);
  const liveHigh = resultsList.filter((r) => r.risk_level === "high").length;
  const liveMedium = resultsList.filter((r) => r.risk_level === "medium").length;
  const liveLow = resultsList.filter((r) => r.risk_level === "low").length;
  const liveSafe =
    state.summary?.counts.safe ??
    state.safeIds.length + resultsList.filter((r) => r.risk_level === "safe").length;

  const totalTokens = state.summary
    ? state.summary.usage.prompt_tokens + state.summary.usage.completion_tokens
    : 0;

  const handleExport = () => {
    const md = exportMarkdown(state, contractType);
    const filename = `contractguard-${contractType}-${new Date().toISOString().slice(0, 10)}.md`;
    downloadMarkdown(filename, md);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      {isReplay && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-900">
          <span>
            <strong>离线示例 · 未消耗 Token</strong>
            {replayTitle ? ` — ${replayTitle}` : ""}
          </span>
          <button
            type="button"
            onClick={onResetToInput}
            className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700"
          >
            用我自己的合同试试 →
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {TYPE_LABEL[contractType]}
            </span>
            {state.summary ? (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  OVERALL_BADGE[state.summary.overall_risk] ?? "bg-slate-600 text-white"
                }`}
              >
                整体风险：{state.summary.overall_risk.toUpperCase()}
              </span>
            ) : (
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800">
                {state.status === "streaming" ? "AI 并发精审流式输出中..." : "审查已停止"}
              </span>
            )}
            {state.meta && (
              <span className="text-xs text-slate-500">
                {state.meta.chat_model} · {state.meta.retrieval_mode}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-slate-600">
            <span className="text-red-700 font-medium">高危 {state.summary?.counts.high ?? liveHigh}</span>
            <span className="text-orange-700 font-medium">中危 {state.summary?.counts.medium ?? liveMedium}</span>
            <span className="text-sky-700 font-medium">低危 {state.summary?.counts.low ?? liveLow}</span>
            <span className="text-emerald-700">常规 {liveSafe}</span>
            <span>缺失必备 {state.missing.length} 项</span>
            {state.summary && (
              <span>
                耗时 {(state.summary.latency_ms / 1000).toFixed(1)}s · {totalTokens.toLocaleString()} Tokens
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {state.status === "streaming" && onStopStream && (
            <button
              type="button"
              onClick={onStopStream}
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              中止当前审查
            </button>
          )}
          <button
            type="button"
            disabled={Object.keys(state.results).length === 0 && state.missing.length === 0}
            onClick={handleExport}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            导出报告 (.md)
          </button>
          <button
            type="button"
            onClick={onResetToInput}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            重新审查新合同
          </button>
        </div>
      </div>

      {state.triage?.skipped_suspect_ids && state.triage.skipped_suspect_ids.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          为控制 Token 成本，本次深审已聚焦前 12 条高风险疑似条款；另有{" "}
          {state.triage.skipped_suspect_ids.length} 条疑似条款（
          {state.triage.skipped_suspect_ids.join("、")}）未纳入自动深审。
        </div>
      )}

      {state.failMessage && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          审查中断：{state.failMessage}
        </div>
      )}
    </section>
  );
}
