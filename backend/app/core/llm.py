import base64
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Protocol, TypeVar

from openai import AsyncOpenAI
from pydantic import BaseModel, ValidationError

from app.models import Usage

T = TypeVar("T", bound=BaseModel)


@dataclass(frozen=True)
class EndpointConfig:
    base_url: str
    api_key: str
    model: str

    def __repr__(self) -> str:
        return f"EndpointConfig(base_url={self.base_url!r}, api_key='***', model={self.model!r})"


@dataclass
class LLMConfig:
    chat: EndpointConfig
    vision: EndpointConfig | None = None
    embed: EndpointConfig | None = None

_FENCE_RE = re.compile(r"^```(?:json)?\s*\n?(.*?)\n?```\s*$", re.DOTALL | re.IGNORECASE)


class LLMOutputError(Exception):
    """当大模型连续两次未按预期 JSON Schema 返回有效输出时抛出。"""


class LLMGateway(Protocol):
    """大模型能力抽象协议，便于真实调用与离线测试/评测替换。"""

    @property
    def chat_model(self) -> str: ...

    @property
    def embed_model(self) -> str | None: ...

    @property
    def has_vision(self) -> bool: ...

    async def chat_json(
        self,
        messages: list[dict[str, Any]],
        schema: type[T],
        *,
        temperature: float = 0.1,
    ) -> tuple[T, Usage]: ...

    async def chat_with_tools(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], Usage]: ...

    def chat_stream(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]: ...

    async def embed(self, texts: list[str]) -> list[list[float]]: ...

    async def vision_extract(
        self,
        images: list[tuple[bytes, str]],
        prompt: str,
    ) -> tuple[str, Usage]: ...

    async def ping_chat(self) -> None: ...

    async def aclose(self) -> None: ...


def _strip_json_fences(raw: str) -> str:
    text = raw.strip()
    m = _FENCE_RE.match(text)
    if m:
        return m.group(1).strip()
    return text


def _extract_usage(resp_usage: Any) -> Usage:
    if resp_usage is None:
        return Usage()
    return Usage(
        prompt_tokens=int(getattr(resp_usage, "prompt_tokens", 0) or 0),
        completion_tokens=int(getattr(resp_usage, "completion_tokens", 0) or 0),
    )


def _add_usage(a: Usage, b: Usage) -> Usage:
    return Usage(
        prompt_tokens=a.prompt_tokens + b.prompt_tokens,
        completion_tokens=a.completion_tokens + b.completion_tokens,
    )


class OpenAICompatGateway:
    """基于官方 AsyncOpenAI SDK 的多能力兼容网关实现。"""

    def __init__(self, config: LLMConfig) -> None:
        self._config = config
        self._chat_client = self._build_client(config.chat)
        self._vision_client = (
            self._build_client(config.vision) if config.vision is not None else None
        )
        self._embed_client = (
            self._build_client(config.embed) if config.embed is not None else None
        )

    @staticmethod
    def _build_client(ep: EndpointConfig) -> AsyncOpenAI:
        return AsyncOpenAI(
            base_url=ep.base_url,
            api_key=ep.api_key,
            timeout=60.0,
            max_retries=1,
        )

    @property
    def chat_model(self) -> str:
        return self._config.chat.model

    @property
    def embed_model(self) -> str | None:
        return self._config.embed.model if self._config.embed is not None else None

    @property
    def has_vision(self) -> bool:
        return self._config.vision is not None

    async def chat_json(
        self,
        messages: list[dict[str, Any]],
        schema: type[T],
        *,
        temperature: float = 0.1,
    ) -> tuple[T, Usage]:
        total_usage = Usage()
        conv = list(messages)
        last_err: str = ""

        for attempt in range(2):
            resp = await self._chat_client.chat.completions.create(
                model=self._config.chat.model,
                messages=conv,  # type: ignore[arg-type]
                temperature=temperature,
                response_format={"type": "json_object"},
            )
            total_usage = _add_usage(total_usage, _extract_usage(resp.usage))
            raw = (resp.choices[0].message.content or "") if resp.choices else ""
            cleaned = _strip_json_fences(raw)
            try:
                parsed = schema.model_validate_json(cleaned)
                return parsed, total_usage
            except (ValidationError, json.JSONDecodeError, ValueError) as exc:
                last_err = str(exc)[:300]
                if attempt == 0:
                    conv.append({"role": "assistant", "content": raw})
                    conv.append(
                        {
                            "role": "user",
                            "content": (
                                "上次输出的 JSON 无法通过 Schema 校验，请仅输出修正后的纯 JSON 对象，"
                                f"不要包含额外说明。错误摘要：{last_err}"
                            ),
                        }
                    )

        raise LLMOutputError(f"模型连续两次返回非法 JSON: {last_err}")

    async def chat_with_tools(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], Usage]:
        resp = await self._chat_client.chat.completions.create(
            model=self._config.chat.model,
            messages=messages,  # type: ignore[arg-type]
            tools=tools,  # type: ignore[arg-type]
            temperature=0.2,
        )
        msg = resp.choices[0].message
        tool_calls_out: list[dict[str, Any]] = []
        if msg.tool_calls:
            for tc in msg.tool_calls:
                tool_calls_out.append(
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {
                            "name": tc.function.name,
                            "arguments": tc.function.arguments,
                        },
                    }
                )
        msg_dict: dict[str, Any] = {
            "role": "assistant",
            "content": msg.content or "",
        }
        if tool_calls_out:
            msg_dict["tool_calls"] = tool_calls_out
        return msg_dict, _extract_usage(resp.usage)

    async def chat_stream(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        stream = await self._chat_client.chat.completions.create(
            model=self._config.chat.model,
            messages=messages,  # type: ignore[arg-type]
            temperature=0.3,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices:
                delta = chunk.choices[0].delta.content
                if delta:
                    yield delta

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if self._embed_client is None or self._config.embed is None:
            raise RuntimeError("未配置 Embedding 模型")
        if not texts:
            return []

        model = self._config.embed.model
        out: list[list[float]] = []
        for start in range(0, len(texts), 10):
            batch = texts[start : start + 10]
            kwargs: dict[str, Any] = {"model": model, "input": batch}
            if "text-embedding-v3" in model:
                kwargs["dimensions"] = 1024
            resp = await self._embed_client.embeddings.create(**kwargs)
            ordered = sorted(resp.data, key=lambda item: item.index)
            out.extend(item.embedding for item in ordered)
        return out

    async def vision_extract(
        self,
        images: list[tuple[bytes, str]],
        prompt: str,
    ) -> tuple[str, Usage]:
        if self._vision_client is None or self._config.vision is None:
            raise RuntimeError("未配置 Vision 视觉模型")
        pages: list[str] = []
        total_usage = Usage()
        for img_bytes, mime in images:
            b64 = base64.b64encode(img_bytes).decode("ascii")
            data_url = f"data:{mime};base64,{b64}"
            resp = await self._vision_client.chat.completions.create(
                model=self._config.vision.model,
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": data_url}},
                        ],
                    }
                ],  # type: ignore[arg-type]
                temperature=0.0,
            )
            total_usage = _add_usage(total_usage, _extract_usage(resp.usage))
            text = (resp.choices[0].message.content or "").strip() if resp.choices else ""
            pages.append(text)
        return "\n\n".join(pages), total_usage

    async def ping_chat(self) -> None:
        await self._chat_client.chat.completions.create(
            model=self._config.chat.model,
            messages=[{"role": "user", "content": "hi"}],
            max_tokens=1,
        )

    async def aclose(self) -> None:
        for client in (self._chat_client, self._vision_client, self._embed_client):
            if client is not None:
                await client.close()
