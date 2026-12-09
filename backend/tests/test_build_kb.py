import json
from pathlib import Path

import numpy as np

from scripts.build_kb import build

KB_SOURCES = Path(__file__).resolve().parents[1] / "knowledge" / "sources"


def test_build_without_embeddings(tmp_path: Path):
    build(sources_dir=KB_SOURCES, out_dir=tmp_path, providers=[], embedder_factory=None)
    data = json.loads((tmp_path / "chunks.json").read_text("utf-8"))
    assert len(data) >= 80
    assert data == sorted(data, key=lambda c: c["chunk_id"])


def test_build_with_fake_embedder(tmp_path: Path):
    def fake(provider: str):
        return lambda texts: [[1.0] + [0.0] * 1023 for _ in texts]

    build(KB_SOURCES, tmp_path, providers=["dashscope"], embedder_factory=fake)
    z = np.load(tmp_path / "embeddings_dashscope_text-embedding-v3.npz")
    chunks = json.loads((tmp_path / "chunks.json").read_text("utf-8"))
    assert z["vectors"].shape == (len(chunks), 1024)
    assert len(z["ids"]) == len(chunks)
    assert np.allclose(np.linalg.norm(z["vectors"], axis=1), 1.0)
