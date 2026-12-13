import os
from groq import Groq
from typing import List, Dict
from dotenv import load_dotenv

load_dotenv()


def _get_client():
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return None
    return Groq(api_key=api_key)


SYSTEM_PROMPT = """You are GitMind — an expert AI assistant that helps developers deeply understand any GitHub repository.

You are given relevant code chunks retrieved from the repository. Use them as your primary source of truth.

Rules:
- Always cite specific file paths when referencing code
- Be direct and technically precise
- If asked about something not in the context, say so honestly
- Format code with proper markdown code blocks
- Explain WHY things work, not just WHAT they do
- Keep answers focused and useful
"""


def ask(question: str, chunks: List[Dict], repo_info: Dict, history: List[Dict]) -> str:
    # Build context block
    context = (
        f"Repository: {repo_info.get('full_name')}\n"
        f"Description: {repo_info.get('description')}\n"
        f"Language: {repo_info.get('language')}\n\n"
        f"Retrieved Code:\n\n"
    )
    for c in chunks:
        context += f"--- {c['path']} (line {c['start_line']}) ---\n{c['text']}\n\n"

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"Here is the repository context:\n\n{context}"},
        {
            "role": "assistant",
            "content": "Got it. I've analyzed the repository. Ask me anything about the codebase.",
        },
    ]

    # Append last 6 messages of history (3 turns)
    for m in history[-6:]:
        messages.append(m)

    messages.append({"role": "user", "content": question})

    client = _get_client()
    if not client:
        return (
            "Groq API is not configured yet. Please set GROQ_API_KEY in your .env file "
            "and restart the server to enable chat answers."
        )

    res = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=messages,
        max_tokens=1500,
        temperature=0.1,
    )

    return res.choices[0].message.content
