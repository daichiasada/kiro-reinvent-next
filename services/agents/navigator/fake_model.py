"""Scripted Strands model used only by offline tests and local demos.

This is a real implementation of the SDK's `Model` interface. It does not call
Bedrock. It deliberately exercises the agent loop: the first model response
asks for search_official_sources, the second asks for get_capture_text, and the
third reads the tool-result messages and returns a cited Japanese answer.

Use `--real` / NAVIGATOR_REAL_BEDROCK=1 for Amazon Bedrock.
"""

from __future__ import annotations

import json
from typing import Any, AsyncIterable

from strands.models.model import Model


def _tool_payloads(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    payloads: list[dict[str, Any]] = []
    for message in messages:
        for block in message.get("content", []) or []:
            if not isinstance(block, dict):
                continue
            tool_result = block.get("toolResult")
            if not isinstance(tool_result, dict):
                continue
            for content in tool_result.get("content", []) or []:
                if not isinstance(content, dict):
                    continue
                if isinstance(content.get("json"), dict):
                    payloads.append(content["json"])
                elif isinstance(content.get("text"), str):
                    try:
                        parsed = json.loads(content["text"])
                    except json.JSONDecodeError:
                        continue
                    if isinstance(parsed, dict):
                        payloads.append(parsed)
    return payloads


class ScriptedNavigatorModel(Model):
    """Deterministic fake model with the same streaming event contract as Bedrock."""

    def __init__(self, mode: str = "cite") -> None:
        if mode not in {"cite", "refuse"}:
            raise ValueError(f"unknown fake mode: {mode}")
        self.mode = mode
        self.calls = 0
        self._config: dict[str, Any] = {"model_id": f"fake-navigator-{mode}"}

    def get_config(self) -> dict[str, Any]:
        return self._config

    def update_config(self, **model_config: Any) -> None:
        self._config.update(model_config)

    async def structured_output(self, output_model, prompt, system_prompt=None, **kwargs):
        raise NotImplementedError("The T-041 fake model does not support structured output")
        yield {}  # pragma: no cover - makes this an async generator

    async def stream(
        self,
        messages,
        tool_specs=None,
        system_prompt=None,
        **kwargs,
    ) -> AsyncIterable[dict[str, Any]]:
        self.calls += 1
        payloads = _tool_payloads(messages)
        tool_result_count = len(payloads)

        if tool_result_count == 0:
            query = (
                "qzxwvplmokn"
                if self.mode == "refuse"
                else "AgentCore Runtime ローカル デプロイ invocations"
            )
            async for event in self._tool_call(
                "fake-search-1", "search_official_sources", {"query": query}
            ):
                yield event
            return

        if self.mode == "refuse":
            async for event in self._text(
                "たぶんマネジメントコンソールから作成すればよいです。"
            ):
                yield event
            return

        if tool_result_count == 1:
            async for event in self._tool_call(
                "fake-capture-1", "get_capture_text", {"captureId": "cap-001"}
            ):
                yield event
            return

        source_payload = next((p for p in payloads if "sources" in p), {"sources": []})
        sources = source_payload.get("sources", [])
        source_ids = [source["sourceId"] for source in sources]
        citation_marks = "".join(f"[{source_id}]" for source_id in source_ids[:2])
        citation_lines = [source["citation"] for source in sources]
        capture_payload = next(
            (p for p in payloads if p.get("captureId") and "text" in p), None
        )
        if capture_payload:
            citation_marks += f"[capture:{capture_payload['captureId']}]"
            citation_lines.append(capture_payload["citation"])

        answer = (
            "AgentCore Runtime は `BedrockAgentCoreApp` でエージェントを包み、"
            "`POST /invocations` と `GET /ping` を公開します。"
            "ローカルでは `agentcore dev` で同じ Runtime を起動して確認し、"
            f"`agentcore deploy` でデプロイします {citation_marks}。\n\n"
            "出典:\n" + "\n".join(f"- {line}" for line in citation_lines)
        )
        async for event in self._text(answer):
            yield event

    async def _tool_call(
        self, tool_use_id: str, name: str, arguments: dict[str, Any]
    ) -> AsyncIterable[dict[str, Any]]:
        yield {"messageStart": {"role": "assistant"}}
        yield {
            "contentBlockStart": {
                "start": {"toolUse": {"toolUseId": tool_use_id, "name": name}}
            }
        }
        yield {
            "contentBlockDelta": {
                "delta": {"toolUse": {"input": json.dumps(arguments, ensure_ascii=False)}}
            }
        }
        yield {"contentBlockStop": {}}
        yield {"messageStop": {"stopReason": "tool_use"}}

    async def _text(self, text: str) -> AsyncIterable[dict[str, Any]]:
        yield {"messageStart": {"role": "assistant"}}
        yield {"contentBlockDelta": {"delta": {"text": text}}}
        yield {"contentBlockStop": {}}
        yield {"messageStop": {"stopReason": "end_turn"}}
