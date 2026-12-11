#!/usr/bin/env python3
"""Run the Navigator prototype locally (no AgentCore deployment).

Offline (default):
    .venv/bin/python run_local.py

One real Bedrock call (requires AWS credentials and model access):
    .venv/bin/python run_local.py --real

Environment:
    NAVIGATOR_MODEL_ID          default us.amazon.nova-2-lite-v1:0
    AWS_REGION                  default us-west-2
    NAVIGATOR_MAX_TOKENS        default 512 (hard cap 1200)
    NAVIGATOR_TIMEOUT_SECONDS   default 30 (hard cap 120)
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from agent import DEFAULT_MODEL_ID, run_agent  # noqa: E402
from fake_model import ScriptedNavigatorModel  # noqa: E402

DEFAULT_QUESTION = (
    "AgentCore Runtime に Strands エージェントをデプロイする手順と、"
    "デプロイ前にローカルで試す方法を教えてください。"
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--question", default=DEFAULT_QUESTION)
    parser.add_argument(
        "--real",
        action="store_true",
        help="Use Amazon Bedrock once. Without this flag the scripted offline model is used.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print the full result (including tool log) as JSON.",
    )
    args = parser.parse_args()

    if args.real:
        from agent import build_bedrock_model_from_env

        model = build_bedrock_model_from_env()
        mode = "bedrock"
    else:
        model = ScriptedNavigatorModel()
        mode = "fake"

    output = run_agent(args.question, model)
    output["mode"] = mode
    output["region"] = os.environ.get("NAVIGATOR_REGION", "us-west-2")
    if not args.real:
        output["modelId"] = model.get_config()["model_id"]

    if args.json:
        print(json.dumps(output, ensure_ascii=False, indent=2))
    else:
        print(f"mode: {mode} / model: {output['modelId']} / region: {output['region']}")
        print(f"tools: {', '.join(output['toolCalls'])}")
        print(f"citationStatus: {output['citationStatus']} / latency: {output['latencyMs']} ms")
        if output["usage"]:
            print(f"usage: {output['usage']} / estimated Bedrock cost: ${output['estimatedBedrockCostUsd']}")
        print()
        print(output["answer"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
