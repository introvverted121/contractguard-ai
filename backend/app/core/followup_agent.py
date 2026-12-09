import json
from collections.abc import AsyncIterator
from typing import Any, get_args

from pydantic import ValidationError

from app.core.kb import KnowledgeBase
from app.core.llm import LLMGateway, _add_usage
from app.core.orchestrator import AuditEvent
from app.core.retriever import HybridRetriever
from app.core.rule_tools import RULE_REGISTRY, run_rule_by_id
from app.models import ContractType, FollowUpRequest, Usage

MAX_TOOL_ROUNDS = 3
_VALID_DOMAINS: set[str] = set(get_args(ContractType))

TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_legal_kb",
            "description": "检索契盾官方官方法条知识库，返回最相关的 3 条官方法律条文原文。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "检索关键词或法律问题（例如：押金无故扣减、违约金过高、实习押金）",
                    },
                    "domain": {
                        "type": "string",
                        "enum": ["rental", "labor", "internship"],
                        "description": "合同适用领域：rental（租房）、labor（正式劳动合同）、internship（在校生实习协议）",
                    },
                },
                "required": ["query", "domain"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_rule_calculator",
            "description": "运行确定性法规数值计算与红线校核工具，用于精确计算试用期上限、80%工资底线、租房押金/违约金等阈值。",
            "parameters": {
                "type": "object",
                "properties": {
                    "rule_id": {
                        "type": "string",
                        "enum": list(RULE_REGISTRY.keys()),
                        "description": "要调用的规则工具 ID",
                    },
                    "params": {
                        "type": "object",
                        "description": "对应 GlobalFacts 的结构化参数对象（如 contract_term_months、probation_months、regular_salary 等）",
                    },
                },
                "required": ["rule_id", "params"],
            },
        },
    },
]


def _build_system_prompt(req: FollowUpRequest) -> str:
    intern_guard = (
        "\n- 当前合同身份为「在校生实习协议（internship）」，依法原则上不适用《劳动合同法》第19/20条试用期条款，严禁援引。"
        if req.contract_type == "internship"
        else ""
    )
    return (
        "你是 ContractGuard AI（契盾 AI）的合同单条款深度答疑顾问。请围绕用户关注的条款提供清晰、克制、可落地的法律参考与协商建议。\n"
        f"- 合同身份：`{req.contract_type}`\n"
        f"- 原合同条款：{req.clause_text}\n"
        f"- 初审风险摘要：{req.audit_summary}\n"
        "严格要求：\n"
        "- 如需核实具体法条原文或计算期限/工资/违约金比例，请优先调用工具 `search_legal_kb` 或 `run_rule_calculator`。\n"
        "- 严禁编造法律名称或条文编号，引用法条必须来自工具检索结果或初审已有明确依据。"
        f"{intern_guard}"
    )


def _execute_tool(
    name: str,
    raw_args: str | dict[str, Any],
    req: FollowUpRequest,
    retriever: HybridRetriever,
    kb: KnowledgeBase,
) -> tuple[dict[str, Any], str]:
    """执行单个工具调用并把任何参数或执行异常收敛为可读文本结果。"""
    if isinstance(raw_args, dict):
        args_obj: dict[str, Any] = raw_args
    else:
        try:
            parsed = json.loads(raw_args or "{}")
            if not isinstance(parsed, dict):
                return {"raw": raw_args}, "工具参数格式错误：JSON 根节点必须是对象（object）。"
            args_obj = parsed
        except json.JSONDecodeError as exc:
            return {"raw": raw_args}, f"工具参数 JSON 解析失败：{exc.msg}"

    if name == "search_legal_kb":
        query = str(args_obj.get("query") or "").strip()
        if not query:
            return args_obj, "参数错误：query 不能为空。"
        raw_domain = str(args_obj.get("domain") or req.contract_type)
        domain: ContractType = (
            raw_domain if raw_domain in _VALID_DOMAINS else req.contract_type  # type: ignore[assignment]
        )
        chunks = retriever.search(query, domain=domain, top_k=3)
        payload = [
            {"law_name": c.law_name, "article_no": c.article_no, "content": c.content}
            for c in chunks
        ]
        if not payload:
            return args_obj, "未检索到高度相关的官方条文，请换用更具体的关键词重试或基于初审摘要作答。"
        return args_obj, json.dumps(payload, ensure_ascii=False)

    if name == "run_rule_calculator":
        rule_id = str(args_obj.get("rule_id") or "")
        params = args_obj.get("params")
        if not isinstance(params, dict):
            return args_obj, "参数错误：params 必须是 JSON 对象。"
        try:
            findings = run_rule_by_id(rule_id, params, kb.registry)
        except (ValueError, ValidationError, TypeError) as exc:
            return args_obj, f"规则计算执行失败：{exc}"
        if not findings:
            return args_obj, "规则计算完成：按当前传入参数未触发法定红线或高危经验阈值。"
        summary = [
            {
                "rule_id": f.rule_id,
                "severity": f.severity,
                "basis": f.basis,
                "message": f.message,
                "citations": [f"{c.law_name} {c.article_no}" for c in f.citations],
            }
            for f in findings
        ]
        return args_obj, json.dumps(summary, ensure_ascii=False)

    return args_obj, f"未知的工具名称：{name}"


async def run_followup(
    req: FollowUpRequest,
    gateway: LLMGateway,
    kb: KnowledgeBase,
) -> AsyncIterator[AuditEvent]:
    """执行带工具调用（最多 3 轮）的单条款多轮追问并流式输出回答。"""
    retriever = HybridRetriever(kb)
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _build_system_prompt(req)},
        *[{"role": m.role, "content": m.content} for m in req.history],
        {"role": "user", "content": req.question},
    ]
    total_usage = Usage()
    capped = True

    for _ in range(MAX_TOOL_ROUNDS):
        msg, usage = await gateway.chat_with_tools(messages, TOOLS)
        total_usage = _add_usage(total_usage, usage)
        tool_calls = msg.get("tool_calls") or []
        if not tool_calls:
            # 本轮无需调用工具：不把空 assistant 消息塞回对话末尾，直接进入流式作答
            capped = False
            break

        messages.append(msg)
        for idx, tc in enumerate(tool_calls):
            tc_id = tc.get("id") or f"call_{idx}"
            fn_info = tc.get("function") or {}
            name = str(fn_info.get("name") or "")
            raw_args = fn_info.get("arguments", "{}")
            args_obj, result_str = _execute_tool(name, raw_args, req, retriever, kb)
            messages.append({"role": "tool", "tool_call_id": tc_id, "content": result_str})
            yield AuditEvent(
                event="tool_call",
                data={
                    "name": name,
                    "args": args_obj,
                    "result_preview": result_str[:200],
                },
            )

    if capped:
        messages.append(
            {
                "role": "user",
                "content": "请基于以上工具返回的全部法规与计算结果直接回答用户问题，不要再调用工具。",
            }
        )

    async for token in gateway.chat_stream(messages):
        yield AuditEvent(event="token", data={"text": token})

    yield AuditEvent(event="done", data={"usage": total_usage.model_dump()})
