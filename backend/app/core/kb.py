import json
import re
from pathlib import Path

import numpy as np
import yaml
from pydantic import BaseModel

from app.core.text import normalize_law_name, parse_article_num
from app.models import CitationRef, ContractType, Domain, KBChunk, TrapPattern

EMBED_INDEX_FILES: dict[str, str] = {
    "text-embedding-v3": "embeddings_dashscope_text-embedding-v3.npz",
    "BAAI/bge-m3": "embeddings_siliconflow_bge-m3.npz",
}

_FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n(.*)$", re.DOTALL)
_ARTICLE_HEADING_RE = re.compile(r"^##\s+(.+?)\s*$", re.MULTILINE)
_TAGS_COMMENT_RE = re.compile(r"<!--\s*tags:\s*(.*?)\s*-->")


class RequiredItem(BaseModel):
    item_id: str
    name: str
    keywords: list[str]
    why: str
    suggestion: str
    severity: str


def _infer_domains(law_key: str, article_num: int, explicit_domain: str | None) -> list[Domain]:
    if explicit_domain:
        return [d.strip() for d in explicit_domain.split(",") if d.strip()]  # type: ignore[return-value]
    if law_key == "civil_code":
        if 703 <= article_num <= 734:
            return ["rental"]
        return ["general"]
    if law_key in ("civil_code_contract_interp",):
        return ["general"]
    if law_key in ("housing_rental_regulation", "commodity_housing_rental_measures"):
        return ["rental"]
    if law_key in ("labor_contract_law", "labor_dispute_interp_1", "social_insurance_law"):
        return ["labor"]
    if law_key in ("labor_law_opinions", "vocational_internship_rules"):
        return ["internship"]
    return ["general"]


def load_sources(sources_dir: Path) -> list[KBChunk]:
    """从 knowledge/sources/*.md 解析法条级官方知识块。"""
    chunks: list[KBChunk] = []
    for path in sorted(sources_dir.glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        m = _FRONTMATTER_RE.match(raw)
        if not m:
            raise ValueError(f"缺少 YAML frontmatter: {path}")
        meta = yaml.safe_load(m.group(1))
        body = m.group(2)

        law_key: str = meta["law_key"]
        law_name: str = meta["law_name"]
        source_url: str = meta["source_url"]
        default_domain: str | None = meta.get("domain")

        matches = list(_ARTICLE_HEADING_RE.finditer(body))
        for idx, hm in enumerate(matches):
            article_no = hm.group(1).strip()
            start = hm.end()
            end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
            block = body[start:end].strip()

            tags: list[str] = []
            tag_m = _TAGS_COMMENT_RE.search(block)
            if tag_m:
                tags = [t.strip() for t in tag_m.group(1).split(",") if t.strip()]
                block = _TAGS_COMMENT_RE.sub("", block).strip()

            article_num = parse_article_num(article_no)
            chunk_id = f"{law_key}-{article_num}"
            domains = _infer_domains(law_key, article_num, default_domain)
            chunks.append(
                KBChunk(
                    chunk_id=chunk_id,
                    law_name=law_name,
                    law_key=law_key,
                    article_no=article_no,
                    article_num=article_num,
                    domain=domains,
                    risk_tags=tags,
                    content=block,
                    source_url=source_url,
                )
            )
    return chunks


def load_traps(path: Path) -> list[TrapPattern]:
    """加载霸王条款与签约陷阱模式库。"""
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    return [TrapPattern.model_validate(item) for item in data]


def load_required_clauses(path: Path) -> dict[ContractType, list[RequiredItem]]:
    """加载三类合同缺失必备条款核查清单。"""
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    return {
        ctype: [RequiredItem.model_validate(item) for item in items]  # type: ignore[misc]
        for ctype, items in data.items()
    }


class ArticleRegistry:
    """法条注册表，用于程序化精确解析和校验法条引用。"""

    def __init__(self, chunks: list[KBChunk]) -> None:
        self._by_id: dict[str, KBChunk] = {c.chunk_id: c for c in chunks}
        self._by_key_num: dict[tuple[str, int], KBChunk] = {
            (c.law_key, c.article_num): c for c in chunks
        }

    def get(self, law_key: str, article_num: int) -> KBChunk | None:
        return self._by_key_num.get((law_key, article_num))

    def by_id(self, chunk_id: str) -> KBChunk | None:
        return self._by_id.get(chunk_id)

    def resolve(self, ref: CitationRef) -> KBChunk | None:
        if ref.chunk_id and ref.chunk_id in self._by_id:
            return self._by_id[ref.chunk_id]
        law_key = normalize_law_name(ref.law_name)
        if not law_key:
            return None
        try:
            num = parse_article_num(ref.article_no)
        except ValueError:
            return None
        return self.get(law_key, num)


class KnowledgeBase:
    """运行时静态法律知识库聚合对象。"""

    def __init__(
        self,
        chunks: list[KBChunk],
        traps: list[TrapPattern],
        required: dict[ContractType, list[RequiredItem]],
        registry: ArticleRegistry,
        vectors: dict[str, tuple[list[str], np.ndarray]] | None = None,
    ) -> None:
        self.chunks = chunks
        self.traps = traps
        self.required = required
        self.registry = registry
        self.vectors = vectors or {}


def load_kb(kb_dir: Path) -> KnowledgeBase:
    """从磁盘加载知识库法条、陷阱库、必备清单与预计算向量。"""
    build_chunks_path = kb_dir / "build" / "chunks.json"
    if build_chunks_path.exists():
        raw = json.loads(build_chunks_path.read_text(encoding="utf-8"))
        chunks = [KBChunk.model_validate(item) for item in raw]
    else:
        chunks = load_sources(kb_dir / "sources")

    traps = load_traps(kb_dir / "traps.yaml")
    required = load_required_clauses(kb_dir / "required_clauses.yaml")
    registry = ArticleRegistry(chunks)

    vectors: dict[str, tuple[list[str], np.ndarray]] = {}
    for model_name, filename in EMBED_INDEX_FILES.items():
        npz_path = kb_dir / "build" / filename
        if npz_path.exists():
            data = np.load(npz_path)
            ids = [str(x) for x in data["ids"].tolist()]
            vecs = data["vectors"].astype(np.float32)
            vectors[model_name] = (ids, vecs)

    return KnowledgeBase(
        chunks=chunks,
        traps=traps,
        required=required,
        registry=registry,
        vectors=vectors,
    )
