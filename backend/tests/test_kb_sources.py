from pathlib import Path

from app.core.kb import ArticleRegistry, load_required_clauses, load_sources, load_traps

KB_DIR = Path(__file__).resolve().parents[1] / "knowledge"
KB_SOURCES = KB_DIR / "sources"
TRAPS = KB_DIR / "traps.yaml"
REQUIRED = KB_DIR / "required_clauses.yaml"


def test_every_chunk_has_official_source():
    chunks = load_sources(KB_SOURCES)
    assert len(chunks) >= 80
    assert all(c.source_url.startswith("https://") and c.content.strip() for c in chunks)
    ids = [c.chunk_id for c in chunks]
    assert len(ids) == len(set(ids))


def test_required_articles_present():
    reg = ArticleRegistry(load_sources(KB_SOURCES))
    for key, n in [
        ("civil_code", 585),
        ("civil_code", 496),
        ("civil_code", 506),
        ("labor_contract_law", 19),
        ("labor_contract_law", 20),
        ("labor_contract_law", 25),
        ("civil_code_contract_interp", 65),
        ("labor_law_opinions", 12),
    ]:
        assert reg.get(key, n) is not None, (key, n)


def test_traps_reference_existing_chunks():
    reg = ArticleRegistry(load_sources(KB_SOURCES))
    traps = load_traps(TRAPS)
    assert len(traps) >= 30
    assert all(reg.by_id(cid) for t in traps for cid in t.related_chunk_ids)


def test_required_clauses_cover_three_domains():
    req = load_required_clauses(REQUIRED)
    assert set(req.keys()) == {"rental", "labor", "internship"}
    assert all(len(items) >= 4 for items in req.values())
