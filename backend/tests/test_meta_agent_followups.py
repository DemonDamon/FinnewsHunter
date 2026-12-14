"""Tests for stock follow-up actions and the daily kline summary tool.

Run with:  cd backend && python -m pytest tests/test_meta_agent_followups.py -q
"""

import asyncio
import json

import pytest
from pydantic import ValidationError

from app.meta_agent.followups import build_stock_followups, trace_entry
from app.meta_agent.loop import summarize_result
from app.meta_agent.tools import REGISTRY, ToolArgs, ToolContext, ToolSpec
from app.services.stock_data_service import stock_data_service


def _ids(actions):
    return [item["id"] for item in actions]


def test_quote_miss_still_offers_kline_link_and_next_steps():
    """The screenshot path: name resolves, realtime quote is empty."""
    trace = [
        {
            "name": "resolve_stock",
            "arguments": {"keyword": "彩讯科技"},
            "ok": True,
            "result": {"candidates": []},
        },
        {
            "name": "resolve_stock",
            "arguments": {"keyword": "彩讯"},
            "ok": True,
            "result": {
                "candidates": [
                    {"code": "SZ300634", "name": "彩讯股份", "market": "SZ"}
                ]
            },
        },
        {
            "name": "get_realtime_quote",
            "arguments": {"stock_code": "SZ300634"},
            "ok": True,
            "result": {"code": "SZ300634", "quote": None},
        },
    ]
    actions = build_stock_followups(trace)
    assert _ids(actions) == [
        "open_kline",
        "crawl_news",
        "analyze_sentiment",
        "pull_kline",
    ]
    assert all(item["code"] == "SZ300634" and item["name"] == "彩讯股份" for item in actions)
    assert actions[0]["kind"] == "open_stock"
    assert actions[1]["kind"] == "prompt"


def test_bare_code_normalizes_and_keeps_resolved_name():
    """A later bare code must not wipe the name from resolve_stock."""
    actions = build_stock_followups(
        [
            {
                "name": "resolve_stock",
                "arguments": {"keyword": "彩讯"},
                "ok": True,
                "result": {"candidates": [{"code": "300634", "name": "彩讯股份"}]},
            },
            {
                "name": "get_realtime_quote",
                "arguments": {"stock_code": "300634"},
                "ok": True,
                "result": {"quote": None},
            },
        ]
    )
    assert actions[0]["code"] == "SZ300634"
    assert actions[0]["name"] == "彩讯股份"


def test_ambiguous_candidates_only_offer_open_links():
    """Several matches do not guess a crawl or sentiment target."""
    actions = build_stock_followups(
        [
            {
                "name": "resolve_stock",
                "arguments": {"keyword": "科技"},
                "ok": True,
                "result": {
                    "candidates": [
                        {"code": "SZ300634", "name": "彩讯股份"},
                        {"code": "SH600519", "name": "贵州茅台"},
                    ]
                },
            }
        ]
    )
    assert _ids(actions) == ["open_kline", "open_kline"]
    assert [item["code"] for item in actions] == ["SZ300634", "SH600519"]
    assert all(item["kind"] == "open_stock" for item in actions)


def test_pending_or_finished_steps_are_omitted():
    """A crawl already awaiting confirm, or already done, is not offered again."""
    base = [
        {
            "name": "resolve_stock",
            "arguments": {"keyword": "彩讯"},
            "ok": True,
            "result": {"candidates": [{"code": "SZ300634", "name": "彩讯股份"}]},
        }
    ]
    pending = build_stock_followups(
        base
        + [
            trace_entry(
                {"name": "trigger_targeted_crawl", "arguments": {"stock_code": "SZ300634"}},
                {"ok": False, "result": {}},
            )
        ],
        pending_write_names={"trigger_targeted_crawl"},
    )
    assert "crawl_news" not in _ids(pending)
    assert pending[0]["name"] == "彩讯股份"

    done = build_stock_followups(
        base
        + [
            {
                "name": "trigger_targeted_crawl",
                "arguments": {"stock_code": "SZ300634"},
                "ok": True,
                "result": {"success": True, "task_id": 1, "message": "started"},
            },
            {
                "name": "get_kline",
                "arguments": {"stock_code": "SZ300634"},
                "ok": True,
                "result": {"bars": 60, "latest": {"close": 19.01}},
            },
        ]
    )
    assert _ids(done) == ["open_kline", "analyze_sentiment"]


def test_empty_kline_still_offers_a_retry():
    """bars=0 is not a finished price/volume step."""
    actions = build_stock_followups(
        [
            {
                "name": "get_kline",
                "arguments": {"stock_code": "SZ300634"},
                "ok": True,
                "result": {"bars": 0, "latest": None},
            }
        ]
    )
    assert "pull_kline" in _ids(actions)


def test_no_stock_yields_no_followups():
    assert build_stock_followups([]) == []
    assert (
        build_stock_followups(
            [
                {
                    "name": "search_news",
                    "arguments": {"keyword": "市场"},
                    "ok": True,
                    "result": {"news": []},
                }
            ]
        )
        == []
    )


def test_get_kline_returns_compact_summary_without_raw_bars(monkeypatch):
    """The model sees a summary, not the full bar series."""

    async def fake_get_kline(stock_code, period="daily", limit=90, adjust="qfq"):
        assert stock_code == "SZ300634"
        assert period == "daily"
        assert limit == 60
        assert adjust == "qfq"
        return [
            {
                "date": "2026-10-01",
                "open": 20,
                "high": 21,
                "low": 19,
                "close": 20,
                "volume": 1000,
                "change_percent": 0,
            },
            {
                "date": "2026-12-12",
                "open": 19.5,
                "high": 19.8,
                "low": 18.6,
                "close": 19.01,
                "volume": 2000,
                "change_percent": -2.56,
            },
        ]

    monkeypatch.setattr(stock_data_service, "get_kline_data", fake_get_kline)
    spec = REGISTRY["get_kline"]
    args = spec.args_model.model_validate({"stock_code": "300634"})
    result = asyncio.run(spec.handler(ToolContext(), args))
    assert result["code"] == "SZ300634"
    assert result["bars"] == 2
    assert result["latest"]["close"] == 19.01
    assert result["latest"]["change_percent"] == -2.56
    assert result["window_change_percent"] == -4.95
    assert result["avg_volume"] == 1500
    assert "series" not in result
    assert summarize_result("get_kline", {"ok": True, "result": result}) == (
        "get_kline: bars=2, close=19.01, change_percent=-2.56"
    )


def test_get_kline_empty_is_explicit(monkeypatch):
    async def empty(*_args, **_kwargs):
        return []

    monkeypatch.setattr(stock_data_service, "get_kline_data", empty)
    spec = REGISTRY["get_kline"]
    args = spec.args_model.model_validate({"stock_code": "SZ300634", "limit": 60})
    result = asyncio.run(spec.handler(ToolContext(), args))
    assert result["bars"] == 0
    assert result["latest"] is None
    assert summarize_result("get_kline", {"ok": True, "result": result}) == "get_kline: no kline"


def test_get_kline_rejects_limit_out_of_range():
    with pytest.raises(ValidationError):
        REGISTRY["get_kline"].args_model.model_validate(
            {"stock_code": "SZ300634", "limit": 4}
        )


class _StubArgs(ToolArgs):
    stock_code: str


class _ScriptedProvider:
    def __init__(self, texts):
        self.texts = texts
        self.calls = 0

    def stream(self, messages):
        idx = self.calls
        self.calls += 1
        yield self.texts[min(idx, len(self.texts) - 1)]


def _parse_events(events):
    parsed = []
    for event in events:
        lines = event.strip().splitlines()
        event_type = lines[0].split(": ", 1)[1]
        data = json.loads(lines[1].split(": ", 1)[1])
        parsed.append((event_type, data))
    return parsed


def test_stream_emits_followups_before_complete():
    """A stock tool turn publishes followups, and complete stays last."""
    from app.api.v1.agents import generate_meta_agent_stream

    async def handler(ctx, args):
        return {"total_all": 2, "last_7d": 1, "last_30d": 2, "window_count": 2}

    registry = {
        "count_stock_news": ToolSpec(
            name="count_stock_news",
            description="stub",
            args_model=_StubArgs,
            handler=handler,
            level="read",
        )
    }
    provider = _ScriptedProvider(
        [
            '我先查新闻数量。\n```agent-tools\n[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519"}}]\n```',
            "贵州茅台近 30 天有 2 条新闻。",
        ]
    )

    async def collect():
        events = []
        async for event in generate_meta_agent_stream(
            "贵州茅台最近新闻有多少？",
            {},
            None,
            provider,
            db=None,
            tool_registry=registry,
        ):
            events.append(event)
        return events

    parsed = _parse_events(asyncio.run(collect()))
    followups = [data for kind, data in parsed if kind == "followups"]
    assert len(followups) == 1
    assert _ids(followups[0]["actions"])[0] == "open_kline"
    assert followups[0]["actions"][0]["code"] == "SH600519"
    assert parsed[-1][0] == "complete"
