import type { AuditState } from "../../state/auditReducer";
import type {
  ClauseAudit,
  CompareClauseResult,
  CompareSummaryData,
  CompareVerdict,
  ContractType,
  RiskLevel,
  RuleFinding,
} from "../../types/events";
import type { DiffClauseItem } from "../compare/diff";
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

/**
 * 导出适合直接发给房东/中介/HR 的精简签约前待谈清单（强制保留固定免责声明）。
 */
export function exportNegotiationChecklist(
  state: AuditState,
  contractType: ContractType,
): string {
  const lines: string[] = [
    `【契盾 AI · ${TYPE_LABEL[contractType]}签约前待谈修改清单】`,
    "",
  ];
  const risky = Object.values(state.results)
    .filter((item) => item.risk_level === "high" || item.risk_level === "medium")
    .sort((a, b) => (a.risk_level === b.risk_level ? a.clause_id.localeCompare(b.clause_id) : a.risk_level === "high" ? -1 : 1));

  if (risky.length === 0) {
    lines.push("一、高/中风险条款：未检出明显高/中危霸王条款。");
  } else {
    lines.push(`一、建议修改的高/中风险条款（共 ${risky.length} 条）：`);
    risky.forEach((item, idx) => {
      const levelTxt = item.risk_level === "high" ? "高风险" : "中风险";
      lines.push(`${idx + 1}. [${levelTxt}] ${item.title}（${item.clause_id}）`);
      if (item.negotiation?.suggested_revision) {
        lines.push(`   建议修改为：${item.negotiation.suggested_revision}`);
      } else if (item.negotiation?.polite) {
        lines.push(`   沟通话术：${item.negotiation.polite}`);
      } else {
        lines.push(`   风险要点：${item.analysis}`);
      }
    });
  }

  if (state.missing.length > 0) {
    lines.push("", `二、建议补充的必备保护条款（共 ${state.missing.length} 项）：`);
    state.missing.forEach((m, idx) => {
      lines.push(`${idx + 1}. ${m.name}：${m.suggestion}`);
    });
  }

  lines.push("", `注：${DISCLAIMER_TEXT}`);
  return lines.join("\n").trimEnd() + "\n";
}

const VERDICT_TEXT: Record<CompareVerdict, string> = {
  new_trap: "暗改引入新坑",
  risk_persists: "风险仍残留",
  risk_resolved: "风险已化解",
  neutral: "中性微调",
};

/**
 * 导出 V1 vs V2 修订防暗坑对比 Markdown 报告（首行强制包含固定免责声明）。
 */
export function exportCompareMarkdown(
  params: {
    contractType: ContractType;
    summary?: CompareSummaryData;
    unboundFindings: RuleFinding[];
    results: Record<string, CompareClauseResult>;
    diffItems: DiffClauseItem[];
  },
): string {
  const { contractType, summary, unboundFindings, results, diffItems } = params;
  const lines: string[] = [
    `> ${DISCLAIMER_TEXT}`,
    "",
    `# 契盾 AI 合同修订防暗坑对比报告（${TYPE_LABEL[contractType]}）`,
    "",
  ];

  if (summary) {
    const totalTokens = summary.usage.prompt_tokens + summary.usage.completion_tokens;
    lines.push(
      `- **防暗坑总体结论**：${VERDICT_TEXT[summary.overall_verdict]}`,
      `- **变动复审统计**：暗改新坑 ${summary.verdict_counts.new_trap} / 风险残留 ${summary.verdict_counts.risk_persists} / 风险化解 ${summary.verdict_counts.risk_resolved} / 中性微调 ${summary.verdict_counts.neutral}`,
      `- **增量降本效果**：跳过 ${summary.unchanged_count} 条未改动条款，精审 ${summary.changed_count} 条变动条款（估算节省 ${summary.estimated_saved_pct}% 精审开销）`,
      `- **耗时与 Token**：${(summary.latency_ms / 1000).toFixed(1)}s · 约 ${totalTokens} Tokens`,
      "",
    );
  }

  if (unboundFindings.length > 0) {
    lines.push("## V2 未改动条款存量法定红线提醒", "");
    for (const f of unboundFindings) {
      lines.push(`- [${f.severity.toUpperCase()}] ${f.message}`);
    }
    lines.push("");
  }

  const changedItems = diffItems.filter((item) => item.change_type !== "unchanged");
  if (changedItems.length > 0) {
    lines.push(`## 条款变动与防暗坑复审明细（${changedItems.length} 项）`, "");
    for (const item of changedItems) {
      const res = results[item.change_id];
      const badge = res ? VERDICT_TEXT[res.verdict] : "未纳入本次 AI 复审";
      lines.push(`### [${item.change_id}] ${item.title}（${badge}）`);
      if (item.v1_text) lines.push(`- **V1 改前**：${item.v1_text}`);
      if (item.v2_text) lines.push(`- **V2 改后**：${item.v2_text}`);
      if (res) {
        lines.push(`- **变动摘要**：${res.change_summary}`);
        lines.push(`- **深度分析**：${res.analysis}`);
        if (res.citations.length > 0) {
          lines.push(
            `- **法条依据**：${res.citations.map((c) => `《${c.law_name}》${c.article_no}`).join("；")}`,
          );
        }
        if (res.negotiation) {
          lines.push(
            `- **二次协商（温和版）**：${res.negotiation.polite}`,
            `- **二次协商（坚定版）**：${res.negotiation.firm}`,
            `- **建议替换条款**：${res.negotiation.suggested_revision}`,
          );
        }
      }
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}
