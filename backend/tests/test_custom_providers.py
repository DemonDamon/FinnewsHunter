"""Tests for custom provider management in runtime settings.

Mirrors the enterprise admin-console provider flow: create from template
payload or custom fields, reject duplicates/invalid ids, delete with
default-provider fallback, and keep secrets masked in the settings view.

Run with:  PYTHONPATH=backend python -m pytest backend/tests/test_custom_providers.py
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


def test_create_custom_provider_and_view_masks_secret(runtime) -> None:
    created = runtime.create_custom_provider(
        {
            "id": "MiniMax",
            "displayName": "MiniMax",
            "baseUrl": "https://api.minimax.chat/v1",
            "apiKey": "sk-test-secret-1234",
            "route": "third-party",
            "models": ["abab6.5-chat"],
        }
    )
    assert created["value"] == "minimax"
    assert created["custom"] is True
    assert created["has_api_key"] is True
    assert "sk-test-secret-1234" not in created["api_key_masked"]

    view = runtime.get_full_settings_view()
    match = [p for p in view["providers"] if p["value"] == "minimax"]
    assert len(match) == 1
    assert match[0]["custom"] is True
    assert match[0]["models"] == ["abab6.5-chat"]
    assert "sk-test-secret-1234" not in match[0]["api_key_masked"]
    assert [t["id"] for t in view["provider_templates"]][-1] == "ollama"

    resolved = runtime.get_custom_provider("minimax")
    assert resolved is not None
    assert resolved["api_key"] == "sk-test-secret-1234"
    assert resolved["base_url"] == "https://api.minimax.chat/v1"


def test_create_rejects_builtin_duplicate_and_invalid(runtime) -> None:
    with pytest.raises(ValueError):
        runtime.create_custom_provider(
            {"id": "openai", "baseUrl": "https://api.openai.com/v1"}
        )
    with pytest.raises(ValueError):
        runtime.create_custom_provider(
            {"id": "中文厂商", "baseUrl": "https://example.com/v1"}
        )
    with pytest.raises(ValueError):
        runtime.create_custom_provider(
            {"id": "ollama-local", "baseUrl": "127.0.0.1:11434/v1"}
        )

    runtime.create_custom_provider(
        {"id": "ollama", "baseUrl": "http://127.0.0.1:11434/v1", "route": "local"}
    )
    with pytest.raises(ValueError):
        runtime.create_custom_provider(
            {"id": "ollama", "baseUrl": "http://127.0.0.1:11434/v1"}
        )


def test_create_accepts_chinese_id_with_slug_display_name(runtime) -> None:
    # User typed the Chinese name into the ID field and its slug into the
    # display-name field; creation derives id=caixun, label=彩讯.
    created = runtime.create_custom_provider(
        {
            "id": "彩讯",
            "displayName": "caixun",
            "baseUrl": "http://aibox.example.com:2026/v1",
            "apiKey": "sk-caixun-test",
            "route": "third-party",
        }
    )
    assert created["value"] == "caixun"
    assert created["label"] == "彩讯"
    resolved = runtime.get_custom_provider("caixun")
    assert resolved is not None
    assert resolved["api_key"] == "sk-caixun-test"


def test_delete_custom_provider_falls_back_default(runtime) -> None:
    runtime.create_custom_provider(
        {
            "id": "volcengine",
            "displayName": "火山引擎方舟",
            "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
            "models": ["doubao-pro-32k"],
        }
    )
    runtime.update_runtime_settings(
        {"inference": {"default_provider": "volcengine", "default_model": "doubao-pro-32k"}}
    )
    assert runtime.get_full_settings_view()["inference"]["default_provider"] == "volcengine"

    runtime.delete_custom_provider("volcengine")
    assert runtime.get_custom_provider("volcengine") is None
    assert runtime.get_full_settings_view()["inference"]["default_provider"] == "bailian"

    with pytest.raises(ValueError):
        runtime.delete_custom_provider("volcengine")
    with pytest.raises(ValueError):
        runtime.delete_custom_provider("openai")
