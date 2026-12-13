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

from app.core.comparator import run_compare_audit
from app.core.kb import load_kb
from app.core.llm import EndpointConfig, LLMConfig, OpenAICompatGateway
from app.models import ClauseChangeInput, CompareAuditRequest
from app.settings import get_settings

PROVIDER_DEFAULTS = {
    "siliconflow": {
        "env_key": "SILICONFLOW_API_KEY",
        "base_url": "https://api.siliconflow.cn/v1",
        "chat_model": "Qwen/Qwen2.5-72B-Instruct",
        "embed_model": "BAAI/bge-m3",
    },
}

_MODIFIED_C6 = (
    "第六条 租赁期内乙方提前退租的，提前三十日书面通知甲方即可解除合同，"
    "按实际居住天数结算租金；违约责任以不超过半个月租金（1400 元）为上限，剩余押金按期全额退还。"
)
_MODIFIED_C7 = (
    "第七条 房屋及室内全部家电设施交付后的一切日常修理与更换责任及费用，"
    "除结构坍塌外仍均由乙方自行承担并自费维修，甲方不承担相关维修开支。"
)
_MODIFIED_C8 = (
    "第八条 甲方保证房屋室内空气质量符合国家居住标准；"
    "但乙方退租时无论房屋实际卫生状况如何，均须额外扣除半个月租金（1400 元）作为固定深度保洁与折旧费，不得异议。"
)
_ADDED_C15 = (
    "第十五条 租赁期内如遇周边同类房源租金或小区物业费上涨，"
    "甲方有权提前十日通知后单方上调月租金不超过 15%，乙方须按新标准补齐差额。"
)


def _build_v2_and_changes(v1_text: str) -> tuple[str, list[ClauseChangeInput], int]:
    lines = v1_text.split("\n")
    out_lines: list[str] = []
    v1_c6 = ""
    v1_c7 = ""
    v1_c8 = ""

    for line in lines:
        if line.startswith("第六条"):
            v1_c6 = line
            out_lines.append(_MODIFIED_C6)
        elif line.startswith("第七条"):
            v1_c7 = line
            out_lines.append(_MODIFIED_C7)
        elif line.startswith("第八条"):
            v1_c8 = line
            out_lines.append(_MODIFIED_C8)
        else:
            out_lines.append(line)
    out_lines.append(_ADDED_C15)

    v2_text = "\n".join(out_lines)
    changes = [
        ClauseChangeInput(change_id="chg_c006", change_type="modified", v1_text=v1_c6, v2_text=_MODIFIED_C6),
        ClauseChangeInput(change_id="chg_c007", change_type="modified", v1_text=v1_c7, v2_text=_MODIFIED_C7),
        ClauseChangeInput(change_id="chg_c008", change_type="modified", v1_text=v1_c8, v2_text=_MODIFIED_C8),
        ClauseChangeInput(change_id="chg_c015", change_type="added", v1_text="", v2_text=_ADDED_C15),
    ]
    # rental_trap_01 共 15 块（含首部 + 第1~14条），其中 3 条修改，12 块未改动（首部 + 11 条正文）
    return v2_text, changes, 12


async def record(args: argparse.Namespace) -> int:
    env_map = dotenv_values(BACKEND_DIR / ".env")
    p_cfg = PROVIDER_DEFAULTS[args.provider]
    api_key = str(env_map.get(p_cfg["env_key"]) or "").strip()
    if not api_key:
        print(f"错误：backend/.env 中未配置 {p_cfg['env_key']}", file=sys.stderr)
        return 1

    v1_sample_path = BACKEND_DIR.parent / "frontend" / "public" / "samples" / "rental_trap_01.json"
    v1_sample = json.loads(v1_sample_path.read_text(encoding="utf-8"))
    v1_text = str(v1_sample["input_text"])
    v2_text, changes, unchanged_count = _build_v2_and_changes(v1_text)

    settings = get_settings()
    kb = load_kb(settings.kb_dir)
    embed_model = p_cfg["embed_model"] if p_cfg["embed_model"] in kb.vectors else None
    llm_cfg = LLMConfig(
        chat=EndpointConfig(base_url=p_cfg["base_url"], api_key=api_key, model=p_cfg["chat_model"]),
        embed=(
            EndpointConfig(base_url=p_cfg["base_url"], api_key=api_key, model=embed_model)
            if embed_model
            else None
        ),
    )

    req = CompareAuditRequest(
        contract_type="rental",
        v2_text=v2_text,
        changes=changes,
        unchanged_count=unchanged_count,
    )

    gateway = OpenAICompatGateway(llm_cfg)
    recorded_events: list[dict] = []
    t0 = time.perf_counter()
    try:
        async for ev in run_compare_audit(req, gateway, kb):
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
        "sample_id": "compare_rental_v1_v2",
        "title": "租房合同 V1 → V2 修订防暗坑对比（表面删违约金 · 暗塞保洁费与涨租权）",
        "subtitle": "房东改后第六条违约金已合规化解，但第七条维修转嫁换壳残留，第八条与第十五条暗藏克扣保洁费与单方涨租 15% 新坑",
        "contract_type": "rental",
        "v1_text": v1_text,
        "v2_text": v2_text,
        "changes": [c.model_dump() for c in changes],
        "unchanged_count": unchanged_count,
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

    summary_ev = next((e["data"] for e in reversed(recorded_events) if e["event"] == "compare_summary"), {})
    change_results = [e["data"] for e in recorded_events if e["event"] == "change_result"]
    verdicts = {r["change_id"]: (r["verdict"], r["risk_level"], r["citation_verified"]) for r in change_results}
    print(
        f"recorded compare_rental_v1_v2 -> {out_path} | overall={summary_ev.get('overall_verdict')} "
        f"saved={summary_ev.get('estimated_saved_pct')}% verdicts={verdicts}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="录制 ContractGuard 合同修订对比 0-Key 演示样例")
    parser.add_argument("--provider", choices=list(PROVIDER_DEFAULTS.keys()), default="siliconflow")
    parser.add_argument("--out", required=True, help="输出 JSON 文件路径")
    args = parser.parse_args()
    return asyncio.run(record(args))


if __name__ == "__main__":
    raise SystemExit(main())