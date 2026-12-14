#!/usr/bin/env python3
"""Stock follow-up actions for the meta-agent drawer.

When a turn lands on one stock, the UI shows a link to the K-line page
and recommended next steps. This module builds that payload from tool
traces so it does not depend on the model emitting agent-actions.

Author: Damon Li
"""

from typing import Any

from app.meta_agent.tools import normalize_stock_code

_CRAWL_TOOL = "trigger_targeted_crawl"
_SENTIMENT_TOOL = "batch_analyze_stock_news"
_KLINE_TOOL = "get_kline"


def trace_entry(call: Any, res: Any) -> dict:
    """Normalize one executed call plus its result dict into a trace row."""
    if isinstance(call, dict):
        name = call.get("name")
        arguments = call.get("arguments") or {}
    else:
        name = getattr(call, "name", None)
        arguments = getattr(call, "arguments", None) or {}
    result = res.get("result") if isinstance(res, dict) else None
    return {
        "name": name,
        "arguments": arguments if isinstance(arguments, dict) else {},
        "ok": bool(res.get("ok")) if isinstance(res, dict) else False,
        "result": result if isinstance(result, dict) else {},
    }


def _arg_code(arguments: dict) -> str | None:
    raw = arguments.get("stock_code", arguments.get("stockCode"))
    if not isinstance(raw, str) or not raw.strip():
        return None
    full, _short = normalize_stock_code(raw)
    if not full.startswith(("SH", "SZ", "BJ")) or not full[2:].isdigit():
        return None
    return full


def _candidates(result: dict) -> list[dict]:
    raw = result.get("candidates")
    if not isinstance(raw, list):
        return []
    found: list[dict] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        code = _arg_code({"stock_code": item.get("code")})
        if not code:
            continue
        name = item.get("name")
        found.append({"code": code, "name": name.strip() if isinstance(name, str) else ""})
    return found


def _action(action_id: str, kind: str, code: str, name: str) -> dict:
    return {"id": action_id, "kind": kind, "code": code, "name": name}


def build_stock_followups(
    trace: list[dict] | None,
    *,
    pending_write_names: set[str] | None = None,
) -> list[dict]:
    """Build open-kline and next-step actions from this turn's tool trace.

    A single resolved stock yields the K-line link plus crawl, sentiment,
    and price/volume prompts. Several unresolved candidates yield only
    open-kline links. A step already running or already finished this turn
    is omitted.
    """
    pending = set(pending_write_names or [])
    focus_code = ""
    focus_name = ""
    ambiguous: list[dict] = []
    executed_ok: set[str] = set()
    kline_has_bars = False

    for item in trace or []:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        ok = bool(item.get("ok"))
        arguments = item.get("arguments") if isinstance(item.get("arguments"), dict) else {}
        result = item.get("result") if isinstance(item.get("result"), dict) else {}
        if ok and isinstance(name, str):
            executed_ok.add(name)
        if name == _KLINE_TOOL and ok:
            bars = result.get("bars")
            if isinstance(bars, int) and bars > 0:
                kline_has_bars = True
        if name == "resolve_stock" and ok:
            candidates = _candidates(result)
            if len(candidates) == 1:
                focus_code = candidates[0]["code"]
                focus_name = candidates[0]["name"]
                ambiguous = []
            elif len(candidates) > 1 and not focus_code:
                ambiguous = candidates[:3]
        code = _arg_code(arguments)
        if code:
            if code != focus_code:
                focus_name = ""
            focus_code = code
            ambiguous = []
            result_name = result.get("name")
            if isinstance(result_name, str) and result_name.strip():
                focus_name = result_name.strip()

    if not focus_code and len(ambiguous) > 1:
        return [
            _action("open_kline", "open_stock", item["code"], item["name"])
            for item in ambiguous
        ]
    if not focus_code:
        return []

    actions = [_action("open_kline", "open_stock", focus_code, focus_name)]
    if _CRAWL_TOOL not in pending and _CRAWL_TOOL not in executed_ok:
        actions.append(_action("crawl_news", "prompt", focus_code, focus_name))
    if _SENTIMENT_TOOL not in pending and _SENTIMENT_TOOL not in executed_ok:
        actions.append(_action("analyze_sentiment", "prompt", focus_code, focus_name))
    if not kline_has_bars:
        actions.append(_action("pull_kline", "prompt", focus_code, focus_name))
    return actions
