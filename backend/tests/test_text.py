import pytest

from app.core.text import (
    find_quote_span,
    normalize_law_name,
    normalize_text,
    parse_article_num,
)


@pytest.mark.parametrize(
    "s,n",
    [
        ("第五百八十五条", 585),
        ("第585条", 585),
        ("第十九条", 19),
        ("第一百零一条", 101),
        ("第七百零三条", 703),
        ("65", 65),
    ],
)
def test_parse_article_num(s, n):
    assert parse_article_num(s) == n


def test_normalize_law_name():
    assert normalize_law_name("《民法典》") == "civil_code"
    assert normalize_law_name("劳动合同法") == "labor_contract_law"
    assert normalize_law_name("《最高人民法院关于审理劳动争议案件适用法律问题的解释（一）》") == "labor_dispute_interp_1"
    assert normalize_law_name("不存在法") is None


def test_normalize_text_keeps_content():
    t = normalize_text("第一条\r\n租金２５００元\u200b。  \r\n\r\n\r\n\r\n第二条")
    assert "\r" not in t
    assert "\u200b" not in t
    assert "２５００" in t
    assert "\n\n\n" not in t


def test_find_quote_span_tolerates_width_and_space():
    hay = "乙方提前退租的，押金不予退还。"
    assert find_quote_span(hay, "押金 不予退还") == (hay.index("押金"), hay.index("。"))
    assert find_quote_span(hay, "押金全额退还") is None
