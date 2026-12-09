from collections import Counter
from collections.abc import AsyncIterator, Callable
from typing import Any, TypeVar

from pydantic import BaseModel

from app.models import Usage

T = TypeVar("T", bound=BaseModel)


class FakeGateway:
    """可编程的测试/离线评测用大模型网关。"""

    def __init__(
        self,
        handlers: dict[type, Callable[[list[dict[str, Any]]], BaseModel | Exception]] | None = None,
        *,
        chat_model: str = "fake-chat",
        embed_vectors: list[list[float]] | Callable[[list[str]], list[list[float]]] | None = None,
        embed_error: Exception | None = None,
        embed_model: str | None = None,
        has_vision: bool = True,
        vision_texts: list[str] | None = None,
        tool_turns: list[dict[str, Any]] | None = None,
        stream_tokens: list[str] | None = None,
    ) -> None:
        self.handlers = handlers or {}
        self._chat_model = chat_model
        self._embed_vectors = embed_vectors
        self._embed_error = embed_error
        self._embed_model = embed_model
        self._has_vision = has_vision
        self._vision_texts = list(vision_texts or [])
        self._tool_turns = iter(tool_turns or [])
        self._stream_tokens = list(stream_tokens or [])
        self.calls: Counter[type] = Counter()
        self.closed = False

    @property
    def chat_model(self) -> str:
        return self._chat_model

    @property
    def embed_model(self) -> str | None:
        return self._embed_model

    @property
    def has_vision(self) -> bool:
        return self._has_vision

    async def chat_json(
        self,
        messages: list[dict[str, Any]],
        schema: type[T],
        *,
        temperature: float = 0.1,
    ) -> tuple[T, Usage]:
        _ = temperature
        self.calls[schema] += 1
        handler = self.handlers.get(schema)
        if handler is None:
            raise AssertionError(f"FakeGateway 未注册 schema 处理器: {schema.__name__}")
        res = handler(messages)
        if isinstance(res, Exception):
            raise res
        return res, Usage(prompt_tokens=100, completion_tokens=50)  # type: ignore[return-value]

    async def chat_with_tools(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], Usage]:
        _ = messages, tools
        msg = next(self._tool_turns, {"role": "assistant", "content": ""})
        return msg, Usage(prompt_tokens=60, completion_tokens=30)

    async def chat_stream(self, messages: list[dict[str, Any]]) -> AsyncIterator[str]:
        _ = messages
        for tok in self._stream_tokens:
            yield tok

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if self._embed_error is not None:
            raise self._embed_error
        if callable(self._embed_vectors):
            return self._embed_vectors(texts)
        if self._embed_vectors is not None:
            return self._embed_vectors
        return [[1.0] + [0.0] * 1023 for _ in texts]

    async def vision_extract(
        self,
        images: list[tuple[bytes, str]],
        prompt: str,
    ) -> tuple[str, Usage]:
        _ = prompt
        if self._vision_texts:
            out = self._vision_texts[: len(images)]
        else:
            out = [f"第{i + 1}页文本" for i in range(len(images))]
        return "\n\n".join(out), Usage(prompt_tokens=200, completion_tokens=80)

    async def ping_chat(self) -> None:
        return None

    async def aclose(self) -> None:
        self.closed = True
