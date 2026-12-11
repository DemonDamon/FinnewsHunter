"""Custom providers must route via openai/ prefix in LiteLLM.

Regression coverage for the debate failure:
``litellm.BadRequestError: LLM Provider NOT provided`` when a custom
provider's bare model id (e.g. ``glm-5.3-flash``) was passed straight to
LiteLLM with a custom base_url.

Run with:  PYTHONPATH=backend python -m pytest backend/tests/test_llm_custom_provider_prefix.py
"""

from __future__ import annotations

import pytest


@pytest.fixture()
def runtime(tmp_path, monkeypatch):
    import app.core.runtime_settings as rs

    monkeypatch.setattr(rs, "SETTINGS_FILE", tmp_path / "app_settings.json")
    rs._runtime_state = {}
    rs._loaded = False
    yield rs
    rs._runtime_state = {}
    rs._loaded = False


def test_custom_provider_model_gets_openai_prefix(runtime) -> None:
    runtime.create_custom_provider(
        {
            "id": "caixun",
            "displayName": "彩讯",
            "baseUrl": "http://aibox.example.com:2026/v1",
            "apiKey": "sk-test",
            "models": ["glm-5.3-flash"],
        }
    )

    from app.services.llm_service import LLMService

    service = LLMService(provider="caixun", model="glm-5.3-flash")
    assert service.llm_provider.model == "openai/glm-5.3-flash"
    assert service.llm_provider.base_url == "http://aibox.example.com:2026/v1"
    assert service.llm_provider.api_key == "sk-test"


def test_builtin_provider_model_is_not_prefixed(runtime) -> None:
    from app.services.llm_service import LLMService

    service = LLMService(provider="deepseek", model="deepseek-chat")
    assert service.llm_provider.model == "deepseek-chat"
