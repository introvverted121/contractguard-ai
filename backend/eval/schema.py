from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.text import find_quote_span
from app.models import CitationRef, Clause, ContractType, RiskLevel, Usage

EvalCategory = Literal[
    "rental_traps",
    "labor_traps",
    "internship_traps",
    "adversarial_traps",
    "clean_negatives",
]


class ExpectedRisk(BaseModel):
    anchor: str
    min_level: Literal["medium", "high"]
    expected_chunk_ids: list[str] = Field(default_factory=list)
    note: str = ""


class EvalCase(BaseModel):
    id: str
    category: EvalCategory
    contract_type: ContractType
    title: str
    subtitle: str = ""
    text: str
    expected: list[ExpectedRisk] = Field(default_factory=list)
    acceptable_extra: list[str] = Field(default_factory=list)
    expected_rule_ids: list[str] = Field(default_factory=list)


@dataclass
class CaseOutcome:
    """单个评测用例在指定配置下的执行汇总结果。"""

    case_id: str
    flagged: dict[str, RiskLevel] = field(default_factory=dict)
    citations_raw: list[CitationRef] = field(default_factory=list)
    citations_final: list[CitationRef] = field(default_factory=list)
    quotes_total: int = 0
    quotes_grounded: int = 0
    rule_ids: list[str] = field(default_factory=list)
    schema_failures: int = 0
    llm_calls: int = 0
    usage: Usage = field(default_factory=Usage)
    latency_ms: int = 0
    details: dict[str, Any] = field(default_factory=dict)


def load_cases(cases_dir: Path) -> list[EvalCase]:
    """加载评测目录下所有 JSON 用例并按用例 ID 排序。"""
    cases: list[EvalCase] = []
    for path in sorted(cases_dir.glob("*.json")):
        cases.append(EvalCase.model_validate_json(path.read_text(encoding="utf-8")))
    cases.sort(key=lambda c: c.id)
    return cases


def map_anchor_to_clause(clauses: list[Clause], anchor: str) -> str:
    """将预期原文锚点子串唯一映射到切分后的条款 ID。"""
    matched_ids = [
        c.clause_id for c in clauses if find_quote_span(c.text, anchor) is not None
    ]
    if not matched_ids:
        raise ValueError(f"锚点未匹配到任何条款: {anchor!r}")
    if len(matched_ids) > 1:
        raise ValueError(f"锚点命中多条条款（须保持唯一）: {anchor!r} -> {matched_ids}")
    return matched_ids[0]
