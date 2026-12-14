"""Pure helpers for the meta-agent text tool-call protocol (contract C1/C2).

The model requests tools with an ```agent-tools JSON block; this module
extracts and validates those requests, executes them against a registry,
and renders compact, truncated results to feed back to the model.

Author: Damon Li
"""

import json
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel

from app.meta_agent.tools import REGISTRY

AGENT_TOOLS_MARKER = "```agent-tools"
MAX_TOOL_ROUNDS = 4
MAX_CALLS_PER_ROUND = 3
RESULT_MAX_CHARS = 6000

_STRING_FIELD_MAX_CHARS = 500
_LIST_MAX_ITEMS = 20


@dataclass
class ValidatedCall:
    """A single validated tool call ready for execution."""

    id: str
    name: str
    arguments: dict
    args_obj: BaseModel
    level: str


def extract_agent_tools(text: str) -> list | None:
    """Extract the agent-tools JSON list from model text, or None on any failure."""
    if not text or AGENT_TOOLS_MARKER not in text:
        return None
    rest = text.split(AGENT_TOOLS_MARKER, 1)[1]
    block = rest.split("```", 1)[0].strip() if "```" in rest else rest.strip()
    if not block:
        return None
    try:
        parsed = json.loads(block)
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(parsed, list):
        return None
    return parsed


def validate_tool_calls(
    raw: list, registry: dict
) -> tuple[list[ValidatedCall], list[dict]]:
    """Validate raw tool-call dicts against the registry.

    Returns (valid, rejected); valid is truncated to MAX_CALLS_PER_ROUND
    items and excess items are ignored. Call ids are provisional here and
    are reassigned by the caller with the real round index.
    """
    valid: list[ValidatedCall] = []
    rejected: list[dict] = []
    for item in raw or []:
        if len(valid) >= MAX_CALLS_PER_ROUND:
            break
        if not isinstance(item, dict):
            rejected.append({"name": None, "error": "tool call must be an object"})
            continue
        name = item.get("name")
        spec = registry.get(name) if isinstance(name, str) else None
        if spec is None:
            rejected.append({"name": name, "error": f"unknown tool: {name}"})
            continue
        arguments = item.get("arguments")
        if arguments is None:
            arguments = {}
        if not isinstance(arguments, dict):
            rejected.append({"name": name, "error": "arguments must be an object"})
            continue
        try:
            args_obj = spec.args_model.model_validate(arguments)
        except Exception as exc:  # pydantic ValidationError and friends
            rejected.append({"name": name, "error": str(exc)[:200]})
            continue
        valid.append(
            ValidatedCall(
                id=f"t0-{len(valid)}",
                name=name,
                arguments=dict(arguments),
                args_obj=args_obj,
                level=spec.level,
            )
        )
    return valid, rejected


async def execute_tool_calls(
    ctx: Any, valid_calls: list[ValidatedCall], registry: dict | None = None
) -> list[dict]:
    """Execute validated calls sequentially; one failure never stops the rest."""
    if registry is None:
        registry = REGISTRY
    results: list[dict] = []
    for call in valid_calls:
        try:
            spec = registry[call.name]
            data = await spec.handler(ctx, call.args_obj)
            if not isinstance(data, dict):
                data = {"value": data}
            results.append(
                {"id": call.id, "name": call.name, "ok": True, "result": data}
            )
        except Exception as exc:
            results.append(
                {
                    "id": call.id,
                    "name": call.name,
                    "ok": False,
                    "error": str(exc)[:200],
                }
            )
    return results


def _cap_value(value: Any) -> Any:
    """Recursively cap string length at 500 chars and lists at 20 items."""
    if isinstance(value, str):
        return value[:_STRING_FIELD_MAX_CHARS]
    if isinstance(value, (list, tuple)):
        return [_cap_value(item) for item in list(value)[:_LIST_MAX_ITEMS]]
    if isinstance(value, dict):
        return {key: _cap_value(item) for key, item in value.items()}
    return value


def truncate_for_model(value: Any, max_chars: int = RESULT_MAX_CHARS) -> str:
    """Serialize a tool result to capped JSON text for feeding back to the model."""
    text = json.dumps(_cap_value(value), ensure_ascii=False, default=str)
    if len(text) > max_chars:
        text = text[:max_chars] + "...[truncated]"
    return text


def build_tool_result_content(results: list[dict]) -> str:
    """Build the user-role content carrying tool results back to the model."""
    return "工具执行结果（JSON）：\n" + truncate_for_model(results)


def _call_field(call: Any, field: str, default: Any = None) -> Any:
    """Read a field from a ValidatedCall object or a plain dict."""
    if isinstance(call, dict):
        return call.get(field, default)
    return getattr(call, field, default)


def split_calls_by_level(valid_calls: list) -> tuple[list, list]:
    """Partition validated calls into (read_calls, write_calls), order preserved."""
    read_calls: list = []
    write_calls: list = []
    for call in valid_calls or []:
        if _call_field(call, "level") == "write":
            write_calls.append(call)
        else:
            read_calls.append(call)
    return read_calls, write_calls


def build_confirm_payload(write_calls: list, pending_actions: list | None = None) -> dict:
    """Build the confirm_required SSE payload for pending write calls."""
    return {
        "pending_actions": list(pending_actions or []),
        "calls": [
            {
                "id": _call_field(call, "id"),
                "name": _call_field(call, "name"),
                "arguments": _call_field(call, "arguments") or {},
                "level": _call_field(call, "level", "write"),
            }
            for call in (write_calls or [])
        ]
    }


def collect_provider_text(provider: Any, messages: list) -> str:
    """Collect all text chunks from a synchronous streaming provider."""
    return "".join(chunk for chunk in provider.stream(messages))


def summarize_result(name: str, result: Any) -> str:
    """Build a short human-readable summary for a tool_result SSE event."""
    data = result
    if isinstance(result, dict) and "ok" in result:
        if not result.get("ok"):
            error = str(result.get("error", ""))[:80]
            return f"{name}: failed - {error}" if error else f"{name}: failed"
        data = result.get("result", {})
    if not isinstance(data, dict):
        return f"{name}: ok"
    if "total_all" in data:
        return (
            f"{name}: total={data.get('total_all')}, "
            f"last_7d={data.get('last_7d')}, last_30d={data.get('last_30d')}, "
            f"window_count={data.get('window_count')}"
        )
    if isinstance(data.get("news"), list):
        return f"{name}: {len(data['news'])} items"
    if isinstance(data.get("candidates"), list):
        return f"{name}: {len(data['candidates'])} candidates"
    if isinstance(data.get("trend"), list):
        return f"{name}: {len(data['trend'])} points"
    if "quote" in data:
        quote = data.get("quote")
        if isinstance(quote, dict) and quote.get("price") is not None:
            return f"{name}: price={quote.get('price')}"
        return f"{name}: no quote"
    if name == "get_kline" and "bars" in data:
        latest = data.get("latest") if isinstance(data.get("latest"), dict) else None
        if not data.get("bars") or not latest:
            return f"{name}: no kline"
        return (
            f"{name}: bars={data.get('bars')}, close={latest.get('close')}, "
            f"change_percent={latest.get('change_percent')}"
        )
    if "found" in data:
        return f"{name}: found={data.get('found')}"
    if "status" in data:
        suffix = f", task_id={data.get('task_id')}" if data.get("task_id") else ""
        return f"{name}: status={data.get('status')}{suffix}"
    if "succeeded" in data and "failed" in data:
        return f"{name}: succeeded={data.get('succeeded')}, failed={data.get('failed')}"
    if "sentiment_score" in data and "news_id" in data:
        return (
            f"{name}: sentiment={data.get('sentiment')}, "
            f"score={data.get('sentiment_score')}"
        )
    if "analysis" in data:
        return f"{name}: {len(str(data.get('analysis') or ''))} chars"
    if "celery_task_id" in data and name == "trigger_realtime_crawl":
        return f"{name}: celery_task_id={data.get('celery_task_id')}"
    if "task_id" in data and "message" in data:
        return f"{name}: success={data.get('success')}, task_id={data.get('task_id')}"
    keys = ", ".join(list(data.keys())[:5])
    return f"{name}: ok ({keys})" if keys else f"{name}: ok"
