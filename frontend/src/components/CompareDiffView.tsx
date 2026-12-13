import { useState } from "react";
import type { DiffClauseItem, DiffToken } from "../lib/compare/diff";
import type { CompareClauseResult, CompareVerdict } from "../types/events";
import { TracePanel } from "./TracePanel";

interface CompareDiffViewProps {
  items: DiffClauseItem[];
  viewMode: "side" | "inline";
  onlyChanged: boolean;
  selectionEnabled: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (changeId: string) => void;
  results: Record<string, CompareClauseResult>;
}

const CHANGE_BADGE = {
  modified: { label: "已修改", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  added: { label: "V2 新增", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  removed: { label: "V2 删除", cls: "bg-rose-100 text-rose-800 border-rose-200" },
  unchanged: { label: "未改动", cls: "bg-slate-100 text-slate-600 border-slate-200" },
} as const;

const VERDICT_META: Record<CompareVerdict, { label: string; cls: string; border: string }> = {
  new_trap: {
    label: "暗改引入新坑",
    cls: "bg-red-100 text-red-800 border-red-200",
    border: "border-l-red-600",
  },
  risk_persists: {
    label: "风险仍残留",
    cls: "bg-orange-100 text-orange-800 border-orange-200",
    border: "border-l-orange-500",
  },
  risk_resolved: {
    label: "风险已化解",
    cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
    border: "border-l-emerald-600",
  },
  neutral: {
    label: "中性微调",
    cls: "bg-slate-100 text-slate-700 border-slate-200",
    border: "border-l-slate-400",
  },
};

function InlineTokens({ tokens }: { tokens: DiffToken[] }) {
  return (
    <span>
      {tokens.map((tok, i) => {
        if (tok.op === "del") {
          return (
            <del
              key={i}
              className="mx-0.5 rounded bg-rose-100 px-1 text-rose-900 line-through decoration-rose-600"
            >
              {tok.text}
            </del>
          );
        }
        if (tok.op === "add") {
          return (
            <ins
              key={i}
              className="mx-0.5 rounded bg-emerald-100 px-1 font-medium text-emerald-950 no-underline ring-1 ring-emerald-300"
            >
              {tok.text}
            </ins>
          );
        }
        return <span key={i}>{tok.text}</span>;
      })}
    </span>
  );
}

function CompareVerdictCard({ result }: { result: CompareClauseResult }) {
  const [negTab, setNegTab] = useState<"polite" | "firm">("polite");
  const [copied, setCopied] = useState(false);
  const vMeta = VERDICT_META[result.verdict];

  const handleCopy = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略剪贴板异常
    }
  };

  return (
    <div
      className={`mt-3 rounded-xl border border-l-4 border-slate-200 bg-slate-50/60 p-3.5 ${vMeta.border}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${vMeta.cls}`}>
            {vMeta.label}
          </span>
          <span className="text-sm font-semibold text-slate-900">{result.title}</span>
        </div>
        <span className="font-mono text-[11px] uppercase text-slate-500">
          定级：{result.risk_level}
        </span>
      </div>

      <p className="mt-1.5 text-xs font-medium text-slate-800">
        变动评估：{result.change_summary}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{result.analysis}</p>

      {result.evidence_quote && (
        <blockquote className="mt-2 rounded-lg bg-white px-3 py-1.5 text-xs text-slate-600">
          原文锚定：「{result.evidence_quote}」
        </blockquote>
      )}

      {result.trace.rule_findings.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {result.trace.rule_findings.map((rf) => (
            <span
              key={rf.rule_id}
              className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800"
            >
              规则校验：{rf.message}
            </span>
          ))}
        </div>
      )}

      <details className="mt-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
        <summary className="flex cursor-pointer items-center justify-between font-medium text-slate-800">
          <span>依据法条原文（{result.citations.length} 条）</span>
          <span className={result.citation_verified ? "text-emerald-700" : "text-amber-700"}>
            {result.citation_verified ? "已通过原文校验 ✓" : "建议人工复核"}
          </span>
        </summary>
        <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
          {result.citations.length === 0 ? (
            <p className="text-slate-500">本条未保留法条引用。</p>
          ) : (
            result.citations.map((c, idx) => (
              <div key={`${c.law_name}-${c.article_no}-${idx}`} className="rounded bg-slate-50 p-2">
                <div className="font-semibold text-slate-800">
                  《{c.law_name}》{c.article_no}
                </div>
                {c.content && <p className="mt-0.5 text-slate-600">{c.content}</p>}
              </div>
            ))
          )}
        </div>
      </details>

      {result.negotiation && (
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="inline-flex rounded bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setNegTab("polite")}
                className={`rounded px-2 py-0.5 font-medium ${
                  negTab === "polite" ? "bg-slate-900 text-white" : "text-slate-600"
                }`}
              >
                温和反驳版
              </button>
              <button
                type="button"
                onClick={() => setNegTab("firm")}
                className={`rounded px-2 py-0.5 font-medium ${
                  negTab === "firm" ? "bg-slate-900 text-white" : "text-slate-600"
                }`}
              >
                坚定拒签版
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  negTab === "polite" ? result.negotiation!.polite : result.negotiation!.firm,
                )
              }
              className="text-blue-700 hover:underline"
            >
              {copied ? "已复制 ✓" : "复制话术"}
            </button>
          </div>
          <p className="leading-relaxed text-slate-800">
            {negTab === "polite" ? result.negotiation.polite : result.negotiation.firm}
          </p>
          <div className="mt-1.5 rounded border border-emerald-200 bg-emerald-50/70 p-2 text-emerald-900">
            <strong>建议替换条款：</strong>
            {result.negotiation.suggested_revision}
          </div>
        </div>
      )}

      <div className="mt-2.5">
        <TracePanel trace={result.trace} />
      </div>
    </div>
  );
}

export function CompareDiffView({
  items,
  viewMode,
  onlyChanged,
  selectionEnabled,
  selectedIds,
  onToggleSelect,
  results,
}: CompareDiffViewProps) {
  const visible = onlyChanged ? items.filter((it) => it.change_type !== "unchanged") : items;

  if (visible.length === 0) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center text-sm text-emerald-900">
        {items.length === 0
          ? "请在上方输入改前 V1 与改后 V2 合同文本，或点击体验 0-Key 演示对。"
          : "两版合同在当前脱敏视图下内容完全一致，未发现文字变动。"}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {visible.map((item) => {
        const badge = CHANGE_BADGE[item.change_type];
        const isChanged = item.change_type !== "unchanged";
        const aiResult = results[item.change_id];
        const checked = selectedIds.has(item.change_id);

        return (
          <article
            key={item.change_id}
            className="print-avoid-break rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {selectionEnabled && isChanged && (
                  <label className="no-print inline-flex cursor-pointer items-center gap-1 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleSelect(item.change_id)}
                    />
                    <span>纳入复审</span>
                  </label>
                )}
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
                <span className="font-mono text-[11px] text-slate-500">{item.change_id}</span>
                <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
              </div>
              {!isChanged && (
                <span className="text-[11px] text-emerald-700">无需重审 · 节省 Token</span>
              )}
            </div>

            <div className="mt-3 text-xs leading-relaxed text-slate-800">
              {viewMode === "side" && isChanged ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-3">
                    <div className="mb-1 text-[11px] font-semibold text-rose-800">V1 改前原文</div>
                    <p className="whitespace-pre-wrap">
                      {item.v1_text || <span className="text-slate-400">（V1 无此条款）</span>}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3">
                    <div className="mb-1 text-[11px] font-semibold text-emerald-800">
                      V2 改后对照（高亮增删）
                    </div>
                    <p className="whitespace-pre-wrap">
                      {item.change_type === "removed" ? (
                        <span className="text-rose-700">（V2 已删除该条款）</span>
                      ) : (
                        <InlineTokens tokens={item.tokens} />
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="whitespace-pre-wrap">
                    <InlineTokens tokens={item.tokens} />
                  </p>
                </div>
              )}
            </div>

            {aiResult && <CompareVerdictCard result={aiResult} />}
          </article>
        );
      })}
    </div>
  );
}