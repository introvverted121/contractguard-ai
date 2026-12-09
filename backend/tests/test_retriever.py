from unittest.mock import AsyncMock

import numpy as np
import pytest

from app.core.kb import ArticleRegistry, KnowledgeBase
from app.core.retriever import HybridRetriever, rrf_fuse
from app.models import KBChunk, TrapPattern


@pytest.fixture
def tiny_kb() -> KnowledgeBase:
    chunks = [
        KBChunk(
            chunk_id="civil_code-585",
            law_name="中华人民共和国民法典",
            law_key="civil_code",
            article_no="第五百八十五条",
            article_num=585,
            domain=["general"],
            risk_tags=["penalty"],
            content="当事人可以约定一方违约时应当支付一定数额的违约金。",
            source_url="https://www.moj.gov.cn/example",
        ),
        KBChunk(
            chunk_id="civil_code-712",
            law_name="中华人民共和国民法典",
            law_key="civil_code",
            article_no="第七百一十二条",
            article_num=712,
            domain=["rental"],
            risk_tags=["repair"],
            content="出租人应当履行租赁物的维修义务，但是当事人另有约定的除外。",
            source_url="https://www.moj.gov.cn/example",
        ),
        KBChunk(
            chunk_id="civil_code-497",
            law_name="中华人民共和国民法典",
            law_key="civil_code",
            article_no="第四百九十七条",
            article_num=497,
            domain=["general"],
            risk_tags=["format_clause"],
            content="提供格式条款一方不合理地免除或者减轻其责任、加重对方责任的条款无效。",
            source_url="https://www.moj.gov.cn/example",
        ),
        KBChunk(
            chunk_id="labor_contract_law-19",
            law_name="中华人民共和国劳动合同法",
            law_key="labor_contract_law",
            article_no="第十九条",
            article_num=19,
            domain=["labor"],
            risk_tags=["probation"],
            content="劳动合同期限三个月以上不满一年的，试用期不得超过一个月。",
            source_url="https://rst.ln.gov.cn/example",
        ),
        KBChunk(
            chunk_id="labor_contract_law-25",
            law_name="中华人民共和国劳动合同法",
            law_key="labor_contract_law",
            article_no="第二十五条",
            article_num=25,
            domain=["labor"],
            risk_tags=["penalty"],
            content="除本法第二十二条和第二十三条规定的情形外，用人单位不得与劳动者约定违约金。",
            source_url="https://rst.ln.gov.cn/example",
        ),
        KBChunk(
            chunk_id="labor_law_opinions-12",
            law_name="关于贯彻执行《中华人民共和国劳动法》若干问题的意见",
            law_key="labor_law_opinions",
            article_no="第十二条",
            article_num=12,
            domain=["internship"],
            risk_tags=["internship"],
            content="在校生利用业余时间勤工助学，不视为就业，未建立劳动关系。",
            source_url="https://hrss.jl.gov.cn/example",
        ),
    ]
    traps = [
        TrapPattern(
            trap_id="rental_deposit_forfeit",
            domain=["rental"],
            name="无条件没收押金",
            signals=["押金不予退还", "押金不退"],
            related_chunk_ids=["civil_code-585", "civil_code-497"],
            explanation="押金条款可能过分高于损失",
        ),
        TrapPattern(
            trap_id="labor_probation",
            domain=["labor"],
            name="超长试用期",
            signals=["试用期六个月"],
            related_chunk_ids=["labor_contract_law-19"],
            explanation="试用期不得超过法定上限",
        ),
    ]
    ids = [c.chunk_id for c in chunks]
    vecs = np.array(
        [
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 1.0],
        ],
        dtype=np.float32,
    )
    return KnowledgeBase(
        chunks=chunks,
        traps=traps,
        required={},
        registry=ArticleRegistry(chunks),
        vectors={"BAAI/bge-m3": (ids, vecs)},
    )


def test_rrf_fuse_rewards_agreement():
    out = dict(rrf_fuse([["a", "b", "c"], ["b", "a", "d"]]))
    assert out["a"] == out["b"] > out["c"] == out["d"]


async def test_domain_filter_excludes_labor_for_rental(tiny_kb: KnowledgeBase):
    res, _ = await HybridRetriever(tiny_kb).retrieve_many(
        {"c1": "试用期六个月"}, "rental", None, None
    )
    for r in res["c1"]:
        d = tiny_kb.registry.by_id(r.chunk_id).domain
        assert "rental" in d or "general" in d


async def test_trap_link_boosts_related_article(tiny_kb: KnowledgeBase):
    res, mode = await HybridRetriever(tiny_kb).retrieve_many(
        {"c1": "退租时押金不予退还"}, "rental", None, None
    )
    assert mode == "bm25_enhanced_fallback"
    assert res["c1"][0].chunk_id == "civil_code-585"
    assert res["c1"][0].trap_rank == 1


async def test_hybrid_mode_uses_vectors(tiny_kb: KnowledgeBase):
    embed = AsyncMock(return_value=[[0.0, 0.0, 1.0, 0.0]])
    res, mode = await HybridRetriever(tiny_kb).retrieve_many(
        {"c1": "房屋维修谁负责"}, "rental", embed, "BAAI/bge-m3"
    )
    assert mode == "hybrid"
    assert embed.await_count == 1
    assert any(r.vector_rank == 1 and r.chunk_id == "civil_code-712" for r in res["c1"])


async def test_hybrid_falls_back_when_embed_raises(tiny_kb: KnowledgeBase):
    embed = AsyncMock(side_effect=TimeoutError())
    res, mode = await HybridRetriever(tiny_kb).retrieve_many(
        {"c1": "押金不退"}, "rental", embed, "BAAI/bge-m3"
    )
    assert mode == "bm25_enhanced_fallback"
    assert res["c1"]


async def test_unknown_embed_model_falls_back(tiny_kb: KnowledgeBase):
    _, mode = await HybridRetriever(tiny_kb).retrieve_many(
        {"c1": "押金"}, "rental", AsyncMock(), "some-other-embed"
    )
    assert mode == "bm25_enhanced_fallback"
