<div align="center">
  <br/>
  <img src="https://img.shields.io/badge/version-1.0.0-2ea043?style=flat-square" alt="Version"/>
  <img src="https://img.shields.io/badge/license-MIT-2ea043?style=flat-square" alt="License"/>
  <img src="https://img.shields.io/badge/python-≥3.10-2ea043?style=flat-square" alt="Python"/>
  <br/><br/>
</div>

# 🧠 GitMind

**GitMind** is an AI-powered assistant that lets you chat with any public GitHub repository. Paste a repo URL, let GitMind index the codebase using RAG, and ask questions in natural language — like having a senior engineer who's read every line of the project.

---

## ✨ Features

- **📦 Chat with any GitHub repo** — Enter a URL, GitMind fetches, indexes, and is ready to answer
- **🧠 RAG-powered answers** — Retrieval-Augmented Generation over the actual codebase for grounded, citeable responses
- **⚡ Groq** — Ultra-fast inference via Groq's LPU infrastructure using GPT-OSS 120B
- **📐 Semantic code search** — ChromaDB with Sentence-BERT embeddings finds relevant code chunks
- **✂️ Short answers** — A direct answer and a few bullets by default; ask for detail when you want more
- **🔗 Source citations** — Click a citation to see the exact lines highlighted in the built-in file viewer, or open them on GitHub
- **📁 Interactive file tree** — Browse files, read them, and ask about just one file
- **🌗 Light and dark themes** — Follows your system, with a manual switch
- **💬 Chat history** — Context-aware conversation that remembers recent turns
- **🌐 Lightweight browser UI** — FastAPI-served vanilla HTML/CSS/JS frontend, no build step

---

## 🖼️ Screenshots

| Chat UI                                               | Repository loaded                                               |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| _<!-- TODO: Add screenshot of the chat interface -->_ | _<!-- TODO: Add screenshot of a loaded repo with file tree -->_ |

---

## 🏗️ Project Structure

```
gitmind/
├── backend/
│   ├── __init__.py
│   ├── main.py             # FastAPI app — routes, state, CORS
│   ├── chat.py             # Groq LLM interaction layer
│   ├── rag.py              # RAG engine — ChromaDB indexing & query
│   └── github_fetcher.py   # GitHub API client — file fetching & parsing
├── frontend/
│   ├── index.html           # Single-page UI
│   ├── style.css            # Light and dark styles
│   └── app.js               # UI logic, API calls, Markdown rendering
├── tests/
│   └── test_smoke.py        # Smoke tests
├── .env.example             # Environment variable template
├── .gitignore
├── LICENSE                  # MIT License
├── pyproject.toml           # Project metadata & dependencies
├── requirements.txt         # Pinned dependencies
├── run.sh                   # Launcher for Linux/macOS
├── run.cmd / run.ps1        # One-command launcher for Windows
└── README.md
```

---

## 🚀 Quick Start

### Prerequisites

- Python **≥ 3.10**
- A [Groq API key](https://console.groq.com/) (free tier available)
- (Optional) A [GitHub personal access token](https://github.com/settings/tokens) to avoid rate limits

### Installation

```bash
# Clone the repository
git clone https://github.com/Harshil-Mittal/gitmind.git
cd gitmind

# Create and activate a virtual environment
python3 -m venv .venv
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### Configuration

```bash
cp .env.example .env
```

Edit `.env` with your API keys:

```env
GROQ_API_KEY=gsk_your_groq_api_key
GITHUB_TOKEN=ghp_your_github_token    # optional, only needed if you hit rate limits
GROQ_MODEL=openai/gpt-oss-120b         # optional, this is the default
```

### Run

On Windows, one command installs everything on first use, asks for your Groq key, starts the server and opens the browser:

```bat
run.cmd
```

On Linux/macOS:

```bash
./run.sh
```

Or manually:

```bash
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

Open **[http://127.0.0.1:8000/app](http://127.0.0.1:8000/app)** in your browser.

---

## 🧪 Running Tests

```bash
# Install test dependencies
pip install pytest
pytest tests/ -v
```

---

## 📖 API Reference

| Method | Endpoint       | Description                                    |
| ------ | -------------- | ---------------------------------------------- |
| `GET`  | `/`            | Health check — returns app status              |
| `POST` | `/repo/load`   | Start indexing a repository (`{"url": "..."}`) |
| `GET`  | `/repo/status` | Poll indexing progress                         |
| `GET`  | `/repo/file`   | Read one indexed file (`?path=...`)            |
| `POST` | `/chat`        | Ask a question; optional `file` limits it to one file |
| `POST` | `/chat/clear`  | Clear chat history                             |
| `POST` | `/repo/reset`  | Reset session — unload the current repo        |

---

## 🧱 Tech Stack

| Layer               | Technology                         |
| ------------------- | ---------------------------------- |
| **Backend**         | FastAPI (Python)                   |
| **Vector Database** | ChromaDB (ephemeral, in-memory)    |
| **Embeddings**      | Sentence-BERT (`all-MiniLM-L6-v2`) |
| **LLM**             | Groq — GPT-OSS 120B (configurable) |
| **Frontend**        | Vanilla HTML / CSS / JS            |
| **Markdown**        | marked.js + highlight.js           |

---

## 🛡️ Security

- **API keys are never committed** — the `.env` file is in `.gitignore` by default
- GitHub token is stored locally and used only for API requests
- No data leaves your machine except API calls to Groq and GitHub

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.

---

<div align="center">
  Built with ☕ by <a href="https://github.com/Harshil-Mittal">Harshil Mittal</a>
</div>
