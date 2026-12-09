from typing import Any

from app.models import Clause, ContractType, GlobalFacts, RetrievedChunk, RuleFinding

_CONTRACT_TYPE_LABELS: dict[ContractType, str] = {
    "rental": "租房合同",
    "labor": "正式劳动合同（含毕业签约）",
    "internship": "在校生实习协议",
}


def build_triage_messages(clauses: list[Clause], contract_type: ContractType) -> list[dict[str, Any]]:
    """构造 Stage 1 全局要素抽取与疑似风险条款粗筛提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    clause_lines = "\n".join(f"[{c.clause_id}] {c.text}" for c in clauses)

    extra_rule = (
        "注意：当前为【在校生实习协议】，请勿按劳动合同试用期标准误标常规实习周期，重点关注已毕业伪装劳动关系、扣押证件/押金、离职扣发补贴、高额违约金、人身伤害免责与超长全职工时。"
        if contract_type == "internship"
        else ""
    )

    system_prompt = (
        f"你是一名严谨的中国合同合规审查专家。当前合同身份类型：{label}（{contract_type}）。\n"
        "请通读以下条款列表，完成两件事并严格输出单个 JSON 对象（不要输出 Markdown 或额外文字）：\n"
        "1. 在 `facts` 中抽取合同明确提到的数值与布尔事实（未提及的字段一律填 null，严禁猜测）；"
        "并在 `facts.fact_sources` 中记录每个非空字段出自哪些 clause_id（如 {\"deposit_months\": [\"c002\"]}）。\n"
        "   可用字段：contract_term_months, open_ended, probation_months, regular_salary, probation_salary, "
        "monthly_rent, deposit_months, penalty_amount, penalty_months_of_rent, training_cost, service_period_months, "
        "non_compete_months, non_compete_compensation_monthly, deposit_forfeit_unconditional, injury_exemption, "
        "worker_penalty_clause, is_graduated, weekly_hours, withhold_documents, charges_deposit_to_worker, "
        "withhold_stipend_on_quit, fact_sources。\n"
        "2. 在 `suspect_clause_ids` 中列出疑似存在法律风险、霸王条款或需重点核查的 clause_id 列表；"
        "常规首部、客观基本信息、完全正常的通用表述请勿列入，保持克制。\n"
        f"{extra_rule}"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"合同条款列表：\n{clause_lines}"},
    ]


def build_deep_audit_messages(
    clause: Clause,
    contract_type: ContractType,
    facts: GlobalFacts,
    retrieved: list[RetrievedChunk],
    findings: list[RuleFinding],
) -> list[dict[str, Any]]:
    """构造 Stage 2 单条款深度风险审查提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    facts_compact = facts.model_dump(exclude_none=True, exclude={"fact_sources"})

    if retrieved:
        kb_block = "\n".join(
            f"- {r.law_name} {r.article_no}：{r.content}" for r in retrieved
        )
    else:
        kb_block = "（当前未召回参考法条）"

    if findings:
        rule_block = "\n".join(
            f"- [{f.severity}/{f.basis}] {f.rule_id}：{f.message}"
            + (
                "（绑定法条："
                + "、".join(f"{c.law_name} {c.article_no}" for c in f.citations)
                + "）"
                if f.citations
                else ""
            )
            for f in findings
        )
    else:
        rule_block = "（无触发的确定性规则）"

    internship_guard = (
        "\n- 特别禁令：当前合同身份为在校生实习协议（internship），严禁援引《中华人民共和国劳动合同法》第十九条或第二十条试用期条款。"
        if contract_type == "internship"
        else ""
    )

    system_prompt = (
        f"你是一名严谨的中国合同审查专家，正在审查一份【{label}】的单条条款。\n"
        "请严格遵守以下铁律，并输出单个符合 Schema 的 JSON 对象：\n"
        "- 只能引用下方[参考法条]或[规则工具结论]中明确列出的法规名称与条号；若均不适用，请设 citations 为 []，严禁凭记忆编造其他法条。\n"
        "- evidence_quote 必须一字不差地摘自本条款原文（不要改动字词或总结）。\n"
        "- 风险定级保持克制：完全合规且无陷阱的条款请判为 safe；存在确定性高危违法结论时不得判为 safe 或 low。\n"
        "- 仅当 risk_level 为 high 或 medium 时在 negotiation 中提供 polite（温和协商）、firm（坚定据理）、suggested_revision（建议改写）；low 或 safe 时设 negotiation 为 null。"
        f"{internship_guard}\n\n"
        "输出 JSON 字段：{\"risk_level\":\"high|medium|low|safe\",\"title\":\"...\",\"analysis\":\"...\","
        "\"evidence_quote\":\"...\",\"citations\":[{\"law_name\":\"...\",\"article_no\":\"...\"}],"
        "\"risk_tags\":[\"...\"],\"negotiation\":{\"polite\":\"...\",\"firm\":\"...\",\"suggested_revision\":\"...\"}|null}"
    )

    user_prompt = (
        f"[当前条款 {clause.clause_id}]\n{clause.text}\n\n"
        f"[合同全局要素]\n{facts_compact}\n\n"
        f"[参考法条]\n{kb_block}\n\n"
        f"[规则工具结论]\n{rule_block}"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def build_negotiation_messages(
    clause_text: str,
    contract_type: ContractType,
    analysis: str,
) -> list[dict[str, Any]]:
    """构造按需生成双风格协商话术提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    system_prompt = (
        f"你是一名熟悉中国【{label}】实务的沟通顾问。请针对以下条款与风险分析，"
        "生成可复制发给房东/中介/HR 的协商话术，严格返回 JSON："
        '{"polite":"温和礼貌版沟通话术","firm":"坚定据理版沟通话术","suggested_revision":"建议修改后的合同条款原文"}。'
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"条款原文：\n{clause_text}\n\n风险剖析：\n{analysis}"},
    ]


def build_baseline_messages(text: str, contract_type: ContractType) -> list[dict[str, Any]]:
    """构造 Eval Baseline（纯 Prompt 整份合同一次审查）提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    system_prompt = (
        f"你是一名合同审查助手。请通读以下【{label}】，找出存在法律或权益风险的条款，严格输出 JSON：\n"
        '{"items":[{"evidence_quote":"逐字摘自原文的关键句","risk_level":"high|medium|low","citations":[{"law_name":"...","article_no":"..."}]}]}。'
        "风险判断请保持克制，如整体合规可返回空列表 items: []。"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": text},
    ]
