from types import SimpleNamespace

import pytest

from app.api.deps import EndpointConfig, LLMConfig
from app.core.llm import LLMOutputError, OpenAICompatGateway
from app.models import TriageResult


def _fake_openai_gateway(responses: list[str]) -> OpenAICompatGateway:
    cfg = LLMConfig(chat=EndpointConfig("https://api.siliconflow.cn/v1", "sk-test", "m"))
    gw = OpenAICompatGateway(cfg)
    it = iter(responses)

    async def _fake_create(**kwargs):
        content = next(it)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
            usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
        )

    gw._chat_client.chat.completions.create = _fake_create  # type: ignore[method-assign]
    return gw


async def test_chat_json_retries_once_then_raises():
    gw = _fake_openai_gateway(["not json", '```json\n{"suspect_clause_ids":[], "facts":{}}\n```'])
    out, usage = await gw.chat_json([{"role": "user", "content": "x"}], TriageResult)
    assert out.suspect_clause_ids == []
    assert usage.prompt_tokens == 20 and usage.completion_tokens == 10
    await gw.aclose()

    gw2 = _fake_openai_gateway(["bad", "bad"])
    with pytest.raises(LLMOutputError):
        await gw2.chat_json([{"role": "user", "content": "x"}], TriageResult)
    await gw2.aclose()
