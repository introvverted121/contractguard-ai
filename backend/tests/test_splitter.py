import itertools

from app.core.splitter import split_clauses
from app.core.text import normalize_text


def _inv(text, cs):
    assert all(text[c.start : c.end] == c.text for c in cs)
    assert all(a.end <= b.start for a, b in itertools.pairwise(cs))


def test_split_by_di_x_tiao():
    t = normalize_text(
        "房屋租赁合同\n甲方：[甲方姓名]\n第一条 租期一年。\n第二条 月租金2500元。\n1. 每月5日前支付。\n第三条 押金5000元。"
    )
    cs = split_clauses(t)
    _inv(t, cs)
    assert [c.clause_id for c in cs] == ["c000", "c001", "c002", "c003"]
    assert "每月5日" in cs[2].text


def test_falls_back_to_numeric_level():
    t = normalize_text(
        "1. 租期一年，自签订之日起计算。\n2. 租金每月2500元整。\n3. 押金两个月租金。\n4. 退租需提前一个月通知。"
    )
    cs = split_clauses(t)
    _inv(t, cs)
    assert len(cs) == 4
    assert [c.clause_id for c in cs] == ["c001", "c002", "c003", "c004"]


def test_split_unnumbered_paragraphs():
    t = normalize_text(
        "房东说押金不退。" * 3
        + "租期一年，每月租金两千五百元，按月支付，逾期每天收取百分之五的滞纳金。" * 4
    )
    cs = split_clauses(t)
    _inv(t, cs)
    assert len(cs) >= 3


def test_long_clause_is_split_with_continuation_title():
    t = normalize_text(
        "第一条 " + "乙方应当遵守物业管理规定。" * 60 + "\n第二条 a\n第三条 b"
    )
    cs = split_clauses(t)
    _inv(t, cs)
    assert any("（续）" in (c.title or "") for c in cs)
