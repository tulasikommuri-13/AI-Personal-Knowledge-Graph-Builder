"""Offline FAISS similarity, metadata, ownership, and deletion tests."""
import numpy as np
import pytest

from app.schemas.models import Chunk
from app.vector.faiss_store import FaissVectorStore


def test_similarity_search_and_owner_document_filters():
    store = FaissVectorStore()
    store.upsert("owner-a", "doc-a", [Chunk(id="a1", text="alpha"), Chunk(id="a2", text="beta")],
                 [[1, 0], [0.7, 0.7]])
    store.upsert("owner-b", "doc-b", [Chunk(id="b1", text="private")], [[1, 0]])
    results = store.search("owner-a", [1, 0], top_k=5)
    assert [row["chunk_id"] for row in results] == ["a1", "a2"]
    assert results[0]["document_id"] == "doc-a" and results[0]["score"] == pytest.approx(1)
    assert all(row["owner_id"] == "owner-a" for row in results)
    assert [row["chunk_id"] for row in store.search("owner-a", [1, 0], document_ids=["doc-a"])] == ["a1", "a2"]
    assert store.search("owner-a", [1, 0], document_ids=["doc-b"]) == []


def test_duplicate_chunk_id_replaces_and_delete_is_document_scoped():
    store = FaissVectorStore()
    store.upsert("owner", "doc-1", [Chunk(id="same", text="old")], [[1, 0]])
    store.upsert("owner", "doc-1", [Chunk(id="same", text="new")], [[0, 1]])
    store.upsert("owner", "doc-2", [Chunk(id="other", text="keep")], [[1, 0]])
    assert store.search("owner", [0, 1])[0]["text"] == "new"
    store.delete("owner", "doc-1")
    assert store.search("owner", [1, 0])[0]["chunk_id"] == "other"
    remaining = store.search("owner", [0, 1])
    assert [row["chunk_id"] for row in remaining] == ["other"]
    assert remaining[0]["score"] == pytest.approx(0)


def test_empty_index_and_invalid_embeddings_are_handled():
    store = FaissVectorStore()
    assert store.search("owner", [1, 0]) == []
    with pytest.raises(ValueError, match="No embeddings"):
        store.upsert("owner", "doc", [Chunk(id="c", text="x")])
    with pytest.raises(ValueError, match="count"):
        store.upsert("owner", "doc", [Chunk(id="c", text="x")], [[1, 0], [0, 1]])


def test_persistence_reload_and_corrupt_index_recovery(tmp_path):
    store = FaissVectorStore(tmp_path)
    store.upsert("owner", "doc", [Chunk(id="c1", text="persisted")], [[0.2, 1]])
    reloaded = FaissVectorStore(tmp_path)
    assert reloaded.search("owner", [0.2, 1])[0]["text"] == "persisted"
    (tmp_path / FaissVectorStore.INDEX_FILE).write_bytes(b"broken")
    recovered = FaissVectorStore(tmp_path)
    assert recovered.search("owner", [0.2, 1]) == []
