"""Platform MCP projection of the meta-agent tool registry.

The same ``meta_agent.tools.REGISTRY`` used by the in-app assistant is
projected here as an independent Streamable HTTP MCP server exposing
``finnews_platform.*`` tools. The parent (``app.main``) owns the returned
manager lifespan and mounts ``app`` exactly once. This module never starts
a server and never stores a principal in shared/session state.

Author: Damon Li
"""

from __future__ import annotations

import inspect
import json
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from mcp.server import Server
from mcp.server.fastmcp.server import StreamableHTTPASGIApp
from mcp.server.streamable_http import TransportSecuritySettings
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.types import CallToolResult, TextContent, Tool
from starlette.middleware.authentication import AuthenticationMiddleware
from starlette.types import ASGIApp

from app.meta_agent.tools import REGISTRY as BASE_REGISTRY
from app.meta_agent.tools import ToolContext, ToolSpec
from app.research.identity_context import (
    PrincipalContextMiddleware,
    ResearchBearerAuthBackend,
    ResearchTokenVerifier,
    bind_mcp_principal_context,
)
from app.research.ports import IdentityVerifierPort

Clock = Callable[[], datetime]
MAX_REQUEST_BODY_SIZE = 64 * 1024
TOOL_PREFIX = "finnews_platform"


@dataclass(frozen=True, slots=True)
class FinnewsPlatformMCPApp:
    """ASGI transport and exactly-once manager lifespan for parent composition."""

    app: ASGIApp
    manager: StreamableHTTPSessionManager
    lifespan: Callable[[], Any]
    readiness: dict[str, bool]


def _schema(model: type[Any]) -> dict[str, Any]:
    """Return the args model's exact JSON Schema, failing closed if permissive."""
    schema = model.model_json_schema()
    if (
        schema.get("type") != "object"
        or schema.get("additionalProperties") is not False
    ):
        raise ValueError(
            "MCP input DTO must be an object with additionalProperties=false"
        )
    return schema


def _safe_failure(code: str, message: str, *, retryable: bool = False) -> dict[str, Any]:
    """Construct a fixed safe error envelope; never echoes input or internals."""
    return {"error": {"code": code, "message": message, "retryable": retryable}}


def _tool_result(payload: dict[str, Any], *, is_error: bool) -> CallToolResult:
    """Keep structured result and the sole JSON text block byte-for-byte equivalent."""
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return CallToolResult(
        content=[TextContent(type="text", text=text)],
        structuredContent=payload,
        isError=is_error,
    )


def create_platform_mcp_app(
    *,
    session_factory: Callable[[], Any],
    token_verifier: IdentityVerifierPort,
    clock: Clock,
    allowed_hosts: list[str],
    allowed_origins: list[str],
    tool_registry: dict[str, ToolSpec] | None = None,
) -> FinnewsPlatformMCPApp:
    """Create one platform MCP server/manager and expose its manager.run lifespan.

    Parent composition must enter ``lifespan()`` exactly once and mount ``app``
    at ``/api/v1/mcp-platform``. Both host and origin policy are mandatory.
    The bound principal is validated per request via
    ``bind_mcp_principal_context`` but is not used to filter data: v1 is a
    single-tenant local application, so the shared Bearer gate (same
    verifier configuration as the research MCP surface) is the access
    boundary. Documented limitation, intentionally not widening scope.
    """
    if not allowed_hosts or not allowed_origins:
        raise ValueError(
            "allowed_hosts and allowed_origins must be explicit and non-empty"
        )
    registry: dict[str, ToolSpec] = (
        BASE_REGISTRY if tool_registry is None else tool_registry
    )
    if not registry:
        raise ValueError("tool_registry must be non-empty")

    mapping: dict[str, ToolSpec] = {}
    tools: list[Tool] = []
    for registry_name, spec in registry.items():
        mcp_name = f"{TOOL_PREFIX}.{registry_name}"
        if mcp_name in mapping:
            raise ValueError("duplicate platform MCP tool name")
        mapping[mcp_name] = spec
        tools.append(
            Tool(
                name=mcp_name,
                description=spec.description,
                inputSchema=_schema(spec.args_model),
            )
        )
    tools_snapshot = tuple(tools)

    server = Server("finnews-platform")

    @server.list_tools()
    async def list_tools() -> list[Tool]:
        """Return the platform tool catalog for the authenticated principal."""
        scope = server.request_context.request.scope
        with bind_mcp_principal_context(scope, clock=clock):
            return list(tools_snapshot)

    @server.call_tool(validate_input=False)
    async def call_tool(name: str, arguments: dict[str, Any]) -> CallToolResult:
        """Dispatch one platform tool call through the meta-agent registry."""
        spec = mapping.get(name)
        if spec is None:
            return _tool_result(
                _safe_failure("tool_not_found", "tool is unavailable"),
                is_error=True,
            )
        scope = server.request_context.request.scope
        try:
            with bind_mcp_principal_context(scope, clock=clock):
                args_obj = spec.args_model.model_validate(arguments or {})
                async with session_factory() as db:
                    result = await spec.handler(ToolContext(db=db), args_obj)
            payload = dict(result)
            return _tool_result(payload, is_error=False)
        except (ValueError, TypeError):
            return _tool_result(
                _safe_failure("invalid_request", "arguments invalid"),
                is_error=True,
            )
        except Exception:  # noqa: BLE001 -- no exception text crosses transport
            return _tool_result(
                _safe_failure(
                    "internal_error", "tool execution failed", retryable=True
                ),
                is_error=True,
            )

    # ``max_request_body_size`` exists on the locked mcp 1.30.0 manager
    # (see finnews_server.py); older SDKs reject the kwarg, so pass it only
    # when the installed signature supports it.
    manager_kwargs: dict[str, Any] = {}
    if "max_request_body_size" in inspect.signature(
        StreamableHTTPSessionManager.__init__
    ).parameters:
        manager_kwargs["max_request_body_size"] = MAX_REQUEST_BODY_SIZE
    manager = StreamableHTTPSessionManager(
        app=server,
        stateless=False,
        json_response=True,
        security_settings=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=list(allowed_hosts),
            allowed_origins=list(allowed_origins),
        ),
        **manager_kwargs,
    )
    transport = StreamableHTTPASGIApp(manager)
    authenticated = AuthenticationMiddleware(
        PrincipalContextMiddleware(transport, clock=clock),
        backend=ResearchBearerAuthBackend(
            ResearchTokenVerifier(verifier=token_verifier, clock=clock)
        ),
    )

    readiness = {
        "mcp": False,
        "authentication": True,
        "transport_security": True,
    }

    @asynccontextmanager
    async def lifespan() -> AsyncIterator[None]:
        """Run the MCP session manager until parent composition shuts down."""
        async with manager.run():
            readiness["mcp"] = True
            try:
                yield
            finally:
                readiness["mcp"] = False

    return FinnewsPlatformMCPApp(
        app=authenticated,
        manager=manager,
        lifespan=lifespan,
        readiness=readiness,
    )
