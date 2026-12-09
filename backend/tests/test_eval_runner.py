import json
from pathlib import Path

from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.models import CitationRef
from eval.baselines import BaselineItem, BaselineOutput, baseline_audit
from eval.run import main_async
from eval.schema import EvalCase, ExpectedRisk
from tests.fakes import FakeGateway


async def test_runner_fake_mode_produces_report(tmp_path: Path):
    report = await main_async(
        ["--configs", "baseline,v1_bm25,v2_full", "--fake", "--out", str(tmp_path)]
    )
    report_json = json.loads((tmp_path / "eval_report.json").read_text(encoding="utf-8"))
    assert set(report_json["results"]) == {"baseline", "v1_bm25", "v2_full"}
    assert report_json["dataset"]["total"] == 27
    assert (tmp_path / "eval_report.md").is_file()
    for cfg in ("baseline", "v1_bm25", "v2_full"):
        raw_path = tmp_path / f"{cfg}.raw.jsonl"
        assert raw_path.is_file()
        lines = [line for line in raw_path.read_text(encoding="utf-8").splitlines() if line.strip()]
        assert len(lines) == 27
    assert set(report["results"]) == {"baseline", "v1_bm25", "v2_full"}


async def test_baseline_unmatched_quote_counted_as_fp():
    case = EvalCase(
        id="base_unmatched",
        category="rental_traps",
        contract_type="rental",
        title="未匹配引用",
        text="房屋租赁合同书\n甲方：张三\n第一条 提前退租押金不退。\n第二条 正常租期为一年整。\n第三条 本合同签字后生效。",
        expected=[ExpectedRisk(anchor="提前退租押金不退", min_level="high")],
    )
    clauses = split_clauses(normalize_text(case.text))
    assert len(clauses) >= 3

    gw = FakeGateway(
        {
            BaselineOutput: lambda _m: BaselineOutput(
                items=[
                    BaselineItem(
                        evidence_quote="提前退租押金不退",
                        risk_level="high",
                        citations=[CitationRef(law_name="民法典", article_no="第五百八十五条")],
                    ),
                    BaselineItem(
                        evidence_quote="原文根本不存在的幻觉摘录",
                        risk_level="medium",
                        citations=[CitationRef(law_name="民法典", article_no="第九百九十九条")],
                    ),
                ]
            )
        }
    )
    out = await baseline_audit(case, gw)
    assert out.quotes_total == 2
    assert out.quotes_grounded == 1
    assert "c001" in out.flagged
    assert any(k.startswith("__unmatched_") for k in out.flagged)
