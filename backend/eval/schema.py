from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from app.models import ContractType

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


def load_cases(cases_dir: Path) -> list[EvalCase]:
    """加载评测目录下所有 JSON 用例并按用例 ID 排序。"""
    cases: list[EvalCase] = []
    for path in sorted(cases_dir.glob("*.json")):
        cases.append(EvalCase.model_validate_json(path.read_text(encoding="utf-8")))
    cases.sort(key=lambda c: c.id)
    return cases
