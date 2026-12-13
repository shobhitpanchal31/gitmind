import chromadb
from chromadb.utils.embedding_functions import SentenceTransformerEmbeddingFunction
from typing import List, Dict, Optional
import hashlib


class RAGEngine:
    def __init__(self):
        self.client = chromadb.EphemeralClient()
        self.ef = SentenceTransformerEmbeddingFunction(model_name="all-MiniLM-L6-v2")
        self.collection = None
        self.repo_info: Optional[dict] = None
        self.chunk_count = 0

    def _chunk_file(self, path: str, content: str, chunk_size: int = 60) -> List[dict]:
        lines = content.split("\n")
        chunks = []
        overlap = 10
        step = max(1, chunk_size - overlap)
        for i in range(0, max(1, len(lines)), step):
            chunk_lines = lines[i : i + chunk_size]
            text = "\n".join(chunk_lines).strip()
            if text:
                chunks.append(
                    {
                        "text": f"### File: {path}\n\n{text}",
                        "path": path,
                        "start_line": i + 1,
                    }
                )
        return chunks

    def index_repo(self, repo_data: dict) -> int:
        self.repo_info = repo_data["info"]
        name = (
            "repo_"
            + hashlib.md5(repo_data["info"]["full_name"].encode()).hexdigest()[:10]
        )
        try:
            self.client.delete_collection(name)
        except Exception:
            pass
        self.collection = self.client.create_collection(
            name=name, embedding_function=self.ef, metadata={"hnsw:space": "cosine"}
        )
        all_chunks = []
        for f in repo_data["files"]:
            all_chunks.extend(self._chunk_file(f["path"], f["content"]))
        if not all_chunks:
            return 0
        for i in range(0, len(all_chunks), 100):
            b = all_chunks[i : i + 100]
            self.collection.add(
                documents=[c["text"] for c in b],
                metadatas=[
                    {"path": c["path"], "start_line": c["start_line"]} for c in b
                ],
                ids=[f"c_{i + j}" for j in range(len(b))],
            )
        self.chunk_count = len(all_chunks)
        return self.chunk_count

    def query(self, question: str, n: int = 6) -> List[dict]:
        if not self.collection or self.collection.count() == 0:
            return []
        results = self.collection.query(
            query_texts=[question], n_results=min(n, self.collection.count())
        )
        out = []
        if results["documents"]:
            for doc, meta in zip(results["documents"][0], results["metadatas"][0]):
                out.append(
                    {
                        "text": doc,
                        "path": meta.get("path", ""),
                        "start_line": meta.get("start_line", 0),
                    }
                )
        return out

    def is_ready(self) -> bool:
        return self.collection is not None and self.chunk_count > 0
