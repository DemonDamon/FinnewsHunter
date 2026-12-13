"""Tests for meta-agent write tools and the two-step confirmation gate (SP3).

Covers: unconfirmed writes are not executed, confirmed writes execute and
feed results back, mixed read+write rounds execute reads first, illegal
confirmed items fail soft, batch schema limits, and the pure split helper.
All handlers and LLM providers are fakes; no real crawl/analysis is triggered.

Run with:  cd backend && python -m pytest tests/test_meta_agent_write_tools.py -q

Author: Damon Li
"""

import asyncio
import json
from types import SimpleNamespace

import pytest

from app.meta_agent.loop import (
    build_confirm_payload,
    collect_provider_text,
    split_calls_by_level,
)
from app.meta_agent.tools import (
    REGISTRY,
    BatchAnalyzeStockNewsArgs,
    ToolArgs,
    ToolContext,
    ToolSpec,
    TriggerRealtimeCrawlArgs,
    _trigger_realtime_crawl,
    normalize_stock_code,
)


class _StubArgs(ToolArgs):
    """Stub tool arguments."""

    stock_code: str


def _counting_handler(counter, payload):
    """Build a stub handler that records each invocation."""

    async def _handler(ctx, args):
        counter.append(args)
        return dict(payload)

    return _handler


def _fake_registry(read_handler=None, write_handler=None):
    """Build a fake registry with one read and one write stub tool."""
    registry = {}
    if read_handler is not None:
        registry["count_stock_news"] = ToolSpec(
            name="count_stock_news",
            description="stub reader",
            args_model=_StubArgs,
            handler=read_handler,
            level="read",
        )
    if write_handler is not None:
        registry["trigger_targeted_crawl"] = ToolSpec(
            name="trigger_targeted_crawl",
            description="stub writer",
            args_model=_StubArgs,
            handler=write_handler,
            level="write",
        )
    return registry


class _ScriptedProvider:
    """Fake LLM provider replaying one scripted text per call."""

    def __init__(self, texts):
        self.texts = texts
        self.calls = 0
        self.seen_messages = []

    def stream(self, messages):
        idx = self.calls
        self.calls += 1
        self.seen_messages.append([dict(item) for item in messages])
        yield self.texts[min(idx, len(self.texts) - 1)]


def _parse_events(events):
    """Parse raw SSE strings into (event_type, data_dict) pairs."""
    parsed = []
    for event in events:
        lines = event.strip().splitlines()
        event_type = lines[0].split(": ", 1)[1]
        data = json.loads(lines[1].split(": ", 1)[1])
        parsed.append((event_type, data))
    return parsed


def _run_stream(provider, registry, confirmed_tool_calls=None, message="帮我触发定向爬取"):
    """Drive generate_meta_agent_stream to completion and return SSE events."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def _collect():
        events = []
        async for event in generate_meta_agent_stream(
            message,
            {"stockCode": "SH600519"},
            None,
            provider,
            db=None,
            tool_registry=registry,
            confirmed_tool_calls=confirmed_tool_calls,
        ):
            events.append(event)
        return events

    return asyncio.run(_collect())


def _event_index(events, event_type, name=None):
    """Return the first index of an SSE event, optionally matching data name."""
    for idx, (kind, data) in enumerate(events):
        if kind == event_type and (name is None or data.get("name") == name):
            return idx
    raise AssertionError(f"event {event_type} name={name} not found")


WRITE_BLOCK = (
    '我来触发定向爬取。\n```agent-tools\n'
    '[{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}]\n```'
)


def test_unconfirmed_write_is_not_executed_and_emits_confirm_required():
    """Write without confirmation: handler zero calls, confirm_required + pending_confirm."""
    counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(counter, {"success": True, "task_id": 1})
    )
    provider = _ScriptedProvider([WRITE_BLOCK, "不应到达的回答"])
    events = _run_stream(provider, registry)
    parsed = _parse_events(events)
    joined = "".join(events)

    assert counter == []
    assert provider.calls == 1
    assert "event: confirm_required" in joined
    confirm_data = next(data for kind, data in parsed if kind == "confirm_required")
    assert confirm_data["calls"] == [
        {
            "id": "t0-0",
            "name": "trigger_targeted_crawl",
            "arguments": {"stock_code": "SH600519"},
            "level": "write",
        }
    ]
    complete_data = [data for kind, data in parsed if kind == "complete"][-1]
    assert complete_data == {"success": True, "pending_confirm": True}
    # The write tool_call card must not be presented as executed.
    assert all(kind != "tool_result" for kind, _ in parsed)


def test_write_only_without_preamble_emits_confirm_sentence():
    """Write-only round without preamble still tells the user confirmation is needed."""
    counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(counter, {"success": True})
    )
    block_only = (
        '```agent-tools\n[{"name": "trigger_targeted_crawl", '
        '\"arguments\": {\"stock_code\": \"SH600519\"}}]\n```'
    )
    provider = _ScriptedProvider([block_only])
    events = _run_stream(provider, registry)
    joined = "".join(events)

    assert counter == []
    assert "这一步需要你先确认，我不会自动执行。" in joined
    assert "event: confirm_required" in joined


def test_confirmed_write_executes_and_result_is_fed_back():
    """Confirmed write: handler runs once, tool_result emitted, answer produced."""
    counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(
            counter,
            {"success": True, "task_id": 42, "message": "定向爬取任务已启动"},
        )
    )
    provider = _ScriptedProvider(["爬取任务已启动，任务 ID 是 42。"])
    events = _run_stream(
        provider,
        registry,
        confirmed_tool_calls=[
            {"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}
        ],
        message="确认执行：触发定向爬取",
    )
    parsed = _parse_events(events)

    assert len(counter) == 1
    tool_call = next(data for kind, data in parsed if kind == "tool_call")
    assert tool_call["id"] == "tc-0"
    assert tool_call["name"] == "trigger_targeted_crawl"
    tool_result = next(data for kind, data in parsed if kind == "tool_result")
    assert tool_result["id"] == "tc-0"
    assert tool_result["ok"] is True
    assert "task_id=42" in tool_result["summary"]
    complete_data = [data for kind, data in parsed if kind == "complete"][-1]
    assert complete_data == {"success": True}
    assert "爬取任务已启动" in "".join(events)
    # Confirmed result is injected before the first LLM call.
    first_messages = provider.seen_messages[0]
    assert any(
        "用户已确认执行以下工具" in item["content"] and "42" in item["content"]
        for item in first_messages
        if item["role"] == "user"
    )


def test_mixed_read_write_round_executes_read_before_confirm():
    """Same round read+write: read executes, its result precedes confirm_required."""
    read_counter = []
    write_counter = []
    registry = _fake_registry(
        read_handler=_counting_handler(
            read_counter, {"total_all": 2, "last_7d": 1, "last_30d": 2, "window_count": 2}
        ),
        write_handler=_counting_handler(write_counter, {"success": True}),
    )
    mixed_block = (
        "我先查一下数量，再准备触发爬取。\n```agent-tools\n"
        '[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}, '
        '{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}]\n```'
    )
    provider = _ScriptedProvider([mixed_block, "不应到达的回答"])
    events = _run_stream(provider, registry)
    parsed = _parse_events(events)

    assert len(read_counter) == 1
    assert write_counter == []
    assert _event_index(parsed, "tool_result", "count_stock_news") < _event_index(
        parsed, "confirm_required"
    )
    assert all(
        not (kind == "tool_result" and data.get("name") == "trigger_targeted_crawl")
        for kind, data in parsed
    )
    confirm_data = next(data for kind, data in parsed if kind == "confirm_required")
    assert [call["name"] for call in confirm_data["calls"]] == ["trigger_targeted_crawl"]


def test_illegal_confirmed_tool_fails_soft_without_execution_or_500():
    """Unknown confirmed tool: ok=false fed back, no handler call, no error event."""
    counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(counter, {"success": True})
    )
    provider = _ScriptedProvider(["该工具不存在，无法执行。"])
    events = _run_stream(
        provider,
        registry,
        confirmed_tool_calls=[{"name": "no_such_tool", "arguments": {}}],
        message="确认执行：不存在的工具",
    )
    parsed = _parse_events(events)

    assert counter == []
    assert all(kind != "error" for kind, _ in parsed)
    assert parsed[-1][0] == "complete"
    first_messages = provider.seen_messages[0]
    fed_back = "\n".join(
        item["content"] for item in first_messages if item["role"] == "user"
    )
    assert "用户已确认执行以下工具" in fed_back
    assert '"ok": false' in fed_back
    assert "no_such_tool" in fed_back


def test_batch_schema_limit_bounds_and_default():
    """batch_analyze_stock_news: limit=21 rejected, default limit is 5."""
    with pytest.raises(Exception):
        BatchAnalyzeStockNewsArgs.model_validate(
            {"stock_code": "SH600519", "limit": 21}
        )
    args = BatchAnalyzeStockNewsArgs.model_validate({"stock_code": "SH600519"})
    assert args.limit == 5
    assert args.only_unanalyzed is True
    assert (
        BatchAnalyzeStockNewsArgs.model_validate(
            {"stock_code": "SH600519", "limit": 20}
        ).limit
        == 20
    )


def test_split_calls_by_level_pure_function():
    """split_calls_by_level partitions by level preserving order; payload shape."""
    calls = [
        SimpleNamespace(id="t0-0", name="count_stock_news", arguments={}, level="read"),
        SimpleNamespace(
            id="t0-1",
            name="trigger_targeted_crawl",
            arguments={"stock_code": "SH600519"},
            level="write",
        ),
        SimpleNamespace(id="t0-2", name="search_news", arguments={}, level="read"),
        SimpleNamespace(
            id="t0-3", name="trigger_realtime_crawl", arguments={}, level="write"
        ),
    ]
    read_calls, write_calls = split_calls_by_level(calls)
    assert [call.name for call in read_calls] == ["count_stock_news", "search_news"]
    assert [call.name for call in write_calls] == [
        "trigger_targeted_crawl",
        "trigger_realtime_crawl",
    ]
    assert build_confirm_payload(write_calls) == {
        "pending_actions": [],
        "calls": [
            {
                "id": "t0-1",
                "name": "trigger_targeted_crawl",
                "arguments": {"stock_code": "SH600519"},
                "level": "write",
            },
            {
                "id": "t0-3",
                "name": "trigger_realtime_crawl",
                "arguments": {},
                "level": "write",
            },
        ]
    }
    # Dict-shaped calls are supported too.
    read_dicts, write_dicts = split_calls_by_level(
        [{"name": "a", "level": "write", "id": "x", "arguments": {}}]
    )
    assert read_dicts == []
    assert len(write_dicts) == 1


def test_real_registry_registers_write_tools_and_status_read():
    """Real registry: five write tools plus the targeted-crawl status read tool."""
    write_names = {
        name for name, spec in REGISTRY.items() if spec.level == "write"
    }
    assert write_names == {
        "trigger_targeted_crawl",
        "trigger_realtime_crawl",
        "analyze_news_sentiment",
        "batch_analyze_stock_news",
        "start_quick_analysis",
    }
    assert REGISTRY["get_targeted_crawl_status"].level == "read"
    assert normalize_stock_code("600519") == ("SH600519", "600519")


def test_trigger_realtime_crawl_uses_isolated_enqueue_point(monkeypatch):
    """Realtime crawl handler delegates delivery to _enqueue_realtime_crawl."""
    seen = {}

    def _fake_enqueue(source, force_refresh):
        seen["source"] = source
        seen["force_refresh"] = force_refresh
        return "fake-celery-id"

    monkeypatch.setattr(
        "app.meta_agent.tools._enqueue_realtime_crawl", _fake_enqueue
    )
    result = asyncio.run(
        _trigger_realtime_crawl(
            ToolContext(db=None),
            TriggerRealtimeCrawlArgs(source="sina", force_refresh=True),
        )
    )
    assert result == {"celery_task_id": "fake-celery-id", "source": "sina"}
    assert seen == {"source": "sina", "force_refresh": True}
    defaults = TriggerRealtimeCrawlArgs.model_validate({})
    assert defaults.source == "sina"
    assert defaults.force_refresh is False


def test_collect_provider_text_joins_chunks():
    """collect_provider_text concatenates provider stream chunks."""

    class _Provider:
        def stream(self, messages):
            yield "ab"
            yield "cd"

    assert collect_provider_text(_Provider(), []) == "abcd"


def test_confirmed_tool_call_model_forbids_extra_fields():
    """ConfirmedToolCall and request model reject unknown fields."""
    from app.api.v1.agents import ConfirmedToolCall, MetaAgentChatRequest

    with pytest.raises(Exception):
        ConfirmedToolCall.model_validate(
            {"name": "trigger_targeted_crawl", "arguments": {}, "extra": 1}
        )
    request = MetaAgentChatRequest.model_validate(
        {
            "message": "确认执行：触发定向爬取",
            "confirmed_tool_calls": [
                {
                    "name": "trigger_targeted_crawl",
                    "arguments": {"stock_code": "SH600519"},
                }
            ],
        }
    )
    assert request.confirmed_tool_calls[0].name == "trigger_targeted_crawl"
    assert MetaAgentChatRequest.model_validate({"message": "你好"}).confirmed_tool_calls is None
