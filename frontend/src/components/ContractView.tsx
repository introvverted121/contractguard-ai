import { useMemo } from "react";
import type { Clause, ClauseAudit } from "../types/events";
import { segmentText } from "./segment";

interface ContractViewProps {
  normalizedText: string;
  clauses: Clause[];
  results: Record<string, ClauseAudit>;
  safeIds: string[];
  activeClauseId: string | null;
  flashClauseId: string | null;
  onSelectClause: (clauseId: string) => void;
}

const LEVEL_BG: Record<string, string> = {
  high: "bg-red-100 text-red-950",
  medium: "bg-orange-100 text-orange-950",
  low: "bg-sky-100 text-sky-950",
  safe: "bg-emerald-50/50 text-slate-800",
  pending: "text-slate-700",
};

const LEVEL_UNDERLINE: Record<string, string> = {
  high: "decoration-red-600 decoration-2 underline underline-offset-4 font-medium",
  medium: "decoration-orange-600 decoration-2 underline underline-offset-4 font-medium",
  low: "decoration-sky-600 decoration-2 underline underline-offset-4 font-medium",
};

export function ContractView({
  normalizedText,
  clauses,
  results,
  safeIds,
  activeClauseId,
  flashClauseId,
  onSelectClause,
}: ContractViewProps) {
  const segments = useMemo(
    () => segmentText(normalizedText, clauses, results, safeIds),
    [normalizedText, clauses, results, safeIds],
  );

  // 按 clauseId 分组保持相邻同款文本与原文偏移完全一致，同时支持整条定位 id="clause-<id>"
  const grouped = useMemo(() => {
    const items: { clauseId: string; segs: typeof segments }[] = [];
    for (const seg of segments) {
      const last = items[items.length - 1];
      if (last && last.clauseId === seg.clauseId) {
        last.segs.push(seg);
      } else {
        items.push({ clauseId: seg.clauseId, segs: [seg] });
      }
    }
    return items;
  }, [segments]);

  return (
    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">脱敏后合同全文（点击条款可双向定位）</h2>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded bg-red-200" /> 高风险
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded bg-orange-200" /> 中风险
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2.5 w-2.5 rounded bg-sky-200" /> 低风险
          </span>
        </div>
      </header>

      <div className="max-h-[75vh] overflow-y-auto p-4 font-sans text-sm leading-7 whitespace-pre-wrap text-slate-800">
        {grouped.map((group, idx) => {
          if (!group.clauseId) {
            return (
              <span key={`gap-${idx}`}>
                {group.segs.map((s, si) => (
                  <span key={si}>{s.text}</span>
                ))}
              </span>
            );
          }

          const isActive = activeClauseId === group.clauseId;
          const isFlashing = flashClauseId === group.clauseId;
          const hasRisk = Boolean(results[group.clauseId]);

          return (
            <span
              key={group.clauseId}
              id={`clause-${group.clauseId}`}
              onClick={() => onSelectClause(group.clauseId)}
              className={`rounded-sm transition ${
                hasRisk ? "cursor-pointer hover:ring-1 hover:ring-slate-400" : ""
              } ${isActive ? "ring-2 ring-blue-500" : ""} ${
                isFlashing ? "clause-flash" : ""
              }`}
            >
              {group.segs.map((s, si) => {
                const bg = LEVEL_BG[s.level] ?? "";
                const quoteCls = s.isQuote ? (LEVEL_UNDERLINE[s.level] ?? "underline") : "";
                return (
                  <span key={si} className={`${bg} ${quoteCls} rounded-[2px]`}>
                    {s.text}
                  </span>
                );
              })}
            </span>
          );
        })}
      </div>
    </section>
  );
}
