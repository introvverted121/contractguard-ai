import type { AuditState } from "../../state/auditReducer";
import type { ClauseAudit, ContractType, RiskLevel } from "../../types/events";
import { DISCLAIMER_TEXT } from "../../components/Disclaimer";

const TYPE_LABEL: Record<ContractType, string> = {
  rental: "租房合同",
  labor: "正式劳动合同（含毕业签约）",
  internship: "在校生实习协议",
};

const LEVEL_SECTION: { level: RiskLevel; title: string }[] = [
  { level: "high", title: "高风险条款" },
  { level: "medium", title: "中风险条款" },
  { level: "low", title: "低风险提示条款" },
];

/**
 * 导出包含固定免责声明首行、风险分级详情及缺失必备条款的 Markdown 审查报告。
 */
export function exportMarkdown(state: AuditState, contractType: ContractType): string {
  const lines: string[] = [
    `> ${DISCLAIMER_TEXT}`,
    "",
    `# 契盾 AI 合同避坑审查报告（${TYPE_LABEL[contractType]}）`,
    "",
  ];

  if (state.summary) {
    const { overall_risk, counts, usage, latency_ms } = state.summary;
    const totalTokens = usage.prompt_tokens + usage.completion_tokens;
    lines.push(
      `- **整体风险评级**：${overall_risk.toUpperCase()}`,
      `- **条款统计**：高风险 ${counts.high} 条 / 中风险 ${counts.medium} 条 / 低风险 ${counts.low} 条 / 常规无风险 ${counts.safe} 条`,
      `- **模型与检索**：${state.meta?.chat_model ?? "-"}（检索模式：${state.meta?.retrieval_mode ?? "-"}）`,
      `- **耗时与开销**：${(latency_ms / 1000).toFixed(1)}s · 约 ${totalTokens} Tokens`,
      "",
    );
  }

  const allAudits = Object.values(state.results);
  const appendCard = (item: ClauseAudit) => {
    lines.push(`### [${item.clause_id}] ${item.title}`);
    if (item.evidence_quote) {
      lines.push(`- **原文摘录**：「${item.evidence_quote}」`);
    }
    lines.push(`- **风险分析**：${item.analysis}`);
    if (item.trace.rule_findings.length > 0) {
      lines.push("- **确定性法规规则校验**：");
      for (const rf of item.trace.rule_findings) {
        const tag = rf.basis === "heuristic" ? "经验提示" : "法定红线";
        lines.push(`  - [${tag}] ${rf.message}`);
      }
    }
    if (item.citations.length > 0) {
      const verifyBadge = item.citation_verified
        ? "已通过原文校验 ✓"
        : "部分引用已移除，建议人工复核";
      lines.push(`- **依据法条（${verifyBadge}）**：`);
      for (const c of item.citations) {
        lines.push(`  - 《${c.law_name}》${c.article_no}${c.content ? `：${c.content}` : ""}`);
      }
    }
    if (item.negotiation) {
      lines.push(
        "- **沟通协商建议**：",
        `  - 温和沟通版：${item.negotiation.polite}`,
        `  - 坚定维权版：${item.negotiation.firm}`,
        `  - 建议改写条款：${item.negotiation.suggested_revision}`,
      );
    }
    lines.push("");
  };

  for (const sec of LEVEL_SECTION) {
    const matched = allAudits.filter((a) => a.risk_level === sec.level);
    if (matched.length === 0) {
      continue;
    }
    lines.push(`## ${sec.title}（${matched.length} 条）`, "");
    for (const item of matched) {
      appendCard(item);
    }
  }

  if (state.missing.length > 0) {
    lines.push(`## 缺失必备条款清单（${state.missing.length} 项）`, "");
    for (const m of state.missing) {
      lines.push(
        `### ${m.name}（${m.severity === "medium" ? "中优先" : "建议补充"}）`,
        `- **风险说明**：${m.why}`,
        `- **补充建议**：${m.suggestion}`,
        "",
      );
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function downloadMarkdown(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
