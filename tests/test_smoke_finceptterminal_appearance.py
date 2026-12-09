#!/usr/bin/env python3
"""Smoke checks for the shared FinnewsHunter appearance tokens.

Author: Damon Li
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
TOKENS_PATH = REPO_ROOT / "frontend/src/theme/appearance-tokens.json"
APPEARANCE_TS = REPO_ROOT / "frontend/src/theme/appearance.ts"
INDEX_CSS = REPO_ROOT / "frontend/src/index.css"
MAIN_TSX = REPO_ROOT / "frontend/src/main.tsx"
LAYOUT_TSX = REPO_ROOT / "frontend/src/layout/MainLayout.tsx"
KLINE_TSX = REPO_ROOT / "frontend/src/components/KLineChart.tsx"
STOCK_PAGE = REPO_ROOT / "frontend/src/pages/StockAnalysisPage.tsx"

PRICE_DIRECTION = ("up", "down")
STATUS_ROLES = ("success", "danger")


def _load_tokens() -> dict:
    return json.loads(TOKENS_PATH.read_text(encoding="utf-8"))


def assert_direction_separated(payload: dict) -> None:
    """Price direction stays fixed, and status colors are different roles."""
    direction = payload["direction"]
    forbidden = {direction["up"], direction["down"], direction["flat"]}
    assert direction["up"] != direction["down"]
    for mode_name in ("light", "dark"):
        surface = payload[mode_name]
        for role in STATUS_ROLES:
            assert surface[role] not in forbidden
        assert surface["success"] != surface["danger"]
        assert surface["bg"] != surface["surface"]
    assert payload["light"]["bg"] != payload["dark"]["bg"]
    for series in payload["series"]:
        assert series not in forbidden


def test_shared_tokens_keep_a_share_direction() -> None:
    payload = _load_tokens()
    assert payload["defaultMode"] == "light"
    assert payload["direction"]["up"] == "#EF5350"
    assert payload["direction"]["down"] == "#26A69A"
    assert_direction_separated(payload)

    css = INDEX_CSS.read_text(encoding="utf-8")
    assert payload["light"]["bg"] in css
    assert payload["dark"]["bg"] in css
    assert payload["direction"]["up"] in css
    assert payload["direction"]["down"] in css
    assert "var(--fh-bg)" in css
    assert "var(--fh-text)" in css


def test_colliding_status_color_is_rejected() -> None:
    payload = _load_tokens()
    payload["light"]["success"] = payload["direction"]["up"]
    with pytest.raises(AssertionError):
        assert_direction_separated(payload)


def test_shell_and_chart_read_the_same_tokens() -> None:
    appearance = APPEARANCE_TS.read_text(encoding="utf-8")
    layout = LAYOUT_TSX.read_text(encoding="utf-8")
    chart = KLINE_TSX.read_text(encoding="utf-8")
    stock = STOCK_PAGE.read_text(encoding="utf-8")
    main = MAIN_TSX.read_text(encoding="utf-8")

    assert "stored === 'dark'" in appearance
    assert "applyStoredAppearance" in main
    assert "bg-[var(--fh-bg)]" in layout
    assert "bg-gray-50" not in layout
    assert "tokensFor" in chart
    assert "appearance.up" in chart
    assert "appearance.down" in chart
    assert 'theme="light"' not in stock
    assert 'theme="light"' not in chart
    assert "backend/app/research" not in appearance
    assert "finnews.start_research" not in appearance
