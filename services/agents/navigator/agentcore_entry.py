"""AgentCore Runtime entrypoint for T-055 (written, not deployed in T-041).

Supported shape from the official AWS documentation:
    from bedrock_agentcore.runtime import BedrockAgentCoreApp
    app = BedrockAgentCoreApp()
    @app.entrypoint
    def agent_invocation(payload, context): ...
    app.run()  # local/container HTTP on port 8080, /invocations + /ping

Run locally without creating AWS resources:
    .venv/bin/python agentcore_entry.py
    curl -s http://127.0.0.1:8080/ping
    curl -s -X POST http://127.0.0.1:8080/invocations \
      -H 'content-type: application/json' \
      -d '{"prompt":"AgentCore Runtime のローカル確認方法は？"}'

Set NAVIGATOR_FAKE_MODEL=1 only for offline tests/local contract checks. The
default is a real Bedrock model with the same caps as run_local.py --real.
"""

from __future__ import annotations

import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bedrock_agentcore.runtime import BedrockAgentCoreApp  # noqa: E402

from agent import run_agent  # noqa: E402
from fake_model import ScriptedNavigatorModel  # noqa: E402

app = BedrockAgentCoreApp()


def _model():
    if os.environ.get("NAVIGATOR_FAKE_MODEL") == "1":
        return ScriptedNavigatorModel(), "fake"
    from agent import build_bedrock_model_from_env

    return build_bedrock_model_from_env(), "bedrock"


@app.entrypoint
def agent_invocation(payload, context):
    """Handle one AgentCore Runtime invocation with a bounded prompt."""
    prompt = payload.get("prompt", "") if isinstance(payload, dict) else ""
    if not isinstance(prompt, str) or not prompt.strip():
        return {"error": "'prompt' must be a non-empty string"}
    if len(prompt) > 2_000:
        return {"error": "'prompt' must be at most 2000 characters"}

    model, mode = _model()
    output = run_agent(prompt, model)
    return {
        "result": output["answer"],
        "citationStatus": output["citationStatus"],
        "citations": output["citations"],
        "toolCalls": output["toolCalls"],
        "usage": output["usage"],
        "latencyMs": output["latencyMs"],
        "estimatedBedrockCostUsd": output["estimatedBedrockCostUsd"],
        "mode": mode,
    }


if __name__ == "__main__":
    app.run()
