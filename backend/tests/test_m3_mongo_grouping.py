"""Offline Mongo lifecycle, duplicate candidates, and topic provenance tests."""
import asyncio
from copy import deepcopy

from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from app.db import mongo
from app.ingestion.grouping import persist_entity_candidates, remove_document_provenance
from app.ingestion import pipeline
from app.services import integrations
from app.schemas.models import Chunk, Entity


class Collection:
    def __init__(self): self.rows = {}
    async def create_index(self, *args, **kwargs): return kwargs.get("name", "index")
    async def index_information(self): return {"_id_": {"key": [("_id", 1)], "unique": True}}
    async def find_one(self, query):
        row = next((row for row in self.rows.values()
                    if all(row.get(key) == value for key, value in query.items())), None)
        return deepcopy(row)
    async def insert_one(self, row): self.rows[row["_id"]] = deepcopy(row)
    async def insert_many(self, rows):
        for row in rows: self.rows[row["_id"]] = deepcopy(row)
    async def delete_many(self, query):
        for key, row in list(self.rows.items()):
            if all(row.get(field) == value for field, value in query.items()):
                self.rows.pop(key)
    async def update_one(self, query, update):
        row = next((row for row in self.rows.values()
                    if all(row.get(key) == value for key, value in query.items())), None)
        if row: row.update(deepcopy(update.get("$set", {})))
    async def delete_one(self, query):
        row = next((row for row in self.rows.values()
                    if all(row.get(key) == value for key, value in query.items())), None)
        if row: self.rows.pop(row["_id"])
    def find(self, query):
        rows = [deepcopy(row) for row in self.rows.values()
                if all(row.get(key) == value for key, value in query.items())]
        class Cursor:
            def __aiter__(self): self.rows = iter(rows); return self
            async def __anext__(self):
                try: return next(self.rows)
                except StopIteration: raise StopAsyncIteration
        return Cursor()


class Database:
    def __init__(self):
        self.users = Collection(); self.documents = Collection(); self.chunks = Collection()
        self.topics = Collection(); self.duplicates = Collection()


def test_mongo_connect_uses_motor_async_gridfs_bucket(monkeypatch):
    monkeypatch.setattr(mongo, "client", None)
    monkeypatch.setattr(mongo, "database", None)
    monkeypatch.setattr(mongo, "files", None)
    monkeypatch.setattr(
        mongo,
        "get_settings",
        lambda: type("Settings", (), {
            "mongodb_uri": "mongodb://localhost:27017",
            "mongodb_db": "test",
        })(),
    )

    async def connect_and_assert_bucket():
        mongo.connect()
        assert isinstance(mongo.get_files(), AsyncIOMotorGridFSBucket)
        mongo.close()

    asyncio.run(connect_and_assert_bucket())


def test_mongo_initialize_pings_and_creates_owner_scoped_indexes(monkeypatch):
    calls = []
    class Admin:
        async def command(self, command): calls.append(command)
    class Client: admin = Admin()
    db = Database()
    monkeypatch.setattr(mongo, "database", db); monkeypatch.setattr(mongo, "client", Client())
    assert asyncio.run(mongo.initialize()) is True
    assert calls == ["ping"]


def test_topics_and_duplicate_candidates_preserve_document_provenance():
    db = Database()
    entities = [Entity(name="Atlas", type="organization", chunk_ids=["c1"]),
                Entity(name="Graph", type="concept", chunk_ids=["c1"])]
    chunks = [Chunk(id="c1", text="Atlas uses Graph")]
    asyncio.run(persist_entity_candidates(db, "owner", "doc-1", entities, chunks))
    asyncio.run(persist_entity_candidates(db, "owner", "doc-2", entities, chunks))
    assert len(db.duplicates.rows) == 2
    assert all(sorted(row["document_ids"]) == ["doc-1", "doc-2"] for row in db.duplicates.rows.values())
    assert len(db.topics.rows) == 1
    topic = next(iter(db.topics.rows.values()))
    assert sorted(topic["document_ids"]) == ["doc-1", "doc-2"]
    assert topic["owner_id"] == "owner"
    asyncio.run(remove_document_provenance(db, "owner", "doc-1"))
    assert all(row["document_ids"] == ["doc-2"] for row in db.duplicates.rows.values())
    assert next(iter(db.topics.rows.values()))["document_ids"] == ["doc-2"]


def test_ingestion_passes_generated_embeddings_and_stable_chunk_ids(monkeypatch, tmp_path):
    db = Database()
    class Documents(Collection):
        async def find_one(self, query):
            if query.get("_id") == "doc" and query.get("owner_id") == "owner":
                return {
                    "_id": "doc",
                    "owner_id": "owner",
                    "filename": "x.txt",
                    "file_id": db.documents.rows["doc"]["file_id"],
                }
            return None
    db.documents = Documents()
    db.documents.rows["doc"] = {"_id": "doc", "owner_id": "owner", "filename": "x.txt",
                                 "file_id": str(ObjectId()), "status": "queued"}
    class Files:
        async def open_download_stream(self, _):
            from io import BytesIO
            class AsyncFile:
                async def read(self):
                    return BytesIO(b"content").read()
            return AsyncFile()
    captured = {}
    class NLP:
        def embed(self, chunks):
            return [[0.1, 0.9] for _ in chunks]
    class Vector:
        def upsert(self, owner, document, chunks, embeddings):
            captured.update(owner=owner, document=document,
                            chunk_ids=[chunk.id for chunk in chunks], embeddings=embeddings)
    class Graph:
        def upsert_document(self, owner, document, chunks, entities):
            captured["graph_owner"] = owner
    monkeypatch.setattr(pipeline, "get_database", lambda: db)
    monkeypatch.setattr(pipeline, "get_files", lambda: Files())
    monkeypatch.setattr(pipeline, "parse_and_chunk", lambda *_: [Chunk(text="hello", index=0)])
    monkeypatch.setattr(pipeline, "extract_entities", lambda _: [])
    monkeypatch.setattr(integrations, "nlp_service", NLP())
    monkeypatch.setattr(integrations, "vector_store", Vector())
    monkeypatch.setattr(integrations, "graph_store", Graph())
    asyncio.run(pipeline.run_ingestion("doc", "owner"))
    assert captured["owner"] == captured["graph_owner"] == "owner"
    assert captured["chunk_ids"] == ["doc:0"]
    assert captured["embeddings"] == [[0.1, 0.9]]
    assert db.documents.rows["doc"]["status"] == "ready"
