"""Citation and refusal guard for Navigator answers (requirement R6).

The model is instructed to cite sources, but instructions alone are not a
control. This guard uses the actual tool calls made during the run:

- no tool returned evidence  -> replace the answer with a Japanese refusal;
- evidence exists, no citation -> append a Japanese warning;
- at least one citation      -> keep the answer and report the citations.
"""

from __future__ import annotations

import re
from typing import Any

CITATION_RE = re.compile(r"\[S\d+\]|\[capture:[A-Za-z0-9_-]+\]")
REFUSAL = (
    "申し訳ありません。提供された公式ソースとキャプチャでは確認できないため、"
    "推測では回答できません。"
)
WARNING = "⚠️ 警告: 出典が確認できません。この回答は根拠のない可能性があります。"


def collect_evidence(tool_log: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Collect citations only from successful tool results in this run."""
    evidence: list[dict[str, str]] = []
    seen: set[str] = set()
    for entry in tool_log:
        result = entry.get("result", {})
        if not isinstance(result, dict):
            continue
        for source in result.get("sources", []) or []:
            source_id = source.get("sourceId")
            if source_id and source_id not in seen:
                seen.add(source_id)
                evidence.append(
                    {
                        "id": source_id,
                        "title": str(source.get("title", "")),
                        "url": str(source.get("url", "")),
                    }
                )
        capture_id = result.get("captureId")
        if capture_id and "text" in result:
            key = f"capture:{capture_id}"
            if key not in seen:
                seen.add(key)
                evidence.append(
                    {
                        "id": key,
                        "title": str(result.get("title", "")),
                        "url": "",
                    }
                )
    return evidence


def enforce_citations(answer: str, evidence: list[dict[str, str]]) -> dict[str, Any]:
    """Apply the refusal/warning policy and return the guarded result."""
    citations = CITATION_RE.findall(answer or "")
    if not evidence:
        return {
            "answer": REFUSAL,
            "citationStatus": "refused",
            "citations": [],
            "evidence": [],
        }
    evidence_ids = {item["id"] for item in evidence}
    valid_citations = [
        marker for marker in citations if marker.strip("[]") in evidence_ids
    ]
    if not valid_citations:
        return {
            "answer": f"{answer}\n\n{WARNING}",
            "citationStatus": "warning",
            "citations": [],
            "evidence": evidence,
        }
    return {
        "answer": answer,
        "citationStatus": "ok",
        "citations": valid_citations,
        "evidence": evidence,
    }
