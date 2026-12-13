import { useState } from "react";
import type { ClauseAudit } from "../types/events";
import { TracePanel } from "./TracePanel";

interface RiskCardProps {
  audit: ClauseAudit;
  clauseText: string;
  active: boolean;
  negotiating: boolean;
  onLocateClause: (clauseId: string) => void;
  onGenerateNegotiation: (audit: ClauseAudit, clauseText: string) => Promise<void>;
  onOpenFollowUp: (audit: ClauseAudit, clauseText: string) => void;
}

const LEVEL_META = {
  high: { label: "高风险", badge: "bg-red-100 text-red-800 border-red-200", border: "border-l-red-500" },
  medium: {
    label: "中风险",
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    border: "border-l-orange-500",
  },
  low: { label: "低风险", badge: "bg-sky-100 text-sky-800 border-sky-200", border: "border-l-sky-500" },
  safe: {
    label: "常规",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    border: "border-l-emerald-500",
  },
} as const;

export function RiskCard({
  audit,
  clauseText,
  active,
  negotiating,
  onLocateClause,
  onGenerateNegotiation,
  onOpenFollowUp,
}: RiskCardProps) {
  const [negTab, setNegTab] = useState<"polite" | "firm">("polite");
  const [copied, setCopied] = useState(false);
  const meta = LEVEL_META[audit.risk_level];

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板不可用时静默忽略
    }
  };

  return (
    <article
      id={`card-${audit.clause_id}`}
      className={`rounded-xl border border-l-4 border-slate-200 bg-white p-4 shadow-sm transition ${meta.border} ${
        active ? "ring-2 ring-blue-500" : ""
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onLocateClause(audit.clause_id)}
          className="text-left hover:underline"
        >
          <span className={`mr-2 inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${meta.badge}`}>
            {meta.label}
          </span>
          <span className="mr-1.5 font-mono text-xs text-slate-500">{audit.clause_id}</span>
          <span className="text-sm font-semibold text-slate-900">{audit.title}</span>
        </button>

        <button
          type="button"
          onClick={() => onLocateClause(audit.clause_id)}
          className="text-xs text-blue-600 hover:underline"
        >
          定位原文
        </button>
      </div>

      {audit.evidence_quote && (
        <blockquote className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
          原文摘录：「{audit.evidence_quote}」
        </blockquote>
      )}

      <p className="mt-2.5 text-sm leading-relaxed text-slate-700">{audit.analysis}</p>

      {audit.trace.rule_findings.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {audit.trace.rule_findings.map((rf) => {
            const isHeuristic = rf.basis === "heuristic";
            return (
              <span
                key={rf.rule_id}
                title={rf.message}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                  isHeuristic
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-indigo-50 text-indigo-800 border border-indigo-200"
                }`}
              >
                {isHeuristic ? "经验提示（需结合实际损失）" : "法定红线校验"}：{rf.message}
              </span>
            );
          })}
        </div>
      )}

      <details className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs">
        <summary className="flex cursor-pointer items-center justify-between font-medium text-slate-800">
          <span>参考法条原文（{audit.citations.length} 条）</span>
          <span
            className={
              audit.citation_verified ? "text-emerald-700" : "text-amber-700"
            }
          >
            {audit.citation_verified
              ? "已通过原文校验 ✓"
              : "部分引用已移除，建议人工复核"}
          </span>
        </summary>
        <div className="mt-2 space-y-2 border-t border-slate-100 pt-2">
          {audit.citations.length === 0 ? (
            <p className="text-slate-500">本条未保留到核验通过的法条引用。</p>
          ) : (
            audit.citations.map((c, idx) => (
              <div key={`${c.law_name}-${c.article_no}-${idx}`} className="rounded bg-slate-50 p-2">
                <div className="font-semibold text-slate-800">
                  《{c.law_name}》{c.article_no}
                </div>
                {c.content && (
                  <p className="mt-1 leading-relaxed text-slate-600">{c.content}</p>
                )}
              </div>
            ))
          )}
        </div>
      </details>

      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        {audit.negotiation ? (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <div className="inline-flex rounded-md bg-white p-0.5 shadow-xs">
                <button
                  type="button"
                  onClick={() => setNegTab("polite")}
                  className={`rounded px-2.5 py-1 font-medium ${
                    negTab === "polite" ? "bg-blue-600 text-white" : "text-slate-600"
                  }`}
                >
                  温和沟通版
                </button>
                <button
                  type="button"
                  onClick={() => setNegTab("firm")}
                  className={`rounded px-2.5 py-1 font-medium ${
                    negTab === "firm" ? "bg-blue-600 text-white" : "text-slate-600"
                  }`}
                >
                  坚定维权版
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    negTab === "polite"
                      ? audit.negotiation!.polite
                      : audit.negotiation!.firm,
                  )
                }
                className="text-blue-600 hover:underline"
              >
                {copied ? "已复制 ✓" : "复制话术"}
              </button>
            </div>
            <p className="leading-relaxed text-slate-800">
              {negTab === "polite" ? audit.negotiation.polite : audit.negotiation.firm}
            </p>
            <div className="rounded border border-emerald-200 bg-emerald-50/70 p-2 text-emerald-900">
              <span className="font-semibold">建议替换条款：</span>
              {audit.negotiation.suggested_revision}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">该低危或补充条款暂未附带沟通话术</span>
            <button
              type="button"
              disabled={negotiating}
              onClick={() => onGenerateNegotiation(audit, clauseText)}
              className="rounded-md border border-blue-300 bg-white px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
            >
              {negotiating ? "生成中..." : "生成协商话术"}
            </button>
          </div>
        )}
      </div>

      <div className="mt-3 space-y-2">
        <TracePanel trace={audit.trace} />
        <div className="no-print flex justify-end">
          <button
            type="button"
            onClick={() => onOpenFollowUp(audit, clauseText)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            针对此条继续追问 →
          </button>
        </div>
      </div>
    </article>
  );
}
