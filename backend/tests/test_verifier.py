from pathlib import Path

import pytest

from app.core.kb import ArticleRegistry, load_sources
from app.core.verifier import allowed_keys, feedback_message, finalize, verify
from app.models import (
    CitationRef,
    Clause,
    ClauseAuditLLM,
    RetrievedChunk,
    RuleFinding,
)

KB_SOURCES = Path(__file__).resolve().parents[1] / "knowledge" / "sources"


@pytest.fixture(scope="module")
def registry() -> ArticleRegistry:
    return ArticleRegistry(load_sources(KB_SOURCES))


@pytest.fixture
def clause() -> Clause:
    return Clause(
        clause_id="c002",
        index=2,
        title="第二条 押金条款",
        text="第二条 乙方提前退租的，押金不予退还。",
        start=20,
        end=40,
    )


@pytest.fixture
def high_statute_finding() -> RuleFinding:
    return RuleFinding(
        rule_id="deposit_forfeit_unconditional",
        severity="high",
        basis="statute",
        message="无条件没收押金违法",
        citations=[CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条")],
        inputs={"deposit_forfeit_unconditional": True},
        clause_ids=["c002"],
    )


def _out(**overrides) -> ClauseAuditLLM:
    base = {
        "risk_level": "high",
        "title": "押金条款风险",
        "analysis": "不得无条件没收押金",
        "evidence_quote": "押金不予退还",
        "citations": [CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条")],
        "risk_tags": ["deposit"],
        "negotiation": None,
    }
    base.update(overrides)
    return ClauseAuditLLM(**base)


def test_allowed_keys_includes_retrieved_and_findings(registry: ArticleRegistry, high_statute_finding):
    retrieved = [
        RetrievedChunk(
            chunk_id="civil_code-497",
            law_name="中华人民共和国民法典",
            article_no="第四百九十七条",
            content="...",
            rrf_score=0.03,
        )
    ]
    keys = allowed_keys(retrieved, [high_statute_finding], registry)
    assert keys == {"civil_code-497", "civil_code-585"}


def test_fabricated_article_flagged(registry: ArticleRegistry, clause: Clause):
    out = _out(citations=[CitationRef(law_name="民法典", article_no="第九百九十九条")])
    issues = verify(out, clause, {"civil_code-585"}, [], registry)
    assert [i.kind for i in issues] == ["citation_not_allowed"]
    msg = feedback_message(issues, {"civil_code-585"}, registry)
    assert "第五百八十五条" in msg


def test_alias_and_arabic_numbers_accepted(registry: ArticleRegistry, clause: Clause):
    out = _out(citations=[CitationRef(law_name="《中华人民共和国民法典》", article_no="第585条")])
    assert verify(out, clause, {"civil_code-585"}, [], registry) == []


def test_quote_must_be_substring(registry: ArticleRegistry, clause: Clause):
    issues = verify(_out(evidence_quote="押金全额退还"), clause, {"civil_code-585"}, [], registry)
    assert "quote_not_in_clause" in [i.kind for i in issues]


def test_rule_conflict_detected_and_level_upgraded(
    registry: ArticleRegistry, clause: Clause, high_statute_finding: RuleFinding
):
    out = _out(risk_level="safe")
    issues = verify(out, clause, {"civil_code-585"}, [high_statute_finding], registry)
    assert "rule_conflict" in [i.kind for i in issues]
    fields, rep = finalize(
        out, clause, issues, {"civil_code-585"}, [high_statute_finding], registry, retried=True
    )
    assert fields["risk_level"] == "high"
    assert rep.level_upgraded is True


def test_finalize_strips_and_marks_unverified(registry: ArticleRegistry, clause: Clause):
    out = _out(
        citations=[
            CitationRef(law_name="民法典", article_no="第九百九十九条"),
            CitationRef(law_name="民法典", article_no="第五百八十五条"),
        ]
    )
    issues = verify(out, clause, {"civil_code-585"}, [], registry)
    fields, rep = finalize(out, clause, issues, {"civil_code-585"}, [], registry, retried=True)
    assert [c.chunk_id for c in fields["citations"]] == ["civil_code-585"]
    assert fields["citations"][0].content
    assert fields["citation_verified"] is False
    assert len(rep.removed_citations) == 1


def test_quote_offsets_are_absolute(registry: ArticleRegistry):
    c = Clause(
        clause_id="c003",
        index=3,
        title=None,
        text="第三条 押金不予退还。",
        start=100,
        end=111,
    )
    fields, _ = finalize(
        _out(evidence_quote="押金不予退还"), c, [], {"civil_code-585"}, [], registry, retried=False
    )
    assert (fields["quote_start"], fields["quote_end"]) == (104, 110)
