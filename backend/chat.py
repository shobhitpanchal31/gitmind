import os
from groq import APIStatusError, Groq
from typing import List, Dict
from dotenv import load_dotenv

load_dotenv()


# llama-3.3-70b-versatile was shut down by Groq on 2026-08-16.
DEFAULT_MODEL = "openai/gpt-oss-120b"

# Groq's free tier allows 8,000 tokens per minute, and a single request over that
# is refused outright. These caps keep one question near 4,000 tokens.
MAX_CONTEXT_CHARS = 9000
MAX_HISTORY_MESSAGES = 4
MAX_HISTORY_CHARS = 600  # per message
MAX_ANSWER_TOKENS = 1200


def _get_client():
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    if not api_key or api_key.startswith("your_"):  # .env.example placeholder
        return None
    return Groq(api_key=api_key)


SYSTEM_PROMPT = """You are GitMind — an expert AI assistant that helps developers deeply understand any GitHub repository.

You are given relevant code chunks retrieved from the repository. Use them as your primary source of truth.

Rules:
- Keep answers short: one or two sentences with the direct answer, then at most 3 one-line bullets. Stay under 90 words
- Only go longer when the user explicitly asks for detail
- No preamble, no closing summary, no tables, and do not repeat the question
- Include a code block only when it is essential, and keep it under 10 lines
- Cite file paths in backticks, like `src/app.py`, with no line numbers inside the backticks
- If asked about something not in the context, say so honestly, but never mention truncated text
"""


def _trim(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "\n[truncated]"


def _build_messages(
    question: str,
    chunks: List[Dict],
    repo_info: Dict,
    history: List[Dict],
    context_chars: int,
) -> List[Dict]:
    context = (
        f"Repository: {repo_info.get('full_name')}\n"
        f"Description: {repo_info.get('description')}\n"
        f"Language: {repo_info.get('language')}\n\n"
        f"Retrieved Code:\n\n"
    )
    per_chunk = context_chars // max(1, len(chunks))
    for c in chunks:
        text = _trim(c["text"], per_chunk)
        context += f"--- {c['path']} (line {c['start_line']}) ---\n{text}\n\n"

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"Here is the repository context:\n\n{context}"},
        {
            "role": "assistant",
            "content": "Got it. I've analyzed the repository. Ask me anything about the codebase.",
        },
    ]

    for m in history[-MAX_HISTORY_MESSAGES:]:
        messages.append(
            {"role": m["role"], "content": _trim(m["content"], MAX_HISTORY_CHARS)}
        )

    messages.append({"role": "user", "content": _trim(question, 4000)})
    return messages


def ask(question: str, chunks: List[Dict], repo_info: Dict, history: List[Dict]) -> str:
    client = _get_client()
    if not client:
        return (
            "Groq API is not configured yet. Please set GROQ_API_KEY in your .env file "
            "and restart the server to enable chat answers."
        )

    model = os.getenv("GROQ_MODEL") or DEFAULT_MODEL
    options = {"reasoning_effort": "low"} if "gpt-oss" in model else {}

    def complete(context_chars: int) -> str:
        res = client.chat.completions.create(
            model=model,
            messages=_build_messages(
                question, chunks, repo_info, history, context_chars
            ),
            max_tokens=MAX_ANSWER_TOKENS,
            temperature=0.1,
            **options,
        )
        return res.choices[0].message.content or "No answer came back. Try rephrasing."

    try:
        return complete(MAX_CONTEXT_CHARS)
    except APIStatusError as e:
        if e.status_code != 413:
            raise
        # Still too large for this account's limit: retry with far less code
        return complete(MAX_CONTEXT_CHARS // 3)
