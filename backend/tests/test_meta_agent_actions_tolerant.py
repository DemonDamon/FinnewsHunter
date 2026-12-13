"""Tests for tolerant meta agent-actions parsing and preamble stripping.

Covers bare/json fences on the final turn, the standard agent-actions
marker regression, preamble leaks on read and write-confirm rounds, and
ordinary JSON blocks staying untouched. All LLM providers and handlers
are fakes; no real LLM, DB, or write tool is invoked.

Run with:
  cd backend && python -m pytest tests/test_meta_agent_actions_tolerant.py -q

Author: Damon Li
"""

import asyncio
import json

from app.meta_agent.tools import ToolArgs, ToolSpec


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
    """Build a fake registry with optional read/write stub tools."""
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


def _run_stream(provider, registry):
    """Drive generate_meta_agent_stream to completion and return SSE events."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def _collect():
        events = []
        async for event in generate_meta_agent_stream(
            "先打开分析页，再批量情感分析",
            {"stockCode": "SH600519"},
            None,
            provider,
            db=None,
            tool_registry=registry,
        ):
            events.append(event)
        return events

    return asyncio.run(_collect())


def _chunk_texts(parsed):
    return [data["content"] for kind, data in parsed if kind == "chunk"]


def _actions_events(parsed):
    return [data for kind, data in parsed if kind == "actions"]


def test_bare_fence_final_turn_extracts_open_stock_without_leaking():
    """AC-1: bare fence with open_stock actions on final turn."""
    counter = []
    registry = _fake_registry(
        read_handler=_counting_handler(counter, {"total_all": 2})
    )
    final_text = (
        "我来为你打开贵州茅台的分析页。\n"
        "```\n"
        '[{"type": "open_stock", "code": "SH600519"}]\n'
        "```"
    )
    provider = _ScriptedProvider([final_text])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)

    actions = _actions_events(parsed)
    assert len(actions) == 1
    assert actions[0]["actions"] == [{"type": "open_stock", "code": "SH600519"}]
    assert all("open_stock" not in chunk for chunk in chunks)
    assert all("```" not in chunk for chunk in chunks)
    assert any("打开贵州茅台" in chunk for chunk in chunks)


def test_json_fence_final_turn_extracts_navigate_without_leaking():
    """AC-2: json fence with navigate action on final turn."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    final_text = (
        "我来为你跳转到设置页。\n"
        "```json\n"
        '[{"type": "navigate", "path": "/settings"}]\n'
        "```"
    )
    provider = _ScriptedProvider([final_text])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)

    actions = _actions_events(parsed)
    assert len(actions) == 1
    assert actions[0]["actions"] == [{"type": "navigate", "path": "/settings"}]
    assert all("navigate" not in chunk for chunk in chunks)
    assert all("```" not in chunk for chunk in chunks)


def test_standard_agent_actions_marker_still_works():
    """AC-3: standard agent-actions fence regression (set_theme)."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    final_text = (
        "我来为你切换到深色主题。\n"
        "```agent-actions\n"
        '[{"type": "set_theme", "mode": "dark"}]\n'
        "```"
    )
    provider = _ScriptedProvider([final_text])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)

    actions = _actions_events(parsed)
    assert len(actions) == 1
    assert actions[0]["actions"] == [{"type": "set_theme", "mode": "dark"}]
    assert all("set_theme" not in chunk for chunk in chunks)
    assert all("agent-actions" not in chunk for chunk in chunks)
    assert any("深色主题" in chunk for chunk in chunks)


def test_preamble_leak_read_round_is_stripped_and_loop_continues():
    """AC-4: agent-actions block in tool-round preamble is stripped."""
    counter = []
    registry = _fake_registry(
        read_handler=_counting_handler(
            counter, {"total_all": 2, "last_7d": 1, "last_30d": 2, "window_count": 2}
        )
    )
    first_text = (
        "我来查一下贵州茅台最近的新闻数量。\n"
        "```agent-actions\n"
        '[{"type": "open_stock", "code": "SH600519"}]\n'
        "```\n"
        "```agent-tools\n"
        '[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    provider = _ScriptedProvider([first_text, "贵州茅台共有 2 条新闻。"])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)
    kinds = [kind for kind, _ in parsed]

    assert "tool_call" in kinds
    assert "tool_result" in kinds
    assert len(counter) == 1
    assert any("共有 2 条" in chunk for chunk in chunks)
    assert all("open_stock" not in chunk for chunk in chunks)
    assert all("agent-actions" not in chunk for chunk in chunks)
    # The stripped preamble is also what gets fed back as assistant history.
    second_messages = provider.seen_messages[1]
    assistant_contents = [
        item["content"] for item in second_messages if item["role"] == "assistant"
    ]
    assert assistant_contents
    assert all("open_stock" not in content for content in assistant_contents)
    assert all("agent-actions" not in content for content in assistant_contents)


def test_preamble_leak_write_confirm_round_is_stripped_and_not_executed():
    """AC-5: agent-actions block before a write tool_call is stripped at the confirm gate."""
    write_counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(write_counter, {"success": True})
    )
    first_text = (
        "我来为你触发定向爬取，并打开分析页。\n"
        "```agent-actions\n"
        '[{"type": "open_stock", "code": "SH600519"}]\n'
        "```\n"
        "```agent-tools\n"
        '[{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    provider = _ScriptedProvider([first_text, "不应到达的回答"])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)
    kinds = [kind for kind, _ in parsed]

    assert "confirm_required" in kinds
    assert write_counter == []
    assert all("open_stock" not in chunk for chunk in chunks)
    assert all("agent-actions" not in chunk for chunk in chunks)
    assert all('"type"' not in chunk for chunk in chunks)
    complete_data = [data for kind, data in parsed if kind == "complete"][-1]
    assert complete_data == {"success": True, "pending_confirm": True}


def test_ordinary_json_block_is_not_stripped():
    """AC-6: ordinary JSON code block yields no actions and stays in chunks."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    final_text = '示例数据如下：\n```json\n{"hello": 1}\n```'
    provider = _ScriptedProvider([final_text])
    parsed = _parse_events(_run_stream(provider, registry))
    chunks = _chunk_texts(parsed)

    assert _actions_events(parsed) == []
    joined_chunks = "".join(chunks)
    assert '{"hello": 1}' in joined_chunks
    assert "```json" in joined_chunks


def test_preamble_actions_are_held_and_executed_at_final():
    """AC-8: actions stripped from a tool-round preamble still execute at the end."""
    counter = []
    registry = _fake_registry(
        read_handler=_counting_handler(counter, {"total_all": 2})
    )
    first_text = (
        "先打开贵州茅台的分析页。\n"
        "```agent-actions\n"
        '[{"type": "open_stock", "code": "SH600519"}]\n'
        "```\n"
        "```agent-tools\n"
        '[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    provider = _ScriptedProvider([first_text, "贵州茅台共有 2 条新闻。"])
    parsed = _parse_events(_run_stream(provider, registry))
    actions = _actions_events(parsed)

    assert len(actions) == 1
    assert actions[0]["actions"] == [{"type": "open_stock", "code": "SH600519"}]
    assert all("open_stock" not in chunk for chunk in _chunk_texts(parsed))


def _run_stream_with_context(provider, registry, context):
    """Drive the stream with an explicit context dict (pendingUiActions carry)."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def _collect():
        events = []
        async for event in generate_meta_agent_stream(
            "确认执行：批量情感分析",
            context,
            None,
            provider,
            db=None,
            tool_registry=registry,
        ):
            events.append(event)
        return events

    return asyncio.run(_collect())


def test_context_pending_ui_actions_execute_at_final():
    """AC-9: pendingUiActions carried in context execute even if final text omits them."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    provider = _ScriptedProvider(["批量情感分析已完成。"])
    parsed = _parse_events(
        _run_stream_with_context(
            provider,
            registry,
            {
                "stockCode": "SH600519",
                "pendingUiActions": [{"type": "open_stock", "code": "SH600519"}],
            },
        )
    )
    actions = _actions_events(parsed)
    assert len(actions) == 1
    assert actions[0]["actions"] == [{"type": "open_stock", "code": "SH600519"}]


def test_confirm_payload_carries_preamble_actions():
    """AC-10: confirm_required payload carries stripped preamble actions for carry-back."""
    registry = _fake_registry(
        write_handler=_counting_handler([], {"success": True})
    )
    first_text = (
        "先触发爬取，并打开分析页。\n"
        "```agent-actions\n"
        '[{"type": "open_stock", "code": "SH600519"}]\n'
        "```\n"
        "```agent-tools\n"
        '[{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    provider = _ScriptedProvider([first_text, "不应到达"])
    parsed = _parse_events(_run_stream(provider, registry))
    confirm_data = [data for kind, data in parsed if kind == "confirm_required"]
    assert len(confirm_data) == 1
    assert confirm_data[0]["pending_actions"] == [
        {"type": "open_stock", "code": "SH600519"}
    ]


def _run_confirmed_stream(provider, registry, confirmed_tool_calls):
    """Drive the stream with confirmed tool calls (confirmed pre-execution path)."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def _collect():
        events = []
        async for event in generate_meta_agent_stream(
            "确认执行：触发定向爬取",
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


def test_announcement_without_tool_call_is_repaired_to_confirm_gate():
    """AC-1 (announce-repair): announcement-only round is repaired into a write call."""
    read_counter = []
    write_counter = []
    registry = _fake_registry(
        read_handler=_counting_handler(
            read_counter, {"total_all": 2, "last_7d": 1, "last_30d": 2, "window_count": 2}
        ),
        write_handler=_counting_handler(write_counter, {"success": True}),
    )
    first_text = (
        "我来查一下贵州茅台的新闻情况。\n"
        "```agent-tools\n"
        '[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    announcement_text = "现在发起批量分析未分析新闻。"
    write_text = (
        "我来为你发起批量分析，需要你确认。\n"
        "```agent-tools\n"
        '[{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}]\n'
        "```"
    )
    provider = _ScriptedProvider([first_text, announcement_text, write_text])
    parsed = _parse_events(_run_stream(provider, registry))
    kinds = [kind for kind, _ in parsed]
    chunks = _chunk_texts(parsed)

    assert len(read_counter) == 1
    assert write_counter == []
    assert provider.calls == 3
    assert "confirm_required" in kinds
    assert all(announcement_text not in chunk for chunk in chunks)
    assert all("```" not in chunk for chunk in chunks)
    third_messages = provider.seen_messages[2]
    assert any(
        "只用正文宣布了写操作" in item["content"] for item in third_messages
    )


def test_completed_report_is_not_repaired():
    """AC-2 (announce-repair): completion report is emitted verbatim, no repair."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    provider = _ScriptedProvider(["批量情感分析已完成，成功 2 条。"])
    parsed = _parse_events(_run_stream(provider, registry))
    kinds = [kind for kind, _ in parsed]
    chunks = _chunk_texts(parsed)

    assert provider.calls == 1
    assert "confirm_required" not in kinds
    assert any("批量情感分析已完成，成功 2 条。" in chunk for chunk in chunks)


def test_question_form_inquiry_is_not_repaired():
    """AC-3 (announce-repair): question-form inquiry is emitted verbatim, no repair."""
    registry = _fake_registry(
        read_handler=_counting_handler([], {"total_all": 2})
    )
    provider = _ScriptedProvider(["需要我执行批量情感分析吗？"])
    parsed = _parse_events(_run_stream(provider, registry))
    kinds = [kind for kind, _ in parsed]
    chunks = _chunk_texts(parsed)

    assert provider.calls == 1
    assert "confirm_required" not in kinds
    assert any("需要我执行批量情感分析吗？" in chunk for chunk in chunks)


def test_announcement_after_confirmed_write_executed_is_not_repaired():
    """AC-4 (announce-repair): announcement after a confirmed write is emitted directly."""
    write_counter = []
    registry = _fake_registry(
        write_handler=_counting_handler(write_counter, {"success": True, "task_id": 7})
    )
    provider = _ScriptedProvider(["现在发起批量分析未分析新闻。"])
    parsed = _parse_events(
        _run_confirmed_stream(
            provider,
            registry,
            [{"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SH600519"}}],
        )
    )
    kinds = [kind for kind, _ in parsed]
    chunks = _chunk_texts(parsed)

    assert len(write_counter) == 1
    assert provider.calls == 1
    assert "confirm_required" not in kinds
    assert any("现在发起批量分析未分析新闻。" in chunk for chunk in chunks)
