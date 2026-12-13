import requests
import base64
import os
from typing import List, Dict, Optional
from urllib.parse import quote
from dotenv import load_dotenv

load_dotenv()

GITHUB_TOKEN = (os.getenv("GITHUB_TOKEN") or "").strip()
if GITHUB_TOKEN.startswith("your_"):  # untouched .env.example placeholder
    GITHUB_TOKEN = ""

HEADERS = {"Accept": "application/vnd.github.v3+json"}
# GitHub answers 401 to a bogus token, so only send the header when one is set.
if GITHUB_TOKEN:
    HEADERS["Authorization"] = f"token {GITHUB_TOKEN}"

CODE_EXTENSIONS = {
    ".py",
    ".js",
    ".ts",
    ".java",
    ".cpp",
    ".c",
    ".h",
    ".cs",
    ".go",
    ".rs",
    ".rb",
    ".php",
    ".swift",
    ".kt",
    ".scala",
    ".sql",
    ".sh",
    ".yaml",
    ".yml",
    ".json",
    ".toml",
    ".md",
    ".html",
    ".css",
    ".jsx",
    ".tsx",
}

SKIP_DIRS = {
    "node_modules",
    ".git",
    "vendor",
    "dist",
    "build",
    "__pycache__",
    ".venv",
    "venv",
    ".idea",
    ".vscode",
    "coverage",
    ".next",
    "out",
    "target",
    "bin",
    "obj",
}

MAX_FILE_SIZE = 80 * 1024  # 80KB per file
MAX_FILES = 100  # Max files to index


def parse_repo_url(url: str) -> tuple:
    url = url.strip().split("?")[0].split("#")[0].rstrip("/")
    if "github.com/" in url:
        parts = url.split("github.com/")[-1].split("/")
        if len(parts) >= 2:
            return parts[0], parts[1].removesuffix(".git")
    raise ValueError(f"Invalid GitHub URL. Expected: https://github.com/owner/repo")


def get_repo_info(owner: str, repo: str) -> dict:
    res = requests.get(
        f"https://api.github.com/repos/{owner}/{repo}", headers=HEADERS, timeout=10
    )
    if res.status_code == 404:
        raise ValueError(f"Repository {owner}/{repo} not found or is private")
    if res.status_code == 401:
        raise ValueError("GitHub rejected GITHUB_TOKEN. Fix or remove it in .env")
    if res.status_code in (403, 429):
        raise ValueError(
            "GitHub rate limit reached. Wait up to an hour, or set GITHUB_TOKEN in .env"
        )
    res.raise_for_status()
    d = res.json()
    return {
        "name": d["name"],
        "full_name": d["full_name"],
        "description": d.get("description") or "No description",
        "language": d.get("language") or "Unknown",
        "stars": d["stargazers_count"],
        "forks": d["forks_count"],
        "default_branch": d.get("default_branch", "main"),
        "url": d["html_url"],
    }


def get_file_tree(owner: str, repo: str, branch: str) -> List[dict]:
    for b in [branch, "main", "master"]:
        try:
            res = requests.get(
                f"https://api.github.com/repos/{owner}/{repo}/git/trees/{b}?recursive=1",
                headers=HEADERS,
                timeout=15,
            )
            if res.status_code == 200:
                return [i for i in res.json().get("tree", []) if i["type"] == "blob"]
        except Exception:
            continue
    return []


def should_include(path: str, size: int) -> bool:
    if size > MAX_FILE_SIZE:
        return False
    parts = path.split("/")
    for part in parts[:-1]:
        if part in SKIP_DIRS:
            return False
    ext = "." + path.rsplit(".", 1)[-1].lower() if "." in path else ""
    return ext in CODE_EXTENSIONS


def fetch_file_content(
    owner: str, repo: str, path: str, branch: str
) -> Optional[str]:
    try:
        if not GITHUB_TOKEN:
            # One API call per file would exhaust the 60/hour anonymous limit;
            # raw.githubusercontent.com does not count against it.
            res = requests.get(
                f"https://raw.githubusercontent.com/{owner}/{repo}/{quote(branch)}/{quote(path)}",
                timeout=10,
            )
            if res.status_code == 200:
                return res.content.decode("utf-8", errors="ignore")
            return None
        res = requests.get(
            f"https://api.github.com/repos/{owner}/{repo}/contents/{quote(path)}",
            headers=HEADERS,
            timeout=10,
        )
        if res.status_code == 200:
            d = res.json()
            if d.get("encoding") == "base64":
                return base64.b64decode(d["content"]).decode("utf-8", errors="ignore")
    except Exception:
        pass
    return None


def fetch_repo(url: str) -> dict:
    owner, repo = parse_repo_url(url)
    info = get_repo_info(owner, repo)
    tree = get_file_tree(owner, repo, info["default_branch"])

    all_paths = [i["path"] for i in tree]
    files = []

    indexable = [i for i in tree if should_include(i["path"], i.get("size", 0))]
    indexable = indexable[:MAX_FILES]

    for item in indexable:
        content = fetch_file_content(
            owner, repo, item["path"], info["default_branch"]
        )
        if content and content.strip():
            files.append(
                {
                    "path": item["path"],
                    "content": content,
                    "language": (
                        item["path"].rsplit(".", 1)[-1]
                        if "." in item["path"]
                        else "txt"
                    ),
                }
            )

    return {
        "info": info,
        "files": files,
        "file_tree": all_paths[:300],
        "total_files_indexed": len(files),
    }
