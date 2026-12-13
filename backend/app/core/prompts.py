from typing import Any

from app.models import (
    Clause,
    ClauseChangeInput,
    ContractType,
    GlobalFacts,
    RetrievedChunk,
    RuleFinding,
)

_CONTRACT_TYPE_LABELS: dict[ContractType, str] = {
    "rental": "租房合同",
    "labor": "正式劳动合同（含毕业签约）",
    "internship": "在校生实习协议",
}


_DOMAIN_TRIAGE_HINTS: dict[ContractType, str] = {
    "rental": (
        "重点排查：阳台/厨房/卫生间/地下室等隔断间违规出租、经纪机构违规代收租金押金或要求打入个人账户、"
        "无条件扣没押金（含口语化“住不满半年押金全扣”或主观满意度扣押金）、高额违约金、自然损耗维修转嫁、"
        "甲醛/空气质量/安全隐患免责、单方涨租、擅自入室、断水断电换锁、单方最终解释权。"
    ),
    "labor": (
        "重点排查：试用期超限或工资低于 80%、试用期内随意辞退、不缴或折现放弃社保、非专项技术培训离职违约金或高于实际培训费的服务期违约金、"
        "无补偿或超 2 年竞业限制、扣押身份证/学历证或收押金、强制免费加班、单方调岗降薪、空白合同或拖延签书面合同、工伤免责。"
    ),
    "internship": (
        "注意：当前为【在校生实习协议】，请勿按劳动合同试用期标准误标常规实习周期或适应期阶梯补贴；"
        "重点排查：已毕业仍签实习协议伪装劳动关系、扣押学生证/身份证或收费、离职扣发已出勤补贴、高额违约金、"
        "人身伤害免责、未投保实习责任险或从补贴扣保费、代金券替代或第三方转发克扣、强制夜班节假日出勤、超长全职工时。"
    ),
}


def build_triage_messages(clauses: list[Clause], contract_type: ContractType) -> list[dict[str, Any]]:
    """构造 Stage 1 全局要素抽取与疑似风险条款粗筛提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    clause_lines = "\n".join(f"[{c.clause_id}] {c.text}" for c in clauses)
    domain_hint = _DOMAIN_TRIAGE_HINTS[contract_type]

    system_prompt = (
        f"你是一名严谨的中国合同合规审查专家。当前合同身份类型：{label}（{contract_type}）。\n"
        "请通读以下条款列表，完成两件事并严格输出单个 JSON 对象（不要输出 Markdown 或额外文字）：\n"
        "1. 在 `facts` 中抽取合同明确提到的数值与布尔事实（未提及的字段一律填 null，严禁猜测）；"
        "并在 `facts.fact_sources` 中【必须】为每一个非空字段记录出自哪些 clause_id（如 {\"deposit_months\": [\"c002\"]}，绝不可留空）。\n"
        "   可用字段：contract_term_months, open_ended, probation_months, regular_salary, probation_salary, "
        "monthly_rent, deposit_months, penalty_amount, penalty_months_of_rent, training_cost, service_period_months, "
        "non_compete_months, non_compete_compensation_monthly, deposit_forfeit_unconditional, injury_exemption, "
        "worker_penalty_clause, is_graduated, weekly_hours, withhold_documents, charges_deposit_to_worker, "
        "withhold_stipend_on_quit, fact_sources。\n"
        "   关键抽取口径：\n"
        "   - `training_cost`：仅当合同明确写出用人单位实际出资的【专项技术培训费用具体金额】时才填写；"
        "普通入职培训/业务培训的离职违约金或“培训补偿费”数额严禁填入 `training_cost`（应填 null 并置 `worker_penalty_clause: true`）。\n"
        "   - `deposit_forfeit_unconditional`：仅当合同明确约定「不予退还押金 / 没收全部押金 / 押金全额扣除不退 / 若不满意则全额扣除抵作补偿」"
        "（含口语化“住不满半年押金全扣”）时填 true；若仅写“视情况酌情退还”或“清理屋内物品”（未写明没收/全额扣除押金的）必须填 null。\n"
        "   - `injury_exemption`：凡约定工伤、意外、消防燃气事故或甲醛/室内装修空气质量等导致的“人身伤害、伤亡、健康问题或身体不适”由乙方自行负责/自行消化/甲方概不负责的，均填 true（并记录对应 fact_sources）。\n"
        "   - 遇到“不扣押身份证”“不约定违约金”“不收取押金”“按期全额退还押金”等正向保护条款时，"
        "对应布尔风险字段一律填 null 或 false，切勿误判为 true，也不要列入 `suspect_clause_ids`。\n"
        "2. 在 `suspect_clause_ids` 中列出疑似存在法律风险、霸王条款或需重点核查的 clause_id 列表；"
        "常规首部、客观基本信息、完全正常的通用表述请勿列入，保持克制；但在超长合同中需逐条排查隐藏陷阱，不可遗漏。\n"
        f"{domain_hint}"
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


def build_compare_audit_messages(
    change: ClauseChangeInput,
    contract_type: ContractType,
    facts: GlobalFacts,
    retrieved: list[RetrievedChunk],
    findings: list[RuleFinding],
) -> list[dict[str, Any]]:
    """构造 V1 vs V2 合同修订防暗坑单条变更条款增量复审提示词。"""
    label = _CONTRACT_TYPE_LABELS[contract_type]
    facts_compact = facts.model_dump(exclude_none=True, exclude={"fact_sources"})
    kb_block = (
        "\n".join(f"- {r.law_name} {r.article_no}：{r.content}" for r in retrieved)
        if retrieved
        else "（当前未召回参考法条）"
    )
    rule_block = (
        "\n".join(
            f"- [{f.severity}/{f.basis}] {f.rule_id}：{f.message}"
            + (
                "（绑定法条：" + "、".join(f"{c.law_name} {c.article_no}" for c in f.citations) + "）"
                if f.citations
                else ""
            )
            for f in findings
        )
        if findings
        else "（无触发的确定性规则）"
    )
    intern_guard = (
        "\n- 特别禁令：当前为在校生实习协议（internship），严禁援引《中华人民共和国劳动合同法》第十九条或第二十条试用期条款。"
        if contract_type == "internship"
        else ""
    )
    quote_source = "V1 原条款" if change.change_type == "removed" else "V2 修改后条款"
    system_prompt = (
        f"你是一名严谨的中国合同防暗坑复审专家，正在对照核验一份【{label}】的条款修订（变更类型：{change.change_type}）。\n"
        "请严格识别对方是否「表面让步、暗地留坑或新增陷阱」，并严格输出单个 JSON 对象：\n"
        "- verdict 必须从以下 4 项精确选择：\n"
        '  1. "new_trap"：新增条款或对原本正常/表面让步条款暗改后引入新的法律风险或霸王陷阱（如改口合规但末尾加收保洁费、单方涨租等）；\n'
        '  2. "risk_persists"：改后仍保留明显风险或换汤不换药（如删掉部分字眼但全额维修/违约负担仍在）；\n'
        '  3. "risk_resolved"：原有风险点已按法定红线或公平原则实质化解（若[规则工具结论]仍有法定高/中危命中，严禁选此项）；\n'
        '  4. "neutral"：仅格式、编号或中性表述微调，无新增或残留风险。\n'
        f"- evidence_quote 必须一字不差摘自【{quote_source}】原文。\n"
        "- 只能引用[参考法条]或[规则工具结论]中明确列出的法规名称与条号；均不适用则设 citations 为 []。\n"
        "- 仅当 verdict 为 new_trap 或 risk_persists 且 risk_level 为 high/medium 时在 negotiation 给出二次协商话术；否则设为 null。"
        f"{intern_guard}\n\n"
        '输出 JSON 字段：{"verdict":"new_trap|risk_persists|risk_resolved|neutral",'
        '"risk_level":"high|medium|low|safe","title":"...","change_summary":"一句话概括改了什么、有无暗坑",'
        '"analysis":"...","evidence_quote":"...","citations":[{"law_name":"...","article_no":"..."}],'
        '"risk_tags":["..."],"negotiation":{"polite":"...","firm":"...","suggested_revision":"..."}|null}'
    )
    user_prompt = (
        f"[变更项 {change.change_id}（{change.change_type}）]\n"
        f"V1 改前条款：\n{change.v1_text or '（无，本次新增）'}\n\n"
        f"V2 改后条款：\n{change.v2_text or '（无，本次删除）'}\n\n"
        f"[V2 合同全局要素]\n{facts_compact}\n\n"
        f"[参考法条]\n{kb_block}\n\n"
        f"[规则工具结论]\n{rule_block}"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
