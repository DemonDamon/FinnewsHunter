"""Tests for the global-agent reply feedback endpoint.

Covers appending a labelled feedback event (up rating with text), rating
validation, text length validation, and the rating=null cancellation event.
Uses TestClient with _FEEDBACK_PATH monkeypatched to a tmp file; no network,
LLM, or DB access is involved.

Run with:
  cd backend && python -m pytest tests/test_meta_agent_feedback.py -q

Author: Damon Li
"""

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1 import agents as agents_mod


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """TestClient over the agents router with feedback redirected to tmp_path."""
    feedback_path = tmp_path / "meta_agent_feedback.jsonl"
    monkeypatch.setattr(agents_mod, "_FEEDBACK_PATH", feedback_path)
    app = FastAPI()
    app.include_router(agents_mod.router, prefix="/api/v1/agents")
    return TestClient(app), feedback_path


def _read_lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def test_up_feedback_with_text_appends_complete_record(client):
    test_client, feedback_path = client
    resp = test_client.post(
        "/api/v1/agents/meta-agent/feedback",
        json={
            "session_id": "sess-1",
            "message_id": "msg-1",
            "rating": "up",
            "text": "回答准确，数据齐全",
            "question": "茅台最近有多少新闻？",
            "answer": "最近30天共128条新闻。",
        },
    )
    assert resp.status_code == 200
    assert resp.json() == {"success": True}
    records = _read_lines(feedback_path)
    assert len(records) == 1
    record = records[0]
    assert record["ts"]
    assert record["session_id"] == "sess-1"
    assert record["message_id"] == "msg-1"
    assert record["rating"] == "up"
    assert record["text"] == "回答准确，数据齐全"
    assert record["question"] == "茅台最近有多少新闻？"
    assert record["answer"] == "最近30天共128条新闻。"
    # ensure_ascii=False: Chinese text is stored as-is, not as \uXXXX escapes.
    assert "回答准确" in feedback_path.read_text(encoding="utf-8")


def test_invalid_rating_rejected(client):
    test_client, feedback_path = client
    resp = test_client.post(
        "/api/v1/agents/meta-agent/feedback",
        json={"session_id": "sess-1", "message_id": "msg-1", "rating": "sideways"},
    )
    assert resp.status_code == 422
    assert not feedback_path.exists()


def test_overlong_text_rejected(client):
    test_client, feedback_path = client
    resp = test_client.post(
        "/api/v1/agents/meta-agent/feedback",
        json={
            "session_id": "sess-1",
            "message_id": "msg-1",
            "rating": "down",
            "text": "x" * 2001,
        },
    )
    assert resp.status_code == 422
    assert not feedback_path.exists()


def test_null_rating_cancellation_event_appends(client):
    test_client, feedback_path = client
    resp = test_client.post(
        "/api/v1/agents/meta-agent/feedback",
        json={
            "session_id": "sess-1",
            "message_id": "msg-1",
            "rating": None,
            "text": None,
            "question": "茅台最近有多少新闻？",
            "answer": "最近30天共128条新闻。",
        },
    )
    assert resp.status_code == 200
    assert resp.json() == {"success": True}
    records = _read_lines(feedback_path)
    assert len(records) == 1
    assert records[0]["rating"] is None
    assert records[0]["text"] is None
    assert records[0]["message_id"] == "msg-1"
