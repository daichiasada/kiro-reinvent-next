"""Offline tools for the T-041 Navigator prototype.

Tool contract (same names/arguments whether called directly or through Strands):
- search_official_sources(query: str) -> dict
- get_capture_text(captureId: str) -> dict

Both tools read only the synthetic JSON fixtures next to this file. They never
open a socket, call AWS, read user data, or mutate a file. `build_tools()` wraps
them with the Strands @tool decorator and records calls in a caller-owned log.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Callable

DATA_DIR = Path(__file__).resolve().parent / "data"
MAX_QUERY_CHARS = 500
MAX_RESULTS = 3


def _load_json(name: str) -> dict[str, Any]:
    with (DATA_DIR / name).open(encoding="utf-8") as handle:
        return json.load(handle)


def load_official_sources() -> list[dict[str, Any]]:
    payload = _load_json("official_sources.json")
    return list(payload["sources"])


def load_captures() -> list[dict[str, Any]]:
    payload = _load_json("captures.json")
    return list(payload["captures"])


def _terms(text: str) -> list[str]:
    return [term for term in re.split(r"[\s、。，,/]+|\b", text.casefold()) if len(term) >= 2]


def _score(source: dict[str, Any], query: str) -> int:
    haystack = " ".join(
        [
            source["id"],
            source["title"],
            source["publisher"],
            source["snippet"],
            " ".join(source.get("keywords", [])),
        ]
    ).casefold()
    # Unique terms: a repeated word must not make an unrelated snippet win.
    return sum(1 for term in set(_terms(query)) if term in haystack)


def search_official_sources_impl(query: str) -> dict[str, Any]:
    """Search bundled official AWS source snippets; return at most three hits."""
    if not isinstance(query, str) or not query.strip():
        return {"error": "query must be a non-empty string", "sources": []}
    if len(query) > MAX_QUERY_CHARS:
        return {"error": f"query must be at most {MAX_QUERY_CHARS} characters", "sources": []}

    ranked = sorted(
        ((_score(source, query), source) for source in load_official_sources()),
        key=lambda pair: (-pair[0], pair[1]["id"]),
    )
    hits = [source for score, source in ranked if score > 0][:MAX_RESULTS]
    results = [
        {
            "sourceId": source["id"],
            "title": source["title"],
            "url": source["url"],
            "publisher": source["publisher"],
            "snippet": source["snippet"],
            "citation": f"[{source['id']}] {source['title']} — {source['url']}",
        }
        for source in hits
    ]
    return {"query": query, "count": len(results), "sources": results}


def get_capture_text_impl(captureId: str) -> dict[str, Any]:
    """Return one synthetic capture by id; never reads a real user capture."""
    if not isinstance(captureId, str) or not captureId.strip():
        return {"error": "captureId must be a non-empty string"}
    for capture in load_captures():
        if capture["id"] == captureId:
            return {
                "captureId": capture["id"],
                "title": capture["title"],
                "text": capture["text"],
                "synthetic": True,
                "citation": f"[capture:{capture['id']}] {capture['title']}",
            }
    return {"error": "unknown captureId", "captureId": captureId}


def build_tools(log: list[dict[str, Any]]) -> list[Callable[..., dict[str, Any]]]:
    """Create the two Strands tools and append every call to `log`.

    Importing Strands is deliberately local: the pure implementations and the
    offline tests can run even if the SDK is not installed.
    """
    from strands import tool

    @tool
    def search_official_sources(query: str) -> dict:
        """Search the bundled official AWS source snippets for a hands-on answer.

        Use this before answering any AWS question. It returns sourceId, title,
        URL, and a short snippet for at most three official sources. Cite only
        these sourceIds and URLs. If sources is empty, say the answer cannot be
        confirmed instead of guessing.

        Args:
            query: Japanese or English keywords, for example "AgentCore Runtime ローカル".
        """
        result = search_official_sources_impl(query)
        log.append({"tool": "search_official_sources", "arguments": {"query": query}, "result": result})
        return result

    @tool
    def get_capture_text(captureId: str) -> dict:
        """Read one synthetic hands-on capture by its id (for example cap-001).

        Use this when the question refers to a captured screen or note. It
        returns only synthetic fixture text, never real user data. Cite the
        capture as [capture:<captureId>].

        Args:
            captureId: A bundled synthetic capture id such as cap-001.
        """
        result = get_capture_text_impl(captureId)
        log.append({"tool": "get_capture_text", "arguments": {"captureId": captureId}, "result": result})
        return result

    return [search_official_sources, get_capture_text]
