"""Tests for the meta-agent read-only tools and agent-tools loop (SP1).

Covers stock code normalization, args schema rejection, agent-tools block
extraction, and the two-round loop integration with a fake provider and a
fake registry (no real LLM, no real DB).

Run with:  cd backend && python -m pytest tests/test_meta_agent_tools.py -q
"""

import asyncio
import json

import pytest

from app.meta_agent.loop import (
    build_tool_result_content,
    extract_agent_tools,
    summarize_result,
    truncate_for_model,
    validate_tool_calls,
)
from app.meta_agent.tools import (
    REGISTRY,
    CountStockNewsArgs,
    ToolArgs,
    ToolContext,
    ToolSpec,
    normalize_stock_code,
)


# ---------------------------------------------------------------------------
# normalize_stock_code
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("600519", ("SH600519", "600519")),
        ("sh600519", ("SH600519", "600519")),
        ("SZ000001", ("SZ000001", "000001")),
        ("BJ430047", ("BJ430047", "430047")),
        (" 000858 ", ("SZ000858", "000858")),
    ],
)
def test_normalize_stock_code(raw, expected):
    """Bare codes gain SH/SZ prefixes; prefixed codes pass through uppercased."""
    assert normalize_stock_code(raw) == expected


def test_registry_has_read_and_write_tools():
    """Registry holds the SP1 read tools plus SP3 status read and write tools."""
    assert set(REGISTRY) == {
        "resolve_stock",
        "get_stock_overview",
        "count_stock_news",
        "list_stock_news",
        "get_sentiment_trend",
        "search_news",
        "get_news_detail",
        "get_realtime_quote",
        "get_kline",
        "get_targeted_crawl_status",
        "trigger_targeted_crawl",
        "trigger_realtime_crawl",
        "analyze_news_sentiment",
        "batch_analyze_stock_news",
        "start_quick_analysis",
    }
    read_names = {name for name, spec in REGISTRY.items() if spec.level == "read"}
    assert read_names == {
        "resolve_stock",
        "get_stock_overview",
        "count_stock_news",
        "list_stock_news",
        "get_sentiment_trend",
        "search_news",
        "get_news_detail",
        "get_realtime_quote",
        "get_kline",
        "get_targeted_crawl_status",
    }


# ---------------------------------------------------------------------------
# args schema
# ---------------------------------------------------------------------------


def test_count_stock_news_args_reject_unknown_field():
    """Unknown fields are rejected via extra=forbid."""
    with pytest.raises(Exception):
        CountStockNewsArgs.model_validate(
            {"stock_code": "SH600519", "unknown_field": 1}
        )


@pytest.mark.parametrize("days", [0, 366])
def test_count_stock_news_args_reject_out_of_range_days(days):
    """days must stay within 1..365."""
    with pytest.raises(Exception):
        CountStockNewsArgs.model_validate({"stock_code": "SH600519", "days": days})


def test_validate_tool_calls_rejects_bad_args_and_unknown_tool():
    """validate_tool_calls reports rejected entries instead of raising."""
    valid, rejected = validate_tool_calls(
        [
            {"name": "count_stock_news", "arguments": {"stock_code": "SH600519", "days": 999}},
            {"name": "no_such_tool", "arguments": {}},
            {"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}},
        ],
        REGISTRY,
    )
    assert [call.name for call in valid] == ["count_stock_news"]
    assert len(rejected) == 2
    assert rejected[1]["name"] == "no_such_tool"


# ---------------------------------------------------------------------------
# extract_agent_tools
# ---------------------------------------------------------------------------


def test_extract_agent_tools_normal_block():
    """A well-formed agent-tools block parses to a list."""
    text = (
        '我来查一下。\n```agent-tools\n'
        '[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n```'
    )
    parsed = extract_agent_tools(text)
    assert parsed == [
        {"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}
    ]


def test_extract_agent_tools_bad_json_returns_none():
    """Broken JSON after the marker yields None instead of raising."""
    assert extract_agent_tools("```agent-tools\n[{bad json]\n```") is None


def test_extract_agent_tools_absent_marker_returns_none():
    """Plain answers without the marker yield None."""
    assert extract_agent_tools("直接回答，没有工具块。") is None


def test_truncate_for_model_caps_strings_and_lists():
    """Long strings cap at 500 chars and lists at 20 items (contract C3)."""
    payload = {"blob": "x" * 900, "items": list(range(50))}
    text = truncate_for_model(payload)
    assert len(payload["blob"][:500]) == 500
    assert '"blob": "' + "x" * 500 + '"' in text
    assert "x" * 501 not in text.split('"items"')[0]
    decoded = json.loads(text)
    assert len(decoded["items"]) == 20


def test_build_tool_result_content_prefix():
    """Tool results fed back to the model carry the expected prefix."""
    content = build_tool_result_content(
        [{"name": "count_stock_news", "ok": True, "result": {"total_all": 2}}]
    )
    assert content.startswith("工具执行结果（JSON）：\n")


def test_summarize_result_failure_includes_error():
    """Failure summaries surface the error text for the SSE tool_result event."""
    summary = summarize_result(
        "count_stock_news", {"ok": False, "error": "boom happened"}
    )
    assert "boom happened" in summary


# ---------------------------------------------------------------------------
# loop integration with fake provider / fake registry
# ---------------------------------------------------------------------------


class _StubArgs(ToolArgs):
    """Stub tool arguments."""

    stock_code: str


async def _stub_count_handler(ctx, args):
    """Stub handler returning fixed counts."""
    return {"total_all": 2, "last_7d": 1}


async def _stub_failing_handler(ctx, args):
    """Stub handler that always fails."""
    raise RuntimeError("stub exploded")


def _fake_registry(handler):
    """Build a one-tool fake registry around the given handler."""
    return {
        "count_stock_news": ToolSpec(
            name="count_stock_news",
            description="stub counter",
            args_model=_StubArgs,
            handler=handler,
            level="read",
        )
    }


class _FakeProvider:
    """Fake LLM provider: round 1 requests tools, later rounds answer."""

    def __init__(self, final_text):
        self.final_text = final_text
        self.calls = 0
        self.seen_messages = []

    def stream(self, messages):
        self.calls += 1
        self.seen_messages.append([dict(item) for item in messages])
        if self.calls == 1:
            yield "我来查一下贵州茅台最近的新闻数量。\n"
            yield '```agent-tools\n[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n```'
        else:
            yield self.final_text


def _run_stream(provider, registry):
    """Drive generate_meta_agent_stream to completion and return SSE text."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def _collect():
        events = []
        async for event in generate_meta_agent_stream(
            "贵州茅台最近的新闻有多少条？",
            {"stockCode": "SH600519"},
            None,
            provider,
            db=None,
            tool_registry=registry,
        ):
            events.append(event)
        return events

    return asyncio.run(_collect())


def test_tool_loop_emits_tool_call_result_and_grounded_answer():
    """Two-round loop: tool_call -> tool_result -> chunk containing the real number."""
    provider = _FakeProvider("贵州茅台共有 2 条新闻，其中近7天 1 条。")
    events = _run_stream(provider, _fake_registry(_stub_count_handler))
    joined = "".join(events)

    assert "event: tool_call" in joined
    assert "event: tool_result" in joined
    assert '"name": "count_stock_news"' in joined
    assert "total=2" in summarize_result(
        "count_stock_news", {"ok": True, "result": {"total_all": 2, "last_7d": 1, "last_30d": 2, "window_count": 2}}
    )

    # chunk contents must never leak the raw agent-tools block
    chunk_texts = []
    for event in events:
        if event.startswith("event: chunk"):
            data_line = event.split("data: ", 1)[1]
            chunk_texts.append(json.loads(data_line)["content"])
    assert all("agent-tools" not in text for text in chunk_texts)
    assert "```agent-tools" not in joined

    # ordering: tool_call before tool_result before the final numeric chunk
    call_idx = joined.index("event: tool_call")
    result_idx = joined.index("event: tool_result")
    final_chunk_idx = joined.index("共有 2 条")
    assert call_idx < result_idx < final_chunk_idx
    assert "2" in "".join(chunk_texts)
    assert "event: complete" in joined

    # second provider call must have received the tool result as user content
    second_messages = provider.seen_messages[1]
    assert any(
        item["role"] == "user" and "工具执行结果" in item["content"]
        for item in second_messages
    )


def test_tool_loop_handler_failure_is_fed_back_and_answer_still_produced():
    """A raising handler yields tool_result ok=false and the loop still answers."""
    provider = _FakeProvider("工具执行失败，库里暂无足够数据。")
    events = _run_stream(provider, _fake_registry(_stub_failing_handler))
    joined = "".join(events)

    assert "event: tool_result" in joined
    assert '"ok": false' in joined
    assert "stub exploded" in joined
    assert "工具执行失败" in joined
    assert "event: complete" in joined
    # failure result must be fed back to the model on round 2
    second_messages = provider.seen_messages[1]
    assert any(
        item["role"] == "user" and "stub exploded" in item["content"]
        for item in second_messages
    )


def test_resolve_stock_falls_back_without_db():
    """resolve_stock with no DB session still resolves via fallback list."""
    spec = REGISTRY["resolve_stock"]
    result = asyncio.run(
        spec.handler(ToolContext(db=None), spec.args_model(keyword="茅台"))
    )
    assert result["candidates"] == [
        {"code": "SH600519", "name": "贵州茅台", "market": "SH"}
    ]


def test_stock_codes_filter_is_parenthesized_before_and_conditions():
    """OR filter must be parenthesized so later AND conditions apply to both sides."""
    from sqlalchemy import select

    from app.meta_agent.tools import _stock_codes_filter
    from app.models.news import News

    query = (
        select(News.id)
        .where(_stock_codes_filter("SH600519", "600519"))
        .where(News.sentiment_score.is_(None))
    )
    sql = str(query)
    assert "(stock_codes @>" in sql
    assert ") AND" in sql
