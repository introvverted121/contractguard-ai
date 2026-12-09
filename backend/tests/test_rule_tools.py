from pathlib import Path

import pytest

from app.core.kb import ArticleRegistry, load_sources
from app.core.rule_tools import (
    RULE_REGISTRY,
    check_internship_traps,
    check_labor_penalty_compliance,
    check_non_compete_compliance,
    check_probation_compliance,
    check_rental_deposit_and_penalty,
    run_rule_by_id,
    run_rules,
)
from app.models import GlobalFacts

KB_SOURCES = Path(__file__).resolve().parents[1] / "knowledge" / "sources"


@pytest.fixture(scope="module")
def registry() -> ArticleRegistry:
    return ArticleRegistry(load_sources(KB_SOURCES))


@pytest.mark.parametrize(
    "term,prob,hit",
    [
        (2, 1, True),
        (3, 1, False),
        (11.9, 2, True),
        (12, 2, False),
        (12, 3, True),
        (36, 6, False),
        (36, 7, True),
    ],
)
def test_probation_boundaries(term, prob, hit):
    ids = [
        f.rule_id
        for f in check_probation_compliance(
            GlobalFacts(contract_term_months=term, probation_months=prob)
        )
    ]
    assert (("probation_too_long" in ids) or ("probation_not_allowed" in ids)) == hit


def test_open_ended_allows_six():
    assert check_probation_compliance(GlobalFacts(open_ended=True, probation_months=6)) == []
    assert (
        check_probation_compliance(GlobalFacts(open_ended=True, probation_months=7))[0].rule_id
        == "probation_too_long"
    )


def test_probation_salary_80_percent():
    assert (
        check_probation_compliance(GlobalFacts(regular_salary=10000, probation_salary=8000)) == []
    )
    assert (
        check_probation_compliance(GlobalFacts(regular_salary=10000, probation_salary=7999))[
            0
        ].rule_id
        == "probation_salary_too_low"
    )


def test_penalty_allowed_with_training():
    assert (
        check_labor_penalty_compliance(
            GlobalFacts(worker_penalty_clause=True, training_cost=20000, penalty_amount=20000)
        )
        == []
    )
    assert (
        check_labor_penalty_compliance(GlobalFacts(worker_penalty_clause=True))[0].rule_id
        == "illegal_worker_penalty"
    )
    assert (
        check_labor_penalty_compliance(
            GlobalFacts(worker_penalty_clause=True, training_cost=10000, penalty_amount=15000)
        )[0].rule_id
        == "training_penalty_exceeds_cost"
    )


def test_illegal_penalty_not_masked_by_separate_non_compete_clause():
    fs = check_labor_penalty_compliance(
        GlobalFacts(
            worker_penalty_clause=True,
            penalty_amount=20000,
            non_compete_months=24,
            fact_sources={
                "worker_penalty_clause": ["c006"],
                "penalty_amount": ["c006"],
                "non_compete_months": ["c007"],
            },
        )
    )
    assert [f.rule_id for f in fs] == ["illegal_worker_penalty"]
    assert fs[0].clause_ids == ["c006"]


def test_non_compete_24_months_boundary():
    assert (
        check_non_compete_compliance(
            GlobalFacts(non_compete_months=24, non_compete_compensation_monthly=3000)
        )
        == []
    )
    assert "non_compete_too_long" in [
        f.rule_id
        for f in check_non_compete_compliance(
            GlobalFacts(non_compete_months=25, non_compete_compensation_monthly=3000)
        )
    ]
    no_comp = check_non_compete_compliance(GlobalFacts(non_compete_months=12))
    assert len(no_comp) == 1
    assert no_comp[0].rule_id == "non_compete_no_compensation"
    assert no_comp[0].basis == "judicial_interpretation"


def test_internship_never_cites_probation_articles(registry: ArticleRegistry):
    fs = run_rules(
        "internship",
        GlobalFacts(
            contract_term_months=6,
            probation_months=3,
            regular_salary=3000,
            probation_salary=1000,
            worker_penalty_clause=True,
        ),
        registry,
    )
    assert not any(
        c.article_no in ("第十九条", "第二十条") and "劳动合同法" in c.law_name
        for f in fs
        for c in f.citations
    )


def test_findings_carry_clause_ids_and_resolved_citations(registry: ArticleRegistry):
    f = run_rules(
        "labor",
        GlobalFacts(
            contract_term_months=12,
            probation_months=6,
            fact_sources={"probation_months": ["c004"]},
        ),
        registry,
    )[0]
    assert f.clause_ids == ["c004"]
    assert f.citations[0].chunk_id == "labor_contract_law-19"
    assert f.citations[0].content


def test_rental_rules_and_heuristic_marked(registry: ArticleRegistry):
    high_p = check_rental_deposit_and_penalty(GlobalFacts(penalty_months_of_rent=3))
    assert high_p[0].rule_id == "rental_penalty_high" and high_p[0].basis == "heuristic"
    assert check_rental_deposit_and_penalty(GlobalFacts(penalty_months_of_rent=1)) == []

    dep_forfeit = run_rules(
        "rental", GlobalFacts(deposit_forfeit_unconditional=True), registry
    )
    assert dep_forfeit[0].rule_id == "deposit_forfeit_unconditional"
    assert any(c.chunk_id == "housing_rental_regulation-10" for c in dep_forfeit[0].citations)

    dep_high = check_rental_deposit_and_penalty(GlobalFacts(deposit_months=4))
    assert dep_high[0].rule_id == "deposit_unusually_high" and dep_high[0].citations == []
    assert check_rental_deposit_and_penalty(GlobalFacts(deposit_months=2)) == []


def test_labor_withhold_and_injury_exemption(registry: ArticleRegistry):
    fs = run_rules(
        "labor",
        GlobalFacts(withhold_documents=True, injury_exemption=True),
        registry,
    )
    ids = {f.rule_id for f in fs}
    assert "withhold_documents_or_deposit" in ids
    assert "injury_exemption_void" in ids


def test_internship_traps_coverage(registry: ArticleRegistry):
    assert [
        f.rule_id for f in check_internship_traps(GlobalFacts(is_graduated=True, weekly_hours=40))
    ] == ["internship_graduated_disguised_labor"]
    assert [
        f.rule_id for f in check_internship_traps(GlobalFacts(is_graduated=False, weekly_hours=40))
    ] == ["internship_fulltime_warning"]
    assert (
        check_internship_traps(GlobalFacts(withhold_stipend_on_quit=True))[0].rule_id
        == "internship_withhold_stipend"
    )
    doc_fs = run_rules("internship", GlobalFacts(charges_deposit_to_worker=True), registry)
    assert doc_fs[0].rule_id == "internship_documents_or_deposit"
    assert any(c.chunk_id == "vocational_internship_rules-20" for c in doc_fs[0].citations)


def test_run_rule_by_id(registry: ArticleRegistry):
    assert "check_probation_compliance" in RULE_REGISTRY
    fs = run_rule_by_id(
        "check_probation_compliance",
        {"contract_term_months": 12, "probation_months": 6},
        registry,
    )
    assert fs[0].rule_id == "probation_too_long"
    with pytest.raises(ValueError):
        run_rule_by_id("unknown_rule", {}, registry)
