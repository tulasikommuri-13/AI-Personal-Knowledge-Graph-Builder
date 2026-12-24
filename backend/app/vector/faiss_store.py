"""FAISS cosine-similarity store with owner-scoped chunk metadata."""
from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np

try:
    import faiss
except ImportError as exc:  # pragma: no cover - exercised in minimal installs
    raise ImportError("FAISS is required; install the CPU package with `pip install faiss-cpu`.") from exc

from app.schemas.models import Chunk
from app.core.metrics import instrument

log = logging.getLogger(__name__)


class FaissVectorStore:
    """Local IndexFlatIP store; unit-normalized vectors produce cosine scores.

    Persistence is optional. If ``index_dir`` is set, index and metadata files
    are replaced atomically after mutations. The directory should be a durable,
    private application volume in deployments.
    """

    INDEX_FILE = "chunks.faiss"
    METADATA_FILE = "chunks.json"

    def __init__(self, index_dir: str | Path | None = None,
                 embedding_fn: Callable[[list[Chunk]], Any] | None = None):
        self.directory = Path(index_dir).expanduser() if index_dir else None
        self.embedding_fn = embedding_fn
        self._lock = threading.RLock()
        self._index = None
        self._dimension: int | None = None
        self._rows: dict[int, dict[str, Any]] = {}
        self._next_id = 1
        if self.directory:
            self.directory.mkdir(parents=True, exist_ok=True)
            self._load()

    @staticmethod
    def _matrix(values: Any) -> np.ndarray:
        if isinstance(values, dict):
            values = values.get("embeddings", values.get("vectors"))
        if hasattr(values, "tolist"):
            values = values.tolist()
        matrix = np.asarray(values, dtype=np.float32)
        if matrix.ndim == 1:
            matrix = matrix.reshape(1, -1)
        if matrix.ndim != 2 or not matrix.shape[1] or not np.isfinite(matrix).all():
            raise ValueError("Embeddings must be a finite 2D numeric matrix.")
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        if np.any(norms == 0):
            raise ValueError("Zero-length embeddings cannot be indexed.")
        return np.ascontiguousarray(matrix / norms, dtype=np.float32)

    @staticmethod
    def _chunk_dict(chunk: Chunk) -> dict[str, Any]:
        if hasattr(chunk, "model_dump"):
            return chunk.model_dump()
        if isinstance(chunk, dict):
            return dict(chunk)
        raise TypeError("chunks must contain Chunk models or dictionaries")

    def _new_index(self, dimension: int):
        self._dimension = dimension
        self._index = faiss.IndexIDMap2(faiss.IndexFlatIP(dimension))

    def _load(self) -> None:
        index_path = self.directory / self.INDEX_FILE
        metadata_path = self.directory / self.METADATA_FILE
        if not index_path.exists() and not metadata_path.exists():
            return
        try:
            index = faiss.read_index(str(index_path))
            metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
            if metadata.get("version") != 1 or not isinstance(metadata.get("rows"), dict):
                raise ValueError("unsupported FAISS metadata format")
            rows = {int(key): value for key, value in metadata["rows"].items()}
            if index.ntotal != len(rows):
                raise ValueError("FAISS index and metadata counts differ")
            self._index = index
            self._dimension = index.d
            self._rows = rows
            self._next_id = max(int(metadata.get("next_id", 1)), max(rows, default=0) + 1)
        except Exception:
            # Never return results from an index whose metadata cannot be trusted.
            log.exception("FAISS files are missing or corrupted; starting with an empty index")
            self._index = None
            self._dimension = None
            self._rows = {}
            self._next_id = 1

    def _persist(self) -> None:
        if self.directory is None:
            return
        self.directory.mkdir(parents=True, exist_ok=True)
        index_path = self.directory / self.INDEX_FILE
        metadata_path = self.directory / self.METADATA_FILE
        if self._index is None:
            index_tmp = None
            if index_path.exists():
                index_path.unlink()
        else:
            fd, index_tmp = tempfile.mkstemp(dir=self.directory, suffix=".faiss.tmp")
            os.close(fd)
            faiss.write_index(self._index, index_tmp)
            os.replace(index_tmp, index_path)
        payload = {"version": 1, "next_id": self._next_id,
                   "rows": {str(key): value for key, value in self._rows.items()}}
        fd, meta_tmp = tempfile.mkstemp(dir=self.directory, suffix=".json.tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(payload, stream, ensure_ascii=False, sort_keys=True)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(meta_tmp, metadata_path)
        finally:
            if os.path.exists(meta_tmp):
                os.unlink(meta_tmp)

    @instrument("faiss", "upsert")
    def upsert(self, owner_id: str, document_id: str, chunks: list[Chunk],
               embeddings: Sequence[Sequence[float]] | Any | None = None) -> None:
        if not chunks:
            return
        if embeddings is None and self.embedding_fn is not None:
            embeddings = self.embedding_fn(chunks)
        if embeddings is None:
            raise ValueError("No embeddings supplied and no embedding function configured.")
        matrix = self._matrix(embeddings)
        if matrix.shape[0] != len(chunks):
            raise ValueError("Embedding count must match chunk count.")
        chunk_rows = [self._chunk_dict(chunk) for chunk in chunks]
        if any(not (row.get("id") or row.get("_id")) for row in chunk_rows):
            raise ValueError("Every chunk must have an id before vector insertion.")
        # If a batch repeats a chunk key, keep only its last version.
        last_position = {}
        for position, row in enumerate(chunk_rows):
            last_position[(str(owner_id), str(row.get("id") or row.get("_id")))] = position
        positions = sorted(last_position.values())
        matrix = matrix[positions]
        chunk_rows = [chunk_rows[position] for position in positions]
        with self._lock:
            if self._dimension is not None and matrix.shape[1] != self._dimension:
                raise ValueError(f"Embedding dimension {matrix.shape[1]} does not match index dimension {self._dimension}.")
            # Remove old versions of these exact owner/chunk keys first.
            keys = {(str(owner_id), str(row.get("id") or row.get("_id"))) for row in chunk_rows}
            old_ids = [key for key, value in self._rows.items()
                       if (value["owner_id"], value["chunk_id"]) in keys]
            if old_ids and self._index is not None:
                self._index.remove_ids(np.asarray(old_ids, dtype=np.int64))
                for old_id in old_ids:
                    self._rows.pop(old_id, None)
            if self._index is None:
                self._new_index(matrix.shape[1])
            vector_ids = np.arange(self._next_id, self._next_id + len(chunks), dtype=np.int64)
            self._index.add_with_ids(matrix, vector_ids)
            for vector_id, row in zip(vector_ids.tolist(), chunk_rows):
                chunk_id = str(row.get("id") or row.get("_id"))
                self._rows[vector_id] = {
                    "owner_id": str(owner_id), "document_id": str(document_id),
                    "chunk_id": chunk_id, "text": str(row.get("text", "")),
                    "index": row.get("index", 0), "page": row.get("page"),
                    "slide": row.get("slide"),
                }
            self._next_id += len(chunks)
            self._persist()

    @instrument("faiss", "search")
    def search(self, owner_id: str, query_embedding: Sequence[float], top_k: int = 5,
               document_ids: Sequence[str] | None = None) -> list[dict[str, Any]]:
        if top_k <= 0:
            return []
        query = self._matrix(query_embedding)
        if query.shape[0] != 1:
            raise ValueError("query_embedding must contain exactly one vector.")
        with self._lock:
            if self._index is None or self._index.ntotal == 0:
                return []
            if query.shape[1] != self._dimension:
                raise ValueError("Query embedding dimension does not match the index.")
            scores, ids = self._index.search(query, self._index.ntotal)
            allowed_docs = {str(value) for value in document_ids} if document_ids is not None else None
            results = []
            for score, vector_id in zip(scores[0].tolist(), ids[0].tolist()):
                row = self._rows.get(int(vector_id))
                if row is None or row["owner_id"] != str(owner_id):
                    continue
                if allowed_docs is not None and row["document_id"] not in allowed_docs:
                    continue
                results.append({**row, "score": float(score)})
                if len(results) >= top_k:
                    break
            return results

    @instrument("faiss", "delete_document")
    def delete(self, owner_id: str, document_id: str) -> None:
        with self._lock:
            ids = [key for key, row in self._rows.items()
                   if row["owner_id"] == str(owner_id) and row["document_id"] == str(document_id)]
            if not ids:
                return
            self._index.remove_ids(np.asarray(ids, dtype=np.int64))
            for vector_id in ids:
                self._rows.pop(vector_id, None)
            self._persist()
