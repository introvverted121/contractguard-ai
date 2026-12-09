import type { ClauseTrace, RetrievalMode } from "../types/events";

interface TracePanelProps {
  trace: ClauseTrace;
}

const MODE_LABEL: Record<RetrievalMode, string> = {
  hybrid: "混合检索（BM25 + 向量 + 陷阱图谱 RRF）",
  bm25_enhanced_fallback: "增强 BM25 降级模式（单 Key 无向量）",
  none: "无检索对照组",
};

export function TracePanel({ trace }: TracePanelProps) {
  const totalTokens = trace.usage.prompt_tokens + trace.usage.completion_tokens;

  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
      <summary className="flex cursor-pointer items-center justify-between font-medium text-slate-800">
        <span>查看 AI 证据链（检索 · 规则 · 校验 · 耗时）</span>
        <span className="text-[11px] font-normal text-slate-500">
          {trace.latency_ms} ms · {totalTokens} Tokens
        </span>
      </summary>

      <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-800">实际检索模式：</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              trace.retrieval_mode === "hybrid"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {trace.retrieval_mode} · {MODE_LABEL[trace.retrieval_mode]}
          </span>
        </div>

        <div>
          <div className="mb-1 font-medium text-slate-800">
            Top-{trace.retrieved.length} 召回参考法条（RRF k=60）
          </div>
          {trace.retrieved.length === 0 ? (
            <p className="text-slate-500">未启用检索或本条款无召回条目。</p>
          ) : (
            <ul className="space-y-1">
              {trace.retrieved.map((chunk) => (
                <li
                  key={chunk.chunk_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-2 py-1"
                >
                  <span className="font-medium text-slate-800">
                    《{chunk.law_name}》{chunk.article_no}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    BM25: {chunk.bm25_rank ?? "-"} | 向量: {chunk.vector_rank ?? "-"} | 图谱:{" "}
                    {chunk.trap_rank ?? "-"} | RRF: {chunk.rrf_score.toFixed(4)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {trace.rule_findings.length > 0 && (
          <div>
            <div className="mb-1 font-medium text-slate-800">确定性法规规则工具</div>
            <ul className="space-y-1">
              {trace.rule_findings.map((rf) => (
                <li key={rf.rule_id} className="rounded bg-white px-2 py-1.5">
                  <div className="font-medium text-slate-800">
                    {rf.rule_id}（{rf.basis} · {rf.severity}）
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    输入快照：{JSON.stringify(rf.inputs)}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <div className="mb-1 font-medium text-slate-800">防幻觉校验记录（CitationVerifier）</div>
          <div className="rounded bg-white px-2 py-1.5 text-slate-700">
            校验状态：{trace.verifier.passed ? "一次通过 ✓" : "触发兜底修复"} · 重试：
            {trace.verifier.retried ? "是（1 次）" : "否"} · 被剥离非法引用：
            {trace.verifier.removed_citations.length} 条 · 规则强行升危：
            {trace.verifier.level_upgraded ? "是" : "否"}
          </div>
        </div>
      </div>
    </details>
  );
}
