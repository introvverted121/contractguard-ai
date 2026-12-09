import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable
from pathlib import Path

import jieba
import numpy as np
from rank_bm25 import BM25Okapi

from app.core.kb import KnowledgeBase
from app.models import ContractType, RetrievalMode, RetrievedChunk, TrapPattern

logger = logging.getLogger(__name__)

_DEFAULT_USERDICT = Path(__file__).resolve().parents[2] / "knowledge" / "jieba_userdict.txt"
_USERDICT_LOADED = False


def _ensure_jieba_dict(userdict_path: Path | None = None) -> None:
    global _USERDICT_LOADED
    if _USERDICT_LOADED:
        return
    path = userdict_path or _DEFAULT_USERDICT
    if path.exists():
        jieba.load_userdict(str(path))
    _USERDICT_LOADED = True


def tokenize(text: str) -> list[str]:
    """使用加载了领域词典的 jieba 对法律文本进行分词。"""
    _ensure_jieba_dict()
    return [tok.strip() for tok in jieba.lcut(text) if tok.strip()]


def rrf_fuse(rankings: list[list[str]], k: int = 60) -> list[tuple[str, float]]:
    """对多路排名列表执行 Reciprocal Rank Fusion (RRF) 融合。"""
    scores: dict[str, float] = defaultdict(float)
    for ranking in rankings:
        for rank, item_id in enumerate(ranking, start=1):
            scores[item_id] += 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))


class HybridRetriever:
    """法条级混合检索器：BM25 + 预计算静态向量 + 霸王条款信号词图谱，支持单 Key 优雅降级。"""

    def __init__(self, kb: KnowledgeBase, userdict_path: Path | None = None) -> None:
        self.kb = kb
        _ensure_jieba_dict(userdict_path)
        self._chunk_ids = [c.chunk_id for c in kb.chunks]
        corpus = [
            tokenize(f"{c.law_name} {c.article_no} {c.content} {' '.join(c.risk_tags)}")
            for c in kb.chunks
        ]
        self._bm25 = BM25Okapi(corpus) if corpus else None

        # 为每个预计算向量库建立 chunk_id -> 行号 映射
        self._vec_index: dict[str, tuple[np.ndarray, dict[str, int]]] = {}
        for model_name, (ids, mat) in kb.vectors.items():
            id_map = {cid: idx for idx, cid in enumerate(ids)}
            self._vec_index[model_name] = (mat, id_map)

    def match_traps(self, text: str, contract_type: ContractType) -> list[TrapPattern]:
        """匹配适用于当前合同身份的霸王条款信号模式。"""
        matched: list[TrapPattern] = []
        for trap in self.kb.traps:
            if contract_type not in trap.domain and "general" not in trap.domain:
                continue
            if any(sig in text for sig in trap.signals):
                matched.append(trap)
        return matched

    def _allowed_chunk_ids(self, contract_type: ContractType) -> set[str]:
        return {
            c.chunk_id
            for c in self.kb.chunks
            if contract_type in c.domain or "general" in c.domain
        }

    def _bm25_rank(self, query_text: str, allowed_ids: set[str], limit: int = 10) -> list[str]:
        if self._bm25 is None or not self._chunk_ids:
            return []
        tokens = tokenize(query_text)
        scores = self._bm25.get_scores(tokens)
        scored = [
            (float(scores[i]), cid)
            for i, cid in enumerate(self._chunk_ids)
            if cid in allowed_ids
        ]
        scored.sort(key=lambda x: (-x[0], x[1]))
        positive = [cid for s, cid in scored if s > 0][:limit]
        if positive:
            return positive
        return [cid for _, cid in scored[:limit]]

    def _trap_rank(self, traps: list[TrapPattern], allowed_ids: set[str]) -> list[str]:
        seen: set[str] = set()
        ordered: list[str] = []
        for trap in traps:
            for cid in trap.related_chunk_ids:
                if cid in allowed_ids and cid not in seen:
                    seen.add(cid)
                    ordered.append(cid)
        return ordered

    def _vector_rank(
        self,
        q_vec: list[float],
        embed_model: str,
        allowed_ids: set[str],
        limit: int = 10,
    ) -> list[str]:
        mat, id_map = self._vec_index[embed_model]
        q = np.asarray(q_vec, dtype=np.float32)
        norm = float(np.linalg.norm(q))
        if norm > 1e-12:
            q = q / norm
        sims = mat @ q
        scored = [
            (float(sims[idx]), cid)
            for cid, idx in id_map.items()
            if cid in allowed_ids
        ]
        scored.sort(key=lambda x: (-x[0], x[1]))
        return [cid for _, cid in scored[:limit]]

    def _fuse_single(
        self,
        text: str,
        contract_type: ContractType,
        allowed_ids: set[str],
        q_vec: list[float] | None,
        embed_model: str | None,
        top_k: int,
    ) -> list[RetrievedChunk]:
        traps = self.match_traps(text, contract_type)
        trap_sigs = " ".join(sig for t in traps for sig in t.signals)
        bm25_query = f"{text[:300]} {trap_sigs}".strip()

        bm25_list = self._bm25_rank(bm25_query, allowed_ids, limit=10)
        trap_list = self._trap_rank(traps, allowed_ids)
        vec_list = (
            self._vector_rank(q_vec, embed_model, allowed_ids, limit=10)
            if q_vec is not None and embed_model is not None
            else []
        )

        rankings = [r for r in (bm25_list, vec_list, trap_list) if r]
        fused = rrf_fuse(rankings, k=60)[:top_k]

        bm25_pos = {cid: i for i, cid in enumerate(bm25_list, start=1)}
        vec_pos = {cid: i for i, cid in enumerate(vec_list, start=1)}
        trap_pos = {cid: i for i, cid in enumerate(trap_list, start=1)}

        results: list[RetrievedChunk] = []
        for cid, score in fused:
            chunk = self.kb.registry.by_id(cid)
            if chunk is None:
                continue
            results.append(
                RetrievedChunk(
                    chunk_id=chunk.chunk_id,
                    law_name=chunk.law_name,
                    article_no=chunk.article_no,
                    content=chunk.content,
                    bm25_rank=bm25_pos.get(cid),
                    vector_rank=vec_pos.get(cid),
                    trap_rank=trap_pos.get(cid),
                    rrf_score=round(score, 6),
                )
            )
        return results

    async def retrieve_many(
        self,
        queries: dict[str, str],
        contract_type: ContractType,
        embed: Callable[[list[str]], Awaitable[list[list[float]]]] | None,
        embed_model: str | None,
        top_k: int = 5,
    ) -> tuple[dict[str, list[RetrievedChunk]], RetrievalMode]:
        """批量检索多条合同条款，优先使用混合检索，无可用向量或调用异常时无缝降级。"""
        if not queries:
            return {}, "bm25_enhanced_fallback"

        allowed_ids = self._allowed_chunk_ids(contract_type)
        clause_ids = list(queries.keys())
        texts = [queries[cid] for cid in clause_ids]

        q_vecs: list[list[float]] | None = None
        mode: RetrievalMode = "bm25_enhanced_fallback"

        if embed is not None and embed_model and embed_model in self._vec_index:
            try:
                vecs = await embed(texts)
                if len(vecs) == len(texts):
                    q_vecs = vecs
                    mode = "hybrid"
            except Exception as exc:  # noqa: BLE001 - Embedding 任意异常均须优雅降级为 BM25
                logger.warning("Embedding 检索失败，自动降级为增强 BM25: %s", type(exc).__name__)
                q_vecs = None
                mode = "bm25_enhanced_fallback"

        out: dict[str, list[RetrievedChunk]] = {}
        for idx, cid in enumerate(clause_ids):
            vec = q_vecs[idx] if q_vecs is not None else None
            out[cid] = self._fuse_single(
                text=texts[idx],
                contract_type=contract_type,
                allowed_ids=allowed_ids,
                q_vec=vec,
                embed_model=embed_model,
                top_k=top_k,
            )
        return out, mode

    def search(
        self, query: str, domain: ContractType, top_k: int = 3
    ) -> list[RetrievedChunk]:
        """同步检索接口（BM25 + 陷阱信号），供单条款追问工具使用。"""
        allowed_ids = self._allowed_chunk_ids(domain)
        return self._fuse_single(
            text=query,
            contract_type=domain,
            allowed_ids=allowed_ids,
            q_vec=None,
            embed_model=None,
            top_k=top_k,
        )
