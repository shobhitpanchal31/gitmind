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
