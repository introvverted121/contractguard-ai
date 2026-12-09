from collections.abc import Callable
from typing import Any

from app.core.kb import ArticleRegistry
from app.models import CitationRef, ContractType, GlobalFacts, RuleFinding


def _cite(law_name: str, article_no: str) -> CitationRef:
    return CitationRef(law_name=law_name, article_no=article_no)


def _sources(facts: GlobalFacts, *fields: str) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for f in fields:
        for cid in facts.fact_sources.get(f, []):
            if cid not in seen:
                seen.add(cid)
                ordered.append(cid)
    return ordered


def _resolve_findings(findings: list[RuleFinding], registry: ArticleRegistry) -> list[RuleFinding]:
    resolved_list: list[RuleFinding] = []
    for finding in findings:
        new_cites: list[CitationRef] = []
        for ref in finding.citations:
            chunk = registry.resolve(ref)
            if chunk is not None:
                new_cites.append(
                    CitationRef(
                        law_name=chunk.law_name,
                        article_no=chunk.article_no,
                        chunk_id=chunk.chunk_id,
                        content=chunk.content,
                    )
                )
            else:
                new_cites.append(ref)
        resolved_list.append(finding.model_copy(update={"citations": new_cites}))
    return resolved_list


def check_probation_compliance(facts: GlobalFacts) -> list[RuleFinding]:
    """核查正式劳动合同的试用期时长上限与试用期工资 80% 红线。"""
    findings: list[RuleFinding] = []
    term = facts.contract_term_months
    prob = facts.probation_months

    if prob is not None and prob > 0:
        if term is not None and term < 3 and not facts.open_ended:
            findings.append(
                RuleFinding(
                    rule_id="probation_not_allowed",
                    severity="high",
                    basis="statute",
                    message=f"劳动合同期限为 {term:g} 个月（不满 3 个月），依法不得约定试用期（当前约定 {prob:g} 个月）。",
                    citations=[_cite("中华人民共和国劳动合同法", "第十九条")],
                    inputs={"contract_term_months": term, "probation_months": prob},
                    clause_ids=_sources(facts, "contract_term_months", "probation_months"),
                )
            )
        else:
            max_prob: float | None = None
            if facts.open_ended:
                max_prob = 6.0
            elif term is not None:
                if 3 <= term < 12:
                    max_prob = 1.0
                elif 12 <= term < 36:
                    max_prob = 2.0
                elif term >= 36:
                    max_prob = 6.0

            if max_prob is not None and prob > max_prob:
                findings.append(
                    RuleFinding(
                        rule_id="probation_too_long",
                        severity="high",
                        basis="statute",
                        message=f"约定试用期 {prob:g} 个月超过法定上限 {max_prob:g} 个月。",
                        citations=[_cite("中华人民共和国劳动合同法", "第十九条")],
                        inputs={
                            "contract_term_months": term,
                            "open_ended": facts.open_ended,
                            "probation_months": prob,
                            "max_allowed_months": max_prob,
                        },
                        clause_ids=_sources(facts, "contract_term_months", "probation_months"),
                    )
                )

    reg_sal = facts.regular_salary
    prob_sal = facts.probation_salary
    if reg_sal is not None and reg_sal > 0 and prob_sal is not None and prob_sal < 0.8 * reg_sal:
        min_legal = round(0.8 * reg_sal, 2)
        findings.append(
            RuleFinding(
                rule_id="probation_salary_too_low",
                severity="high",
                basis="statute",
                message=f"试用期工资（{prob_sal:g}）低于转正约定工资的 80%（法定底线 {min_legal:g}）。",
                citations=[_cite("中华人民共和国劳动合同法", "第二十条")],
                inputs={
                    "regular_salary": reg_sal,
                    "probation_salary": prob_sal,
                    "min_legal_80_percent": min_legal,
                },
                clause_ids=_sources(facts, "regular_salary", "probation_salary"),
            )
        )

    return findings


def check_labor_penalty_compliance(facts: GlobalFacts) -> list[RuleFinding]:
    """核查正式劳动合同违法约定违约金及扣押证件/收取押金红线。"""
    findings: list[RuleFinding] = []
    has_training = facts.training_cost is not None and facts.training_cost > 0
    has_non_compete = facts.non_compete_months is not None and facts.non_compete_months > 0

    if facts.worker_penalty_clause is True and not has_training and not has_non_compete:
        findings.append(
            RuleFinding(
                rule_id="illegal_worker_penalty",
                severity="high",
                basis="statute",
                message="除专项技术培训服务期和竞业限制外，用人单位不得与劳动者约定由劳动者承担违约金。",
                citations=[
                    _cite("中华人民共和国劳动合同法", "第二十二条"),
                    _cite("中华人民共和国劳动合同法", "第二十三条"),
                    _cite("中华人民共和国劳动合同法", "第二十五条"),
                ],
                inputs={"worker_penalty_clause": True},
                clause_ids=_sources(facts, "worker_penalty_clause", "penalty_amount"),
            )
        )

    if (
        facts.training_cost is not None
        and facts.penalty_amount is not None
        and facts.penalty_amount > facts.training_cost
    ):
        findings.append(
            RuleFinding(
                rule_id="training_penalty_exceeds_cost",
                severity="high",
                basis="statute",
                message=f"服务期违约金（{facts.penalty_amount:g}）不得超过用人单位提供的培训费用（{facts.training_cost:g}）。",
                citations=[_cite("中华人民共和国劳动合同法", "第二十二条")],
                inputs={"training_cost": facts.training_cost, "penalty_amount": facts.penalty_amount},
                clause_ids=_sources(facts, "training_cost", "penalty_amount"),
            )
        )

    if facts.withhold_documents is True or facts.charges_deposit_to_worker is True:
        findings.append(
            RuleFinding(
                rule_id="withhold_documents_or_deposit",
                severity="high",
                basis="statute",
                message="用人单位招用劳动者不得扣押居民身份证或其他证件，不得要求提供担保或收取押金/财物。",
                citations=[
                    _cite("中华人民共和国劳动合同法", "第九条"),
                    _cite("中华人民共和国劳动合同法", "第八十四条"),
                ],
                inputs={
                    "withhold_documents": facts.withhold_documents,
                    "charges_deposit_to_worker": facts.charges_deposit_to_worker,
                },
                clause_ids=_sources(facts, "withhold_documents", "charges_deposit_to_worker"),
            )
        )

    return findings


def check_non_compete_compliance(facts: GlobalFacts) -> list[RuleFinding]:
    """核查竞业限制期限（≤24 个月）及离职后经济补偿约定。"""
    findings: list[RuleFinding] = []
    months = facts.non_compete_months
    if months is None or months <= 0:
        return findings

    if months > 24:
        findings.append(
            RuleFinding(
                rule_id="non_compete_too_long",
                severity="high",
                basis="statute",
                message=f"竞业限制期限为 {months:g} 个月，超过法定最高期限 24 个月（二年）。",
                citations=[_cite("中华人民共和国劳动合同法", "第二十四条")],
                inputs={"non_compete_months": months},
                clause_ids=_sources(facts, "non_compete_months"),
            )
        )

    comp = facts.non_compete_compensation_monthly
    if comp is None or comp <= 0:
        findings.append(
            RuleFinding(
                rule_id="non_compete_no_compensation",
                severity="medium",
                basis="judicial_interpretation",
                message="约定竞业限制但未明确按月经济补偿；劳动者履行竞业义务后，可主张离职前 12 个月平均工资 30%，且不低于当地最低工资。",
                citations=[
                    _cite("中华人民共和国劳动合同法", "第二十三条"),
                    _cite("最高人民法院关于审理劳动争议案件适用法律问题的解释（一）", "第三十六条"),
                ],
                inputs={"non_compete_months": months, "non_compete_compensation_monthly": comp},
                clause_ids=_sources(
                    facts, "non_compete_months", "non_compete_compensation_monthly"
                ),
            )
        )

    return findings


def check_rental_deposit_and_penalty(facts: GlobalFacts) -> list[RuleFinding]:
    """核查租房合同押金扣减、违约金倍率及异常押金比例。"""
    findings: list[RuleFinding] = []
    if facts.deposit_forfeit_unconditional is True:
        findings.append(
            RuleFinding(
                rule_id="deposit_forfeit_unconditional",
                severity="high",
                basis="statute",
                message="存在无条件没收/克扣全部押金的表述，出租人无正当理由不得扣减押金，且过分高于实际损失的违约金可依法请求调减。",
                citations=[
                    _cite("中华人民共和国民法典", "第五百八十五条"),
                    _cite("最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释", "第六十五条"),
                    _cite("住房租赁条例", "第十条"),
                ],
                inputs={"deposit_forfeit_unconditional": True},
                clause_ids=_sources(facts, "deposit_forfeit_unconditional"),
            )
        )

    if facts.penalty_months_of_rent is not None and facts.penalty_months_of_rent >= 2:
        findings.append(
            RuleFinding(
                rule_id="rental_penalty_high",
                severity="medium",
                basis="heuristic",
                message=f"约定违约金相当于 {facts.penalty_months_of_rent:g} 个月租金，可能偏高；超过损失 30% 一般可认定过分高于损失，可请求调减（需结合实际损失判断）。",
                citations=[
                    _cite("中华人民共和国民法典", "第五百八十五条"),
                    _cite("最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释", "第六十五条"),
                ],
                inputs={"penalty_months_of_rent": facts.penalty_months_of_rent},
                clause_ids=_sources(facts, "penalty_months_of_rent", "penalty_amount"),
            )
        )

    if facts.deposit_months is not None and facts.deposit_months > 3:
        findings.append(
            RuleFinding(
                rule_id="deposit_unusually_high",
                severity="low",
                basis="heuristic",
                message=f"约定押金为 {facts.deposit_months:g} 个月租金，明显高于租房市场常规惯例（通常押一或押二），资金安全风险较高。",
                citations=[],
                inputs={"deposit_months": facts.deposit_months},
                clause_ids=_sources(facts, "deposit_months"),
            )
        )

    return findings


def _check_injury_exemption(facts: GlobalFacts) -> list[RuleFinding]:
    if facts.injury_exemption is not True:
        return []
    return [
        RuleFinding(
            rule_id="injury_exemption_void",
            severity="high",
            basis="statute",
            message="合同包含造成对方人身损害的免责条款，依法无效。",
            citations=[_cite("中华人民共和国民法典", "第五百零六条")],
            inputs={"injury_exemption": True},
            clause_ids=_sources(facts, "injury_exemption"),
        )
    ]


def check_internship_traps(facts: GlobalFacts) -> list[RuleFinding]:
    """核查在校生实习协议特有风险（严禁误用劳动合同法试用期条文）。"""
    findings: list[RuleFinding] = []

    if facts.is_graduated is True:
        findings.append(
            RuleFinding(
                rule_id="internship_graduated_disguised_labor",
                severity="high",
                basis="statute",
                message="已毕业仍签“实习协议”可能构成劳动关系，若未依法签订书面劳动合同可主张二倍工资差额与社保权益。",
                citations=[
                    _cite("关于贯彻执行《中华人民共和国劳动法》若干问题的意见", "第十二条"),
                    _cite("中华人民共和国劳动合同法", "第十条"),
                    _cite("中华人民共和国劳动合同法", "第八十二条"),
                ],
                inputs={"is_graduated": True},
                clause_ids=_sources(facts, "is_graduated"),
            )
        )
    elif facts.weekly_hours is not None and facts.weekly_hours >= 40:
        findings.append(
            RuleFinding(
                rule_id="internship_fulltime_warning",
                severity="medium",
                basis="heuristic",
                message=f"每周实习工时达 {facts.weekly_hours:g} 小时，接近全职用工强度；若实质具备用工从属性且超出勤工助学范畴，可能被实质认定为劳动关系。",
                citations=[_cite("关于贯彻执行《中华人民共和国劳动法》若干问题的意见", "第十二条")],
                inputs={"weekly_hours": facts.weekly_hours, "is_graduated": facts.is_graduated},
                clause_ids=_sources(facts, "weekly_hours"),
            )
        )

    if facts.worker_penalty_clause is True:
        findings.append(
            RuleFinding(
                rule_id="internship_penalty_on_student",
                severity="medium",
                basis="statute",
                message="在校生实习协议不适用劳动合同法第二十五条，但过高违约金可请求调减，格式条款不合理加重责任可主张无效。",
                citations=[
                    _cite("中华人民共和国民法典", "第四百九十七条"),
                    _cite("中华人民共和国民法典", "第五百八十五条"),
                ],
                inputs={"worker_penalty_clause": True},
                clause_ids=_sources(facts, "worker_penalty_clause", "penalty_amount"),
            )
        )

    if facts.withhold_stipend_on_quit is True:
        findings.append(
            RuleFinding(
                rule_id="internship_withhold_stipend",
                severity="medium",
                basis="statute",
                message="约定提前退出即扣发全部已出勤实习补贴，属于不合理排除对方获得劳动报酬主要权利的格式条款，可主张无效。",
                citations=[_cite("中华人民共和国民法典", "第四百九十七条")],
                inputs={"withhold_stipend_on_quit": True},
                clause_ids=_sources(facts, "withhold_stipend_on_quit"),
            )
        )

    if facts.withhold_documents is True or facts.charges_deposit_to_worker is True:
        findings.append(
            RuleFinding(
                rule_id="internship_documents_or_deposit",
                severity="high",
                basis="statute",
                message="不得向实习学生收取实习押金、培训费或扣押学生证、居民身份证等证件。",
                citations=[
                    _cite("职业学校学生实习管理规定", "第二十条"),
                    _cite("中华人民共和国民法典", "第四百九十七条"),
                ],
                inputs={
                    "withhold_documents": facts.withhold_documents,
                    "charges_deposit_to_worker": facts.charges_deposit_to_worker,
                },
                clause_ids=_sources(facts, "withhold_documents", "charges_deposit_to_worker"),
            )
        )

    findings.extend(_check_injury_exemption(facts))
    return findings


RULE_REGISTRY: dict[str, Callable[[GlobalFacts], list[RuleFinding]]] = {
    "check_probation_compliance": check_probation_compliance,
    "check_labor_penalty_compliance": check_labor_penalty_compliance,
    "check_non_compete_compliance": check_non_compete_compliance,
    "check_rental_deposit_and_penalty": check_rental_deposit_and_penalty,
    "check_internship_traps": check_internship_traps,
}


def run_rules(
    contract_type: ContractType,
    facts: GlobalFacts,
    registry: ArticleRegistry,
) -> list[RuleFinding]:
    """按合同身份路由执行全部适用的确定性规则工具，并填充法条全文。"""
    raw: list[RuleFinding] = []
    if contract_type == "labor":
        raw.extend(check_probation_compliance(facts))
        raw.extend(check_labor_penalty_compliance(facts))
        raw.extend(check_non_compete_compliance(facts))
        raw.extend(_check_injury_exemption(facts))
    elif contract_type == "rental":
        raw.extend(check_rental_deposit_and_penalty(facts))
        raw.extend(_check_injury_exemption(facts))
    elif contract_type == "internship":
        raw.extend(check_internship_traps(facts))
    return _resolve_findings(raw, registry)


def run_rule_by_id(
    rule_id: str,
    params: dict[str, Any],
    registry: ArticleRegistry,
) -> list[RuleFinding]:
    """按工具名执行单组确定性规则（供多轮追问 Agent 工具调用）。"""
    fn = RULE_REGISTRY.get(rule_id)
    if fn is None:
        raise ValueError(f"未知的规则工具: {rule_id}")
    facts = GlobalFacts.model_validate(params)
    return _resolve_findings(fn(facts), registry)
