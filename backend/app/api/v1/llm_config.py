"""
LLM 与全局运行时配置 API 路由
返回可用的 LLM 厂商和模型列表，并提供统一设置读写、厂商连通性测试与基础设施健康探测。
"""
import asyncio
import logging
import socket
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ...core.config import settings
from ...core.runtime_settings import (
    PROVIDER_SPECS,
    create_custom_provider,
    delete_custom_provider,
    ensure_loaded,
    get_custom_provider,
    get_full_settings_view,
    get_provider_models_list,
    get_provider_secret,
    update_runtime_settings,
)

logger = logging.getLogger(__name__)

router = APIRouter()


class ModelInfo(BaseModel):
    """模型信息"""
    value: str = Field(..., description="模型标识")
    label: str = Field(..., description="模型显示名称")
    description: str = Field(default="", description="模型描述")


class ProviderInfo(BaseModel):
    """厂商信息"""
    value: str = Field(..., description="厂商标识")
    label: str = Field(..., description="厂商显示名称")
    icon: str = Field(..., description="厂商图标")
    models: List[ModelInfo] = Field(..., description="可用模型列表")
    has_api_key: bool = Field(..., description="是否已配置API Key")


class LLMConfigResponse(BaseModel):
    """LLM 配置响应"""
    default_provider: str = Field(..., description="默认厂商")
    default_model: str = Field(..., description="默认模型")
    providers: List[ProviderInfo] = Field(..., description="可用厂商列表")


class ProviderTestRequest(BaseModel):
    """厂商连通性测试请求"""
    provider: str = Field(..., description="厂商标识或 bochaai")
    api_key: Optional[str] = Field(default=None, description="临时测试密钥（可选）")
    base_url: Optional[str] = Field(default=None, description="临时测试地址（可选）")


class ProviderTestResponse(BaseModel):
    """厂商连通性测试响应"""
    ok: bool
    latency_ms: int
    message: str


_PROVIDER_ICONS = {
    "bailian": "📦",
    "openai": "🤖",
    "deepseek": "🧠",
    "kimi": "🌙",
    "zhipu": "🔮",
    "anthropic": "✦",
}


def parse_models(models_str: str, provider_label: str) -> List[ModelInfo]:
    """解析逗号分隔的模型字符串"""
    if not models_str:
        return []
    return [
        ModelInfo(value=m, label=m, description=f"{provider_label} 模型")
        for m in (x.strip() for x in models_str.split(","))
        if m
    ]


@router.get("/config", response_model=LLMConfigResponse)
async def get_llm_config():
    """获取 LLM 配置信息（兼容既有模型列表接口，实时反映设置中心修改）"""
    try:
        ensure_loaded()
        providers: List[ProviderInfo] = []

        for spec in PROVIDER_SPECS:
            models_list = get_provider_models_list(spec)
            if not models_list:
                continue
            secret = get_provider_secret(spec)
            short_label = spec["label"].split("（")[0]
            providers.append(
                ProviderInfo(
                    value=spec["value"],
                    label=spec["label"],
                    icon=_PROVIDER_ICONS.get(spec["value"], "●"),
                    models=[
                        ModelInfo(value=m, label=m, description=f"{short_label} 模型")
                        for m in models_list
                    ],
                    has_api_key=bool(secret),
                )
            )

        # Custom (user-added) OpenAI-compatible providers.
        for provider_view in get_full_settings_view()["providers"]:
            if not provider_view.get("custom"):
                continue
            if provider_view.get("enabled") is False:
                continue
            models_list = provider_view.get("models") or []
            if not models_list:
                continue
            short_label = str(provider_view.get("label") or provider_view["value"]).split("（")[0]
            providers.append(
                ProviderInfo(
                    value=provider_view["value"],
                    label=provider_view["label"],
                    icon="●",
                    models=[
                        ModelInfo(value=m, label=m, description=f"{short_label} 模型")
                        for m in models_list
                    ],
                    has_api_key=bool(provider_view.get("has_api_key")),
                )
            )

        return LLMConfigResponse(
            default_provider=settings.LLM_PROVIDER,
            default_model=settings.LLM_MODEL,
            providers=providers,
        )
    except Exception as exc:
        logger.error("Failed to get LLM config: %s", exc, exc_info=True)
        return LLMConfigResponse(
            default_provider="bailian",
            default_model="qwen-plus",
            providers=[],
        )


@router.get("/settings")
async def get_global_settings() -> Dict[str, Any]:
    """获取全局统一设置（模型、智能体、辩论策略、搜索、采集、量化、基础设施）"""
    return get_full_settings_view()


@router.put("/settings")
async def put_global_settings(payload: Dict[str, Any]) -> Dict[str, Any]:
    """保存并实时生效全局设置"""
    return update_runtime_settings(payload)


def _resolve_upstream(
    provider_id: Optional[str],
    api_key: Optional[str],
    base_url: Optional[str],
):
    """Resolve (base_url, api_key, is_anthropic) for a built-in, custom, or ad-hoc upstream."""
    ensure_loaded()
    unmasked = api_key if (api_key and "••••" not in api_key) else None

    spec = next((s for s in PROVIDER_SPECS if s["value"] == provider_id), None)
    if spec:
        resolved_key = unmasked or get_provider_secret(spec)
        resolved_url = (
            (base_url or "").strip()
            or getattr(settings, spec["base_url_attr"], None)
            or spec["default_base_url"]
        )
        return resolved_url.rstrip("/"), resolved_key, provider_id == "anthropic"

    custom = get_custom_provider(provider_id) if provider_id else None
    if custom:
        resolved_key = unmasked or custom.get("api_key")
        resolved_url = (base_url or "").strip() or custom.get("base_url") or ""
        return resolved_url.rstrip("/"), resolved_key, False

    return (base_url or "").strip().rstrip("/"), unmasked, False


def _upstream_headers(api_key: Optional[str], is_anthropic: bool) -> Dict[str, str]:
    if is_anthropic and api_key:
        return {"x-api-key": api_key, "anthropic-version": "2023-06-01"}
    if api_key:
        return {"Authorization": f"Bearer {api_key}"}
    return {}


@router.post("/providers")
async def create_provider(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Create a custom OpenAI-compatible provider (enterprise-style add flow)."""
    try:
        create_custom_provider(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return get_full_settings_view()


@router.delete("/providers/{provider_id}")
async def remove_provider(provider_id: str) -> Dict[str, Any]:
    """Delete a custom provider. Built-in providers cannot be deleted."""
    try:
        delete_custom_provider(provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return get_full_settings_view()


class FetchModelsRequest(BaseModel):
    """拉取上游模型列表请求"""
    provider: Optional[str] = Field(default=None, description="厂商标识（内置或自定义）")
    api_key: Optional[str] = Field(default=None, description="临时测试密钥（可选）")
    base_url: Optional[str] = Field(default=None, description="临时测试地址（可选）")


@router.post("/providers/fetch-models")
async def fetch_upstream_model_list(req: FetchModelsRequest) -> Dict[str, Any]:
    """GET {baseUrl}/models on the upstream and return available model ids."""
    base_url, api_key, is_anthropic = _resolve_upstream(req.provider, req.api_key, req.base_url)
    if not base_url:
        raise HTTPException(status_code=400, detail="缺少可探测的 Base URL")
    probe_url = f"{base_url}/models" if not base_url.endswith("/models") else base_url
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(probe_url, headers=_upstream_headers(api_key, is_anthropic))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"请求上游失败: {type(exc).__name__}") from exc
    if resp.status_code >= 400:
        raise HTTPException(status_code=400, detail=f"上游返回 HTTP {resp.status_code}")
    try:
        payload = resp.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="上游未返回 JSON 模型列表") from exc

    model_ids: List[str] = []
    entries = payload.get("data") or payload.get("models") or []
    if isinstance(entries, list):
        for entry in entries:
            if isinstance(entry, dict):
                mid = entry.get("id") or entry.get("name")
                if mid:
                    model_ids.append(str(mid))
            elif isinstance(entry, str) and entry.strip():
                model_ids.append(entry.strip())
    return {"models": model_ids}


@router.post("/test-provider", response_model=ProviderTestResponse)
async def test_provider_connection(req: ProviderTestRequest) -> ProviderTestResponse:
    """轻量探测指定模型厂商或 BochaAI 搜索的连通性与鉴权"""
    ensure_loaded()
    started = time.perf_counter()

    if req.provider == "bochaai":
        key = req.api_key if (req.api_key and "••••" not in req.api_key) else settings.BOCHAAI_API_KEY
        endpoint = (req.base_url or settings.BOCHAAI_ENDPOINT or "").strip()
        if not key:
            return ProviderTestResponse(ok=False, latency_ms=0, message="未配置 BochaAI API Key")
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={"query": "A股", "count": 1},
                )
            ms = int((time.perf_counter() - started) * 1000)
            if resp.status_code < 400:
                return ProviderTestResponse(ok=True, latency_ms=ms, message=f"连通正常 (HTTP {resp.status_code})")
            return ProviderTestResponse(ok=False, latency_ms=ms, message=f"鉴权或接口返回 HTTP {resp.status_code}")
        except Exception as exc:
            ms = int((time.perf_counter() - started) * 1000)
            return ProviderTestResponse(ok=False, latency_ms=ms, message=f"连接失败: {type(exc).__name__}")

    base_url, key, is_anthropic = _resolve_upstream(req.provider, req.api_key, req.base_url)
    if not base_url:
        return ProviderTestResponse(ok=False, latency_ms=0, message=f"未知厂商: {req.provider}")

    probe_url = f"{base_url}/models" if not base_url.endswith("/models") else base_url
    headers = _upstream_headers(key, is_anthropic)

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(probe_url, headers=headers)
        ms = int((time.perf_counter() - started) * 1000)
        if resp.status_code in (200, 201):
            return ProviderTestResponse(ok=True, latency_ms=ms, message=f"连通正常 ({ms} ms)")
        if resp.status_code in (401, 403):
            return ProviderTestResponse(ok=False, latency_ms=ms, message=f"API Key 鉴权失败 (HTTP {resp.status_code})")
        return ProviderTestResponse(ok=False, latency_ms=ms, message=f"端点可达但返回 HTTP {resp.status_code}")
    except Exception as exc:
        ms = int((time.perf_counter() - started) * 1000)
        return ProviderTestResponse(ok=False, latency_ms=ms, message=f"请求异常: {type(exc).__name__}")


def _tcp_probe(host: str, port: int, timeout: float = 1.5) -> Dict[str, Any]:
    started = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            ms = int((time.perf_counter() - started) * 1000)
            return {"ok": True, "latency_ms": ms, "detail": f"{host}:{port}"}
    except Exception as exc:
        ms = int((time.perf_counter() - started) * 1000)
        return {"ok": False, "latency_ms": ms, "detail": f"{host}:{port} ({type(exc).__name__})"}


@router.get("/infra-health")
async def probe_infra_health() -> Dict[str, Any]:
    """探测本地/远程基础设施服务实时连通状态"""
    ensure_loaded()
    neo4j_parsed = urlparse(settings.NEO4J_URI)
    neo4j_host = neo4j_parsed.hostname or "localhost"
    neo4j_port = neo4j_parsed.port or 7687

    pg, redis_s, neo4j_s, milvus_s = await asyncio.gather(
        asyncio.to_thread(_tcp_probe, settings.POSTGRES_HOST, settings.POSTGRES_PORT),
        asyncio.to_thread(_tcp_probe, settings.REDIS_HOST, settings.REDIS_PORT),
        asyncio.to_thread(_tcp_probe, neo4j_host, neo4j_port),
        asyncio.to_thread(_tcp_probe, settings.MILVUS_HOST, settings.MILVUS_PORT),
    )

    return {
        "backend": {"ok": True, "latency_ms": 0, "detail": f"FastAPI ({settings.APP_MODE})"},
        "postgres": pg,
        "redis": redis_s,
        "neo4j": neo4j_s,
        "milvus": milvus_s,
    }
