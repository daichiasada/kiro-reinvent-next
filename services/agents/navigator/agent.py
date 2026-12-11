"""Build and run the T-041 Navigator agent with Strands.

Local execution needs no AgentCore deployment: Strands is a library, so the
Agent object runs in this process and only calls the configured model. The same
tools and prompt are intended for the AgentCore Runtime entrypoint in
agentcore_entry.py (not deployed by this task).
"""

from __future__ import annotations

import os
import time
from typing import Any

from guard import CITATION_RE, collect_evidence, enforce_citations
from tools import build_tools

DEFAULT_MODEL_ID = "us.amazon.nova-2-lite-v1:0"
DEFAULT_REGION = "us-west-2"
DEFAULT_MAX_TOKENS = 512
DEFAULT_TIMEOUT_SECONDS = 30

# Published on-demand in-region us-west-2 prices from the AWS Price List API
# (queried 2026-12-11): $0.00033 / 1K input tokens, $0.00275 / 1K output tokens.
# US cross-region inference-profile billing was not separately identified, so
# the estimate deliberately uses the higher in-region rates.
INPUT_USD_PER_1K = 0.00033
OUTPUT_USD_PER_1K = 0.00275

SYSTEM_PROMPT = """あなたは AWS re:Invent のハンズオンを支援する Navigator です。

厳守事項:
1. 回答は必ず日本語で、簡潔に書く。AWS の手順はツールが返した情報だけを根拠にする。
2. AWS の質問には、まず search_official_sources を使う。キャプチャについて聞かれたら get_capture_text も使う。
3. ツールが返した sourceId と URL だけを引用する。一般知識、推測、記憶で手順を補わない。
4. 各主張の直後に [S1] のように sourceId を付け、最後に「出典:」として [S1] タイトル — URL の形式で列挙する。キャプチャは [capture:cap-001] の形式で示す。
5. ツールが 1 つも根拠を返さない場合は、推測で次の手順を作らず、「提供された公式ソースでは確認できません」と日本語で答える。
6. シークレット、認証情報、実在の個人情報は出力しない。キャプチャは合成データとして扱う。
"""


def build_bedrock_model_from_env():
    """Create the real Bedrock model with a tiny output cap and timeouts."""
    from botocore.config import Config
    from strands.models import BedrockModel

    model_id = os.environ.get("NAVIGATOR_MODEL_ID", DEFAULT_MODEL_ID)
    region = os.environ.get("NAVIGATOR_REGION", DEFAULT_REGION)
    max_tokens = int(os.environ.get("NAVIGATOR_MAX_TOKENS", str(DEFAULT_MAX_TOKENS)))
    timeout_seconds = int(
        os.environ.get("NAVIGATOR_TIMEOUT_SECONDS", str(DEFAULT_TIMEOUT_SECONDS))
    )
    if max_tokens < 1 or max_tokens > 1_200:
        raise ValueError("NAVIGATOR_MAX_TOKENS must be between 1 and 1200")
    if timeout_seconds < 1 or timeout_seconds > 120:
        raise ValueError("NAVIGATOR_TIMEOUT_SECONDS must be between 1 and 120")

    return BedrockModel(
        model_id=model_id,
        region_name=region,
        max_tokens=max_tokens,
        temperature=0.0,
        boto_client_config=Config(
            connect_timeout=min(5, timeout_seconds),
            read_timeout=timeout_seconds,
            retries={"max_attempts": 1},
        ),
    )


def _result_text(result: Any) -> str:
    message = getattr(result, "message", None)
    if isinstance(message, dict):
        text = "\n".join(
            block.get("text", "")
            for block in message.get("content", [])
            if isinstance(block, dict) and "text" in block
        ).strip()
        if text:
            return text
    return str(result).strip()


def _usage_dict(result: Any) -> dict[str, Any]:
    metrics = getattr(result, "metrics", None)
    usage = getattr(metrics, "accumulated_usage", None)
    if isinstance(usage, dict):
        return {key: usage[key] for key in ("inputTokens", "outputTokens", "totalTokens") if key in usage}
    return {}


def estimate_bedrock_cost_usd(usage: dict[str, Any]) -> float | None:
    input_tokens = usage.get("inputTokens")
    output_tokens = usage.get("outputTokens")
    if not isinstance(input_tokens, int) or not isinstance(output_tokens, int):
        return None
    if input_tokens == 0 and output_tokens == 0:
        return None
    cost = (
        input_tokens / 1000 * INPUT_USD_PER_1K
        + output_tokens / 1000 * OUTPUT_USD_PER_1K
    )
    return round(cost, 8)


def run_agent(question: str, model: Any) -> dict[str, Any]:
    """Run one question through Strands and apply the citation guard."""
    if not isinstance(question, str) or not question.strip():
        raise ValueError("question must be a non-empty string")

    tool_log: list[dict[str, Any]] = []
    tools = build_tools(tool_log)
    from strands import Agent

    agent = Agent(
        model=model,
        tools=tools,
        system_prompt=SYSTEM_PROMPT,
        callback_handler=None,
    )
    started = time.monotonic()
    result = agent(question.strip())
    latency_ms = round((time.monotonic() - started) * 1000)

    raw_answer = _result_text(result)
    evidence = collect_evidence(tool_log)
    guarded = enforce_citations(raw_answer, evidence)
    usage = _usage_dict(result)
    return {
        "question": question.strip(),
        "answer": guarded["answer"],
        "rawAnswer": raw_answer,
        "citationStatus": guarded["citationStatus"],
        "citations": guarded["citations"],
        "evidence": guarded["evidence"],
        "toolCalls": [entry["tool"] for entry in tool_log],
        "toolLog": tool_log,
        "usage": usage,
        "latencyMs": latency_ms,
        "estimatedBedrockCostUsd": estimate_bedrock_cost_usd(usage),
        "modelId": model.get_config().get("model_id") if hasattr(model, "get_config") else None,
        "hasCitationMarker": bool(CITATION_RE.search(raw_answer)),
    }
