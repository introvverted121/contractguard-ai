import argparse
import json
import os
import sys
from collections.abc import Callable
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.kb import load_sources
from app.models import KBChunk

PROVIDER_SPECS: dict[str, dict[str, str | int | None]] = {
    "dashscope": {
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "env_var": "DASHSCOPE_API_KEY",
        "model": "text-embedding-v3",
        "filename": "embeddings_dashscope_text-embedding-v3.npz",
        "dimensions": 1024,
    },
    "siliconflow": {
        "base_url": "https://api.siliconflow.cn/v1",
        "env_var": "SILICONFLOW_API_KEY",
        "model": "BAAI/bge-m3",
        "filename": "embeddings_siliconflow_bge-m3.npz",
        "dimensions": None,
    },
}


def _default_embedder_factory(provider: str) -> Callable[[list[str]], list[list[float]]]:
    spec = PROVIDER_SPECS[provider]
    env_var = str(spec["env_var"])
    api_key = os.getenv(env_var, "").strip()
    if not api_key:
        raise RuntimeError(f"缺少环境变量 {env_var}，无法构建 {provider} 向量索引")

    client = OpenAI(base_url=str(spec["base_url"]), api_key=api_key, timeout=60.0)
    model = str(spec["model"])
    dimensions = spec["dimensions"]

    def _embed(batch: list[str]) -> list[list[float]]:
        kwargs: dict = {"model": model, "input": batch}
        if dimensions is not None:
            kwargs["dimensions"] = int(dimensions)
        resp = client.embeddings.create(**kwargs)
        ordered = sorted(resp.data, key=lambda item: item.index)
        return [item.embedding for item in ordered]

    return _embed


def build(
    sources_dir: Path,
    out_dir: Path,
    providers: list[str],
    embedder_factory: Callable[[str], Callable[[list[str]], list[list[float]]]] | None = None,
) -> list[KBChunk]:
    """构建静态法条 chunks.json 与可选的预计算向量索引 (.npz)。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    chunks = sorted(load_sources(sources_dir), key=lambda c: c.chunk_id)

    chunks_payload = [c.model_dump() for c in chunks]
    (out_dir / "chunks.json").write_text(
        json.dumps(chunks_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if not providers:
        return chunks

    factory = embedder_factory or _default_embedder_factory
    texts = [f"{c.law_name} {c.article_no} {c.content}" for c in chunks]
    ids_arr = np.array([c.chunk_id for c in chunks])

    for provider in providers:
        if provider not in PROVIDER_SPECS:
            raise ValueError(f"不支持的向量提供商: {provider}")
        embed_fn = factory(provider)
        all_vecs: list[list[float]] = []
        for start in range(0, len(texts), 10):
            batch = texts[start : start + 10]
            all_vecs.extend(embed_fn(batch))

        mat = np.asarray(all_vecs, dtype=np.float32)
        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        mat = mat / np.clip(norms, 1e-12, None)
        out_file = out_dir / str(PROVIDER_SPECS[provider]["filename"])
        np.savez_compressed(out_file, ids=ids_arr, vectors=mat)

    return chunks


def main() -> None:
    load_dotenv(_BACKEND_DIR / ".env")
    parser = argparse.ArgumentParser(description="构建 ContractGuard AI 静态法律知识库")
    parser.add_argument(
        "--provider",
        choices=["dashscope", "siliconflow", "all"],
        default="all",
        help="要预计算向量的提供商",
    )
    parser.add_argument("--skip-embeddings", action="store_true", help="仅生成 chunks.json")
    args = parser.parse_args()

    sources_dir = _BACKEND_DIR / "knowledge" / "sources"
    out_dir = _BACKEND_DIR / "knowledge" / "build"

    if args.skip_embeddings:
        providers: list[str] = []
    elif args.provider == "all":
        providers = ["dashscope", "siliconflow"]
    else:
        providers = [args.provider]

    chunks = build(sources_dir=sources_dir, out_dir=out_dir, providers=providers)
    print(f"已写入 {len(chunks)} 条法条至 {out_dir / 'chunks.json'}；向量构建: {providers or '已跳过'}")


if __name__ == "__main__":
    main()
