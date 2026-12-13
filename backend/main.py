import os
import re
import threading
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from groq import (
    APIConnectionError,
    APIStatusError,
    AuthenticationError,
    RateLimitError,
)
from pydantic import BaseModel
from typing import List, Dict, Optional

from backend.github_fetcher import fetch_repo
from backend.rag import RAGEngine
from backend.chat import ask

app = FastAPI(title="GitMind", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── App State ─────────────────────────────────────────────────────────────────
class AppState:
    def __init__(self):
        self.rag = RAGEngine()
        self.chat_history: List[Dict] = []
        self.status = "idle"  # idle | fetching | indexing | ready | error
        self.progress = ""
        self.repo_data: Optional[dict] = None
        self.error: Optional[str] = None


state = AppState()


# ── Models ────────────────────────────────────────────────────────────────────
class RepoRequest(BaseModel):
    url: str


class ChatRequest(BaseModel):
    question: str
    file: Optional[str] = None  # limit the answer to this file


# ── Background loader ─────────────────────────────────────────────────────────
def _load_worker(url: str):
    try:
        state.status = "fetching"
        state.progress = "Fetching repository files from GitHub..."
        state.error = None

        data = fetch_repo(url)

        if not data["files"]:
            state.status = "error"
            state.error = "No indexable files found. The repo may be empty, private, or only contains binary files."
            return

        state.status = "indexing"
        state.progress = (
            f"Indexing {data['total_files_indexed']} files into knowledge base..."
        )

        chunks = state.rag.index_repo(data)
        state.repo_data = data
        state.chat_history = []

        state.status = "ready"
        state.progress = f"Ready — {chunks} chunks indexed"

    except ValueError as e:
        state.status = "error"
        state.error = str(e)
    except Exception as e:
        state.status = "error"
        state.error = f"Unexpected error: {str(e)}"


def _indexed_files() -> Dict[str, str]:
    if not state.repo_data:
        return {}
    return {f["path"]: f["content"] for f in state.repo_data["files"]}


def _mentioned_file(question: str) -> Optional[str]:
    """The longest indexed path written out in the question, if any."""
    for path in sorted(_indexed_files(), key=len, reverse=True):
        if re.search(rf"(?<![\w./-]){re.escape(path)}(?![\w/-])", question):
            return path
    return None


# ── Endpoints ─────────────────────────────────────────────────────────────────
@app.get("/")
def root():
    return {"app": "GitMind", "status": state.status, "ui": "/app"}


@app.post("/repo/load")
def load_repo(req: RepoRequest):
    if state.status in ("fetching", "indexing"):
        raise HTTPException(
            status_code=400, detail="Already loading a repository. Please wait."
        )

    state.status = "fetching"
    state.progress = "Starting..."
    state.error = None

    thread = threading.Thread(target=_load_worker, args=(req.url,), daemon=True)
    thread.start()

    return {"status": "started", "message": "Repository loading started"}


@app.get("/repo/status")
def repo_status():
    return {
        "status": state.status,
        "progress": state.progress,
        "error": state.error,
        "loaded": state.rag.is_ready(),
        "repo": state.rag.repo_info if state.rag.is_ready() else None,
        "chunks": state.rag.chunk_count if state.rag.is_ready() else 0,
        "files_indexed": (
            state.repo_data["total_files_indexed"] if state.repo_data else 0
        ),
        "file_tree": state.repo_data["file_tree"] if state.repo_data else [],
        "indexed_paths": list(_indexed_files()),
    }


@app.get("/repo/file")
def repo_file(path: str):
    content = _indexed_files().get(path)
    if content is None:
        raise HTTPException(status_code=404, detail="This file was not indexed.")
    return {"path": path, "content": content}


@app.post("/chat")
def chat(req: ChatRequest):
    if not state.rag.is_ready():
        raise HTTPException(status_code=400, detail="No repository loaded.")
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    if req.file and req.file not in _indexed_files():
        raise HTTPException(status_code=400, detail="This file was not indexed.")
    path = req.file or _mentioned_file(req.question)
    chunks = state.rag.query(req.question, path=path)
    question = f"About the file {req.file}: {req.question}" if req.file else req.question
    try:
        answer = ask(
            question=question,
            chunks=chunks,
            repo_info=state.rag.repo_info,
            history=state.chat_history,
        )
    except AuthenticationError:
        raise HTTPException(
            status_code=502, detail="Groq rejected GROQ_API_KEY. Check it in .env"
        )
    except RateLimitError:
        raise HTTPException(
            status_code=429,
            detail="Groq's rate limit was reached. Wait a minute and ask again.",
        )
    except APIStatusError as e:
        raise HTTPException(status_code=502, detail=f"Groq error: {e.message}")
    except APIConnectionError:
        raise HTTPException(status_code=502, detail="Could not reach the Groq API.")

    state.chat_history.append({"role": "user", "content": question})
    state.chat_history.append({"role": "assistant", "content": answer})

    # Keep last 20 messages
    if len(state.chat_history) > 20:
        state.chat_history = state.chat_history[-20:]

    return {
        "answer": answer,
        "sources": [{"path": c["path"], "line": c["start_line"]} for c in chunks],
    }


@app.post("/chat/clear")
def clear_chat():
    state.chat_history = []
    return {"status": "cleared"}


@app.post("/repo/reset")
def reset():
    state.status = "idle"
    state.progress = ""
    state.error = None
    state.repo_data = None
    state.chat_history = []
    state.rag = RAGEngine()
    return {"status": "reset"}


# ── Frontend ──────────────────────────────────────────────────────────────────
frontend = os.path.join(os.path.dirname(__file__), "..", "frontend")
if os.path.exists(frontend):
    app.mount("/static", StaticFiles(directory=frontend), name="static")

    @app.get("/app")
    def serve():
        return FileResponse(os.path.join(frontend, "index.html"))
