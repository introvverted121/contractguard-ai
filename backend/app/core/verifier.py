from typing import Any

from app.core.kb import ArticleRegistry
from app.core.text import find_quote_span
from app.models import (
    CitationRef,
    Clause,
    ClauseAuditLLM,
    RetrievedChunk,
    RuleFinding,
    VerifierIssue,
    VerifierReport,
)


def allowed_keys(
    retrieved: list[RetrievedChunk],
    findings: list[RuleFinding],
    registry: ArticleRegistry,
) -> set[str]:
    """构建当前条款允许引用的合法法条 chunk_id 白名单。"""
    keys: set[str] = {r.chunk_id for r in retrieved if registry.by_id(r.chunk_id) is not None}
    for finding in findings:
        for ref in finding.citations:
            chunk = registry.resolve(ref)
            if chunk is not None:
                keys.add(chunk.chunk_id)
    return keys


def _has_high_statutory_finding(findings: list[RuleFinding]) -> bool:
    return any(
        f.severity == "high" and f.basis in ("statute", "judicial_interpretation")
        for f in findings
    )


def verify(
    out: ClauseAuditLLM,
    clause: Clause,
    allowed: set[str],
    findings: list[RuleFinding],
    registry: ArticleRegistry,
) -> list[VerifierIssue]:
    """对模型输出执行三重程序化校验：法条白名单、原文子串忠实度、规则结论一致性。"""
    issues: list[VerifierIssue] = []

    for ref in out.citations:
        chunk = registry.resolve(ref)
        if chunk is None or chunk.chunk_id not in allowed:
            issues.append(
                VerifierIssue(
                    kind="citation_not_allowed",
                    detail=f"引用了未在参考法条白名单中的条文：{ref.law_name} {ref.article_no}",
                )
            )

    if find_quote_span(clause.text, out.evidence_quote) is None:
        issues.append(
            VerifierIssue(
                kind="quote_not_in_clause",
                detail=f"evidence_quote 未在当前条款原文中精确出现：{out.evidence_quote!r}",
            )
        )

    if _has_high_statutory_finding(findings) and out.risk_level in ("safe", "low"):
        issues.append(
            VerifierIssue(
                kind="rule_conflict",
                detail="确定性法规规则已判定该条款存在高风险法定违法项，risk_level 不得判定为 safe 或 low",
            )
        )

    return issues


def feedback_message(
    issues: list[VerifierIssue],
    allowed: set[str],
    registry: ArticleRegistry,
) -> str:
    """生成定向自修正重试消息，列出具体错误与合法法条白名单。"""
    issue_lines = "\n".join(f"- [{i.kind}] {i.detail}" for i in issues)
    allowed_names: list[str] = []
    for cid in sorted(allowed):
        chunk = registry.by_id(cid)
        if chunk is not None:
            allowed_names.append(f"{chunk.law_name} {chunk.article_no}")
    whitelist_text = "、".join(allowed_names) if allowed_names else "（当前无可用参考法条，请设 citations 为 []）"
    return (
        "你的上一次审查输出未通过程序校验，请严格根据以下问题修正并重新输出完整的 JSON：\n"
        f"{issue_lines}\n"
        f"允许引用的参考法条白名单（除此之外一律禁止引用）：{whitelist_text}\n"
        "请确保 evidence_quote 逐字摘自本条款原文。"
    )


def finalize(
    out: ClauseAuditLLM,
    clause: Clause,
    issues: list[VerifierIssue],
    allowed: set[str],
    findings: list[RuleFinding],
    registry: ArticleRegistry,
    retried: bool,
    *,
    enforce_whitelist: bool = True,
) -> tuple[dict[str, Any], VerifierReport]:
    """落地最终校验结果：剥离非法引用、补齐法条全文、映射绝对偏移与兜底升危。"""
    kept_citations: list[CitationRef] = []
    removed_citations: list[CitationRef] = []
    seen_cids: set[str] = set()

    for ref in out.citations:
        chunk = registry.resolve(ref)
        if enforce_whitelist:
            if chunk is None or chunk.chunk_id not in allowed:
                removed_citations.append(ref)
                continue
            if chunk.chunk_id in seen_cids:
                continue
            seen_cids.add(chunk.chunk_id)
            kept_citations.append(
                CitationRef(
                    law_name=chunk.law_name,
                    article_no=chunk.article_no,
                    chunk_id=chunk.chunk_id,
                    content=chunk.content,
                )
            )
        else:
            if chunk is not None:
                kept_citations.append(
                    CitationRef(
                        law_name=chunk.law_name,
                        article_no=chunk.article_no,
                        chunk_id=chunk.chunk_id,
                        content=chunk.content,
                    )
                )
            else:
                kept_citations.append(ref)

    if enforce_whitelist and not kept_citations:
        for finding in findings:
            if finding.basis in ("statute", "judicial_interpretation"):
                for ref in finding.citations:
                    chunk = registry.resolve(ref)
                    if chunk is not None and chunk.chunk_id not in seen_cids:
                        seen_cids.add(chunk.chunk_id)
                        kept_citations.append(
                            CitationRef(
                                law_name=chunk.law_name,
                                article_no=chunk.article_no,
                                chunk_id=chunk.chunk_id,
                                content=chunk.content,
                            )
                        )

    span = find_quote_span(clause.text, out.evidence_quote)
    if span is not None:
        evidence_quote = clause.text[span[0] : span[1]]
        quote_start: int | None = clause.start + span[0]
        quote_end: int | None = clause.start + span[1]
    else:
        evidence_quote = ""
        quote_start = None
        quote_end = None

    risk_level = out.risk_level
    level_upgraded = False
    if enforce_whitelist and _has_high_statutory_finding(findings) and risk_level in ("safe", "low"):
        risk_level = "high"
        level_upgraded = True

    citation_verified = (
        enforce_whitelist and len(removed_citations) == 0 and span is not None
    )

    report = VerifierReport(
        passed=len(issues) == 0,
        retried=retried,
        issues=issues,
        removed_citations=removed_citations,
        level_upgraded=level_upgraded,
    )

    fields: dict[str, Any] = {
        "risk_level": risk_level,
        "title": out.title,
        "analysis": out.analysis,
        "evidence_quote": evidence_quote,
        "quote_start": quote_start,
        "quote_end": quote_end,
        "citations": kept_citations,
        "citation_verified": citation_verified,
        "risk_tags": out.risk_tags,
        "negotiation": out.negotiation,
    }
    return fields, report
