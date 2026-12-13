import importlib
import os
import sys
from pathlib import Path


def test_project_has_required_files():
    root = Path(__file__).resolve().parents[1]
    required = [
        "backend/main.py",
        "backend/chat.py",
        "backend/rag.py",
        "backend/github_fetcher.py",
        "frontend/index.html",
        "requirements.txt",
        ".env.example",
    ]
    for rel in required:
        assert (root / rel).exists(), f"Missing required file: {rel}"


def test_missing_groq_key_returns_helpful_message(monkeypatch):
    # Prevent load_dotenv from interfering by replacing it with a no-op
    monkeypatch.setattr("dotenv.load_dotenv", lambda: None)
    # Remove the API key from the environment
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    import backend.chat as chat_module

    importlib.reload(chat_module)
    answer = chat_module.ask(
        question="What does this repo do?",
        chunks=[],
        repo_info={"full_name": "demo/repo", "description": "", "language": "Python"},
        history=[],
    )

    assert "GROQ_API_KEY" in answer


def test_prompt_stays_within_groq_free_tier():
    from backend.chat import MAX_ANSWER_TOKENS, MAX_CONTEXT_CHARS, _build_messages

    chunks = [{"path": "a.py", "start_line": 1, "text": "x" * 50_000}] * 6
    history = [{"role": "user", "content": "y" * 20_000}] * 20
    messages = _build_messages("z" * 100, chunks, {}, history, MAX_CONTEXT_CHARS)
    chars = sum(len(m["content"]) for m in messages)

    # About 3 characters per token for code; the limit is 8,000 tokens a minute
    assert chars / 3 + MAX_ANSWER_TOKENS < 8000


def test_file_named_in_question_is_detected(monkeypatch):
    from backend import main

    files = [{"path": p, "content": ""} for p in ("utils.py", "src/utils.py")]
    monkeypatch.setattr(main.state, "repo_data", {"files": files})

    assert main._mentioned_file("Explain the file src/utils.py.") == "src/utils.py"
    assert main._mentioned_file("Explain utils.py") == "utils.py"
    assert main._mentioned_file("Explain myutils.py") is None
