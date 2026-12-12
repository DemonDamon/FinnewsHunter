"""Tests for the platform MCP projection of the meta-agent registry (SP4).

Runs the official MCP 1.30.0 Streamable HTTP protocol in-process via ASGI
transport, mirroring ``tests/research/test_finnews_mcp_server.py``. No real
DB, LLM, or network: handlers are stubbed through an injected registry and
session factory.

Run with:  cd backend && python -m pytest tests/test_meta_agent_mcp_platform.py -q
"""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx
import pytest
from app.mcp.platform_server import create_platform_mcp_app
from app.meta_agent.tools import REGISTRY, ToolArgs, ToolContext, ToolSpec
from app.research.errors import DomainError
from app.research.ports import BearerCredential, Principal
from pydantic import Field

NOW = datetime(2035, 1, 1, tzinfo=UTC)
ISSUER = "https://identity.example.test"
AUDIENCE = "research-test"
ENTITY = "CN.SH.600519"
A = UUID("11111111-1111-1111-1111-111111111111")
HOST = "platform.example.test"
ORIGIN = "https://platform.example.test"


class MemoryVerifier:
    """Map opaque test tokens to verified principals without network access."""

    async def verify_bearer(
        self, *, credential: BearerCredential, now: datetime
    ) -> Principal:
        token = credential.for_verification()
        if token == "invalid":
            raise DomainError(
                code="identity_invalid",
                safe_message="identity verification failed",
                retryable=False,
            )
        return Principal(
            principal_id=A,
            scopes=frozenset({"research:read"}),
            entity_ids=frozenset({ENTITY}),
            issuer=ISSUER,
            audience=AUDIENCE,
            expires_at=now + timedelta(minutes=10),
        )


@asynccontextmanager
async def _fake_session():
    yield object()


def _session_factory():
    return _fake_session()


class StubCountArgs(ToolArgs):
    """Arguments for the stub count tool."""

    stock_code: str = Field(min_length=1, max_length=20)


async def _stub_count(ctx: ToolContext, args: StubCountArgs) -> dict:
    assert ctx.db is not None
    return {"code": args.stock_code, "total_all": 2}


async def _stub_boom(ctx: ToolContext, args: StubCountArgs) -> dict:
    raise RuntimeError("synthetic boom with secret sql detail")


def _stub_registry() -> dict[str, ToolSpec]:
    return {
        "count_stock_news": ToolSpec(
            name="count_stock_news",
            description="stub count tool",
            args_model=StubCountArgs,
            handler=_stub_count,
            level="read",
        ),
        "boom_tool": ToolSpec(
            name="boom_tool",
            description="stub failing tool",
            args_model=StubCountArgs,
            handler=_stub_boom,
            level="read",
        ),
    }


def _create(**kwargs):
    return create_platform_mcp_app(
        session_factory=_session_factory,
        token_verifier=MemoryVerifier(),
        clock=lambda: NOW,
        allowed_hosts=[HOST],
        allowed_origins=[ORIGIN],
        **kwargs,
    )


def _request(method: str, request_id: int, params: dict | None = None) -> dict:
    message = {"jsonrpc": "2.0", "id": request_id, "method": method}
    if params is not None:
        message["params"] = params
    return message


async def _initialize(client: httpx.AsyncClient, headers: dict) -> dict:
    initialized = await client.post("/", headers=headers, json=_request(
        "initialize",
        1,
        {
            "protocolVersion": "2025-11-25",
            "capabilities": {},
            "clientInfo": {"name": "test-client", "version": "1"},
        },
    ))
    assert initialized.status_code == 200, initialized.text
    session_id = initialized.headers["mcp-session-id"]
    session_headers = {
        **headers,
        "Mcp-Session-Id": session_id,
        "Mcp-Protocol-Version": "2025-11-25",
    }
    notified = await client.post(
        "/",
        headers=session_headers,
        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
    )
    assert notified.status_code == 202
    return session_headers


def test_empty_allowed_policy_raises() -> None:
    with pytest.raises(ValueError, match="explicit and non-empty"):
        create_platform_mcp_app(
            session_factory=_session_factory,
            token_verifier=MemoryVerifier(),
            clock=lambda: NOW,
            allowed_hosts=[],
            allowed_origins=[ORIGIN],
        )
    with pytest.raises(ValueError, match="explicit and non-empty"):
        create_platform_mcp_app(
            session_factory=_session_factory,
            token_verifier=MemoryVerifier(),
            clock=lambda: NOW,
            allowed_hosts=[HOST],
            allowed_origins=[],
        )


def test_platform_tools_list_and_call() -> None:
    """Stub registry: list equals projection, call succeeds, errors stay safe."""

    async def scenario() -> None:
        created = _create(tool_registry=_stub_registry())
        assert created.readiness == {
            "mcp": False,
            "authentication": True,
            "transport_security": True,
        }
        base_headers = {
            "Accept": "application/json, text/event-stream",
            "Origin": ORIGIN,
            "Authorization": "Bearer token-a-initial",
        }
        async with (
            created.lifespan(),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=created.app),
                base_url=f"https://{HOST}",
            ) as client,
        ):
            assert created.readiness["mcp"] is True
            headers = await _initialize(client, base_headers)

            listed = await client.post("/", headers=headers, json=_request("tools/list", 2))
            assert listed.status_code == 200, listed.text
            tools = listed.json()["result"]["tools"]
            assert {tool["name"] for tool in tools} == {
                "finnews_platform.count_stock_news",
                "finnews_platform.boom_tool",
            }
            for tool in tools:
                assert tool["inputSchema"]["additionalProperties"] is False

            call = await client.post(
                "/",
                headers=headers,
                json=_request(
                    "tools/call",
                    3,
                    {
                        "name": "finnews_platform.count_stock_news",
                        "arguments": {"stock_code": "SH600519"},
                    },
                ),
            )
            assert call.status_code == 200, call.text
            result = call.json()["result"]
            assert result["isError"] is False
            assert result["structuredContent"] == {"code": "SH600519", "total_all": 2}
            assert json.loads(result["content"][0]["text"]) == result["structuredContent"]
            assert len(result["content"]) == 1

            unknown = await client.post(
                "/",
                headers=headers,
                json=_request(
                    "tools/call",
                    4,
                    {"name": "finnews_platform.nope", "arguments": {}},
                ),
            )
            unknown_result = unknown.json()["result"]
            assert unknown_result["isError"] is True
            assert unknown_result["structuredContent"]["error"]["code"] == "tool_not_found"
            assert "Traceback" not in unknown_result["content"][0]["text"]

            invalid = await client.post(
                "/",
                headers=headers,
                json=_request(
                    "tools/call",
                    5,
                    {
                        "name": "finnews_platform.count_stock_news",
                        "arguments": {"stock_code": "SH600519", "bogus": 1},
                    },
                ),
            )
            invalid_result = invalid.json()["result"]
            assert invalid_result["isError"] is True
            assert invalid_result["structuredContent"]["error"]["code"] == "invalid_request"
            assert "Traceback" not in invalid_result["content"][0]["text"]

            boom = await client.post(
                "/",
                headers=headers,
                json=_request(
                    "tools/call",
                    6,
                    {
                        "name": "finnews_platform.boom_tool",
                        "arguments": {"stock_code": "SH600519"},
                    },
                ),
            )
            boom_result = boom.json()["result"]
            assert boom_result["isError"] is True
            assert boom_result["structuredContent"]["error"]["code"] == "internal_error"
            assert boom_result["structuredContent"]["error"]["retryable"] is True
            assert "synthetic boom" not in boom_result["content"][0]["text"]
            assert "Traceback" not in boom_result["content"][0]["text"]

            no_token = await client.post(
                "/",
                headers={
                    "Accept": "application/json, text/event-stream",
                    "Origin": ORIGIN,
                },
                json=_request("tools/list", 7),
            )
            assert no_token.status_code in (401, 403)
        assert created.readiness["mcp"] is False

    asyncio.run(asyncio.wait_for(scenario(), timeout=15))


def test_default_registry_tools_list_matches_full_registry() -> None:
    """Default registry: tools/list is exactly the prefixed REGISTRY keys."""

    async def scenario() -> None:
        created = _create()
        base_headers = {
            "Accept": "application/json, text/event-stream",
            "Origin": ORIGIN,
            "Authorization": "Bearer token-a-initial",
        }
        async with (
            created.lifespan(),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=created.app),
                base_url=f"https://{HOST}",
            ) as client,
        ):
            headers = await _initialize(client, base_headers)
            listed = await client.post("/", headers=headers, json=_request("tools/list", 2))
            assert listed.status_code == 200, listed.text
            tools = listed.json()["result"]["tools"]
            assert {tool["name"] for tool in tools} == {
                f"finnews_platform.{name}" for name in REGISTRY
            }
            assert len(tools) == len(REGISTRY) == 14
            by_name = {tool["name"]: tool for tool in tools}
            for name, spec in REGISTRY.items():
                tool = by_name[f"finnews_platform.{name}"]
                assert tool["description"] == spec.description
                assert tool["inputSchema"]["additionalProperties"] is False

    asyncio.run(asyncio.wait_for(scenario(), timeout=15))
