import { useEffect, useMemo, useState } from "react";
import type { AuditState } from "../state/auditReducer";
import type { ClauseAudit, RiskLevel } from "../types/events";
import { RiskCard } from "./RiskCard";

type RiskFilter = "all" | "high" | "medium" | "low" | "missing";

interface ResultPanelProps {
  state: AuditState;
  activeClauseId: string | null;
  negotiatingClauseId: string | null;
  onLocateClause: (clauseId: string) => void;
  onGenerateNegotiation: (audit: ClauseAudit, clauseText: string) => Promise<void>;
  onOpenFollowUp: (audit: ClauseAudit, clauseText: string) => void;
}

const RANK: Record<RiskLevel, number> = {
  high: 0,
  medium: 1,
  low: 2,
  safe: 3,
};

export function ResultPanel({
  state,
  activeClauseId,
  negotiatingClauseId,
  onLocateClause,
  onGenerateNegotiation,
  onOpenFollowUp,
}: ResultPanelProps) {
  const [filter, setFilter] = useState<RiskFilter>("all");

  const clauseTextMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of state.clauses) {
      map[c.clause_id] = c.text;
    }
    return map;
  }, [state.clauses]);

  const sortedAudits = useMemo(() => {
    return Object.values(state.results)
      .filter((item) => item.risk_level !== "safe")
      .sort((a, b) => {
        const diff = RANK[a.risk_level] - RANK[b.risk_level];
        return diff !== 0 ? diff : a.clause_id.localeCompare(b.clause_id);
      });
  }, [state.results]);

  // 若用户在左侧全文点击了某个目前被筛选胶囊隐藏的条款，自动重置为全部视图确保定位可见
  useEffect(() => {
    if (!activeClauseId || filter === "all") return;
    const hit = sortedAudits.find((a) => a.clause_id === activeClauseId);
    if (hit && hit.risk_level !== filter) {
      setFilter("all");
    }
  }, [activeClauseId, filter, sortedAudits]);

  const counts = useMemo(
    () => ({
      high: sortedAudits.filter((a) => a.risk_level === "high").length,
      medium: sortedAudits.filter((a) => a.risk_level === "medium").length,
      low: sortedAudits.filter((a) => a.risk_level === "low").length,
    }),
    [sortedAudits],
  );

  const visibleAudits = useMemo(() => {
    if (filter === "missing") return [];
    if (filter === "all") return sortedAudits;
    return sortedAudits.filter((a) => a.risk_level === filter);
  }, [filter, sortedAudits]);

  const showMissing = (filter === "all" || filter === "missing") && state.missing.length > 0;

  return (
    <div className="space-y-4">
      {state.errors.length > 0 && (
        <div className="space-y-2">
          {state.errors.map((err, idx) => (
            <div
              key={`${err.code}-${idx}`}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              {err.clause_id ? `条款 ${err.clause_id} 分析失败：` : "提示："}
              {err.message}
            </div>
          ))}
        </div>
      )}

      {(sortedAudits.length > 0 || state.missing.length > 0) && (
        <div className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          {(
            [
              ["all", `全部 (${sortedAudits.length + state.missing.length})`],
              ["high", `高风险 (${counts.high})`],
              ["medium", `中风险 (${counts.medium})`],
              ["low", `低风险 (${counts.low})`],
              ["missing", `缺失必备 (${state.missing.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                filter === key
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {sortedAudits.length === 0 && state.status === "streaming" && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          正在粗筛风险条款并检索官方法条，卡片将在解析完成后逐条流式展示...
        </div>
      )}

      {sortedAudits.length === 0 && state.status === "done" && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center text-sm text-emerald-900">
          未检出明显高/中/低危霸王条款，该份合同整体条款较为规范。仍请留意下方缺失保护条款建议与最终签字核对。
        </div>
      )}

      {filter !== "missing" && visibleAudits.length === 0 && sortedAudits.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
          当前筛选分类下暂无风险条款。
        </div>
      )}

      <div className="space-y-3">
        {visibleAudits.map((audit) => (
          <div key={audit.clause_id} className="print-avoid-break">
            <RiskCard
              audit={audit}
              clauseText={clauseTextMap[audit.clause_id] ?? audit.evidence_quote}
              active={activeClauseId === audit.clause_id}
              negotiating={negotiatingClauseId === audit.clause_id}
              onLocateClause={onLocateClause}
              onGenerateNegotiation={onGenerateNegotiation}
              onOpenFollowUp={onOpenFollowUp}
            />
          </div>
        ))}
      </div>

      {showMissing && (
        <section className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <h3 className="text-sm font-semibold text-slate-900">
            缺失必备保护条款提醒（{state.missing.length} 项）
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            合同中没有写明但签约前建议补充的关键保护约定，避免日后维权缺乏依据。
          </p>
          <ul className="mt-3 space-y-2.5">
            {state.missing.map((m) => (
              <li
                key={m.item_id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{m.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      m.severity === "medium"
                        ? "bg-orange-100 text-orange-800"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {m.severity === "medium" ? "中优先补充" : "建议补充"}
                  </span>
                </div>
                <p className="mt-1 text-slate-600">{m.why}</p>
                <p className="mt-1.5 rounded bg-white p-2 text-emerald-900">
                  <strong>建议补充：</strong>
                  {m.suggestion}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}