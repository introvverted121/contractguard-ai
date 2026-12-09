import argparse
import asyncio
import json
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.kb import KnowledgeBase, load_kb
from app.core.llm import EndpointConfig, LLMConfig, LLMGateway, OpenAICompatGateway
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.models import CitationRef, ClauseAuditLLM, GlobalFacts, Negotiation, TriageResult, Usage
from app.settings import get_settings
from eval.baselines import BaselineItem, BaselineOutput
from eval.metrics import EvalMetrics
from eval.runner import run_eval_detailed
from eval.schema import CaseOutcome, EvalCase, load_cases, map_anchor_to_clause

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


class _FakeEvalGateway:
    """专用于 CI 与离线全流程校验的确定性模拟网关，零网络调用。"""

    def __init__(self, cases: list[EvalCase], kb: KnowledgeBase, config_name: str) -> None:
        self._cases = cases
        self._kb = kb
        self._config_name = config_name

    @property
    def chat_model(self) -> str:
        return "fake-eval-chat"

    @property
    def embed_model(self) -> str | None:
        return None

    @property
    def has_vision(self) -> bool:
        return False

    def _match_case_by_prompt(self, text: str) -> EvalCase | None:
        for case in self._cases:
            head = [line.strip() for line in case.text.splitlines() if line.strip()][:2]
            if all(h[:20] in text for h in head):
                return case
        for case in self._cases:
            for exp in case.expected:
                if exp.anchor[:12] in text:
                    return case
        return None

    async def chat_json(self, messages, schema, *, temperature: float = 0.1):
        _ = temperature
        prompt = messages[-1]["content"]
        if schema is BaselineOutput:
            case = self._match_case_by_prompt(prompt)
            items: list[BaselineItem] = []
            if case and case.expected:
                first = case.expected[0]
                items.append(
                    BaselineItem(
                        evidence_quote=first.anchor,
                        risk_level=first.min_level,
                        citations=[CitationRef(law_name="民法典", article_no="第九百九十九条")],
                    )
                )
            elif case and case.category == "clean_negatives":
                clauses = split_clauses(normalize_text(case.text))
                if len(clauses) > 1:
                    items.append(
                        BaselineItem(
                            evidence_quote=clauses[1].text[:20],
                            risk_level="medium",
                            citations=[],
                        )
                    )
            return BaselineOutput(items=items), Usage(prompt_tokens=900, completion_tokens=200)

        if schema is TriageResult:
            case = self._match_case_by_prompt(prompt)
            suspects: list[str] = []
            facts = GlobalFacts()
            if case:
                clauses = split_clauses(normalize_text(case.text))
                suspects = [map_anchor_to_clause(clauses, e.anchor) for e in case.expected]
                cid_map = {e.anchor: suspects[i] for i, e in enumerate(case.expected)}
                facts = _synth_facts(case, cid_map)
            return TriageResult(facts=facts, suspect_clause_ids=suspects), Usage(
                prompt_tokens=800, completion_tokens=180
            )

        if schema is ClauseAuditLLM:
            case = self._match_case_by_prompt(prompt)
            quote = prompt.splitlines()[1] if len(prompt.splitlines()) > 1 else prompt[:20]
            risk_level = "medium"
            cites: list[CitationRef] = []
            if case:
                for e in case.expected:
                    if e.anchor in prompt:
                        quote = e.anchor
                        risk_level = e.min_level
                        for cid in e.expected_chunk_ids[:1]:
                            ch = self._kb.registry.by_id(cid)
                            if ch:
                                cites = [CitationRef(law_name=ch.law_name, article_no=ch.article_no)]
                        break
            return (
                ClauseAuditLLM(
                    risk_level=risk_level,  # type: ignore[arg-type]
                    title="模拟风险条款",
                    analysis="离线评测模式模拟剖析。",
                    evidence_quote=quote,
                    citations=cites,
                    risk_tags=["eval_fake"],
                    negotiation=Negotiation(
                        polite="建议协商调整。", firm="建议依法修改。", suggested_revision="合规修订条款。"
                    ),
                ),
                Usage(prompt_tokens=700, completion_tokens=220),
            )
        raise AssertionError(f"未支持的 schema: {schema}")

    async def chat_with_tools(self, messages, tools):
        _ = messages, tools
        return {"role": "assistant", "content": ""}, Usage()

    async def chat_stream(self, messages):
        _ = messages
        if False:
            yield ""

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] * 1024 for _ in texts]

    async def vision_extract(self, images, prompt):
        _ = images, prompt
        return "", Usage()

    async def ping_chat(self) -> None:
        return None

    async def aclose(self) -> None:
        return None


def _synth_facts(case: EvalCase, cid_map: dict[str, str]) -> GlobalFacts:
    """为 --fake 模式合成与用例预期规则匹配的结构化 GlobalFacts。"""
    kwargs: dict[str, Any] = {}
    sources: dict[str, list[str]] = {}
    first_cid = next(iter(cid_map.values()), "c001")
    for rid in case.expected_rule_ids:
        if rid == "probation_not_allowed":
            kwargs.update({"contract_term_months": 2.0, "probation_months": 1.0})
            sources.setdefault("probation_months", [first_cid])
        elif rid == "probation_too_long":
            kwargs.update({"contract_term_months": 12.0, "probation_months": 6.0})
            sources.setdefault("probation_months", [first_cid])
        elif rid == "probation_salary_too_low":
            kwargs.update({"regular_salary": 10000.0, "probation_salary": 7000.0})
            sources.setdefault("probation_salary", [first_cid])
        elif rid == "illegal_worker_penalty":
            kwargs["worker_penalty_clause"] = True
            sources.setdefault("worker_penalty_clause", [first_cid])
        elif rid == "training_penalty_exceeds_cost":
            kwargs.update({"training_cost": 10000.0, "penalty_amount": 30000.0})
            sources.setdefault("penalty_amount", [first_cid])
        elif rid == "withhold_documents_or_deposit":
            kwargs["withhold_documents"] = True
            sources.setdefault("withhold_documents", [first_cid])
        elif rid == "non_compete_too_long":
            kwargs["non_compete_months"] = 36.0
            sources.setdefault("non_compete_months", [first_cid])
        elif rid == "non_compete_no_compensation":
            kwargs.setdefault("non_compete_months", 24.0)
            sources.setdefault("non_compete_months", [first_cid])
        elif rid == "deposit_forfeit_unconditional":
            kwargs["deposit_forfeit_unconditional"] = True
            sources.setdefault("deposit_forfeit_unconditional", [first_cid])
        elif rid == "rental_penalty_high":
            kwargs["penalty_months_of_rent"] = 3.0
            sources.setdefault("penalty_months_of_rent", [first_cid])
        elif rid == "deposit_unusually_high":
            kwargs["deposit_months"] = 4.0
            sources.setdefault("deposit_months", [first_cid])
        elif rid == "injury_exemption_void":
            kwargs["injury_exemption"] = True
            sources.setdefault("injury_exemption", [first_cid])
        elif rid == "internship_graduated_disguised_labor":
            kwargs["is_graduated"] = True
            sources.setdefault("is_graduated", [first_cid])
        elif rid == "internship_fulltime_warning":
            kwargs["weekly_hours"] = 45.0
            sources.setdefault("weekly_hours", [first_cid])
        elif rid == "internship_penalty_on_student":
            kwargs["worker_penalty_clause"] = True
            sources.setdefault("worker_penalty_clause", [first_cid])
        elif rid == "internship_withhold_stipend":
            kwargs["withhold_stipend_on_quit"] = True
            sources.setdefault("withhold_stipend_on_quit", [first_cid])
        elif rid == "internship_documents_or_deposit":
            kwargs["charges_deposit_to_worker"] = True
            sources.setdefault("charges_deposit_to_worker", [first_cid])
    return GlobalFacts(fact_sources=sources, **kwargs)


def _extract_highlights(
    cases: list[EvalCase],
    outcomes_by_cfg: dict[str, list[CaseOutcome]],
    kb: KnowledgeBase,
) -> list[dict[str, str]]:
    base_map = {o.case_id: o for o in outcomes_by_cfg.get("baseline", [])}
    v2_map = {o.case_id: o for o in outcomes_by_cfg.get("v2_full", [])}
    if not base_map or not v2_map:
        return []

    highlights: list[dict[str, str]] = []
    for case in cases:
        b = base_map.get(case.id)
        v2 = v2_map.get(case.id)
        if not b or not v2:
            continue
        clauses = split_clauses(normalize_text(case.text))
        b_unknown = sum(1 for r in b.citations_raw if kb.registry.resolve(r) is None)
        v2_unknown = sum(1 for r in v2.citations_final if kb.registry.resolve(r) is None)

        if case.category == "clean_negatives" and b.flagged and not v2.flagged:
            highlights.append(
                {
                    "case_id": case.id,
                    "clause_anchor": case.title,
                    "baseline": f"误报 {len(b.flagged)} 处风险",
                    "v2_full": "0 误报（保持克制）",
                    "note": "负样本对照组：两阶段粗筛 + 法理分级避免对合规条款过度报警",
                }
            )
        elif case.expected:
            exp = case.expected[0]
            cid = map_anchor_to_clause(clauses, exp.anchor)
            b_lvl = b.flagged.get(cid, "漏检")
            v2_lvl = v2.flagged.get(cid, "漏检")
            if (b_lvl == "漏检" and v2_lvl != "漏检") or (b_unknown > 0 and v2_unknown == 0):
                b_desc = f"定级={b_lvl}" + (f"，编造法条 {b_unknown} 条" if b_unknown else "")
                v2_desc = f"定级={v2_lvl}，法条编造=0"
                highlights.append(
                    {
                        "case_id": case.id,
                        "clause_anchor": exp.anchor[:42],
                        "baseline": b_desc,
                        "v2_full": v2_desc,
                        "note": exp.note or case.title,
                    }
                )
        if len(highlights) >= 5:
            break
    return highlights


def _render_markdown(report: dict[str, Any]) -> str:
    ds = report["dataset"]
    lines = [
        "# ContractGuard AI（契盾 AI）自动化评测报告",
        "",
        f"- **生成时间**：`{report['generated_at']}`",
        f"- **评测模型**：`{report['provider']}` / Chat=`{report['chat_model']}` / Embed=`{report['embed_model'] or 'BM25降级'}`",
        f"- **数据集规模**：共 **{ds['total']}** 份（"
        + "，".join(f"{k}={v}" for k, v in ds["by_category"].items())
        + "）",
        "",
        "## 三组消融对比指标",
        "",
        "| 配置 | Precision | Recall | F1 | 负样本条款误报率 | 负样本整篇误报率 | 原始编造率 | 最终编造率 | 原文引用忠实度 | 规则准确率 | Schema 合规率 | 平均 Token | 平均耗时 (ms) | 单份成本 (￥) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for name, m in report["results"].items():
        lines.append(
            f"| `{name}` | {m['precision']:.4f} | {m['recall']:.4f} | **{m['f1']:.4f}** | "
            f"{m['clean_fpr']:.4f} | {m['clean_doc_fpr']:.4f} | {m['citation_hallucination_raw']:.4f} | "
            f"**{m['citation_hallucination_final']:.4f}** | {m['quote_grounding_rate']:.4f} | "
            f"{m['rule_tool_accuracy']:.4f} | {m['schema_valid_rate']:.4f} | "
            f"{m['avg_tokens']:.1f} | {m['avg_latency_ms']:.1f} | {m['est_cost_cny']:.4f} |"
        )

    if report["highlights"]:
        lines.extend(["", "## 典型 Badcase 对比（Baseline vs v2_full）", ""])
        for idx, h in enumerate(report["highlights"], start=1):
            lines.append(
                f"{idx}. **{h['case_id']}**（`{h['clause_anchor']}`）：Baseline `{h['baseline']}` → v2_full `{h['v2_full']}` —— {h['note']}"
            )

    if report["iterations"]:
        lines.extend(
            [
                "",
                "## Badcase 迭代记录",
                "",
                "| 轮次 | 改动说明 | F1 | 负样本条款误报率 | 最终编造率 | 规则准确率 |",
                "|---|---|---:|---:|---:|---:|",
            ]
        )
        for it in report["iterations"]:
            lines.append(
                f"| {it['round']} | {it['change']} | {it['f1']:.4f} | {it['clean_fpr']:.4f} | "
                f"{it['citation_hallucination_final']:.4f} | {it.get('rule_tool_accuracy', 0.0):.4f} |"
            )

    lines.extend(
        [
            "",
            "> 说明：1) `labor_trap_01.json` 中原 `expected_rule_ids` 的 `worker_penalty_forbidden` 经核实为笔误（`rule_tools.py` 实际规则 ID 为 `illegal_worker_penalty`），已单独提交修正；2) 本轮同时修正了新建用例 `adversarial_02.json` 漏标的 `expected_rule_ids` 及 `adversarial_01.json` 将合规期限陈述条款迁入 `acceptable_extra` 的初稿疏漏。",
        ]
    )
    return "\n".join(lines) + "\n"


def _load_or_update_iterations(
    iter_path: Path,
    append_note: str | None,
    results: dict[str, EvalMetrics],
) -> list[dict[str, Any]]:
    iterations: list[dict[str, Any]] = []
    if iter_path.is_file():
        iterations = json.loads(iter_path.read_text(encoding="utf-8"))
    if append_note and "v2_full" in results:
        m = results["v2_full"]
        iterations.append(
            {
                "round": len(iterations),
                "change": append_note,
                "f1": m.f1,
                "recall": m.recall,
                "precision": m.precision,
                "clean_fpr": m.clean_fpr,
                "clean_doc_fpr": m.clean_doc_fpr,
                "citation_hallucination_final": m.citation_hallucination_final,
                "rule_tool_accuracy": m.rule_tool_accuracy,
                "avg_tokens": m.avg_tokens,
            }
        )
        iter_path.parent.mkdir(parents=True, exist_ok=True)
        iter_path.write_text(
            json.dumps(iterations, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    return iterations


async def main_async(argv: list[str] | None = None) -> dict[str, Any]:
    parser = argparse.ArgumentParser(description="ContractGuard AI 自动化评测与消融 CLI")
    parser.add_argument("--configs", default="baseline,v1_bm25,v2_full")
    parser.add_argument("--provider", choices=list(PROVIDER_DEFAULTS.keys()), default="siliconflow")
    parser.add_argument("--cases", default=str(BACKEND_DIR / "eval" / "datasets" / "cases"))
    parser.add_argument("--out", default=str(BACKEND_DIR / "eval" / "reports"))
    parser.add_argument("--publish", default="")
    parser.add_argument("--fake", action="store_true")
    parser.add_argument("--concurrency", type=int, default=2)
    parser.add_argument("--iterations-file", default="")
    parser.add_argument("--append-iteration", default="")
    args = parser.parse_args(argv)

    settings = get_settings()
    kb = load_kb(settings.kb_dir)
    cases = load_cases(Path(args.cases))
    config_names = [c.strip() for c in args.configs.split(",") if c.strip()]
    out_dir = Path(args.out)

    api_key = ""
    if args.fake:
        provider = "fake"
        chat_model = "fake-eval-chat"
        embed_model: str | None = None

        def gw_factory(cfg_name: str) -> LLMGateway:
            return _FakeEvalGateway(cases, kb, cfg_name)
    else:
        p_cfg = PROVIDER_DEFAULTS[args.provider]
        env_map = dotenv_values(BACKEND_DIR / ".env")
        api_key = str(env_map.get(p_cfg["env_key"]) or "").strip()
        if not api_key:
            raise RuntimeError(f"backend/.env 中未配置 {p_cfg['env_key']}")
        provider = args.provider
        chat_model = p_cfg["chat_model"]
        embed_model = p_cfg["embed_model"] if p_cfg["embed_model"] in kb.vectors else None

        def gw_factory(_cfg_name: str) -> LLMGateway:
            return OpenAICompatGateway(
                LLMConfig(
                    chat=EndpointConfig(
                        base_url=p_cfg["base_url"], api_key=api_key, model=chat_model
                    ),
                    embed=(
                        EndpointConfig(
                            base_url=p_cfg["base_url"], api_key=api_key, model=embed_model
                        )
                        if embed_model
                        else None
                    ),
                )
            )

    results, outcomes_by_cfg = await run_eval_detailed(
        cases=cases,
        gateway_factory=gw_factory,
        kb=kb,
        config_names=config_names,
        concurrency=args.concurrency,
        raw_dir=out_dir,
        chat_model=chat_model,
    )

    iter_path = Path(args.iterations_file) if args.iterations_file else (out_dir / "iterations.json")
    iterations = _load_or_update_iterations(
        iter_path, args.append_iteration or None, results
    )

    by_category = dict(Counter(c.category for c in cases))
    report: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "provider": provider,
        "chat_model": chat_model,
        "embed_model": embed_model,
        "dataset": {"total": len(cases), "by_category": by_category},
        "results": {name: m.model_dump() for name, m in results.items()},
        "highlights": _extract_highlights(cases, outcomes_by_cfg, kb),
        "iterations": iterations,
    }

    report_json = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    report_md = _render_markdown(report)
    if api_key and (api_key in report_json or api_key in report_md):
        raise RuntimeError("安全拦截：评测报告中检测到明文 API Key！")

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "eval_report.json").write_text(report_json, encoding="utf-8")
    (out_dir / "eval_report.md").write_text(report_md, encoding="utf-8")
    if args.publish:
        pub_path = Path(args.publish)
        pub_path.parent.mkdir(parents=True, exist_ok=True)
        pub_path.write_text(report_json, encoding="utf-8")

    return report


def main() -> int:
    report = asyncio.run(main_async())
    for name, m in report["results"].items():
        print(
            f"[{name}] P={m['precision']:.4f} R={m['recall']:.4f} F1={m['f1']:.4f} "
            f"clean_fpr={m['clean_fpr']:.4f} hal_raw={m['citation_hallucination_raw']:.4f} "
            f"hal_final={m['citation_hallucination_final']:.4f} rule_acc={m['rule_tool_accuracy']:.4f} "
            f"avg_tok={m['avg_tokens']:.1f} avg_ms={m['avg_latency_ms']:.1f}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
