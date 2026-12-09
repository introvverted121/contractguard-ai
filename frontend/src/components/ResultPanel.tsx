import { useMemo } from "react";
import type { AuditState } from "../state/auditReducer";
import type { ClauseAudit, RiskLevel } from "../types/events";
import { RiskCard } from "./RiskCard";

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

      <div className="space-y-3">
        {sortedAudits.map((audit) => (
          <RiskCard
            key={audit.clause_id}
            audit={audit}
            clauseText={clauseTextMap[audit.clause_id] ?? audit.evidence_quote}
            active={activeClauseId === audit.clause_id}
            negotiating={negotiatingClauseId === audit.clause_id}
            onLocateClause={onLocateClause}
            onGenerateNegotiation={onGenerateNegotiation}
            onOpenFollowUp={onOpenFollowUp}
          />
        ))}
      </div>

      {state.missing.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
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
