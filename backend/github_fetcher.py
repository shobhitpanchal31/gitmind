import requests
import base64
import os
from typing import List, Dict, Optional
from dotenv import load_dotenv

load_dotenv()

GITHUB_TOKEN = os.getenv("GITHUB_TOKEN")
HEADERS = {
    "Authorization": f"token {GITHUB_TOKEN}",
    "Accept": "application/vnd.github.v3+json",
}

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
    url = url.strip().rstrip("/")
    if "github.com/" in url:
        parts = url.split("github.com/")[-1].split("/")
        if len(parts) >= 2:
            return parts[0], parts[1]
    raise ValueError(f"Invalid GitHub URL. Expected: https://github.com/owner/repo")


def get_repo_info(owner: str, repo: str) -> dict:
    res = requests.get(
        f"https://api.github.com/repos/{owner}/{repo}", headers=HEADERS, timeout=10
    )
    if res.status_code == 404:
        raise ValueError(f"Repository {owner}/{repo} not found or is private")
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


def fetch_file_content(owner: str, repo: str, path: str) -> Optional[str]:
    try:
        res = requests.get(
            f"https://api.github.com/repos/{owner}/{repo}/contents/{path}",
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
        content = fetch_file_content(owner, repo, item["path"])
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
