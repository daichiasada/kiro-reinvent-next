"""Offline tests for the T-041 Navigator prototype.

Run with ./run_tests.sh. The default suite blocks sockets and makes no AWS
calls. The single real Bedrock check is opt-in:

    NAVIGATOR_REAL_BEDROCK=1 .venv/bin/python -m unittest test_navigator -v
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import socket
import sys
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from agent import SYSTEM_PROMPT, run_agent  # noqa: E402
from fake_model import ScriptedNavigatorModel  # noqa: E402
from guard import REFUSAL, WARNING, enforce_citations  # noqa: E402
from tools import get_capture_text_impl, search_official_sources_impl  # noqa: E402

JAPANESE_RE = re.compile(r"[ぁ-んァ-ヶ一-龠]")


class OfflineSocketGuard(unittest.TestCase):
    """Fail the test if any code tries to open a network socket."""

    def setUp(self) -> None:
        def blocked(*args, **kwargs):
            raise AssertionError("offline test attempted an outbound connection")

        # Allow asyncio's local socketpair; block DNS and outbound connect().
        self.connect_patch = mock.patch.object(socket.socket, "connect", blocked)
        self.create_connection_patch = mock.patch.object(
            socket, "create_connection", blocked
        )
        self.getaddrinfo_patch = mock.patch.object(socket, "getaddrinfo", blocked)
        self.connect_patch.start()
        self.create_connection_patch.start()
        self.getaddrinfo_patch.start()

    def tearDown(self) -> None:
        self.getaddrinfo_patch.stop()
        self.create_connection_patch.stop()
        self.connect_patch.stop()


class ToolTests(OfflineSocketGuard):
    def test_source_search_returns_official_citations_without_network(self) -> None:
        result = search_official_sources_impl("AgentCore Runtime ローカル デプロイ")
        self.assertGreaterEqual(result["count"], 1)
        self.assertLessEqual(result["count"], 3)
        for source in result["sources"]:
            self.assertRegex(source["sourceId"], r"^S\d+$")
            self.assertTrue(source["url"].startswith("https://"))
            self.assertIn(source["sourceId"], source["citation"])
            self.assertIn(source["url"], source["citation"])

    def test_source_search_rejects_empty_and_long_queries(self) -> None:
        self.assertIn("error", search_official_sources_impl("  "))
        self.assertIn("error", search_official_sources_impl("x" * 501))

    def test_capture_tool_uses_only_bundled_synthetic_captures(self) -> None:
        result = get_capture_text_impl("cap-001")
        self.assertTrue(result["synthetic"])
        self.assertIn("agentcore dev", result["text"])
        self.assertIn("cap-001", result["citation"])
        self.assertNotIn("error", result)

        missing = get_capture_text_impl("cap-real-user-data")
        self.assertEqual(missing["error"], "unknown captureId")


class CitationGuardTests(OfflineSocketGuard):
    def test_system_prompt_requires_japanese_citations_and_refusal(self) -> None:
        self.assertIn("必ず日本語", SYSTEM_PROMPT)
        self.assertIn("出典", SYSTEM_PROMPT)
        self.assertIn("確認できません", SYSTEM_PROMPT)
        self.assertIn("search_official_sources", SYSTEM_PROMPT)

    def test_no_evidence_refuses_instead_of_guessing(self) -> None:
        guarded = enforce_citations("推測の回答です", [])
        self.assertEqual(guarded["citationStatus"], "refused")
        self.assertEqual(guarded["answer"], REFUSAL)
        self.assertNotIn("推測の回答", guarded["answer"])

    def test_evidence_without_citation_adds_warning(self) -> None:
        evidence = [{"id": "S1", "title": "t", "url": "https://example.invalid"}]
        guarded = enforce_citations("出典のない回答", evidence)
        self.assertEqual(guarded["citationStatus"], "warning")
        self.assertIn(WARNING, guarded["answer"])

    def test_citation_is_preserved(self) -> None:
        evidence = [{"id": "S1", "title": "t", "url": "https://example.invalid"}]
        guarded = enforce_citations("回答です [S1]", evidence)
        self.assertEqual(guarded["citationStatus"], "ok")
        self.assertEqual(guarded["citations"], ["[S1]"])
        self.assertNotIn(WARNING, guarded["answer"])

    def test_citation_not_returned_by_tools_adds_warning(self) -> None:
        evidence = [{"id": "S1", "title": "t", "url": "https://example.invalid"}]
        guarded = enforce_citations("別の資料です [S9]", evidence)
        self.assertEqual(guarded["citationStatus"], "warning")
        self.assertIn(WARNING, guarded["answer"])


class StrandsAgentTests(OfflineSocketGuard):
    def test_fake_model_calls_both_tools_and_final_answer_has_citations(self) -> None:
        model = ScriptedNavigatorModel("cite")
        result = run_agent(
            "AgentCore Runtime のデプロイとローカル確認方法を教えてください。", model
        )
        self.assertEqual(model.calls, 3, "tool_use -> tool_use -> final text")
        self.assertEqual(
            result["toolCalls"],
            ["search_official_sources", "get_capture_text"],
        )
        self.assertEqual(result["citationStatus"], "ok")
        self.assertIn("[S1]", result["answer"])
        self.assertIn("[capture:cap-001]", result["answer"])
        self.assertIn("https://", result["answer"])
        self.assertRegex(result["answer"], JAPANESE_RE)
        self.assertTrue(result["hasCitationMarker"])
        self.assertTrue(result["evidence"])
        self.assertEqual(
            result["estimatedBedrockCostUsd"],
            None,
            "fake model emits no usage; no cost is invented",
        )
        json.dumps(result, ensure_ascii=False)

    def test_no_matching_source_is_refused_even_if_model_guesses(self) -> None:
        model = ScriptedNavigatorModel("refuse")
        result = run_agent("存在しない AWS 機能の次の手順は？", model)
        self.assertEqual(result["toolCalls"], ["search_official_sources"])
        self.assertEqual(result["citationStatus"], "refused")
        self.assertEqual(result["answer"], REFUSAL)
        self.assertNotIn("コンソール", result["answer"])


class AgentCoreEntryTests(OfflineSocketGuard):
    def test_entrypoint_uses_the_same_agent_contract_with_fake_model(self) -> None:
        os.environ["NAVIGATOR_FAKE_MODEL"] = "1"
        try:
            import agentcore_entry

            response = agentcore_entry.agent_invocation(
                {"prompt": "AgentCore Runtime のローカル確認方法は？"}, None
            )
            self.assertEqual(response["mode"], "fake")
            self.assertEqual(response["citationStatus"], "ok")
            self.assertIn("[S1]", response["result"])
            self.assertEqual(
                response["toolCalls"],
                ["search_official_sources", "get_capture_text"],
            )
            self.assertNotIn("error", response)

            invalid = agentcore_entry.agent_invocation({"prompt": " "}, None)
            self.assertIn("error", invalid)
            too_long = agentcore_entry.agent_invocation({"prompt": "x" * 2001}, None)
            self.assertIn("error", too_long)
        finally:
            os.environ.pop("NAVIGATOR_FAKE_MODEL", None)


@unittest.skipUnless(
    os.environ.get("NAVIGATOR_REAL_BEDROCK") == "1",
    "set NAVIGATOR_REAL_BEDROCK=1 to run the one real Bedrock proof",
)
class RealBedrockTests(unittest.TestCase):
    def test_one_strands_agent_invocation_through_bedrock(self) -> None:
        from agent import build_bedrock_model_from_env

        model = build_bedrock_model_from_env()
        result = run_agent(
            "AgentCore Runtime のデプロイとローカル確認方法を、公式ソース付きで教えてください。",
            model,
        )
        print("REAL_BEDROCK_RESULT " + json.dumps({
            "modelId": result["modelId"],
            "region": os.environ.get("NAVIGATOR_REGION", "us-west-2"),
            "toolCalls": result["toolCalls"],
            "citationStatus": result["citationStatus"],
            "citations": result["citations"],
            "usage": result["usage"],
            "latencyMs": result["latencyMs"],
            "estimatedBedrockCostUsd": result["estimatedBedrockCostUsd"],
            "answer": result["answer"],
        }, ensure_ascii=False))
        self.assertTrue(result["answer"])
        self.assertRegex(result["answer"], JAPANESE_RE)
        self.assertIn("search_official_sources", result["toolCalls"])
        self.assertIn(result["citationStatus"], {"ok", "warning"})
        self.assertLess(result["latencyMs"], 120_000)


if __name__ == "__main__":
    unittest.main()
