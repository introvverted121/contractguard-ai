import argparse
import asyncio
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from dotenv import dotenv_values

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.kb import load_kb
from app.core.llm import EndpointConfig, LLMConfig, OpenAICompatGateway
from app.core.orchestrator import AuditConfig, run_audit
from app.settings import get_settings
from eval.schema import load_cases

PROVIDER_DEFAULTS = {
    "siliconflow": {
        "env_key": "SILICONFLOW_API_KEY",
        "base_url": "https://api.siliconflow.cn/v1",
        "chat_model": "Qwen/Qwen2.5-72B-Instruct",
        "embed_model": "BAAI/bge-m3",
    },
    "dashscope": {
        "env_key": "DASHSCOPE_API_KEY",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "chat_model": "qwen-plus",
        "embed_model": "text-embedding-v3",
    },
}


async def record(args: argparse.Namespace) -> int:
    env_map = dotenv_values(BACKEND_DIR / ".env")
    p_cfg = PROVIDER_DEFAULTS[args.provider]
    api_key = str(env_map.get(p_cfg["env_key"]) or "").strip()
    if not api_key:
        print(f"错误：backend/.env 中未配置 {p_cfg['env_key']}", file=sys.stderr)
        return 1

    cases_dir = BACKEND_DIR / "eval" / "datasets" / "cases"
    cases = {c.id: c for c in load_cases(cases_dir)}
    case = cases.get(args.case)
    if case is None:
        print(f"错误：未找到用例 {args.case}，可选：{list(cases.keys())}", file=sys.stderr)
        return 1

    settings = get_settings()
    kb = load_kb(settings.kb_dir)
    embed_model = p_cfg["embed_model"] if p_cfg["embed_model"] in kb.vectors else None
    llm_cfg = LLMConfig(
        chat=EndpointConfig(
            base_url=p_cfg["base_url"],
            api_key=api_key,
            model=p_cfg["chat_model"],
        ),
        embed=(
            EndpointConfig(
                base_url=p_cfg["base_url"],
                api_key=api_key,
                model=embed_model,
            )
            if embed_model
            else None
        ),
    )

    gateway = OpenAICompatGateway(llm_cfg)
    recorded_events: list[dict] = []
    t0 = time.perf_counter()
    try:
        async for ev in run_audit(case.text, case.contract_type, gateway, kb, AuditConfig()):
            recorded_events.append(
                {
                    "t_ms": int((time.perf_counter() - t0) * 1000),
                    "event": ev.event,
                    "data": ev.data,
                }
            )
    finally:
        await gateway.aclose()

    payload = {
        "sample_id": case.id,
        "title": args.title or case.title,
        "subtitle": args.subtitle or case.subtitle,
        "contract_type": case.contract_type,
        "input_text": case.text,
        "recorded_at": datetime.now(UTC).isoformat(),
        "chat_model": p_cfg["chat_model"],
        "events": recorded_events,
    }
    raw_json = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    if api_key in raw_json:
        raise RuntimeError("安全拦截：录制输出中检测到明文 API Key！")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(raw_json, encoding="utf-8")

    summary_ev = next((e["data"] for e in reversed(recorded_events) if e["event"] == "summary"), {})
    usage = summary_ev.get("usage", {})
    tokens = usage.get("prompt_tokens", 0) + usage.get("completion_tokens", 0)
    print(
        f"recorded {case.id} -> {out_path} | overall={summary_ev.get('overall_risk')} "
        f"counts={summary_ev.get('counts')} tokens={tokens} latency_ms={summary_ev.get('latency_ms')}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="录制 ContractGuard 经典样例离线回放事件流")
    parser.add_argument("--case", required=True, help="用例 ID（对应 eval/datasets/cases/<id>.json）")
    parser.add_argument("--provider", choices=list(PROVIDER_DEFAULTS.keys()), default="siliconflow")
    parser.add_argument("--out", required=True, help="输出 JSON 文件路径")
    parser.add_argument("--title", default="", help="覆盖展示标题")
    parser.add_argument("--subtitle", default="", help="覆盖副标题")
    args = parser.parse_args()
    return asyncio.run(record(args))


if __name__ == "__main__":
    raise SystemExit(main())
