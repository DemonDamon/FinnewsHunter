"""Persistent runtime settings manager for FinnewsHunter.

Stores user-configured overrides in ``<repo_root>/.runtime/app_settings.json``
(gitignored) and applies them live onto ``app.core.config.settings`` so changes
made in the Web Settings UI take immediate effect without editing ``.env`` or
restarting the backend process.

Author: Damon Li
"""

from __future__ import annotations

import copy
import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import settings

logger = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parents[3]
SETTINGS_FILE = REPO_ROOT / ".runtime" / "app_settings.json"

MASK_PREFIX = "••••"

DEFAULT_AGENT_PROFILES: Dict[str, Dict[str, Any]] = {
    "NewsAnalyst": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.2,
        "system_prompt": "你是一位专业的金融新闻分析师，擅长从A股快讯与公告中提炼核心事件、识别关联标的并客观评估市场情绪影响。",
    },
    "BullResearcher": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.7,
        "system_prompt": "你是一位看多研究员，擅长从成长逻辑、行业景气度、盈利弹性与催化剂维度发掘投资机会，保持乐观但有理有据。",
    },
    "BearResearcher": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.7,
        "system_prompt": "你是一位看空研究员，擅长识别财务隐患、估值泡沫、竞争恶化与宏观政策风险，保持冷静审慎并直击薄弱环节。",
    },
    "InvestmentManager": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.3,
        "system_prompt": "你是一位经验丰富的投资经理，负责统筹多空双方观点、权衡赔率与胜率，给出清晰可执行且附带风控条件的最终投资决策。",
    },
    "SearchAnalyst": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.3,
        "system_prompt": "你是一位金融数据与情报搜索分析师，擅长拆解信息缺口并调度 AkShare、BochaAI 与公开财报检索工具补齐事实依据。",
    },
    "QuantitativeAgent": {
        "enabled": True,
        "provider": "",
        "model": "",
        "temperature": 0.2,
        "system_prompt": "你是一位量化因子研究员，擅长结合符号回归、时序算子与新闻情绪特征构建、解释与评估 Alpha 因子。",
    },
}

DEFAULT_DEBATE_SETTINGS: Dict[str, Any] = {
    "default_mode": "parallel",
    "max_rounds": 3,
    "max_time": 300,
    "manager_can_interrupt": True,
    "require_data_collection": True,
    "auto_save_history": True,
    "show_knowledge_graph": True,
}

DEFAULT_CRAWL_SETTINGS: Dict[str, Any] = {
    "enabled_sources": [
        "sina",
        "tencent",
        "jwview",
        "eeo",
        "caijing",
        "jingji21",
        "nbd",
        "yicai",
        "163",
        "eastmoney",
    ],
    "auto_refresh_seconds": 180,
    "default_page_size": 50,
    "strip_ad_prefix": True,
    "crawler_timeout": 30,
    "crawler_max_retries": 3,
    "crawler_delay": 1.0,
    "cache_ttl": 1800,
}

DEFAULT_QUANT_SETTINGS: Dict[str, Any] = {
    "default_num_steps": 100,
    "default_batch_size": 16,
    "default_max_len": 8,
    "default_use_sentiment": True,
    "default_benchmark_code": "SH600519",
    "kline_adjust": "qfq",
}

PROVIDER_SPECS: List[Dict[str, str]] = [
    {
        "value": "bailian",
        "label": "百炼（阿里云）",
        "label_en": "Bailian (Alibaba)",
        "key_attr": "DASHSCOPE_API_KEY",
        "alt_key_attr": "BAILIAN_API_KEY",
        "base_url_attr": "DASHSCOPE_BASE_URL",
        "models_attr": "BAILIAN_MODELS",
        "default_base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    },
    {
        "value": "openai",
        "label": "OpenAI",
        "label_en": "OpenAI",
        "key_attr": "OPENAI_API_KEY",
        "alt_key_attr": "",
        "base_url_attr": "OPENAI_BASE_URL",
        "models_attr": "OPENAI_MODELS",
        "default_base_url": "https://api.openai.com/v1",
    },
    {
        "value": "deepseek",
        "label": "DeepSeek",
        "label_en": "DeepSeek",
        "key_attr": "DEEPSEEK_API_KEY",
        "alt_key_attr": "",
        "base_url_attr": "DEEPSEEK_BASE_URL",
        "models_attr": "DEEPSEEK_MODELS",
        "default_base_url": "https://api.deepseek.com/v1",
    },
    {
        "value": "kimi",
        "label": "Kimi (Moonshot)",
        "label_en": "Kimi (Moonshot)",
        "key_attr": "MOONSHOT_API_KEY",
        "alt_key_attr": "",
        "base_url_attr": "MOONSHOT_BASE_URL",
        "models_attr": "MOONSHOT_MODELS",
        "default_base_url": "https://api.moonshot.cn/v1",
    },
    {
        "value": "zhipu",
        "label": "智谱",
        "label_en": "Zhipu",
        "key_attr": "ZHIPU_API_KEY",
        "alt_key_attr": "",
        "base_url_attr": "ZHIPU_BASE_URL",
        "models_attr": "ZHIPU_MODELS",
        "default_base_url": "https://open.bigmodel.cn/api/paas/v4",
    },
    {
        "value": "anthropic",
        "label": "Anthropic",
        "label_en": "Anthropic",
        "key_attr": "ANTHROPIC_API_KEY",
        "alt_key_attr": "",
        "base_url_attr": "ANTHROPIC_BASE_URL",
        "models_attr": "",
        "default_base_url": "https://api.anthropic.com",
    },
]

DEFAULT_ANTHROPIC_MODELS = "claude-sonnet-4-20250514,claude-3-7-sonnet-20250219"

_runtime_state: Dict[str, Any] = {}
_loaded = False


def mask_secret(secret: Optional[str]) -> str:
    """Return a safe masked preview for an API key."""
    if not secret:
        return ""
    raw = secret.strip()
    if len(raw) <= 8:
        return MASK_PREFIX
    return f"{raw[:4]}{MASK_PREFIX}{raw[-4:]}"


def _is_masked(value: Optional[str]) -> bool:
    return bool(value and MASK_PREFIX in value)


def _read_disk() -> Dict[str, Any]:
    if not SETTINGS_FILE.exists():
        return {}
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning("Failed to read runtime settings %s: %s", SETTINGS_FILE, exc)
        return {}


def _write_disk(payload: Dict[str, Any]) -> None:
    SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def _apply_to_live_settings(state: Dict[str, Any]) -> None:
    """Project persisted runtime overrides onto ``app.core.config.settings``."""
    inference = state.get("inference") or {}
    if inference.get("default_provider"):
        settings.LLM_PROVIDER = str(inference["default_provider"])
    if inference.get("default_model"):
        settings.LLM_MODEL = str(inference["default_model"])
    if "temperature" in inference and inference["temperature"] is not None:
        settings.LLM_TEMPERATURE = float(inference["temperature"])
    if "max_tokens" in inference and inference["max_tokens"] is not None:
        settings.LLM_MAX_TOKENS = int(inference["max_tokens"])
    if "timeout" in inference and inference["timeout"] is not None:
        settings.LLM_TIMEOUT = int(inference["timeout"])

    providers = state.get("providers") or {}
    for spec in PROVIDER_SPECS:
        pid = spec["value"]
        ov = providers.get(pid)
        if not isinstance(ov, dict):
            continue
        if "api_key" in ov and ov["api_key"] is not None and not _is_masked(ov["api_key"]):
            val = ov["api_key"].strip() or None
            setattr(settings, spec["key_attr"], val)
            if spec["alt_key_attr"]:
                setattr(settings, spec["alt_key_attr"], val)
        if "base_url" in ov and ov["base_url"] is not None:
            url_val = ov["base_url"].strip()
            setattr(settings, spec["base_url_attr"], url_val or spec["default_base_url"])
        if spec["models_attr"] and "models" in ov and isinstance(ov["models"], list):
            cleaned = [str(m).strip() for m in ov["models"] if str(m).strip()]
            if cleaned:
                setattr(settings, spec["models_attr"], ",".join(cleaned))

    search = state.get("search") or {}
    if "bochaai_api_key" in search and search["bochaai_api_key"] is not None and not _is_masked(search["bochaai_api_key"]):
        settings.BOCHAAI_API_KEY = search["bochaai_api_key"].strip() or None
    if search.get("bochaai_endpoint"):
        settings.BOCHAAI_ENDPOINT = str(search["bochaai_endpoint"]).strip()

    embedding = state.get("embedding") or {}
    if embedding.get("provider"):
        settings.EMBEDDING_PROVIDER = str(embedding["provider"]).strip()
    if embedding.get("model"):
        settings.EMBEDDING_MODEL = str(embedding["model"]).strip()
    if "batch_size" in embedding and embedding["batch_size"] is not None:
        settings.EMBEDDING_BATCH_SIZE = int(embedding["batch_size"])
    if "timeout" in embedding and embedding["timeout"] is not None:
        settings.EMBEDDING_TIMEOUT = int(embedding["timeout"])
    if "base_url" in embedding and embedding["base_url"] is not None:
        settings.EMBEDDING_BASE_URL = str(embedding["base_url"]).strip() or None

    crawl = state.get("crawl") or {}
    if "crawler_timeout" in crawl and crawl["crawler_timeout"] is not None:
        settings.CRAWLER_TIMEOUT = int(crawl["crawler_timeout"])
    if "crawler_max_retries" in crawl and crawl["crawler_max_retries"] is not None:
        settings.CRAWLER_MAX_RETRIES = int(crawl["crawler_max_retries"])
    if "crawler_delay" in crawl and crawl["crawler_delay"] is not None:
        settings.CRAWLER_DELAY = float(crawl["crawler_delay"])
    if "cache_ttl" in crawl and crawl["cache_ttl"] is not None:
        settings.CACHE_TTL = int(crawl["cache_ttl"])
    if "auto_refresh_seconds" in crawl and crawl["auto_refresh_seconds"] is not None:
        settings.FRONTEND_REFETCH_INTERVAL = int(crawl["auto_refresh_seconds"])


def ensure_loaded() -> Dict[str, Any]:
    global _runtime_state, _loaded
    if not _loaded:
        _runtime_state = _read_disk()
        _apply_to_live_settings(_runtime_state)
        _loaded = True
    return _runtime_state


def get_provider_models_list(spec: Dict[str, str]) -> List[str]:
    state = ensure_loaded()
    ov = (state.get("providers") or {}).get(spec["value"]) or {}
    if isinstance(ov.get("models"), list) and ov["models"]:
        return [str(m).strip() for m in ov["models"] if str(m).strip()]
    if spec["models_attr"]:
        raw = getattr(settings, spec["models_attr"], "") or ""
        return [m.strip() for m in raw.split(",") if m.strip()]
    return [m.strip() for m in DEFAULT_ANTHROPIC_MODELS.split(",") if m.strip()]


def get_provider_secret(spec: Dict[str, str]) -> Optional[str]:
    ensure_loaded()
    val = getattr(settings, spec["key_attr"], None)
    if not val and spec["alt_key_attr"]:
        val = getattr(settings, spec["alt_key_attr"], None)
    return val


def get_full_settings_view() -> Dict[str, Any]:
    """Build the full sanitized settings payload for the Settings Center UI."""
    state = ensure_loaded()

    providers_view = []
    for spec in PROVIDER_SPECS:
        secret = get_provider_secret(spec)
        base_url = getattr(settings, spec["base_url_attr"], None) or spec["default_base_url"]
        providers_view.append(
            {
                "value": spec["value"],
                "label": spec["label"],
                "label_en": spec["label_en"],
                "has_api_key": bool(secret),
                "api_key_masked": mask_secret(secret),
                "base_url": base_url,
                "default_base_url": spec["default_base_url"],
                "models": get_provider_models_list(spec),
            }
        )

    saved_agents = state.get("agents") or {}
    agents_view: Dict[str, Dict[str, Any]] = {}
    for name, default_cfg in DEFAULT_AGENT_PROFILES.items():
        merged = copy.deepcopy(default_cfg)
        if isinstance(saved_agents.get(name), dict):
            merged.update(saved_agents[name])
        agents_view[name] = merged

    debate_view = copy.deepcopy(DEFAULT_DEBATE_SETTINGS)
    if isinstance(state.get("debate"), dict):
        debate_view.update(state["debate"])

    crawl_view = copy.deepcopy(DEFAULT_CRAWL_SETTINGS)
    crawl_view.update(
        {
            "auto_refresh_seconds": settings.FRONTEND_REFETCH_INTERVAL,
            "crawler_timeout": settings.CRAWLER_TIMEOUT,
            "crawler_max_retries": settings.CRAWLER_MAX_RETRIES,
            "crawler_delay": settings.CRAWLER_DELAY,
            "cache_ttl": settings.CACHE_TTL,
        }
    )
    if isinstance(state.get("crawl"), dict):
        crawl_view.update(state["crawl"])

    quant_view = copy.deepcopy(DEFAULT_QUANT_SETTINGS)
    if isinstance(state.get("quant"), dict):
        quant_view.update(state["quant"])

    return {
        "inference": {
            "default_provider": settings.LLM_PROVIDER,
            "default_model": settings.LLM_MODEL,
            "temperature": settings.LLM_TEMPERATURE,
            "max_tokens": settings.LLM_MAX_TOKENS,
            "timeout": settings.LLM_TIMEOUT,
        },
        "providers": providers_view,
        "agents": agents_view,
        "debate": debate_view,
        "search": {
            "bochaai_has_key": bool(settings.BOCHAAI_API_KEY),
            "bochaai_api_key_masked": mask_secret(settings.BOCHAAI_API_KEY),
            "bochaai_endpoint": settings.BOCHAAI_ENDPOINT,
        },
        "crawl": crawl_view,
        "quant": quant_view,
        "embedding": {
            "provider": settings.EMBEDDING_PROVIDER,
            "model": settings.EMBEDDING_MODEL,
            "batch_size": settings.EMBEDDING_BATCH_SIZE,
            "timeout": settings.EMBEDDING_TIMEOUT,
            "base_url": settings.EMBEDDING_BASE_URL or "",
        },
        "infra": {
            "app_mode": settings.APP_MODE,
            "debug": settings.DEBUG,
            "postgres": f"{settings.POSTGRES_HOST}:{settings.POSTGRES_PORT}/{settings.POSTGRES_DB}",
            "redis": f"{settings.REDIS_HOST}:{settings.REDIS_PORT}/{settings.REDIS_DB}",
            "neo4j": settings.NEO4J_URI,
            "milvus": f"{settings.MILVUS_HOST}:{settings.MILVUS_PORT}/{settings.MILVUS_COLLECTION_NAME}",
        },
    }


def update_runtime_settings(patch: Dict[str, Any]) -> Dict[str, Any]:
    """Merge partial settings updates, persist to disk, and apply live."""
    state = copy.deepcopy(ensure_loaded())

    if isinstance(patch.get("inference"), dict):
        state.setdefault("inference", {}).update(patch["inference"])

    if isinstance(patch.get("providers"), dict):
        prov_state = state.setdefault("providers", {})
        for pid, ov in patch["providers"].items():
            if not isinstance(ov, dict):
                continue
            target = prov_state.setdefault(pid, {})
            if "api_key" in ov:
                raw_key = ov["api_key"]
                if raw_key == "":
                    target["api_key"] = ""
                elif raw_key and not _is_masked(raw_key):
                    target["api_key"] = raw_key.strip()
            if "base_url" in ov and ov["base_url"] is not None:
                target["base_url"] = str(ov["base_url"]).strip()
            if "models" in ov and isinstance(ov["models"], list):
                target["models"] = [str(m).strip() for m in ov["models"] if str(m).strip()]

    if isinstance(patch.get("agents"), dict):
        agents_state = state.setdefault("agents", {})
        for name, cfg in patch["agents"].items():
            if name in DEFAULT_AGENT_PROFILES and isinstance(cfg, dict):
                agents_state.setdefault(name, {}).update(cfg)

    if isinstance(patch.get("debate"), dict):
        state.setdefault("debate", {}).update(patch["debate"])

    if isinstance(patch.get("search"), dict):
        s_patch = patch["search"]
        s_state = state.setdefault("search", {})
        if "bochaai_api_key" in s_patch:
            raw = s_patch["bochaai_api_key"]
            if raw == "":
                s_state["bochaai_api_key"] = ""
            elif raw and not _is_masked(raw):
                s_state["bochaai_api_key"] = raw.strip()
        if "bochaai_endpoint" in s_patch and s_patch["bochaai_endpoint"] is not None:
            s_state["bochaai_endpoint"] = str(s_patch["bochaai_endpoint"]).strip()

    if isinstance(patch.get("crawl"), dict):
        state.setdefault("crawl", {}).update(patch["crawl"])

    if isinstance(patch.get("quant"), dict):
        state.setdefault("quant", {}).update(patch["quant"])

    if isinstance(patch.get("embedding"), dict):
        state.setdefault("embedding", {}).update(patch["embedding"])

    global _runtime_state
    _runtime_state = state
    _write_disk(state)
    _apply_to_live_settings(state)
    return get_full_settings_view()


def get_agent_override(agent_name: str) -> Dict[str, Any]:
    """Return effective runtime config for one agent (used by debate/analysis)."""
    view = get_full_settings_view()
    return view["agents"].get(agent_name, copy.deepcopy(DEFAULT_AGENT_PROFILES.get(agent_name, {})))
