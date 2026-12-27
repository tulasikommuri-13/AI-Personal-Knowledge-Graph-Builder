
"""Offline contract tests for the M2 API and document foundation."""
from __future__ import annotations

import asyncio
import io
from copy import deepcopy
from pathlib import Path

import pytest
from bson import ObjectId
from gridfs.errors import NoFile
from fastapi.testclient import TestClient
from docx import Document
from pptx import Presentation
from pypdf import PdfWriter

from app.main import app
from fastapi.routing import APIRoute
from app.db import mongo
from app.services import integrations
from app.ingestion import parser
from app.graph.neo4j_store import Neo4jStore


class Collection:
    def __init__(self):
        self.rows = {}

    def _match(self, row, query):
        for key, value in query.items():
            if isinstance(value, dict):
                if "$in" in value:
                    if row.get(key) not in value["$in"]:
                        return False
                else:
                    return False
            elif row.get(key) != value:
                return False
        return True

    async def find_one(self, query, projection=None):
        row = next(
            (r for r in self.rows.values() if self._match(r, query)),
            None,
        )
        return deepcopy(row) if row else None

    async def insert_one(self, row):
        self.rows[row["_id"]] = deepcopy(row)
        return True

    async def insert_many(self, rows):
        for row in rows:
            self.rows[row["_id"]] = deepcopy(row)
        return True

    async def update_one(self, query, update):
        row = next(
            (r for r in self.rows.values() if self._match(r, query)),
            None,
        )
        if row:
            row.update(deepcopy(update.get("$set", {})))
        return True

    async def update_many(self, query, update):
        modified_count = 0

        for row in self.rows.values():
            if self._match(row, query):
                row.update(deepcopy(update.get("$set", {})))
                modified_count += 1

        class UpdateResult:
            def __init__(self, count):
                self.modified_count = count

        return UpdateResult(modified_count)

    async def delete_one(self, query):
        key = next(
            (
                k for k, r in self.rows.items()
                if self._match(r, query)
            ),
            None,
        )
        if key is not None:
            self.rows.pop(key)
        return True

    async def delete_many(self, query):
        keys = [
            k for k, r in self.rows.items()
            if self._match(r, query)
        ]
        for key in keys:
            self.rows.pop(key)
        return True

    def find(self, query, projection=None):
        rows = [
            deepcopy(r)
            for r in self.rows.values()
            if self._match(r, query)
        ]

        class Cursor:
            def __init__(self, items):
                self.rows = items
                self.i = None

            def limit(self, count):
                self.rows = self.rows[:count]
                return self

            def __aiter__(self):
                self.i = iter(self.rows)
                return self

            async def __anext__(self):
                try:
                    return next(self.i)
                except StopIteration:
                    raise StopAsyncIteration

        return Cursor(rows)


class MemoryDB:
    def __init__(self):
        self.users = Collection()
        self.documents = Collection()
        self.chunks = Collection()


class MemoryFiles:
    def __init__(self):
        self.data = {}
        self.deleted = []

    async def upload_from_stream(self, name, data, metadata=None):
        key = str(ObjectId())
        self.data[key] = bytes(data)
        return ObjectId(key)

    async def open_download_stream(self, key):
        return AsyncMemoryFile(self.data[str(key)])

    async def delete(self, key):
        key = str(key)
        if key not in self.data:
            raise NoFile("file not found")
        self.deleted.append(key)
        self.data.pop(key, None)


class AsyncMemoryFile:
    def __init__(self, data):
        self.data = io.BytesIO(data)

    async def read(self):
        return self.data.read()


@pytest.fixture
def client(monkeypatch):
    db = MemoryDB()
    files = MemoryFiles()

    monkeypatch.setattr(mongo, "database", db)
    monkeypatch.setattr(mongo, "files", files)
    monkeypatch.setattr(mongo, "connect", lambda: None)
    monkeypatch.setattr(mongo, "close", lambda: None)
    monkeypatch.setattr(Neo4jStore, "connect", lambda self: False)
    monkeypatch.setattr(integrations, "vector_store", None)
    monkeypatch.setattr(integrations, "graph_store", None)

    with TestClient(app) as c:
        c.db = db
        c.files = files
        yield c


def register(c, email="a@example.com"):
    r = c.post(
        "/auth/register",
        json={"email": email, "password": "password123"},
    )
    assert r.status_code == 201, r.text
    return r.json()["access_token"]


def test_health_and_auth_flow(client):
    assert client.get("/health").json() == {"status": "healthy"}

    token = register(client)

    assert client.post(
        "/auth/login",
        json={"email": "a@example.com", "password": "password123"},
    ).status_code == 200

    headers = {"Authorization": f"Bearer {token}"}

    assert client.get(
        "/auth/me",
        headers=headers,
    ).json()["email"] == "a@example.com"

    assert client.get("/auth/me").status_code == 401

    assert client.get(
        "/auth/me",
        headers={"Authorization": "Bearer invalid"},
    ).status_code == 401


def test_router_paths_are_mounted_and_in_openapi():
    route_paths = set()

    for route in app.routes:
        if isinstance(route, APIRoute):
            route_paths.add(route.path)

        original_router = getattr(route, "original_router", None)

        if original_router is not None:
            route_paths.update(
                child.path
                for child in original_router.routes
                if isinstance(child, APIRoute)
            )

    expected_paths = {
        "/health",
        "/auth/register",
        "/auth/login",
        "/auth/me",
        "/upload",
        "/documents",
        "/documents/{document_id}",
        "/documents/{document_id}/chunks/{chunk_id}",
    }

    assert expected_paths <= route_paths

    openapi_paths = set(app.openapi()["paths"])
    assert expected_paths <= openapi_paths


def test_validation_error_envelope(client):
    response = client.post(
        "/auth/register",
        json={"email": "x@example.com", "password": "short"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert isinstance(response.json()["error"]["message"], str)


def test_upload_status_duplicate_types_and_size(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    ok = client.post(
        "/upload",
        headers=headers,
        files={"file": ("one.txt", b"plain content", "text/plain")},
    )

    assert ok.status_code == 202
    assert ok.json()["status"] == "queued"

    assert client.post(
        "/upload",
        headers=headers,
        files={"file": ("copy.txt", b"plain content", "text/plain")},
    ).status_code == 409

    assert client.post(
        "/upload",
        headers=headers,
        files={"file": ("thing.exe", b"no", "application/octet-stream")},
    ).status_code == 415

    huge = b"x" * (10 * 1024 * 1024 + 1)

    assert client.post(
        "/upload",
        headers=headers,
        files={"file": ("huge.txt", huge, "text/plain")},
    ).status_code == 413


def test_corrupt_file_is_recorded_failed(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    result = client.post(
        "/upload",
        headers=headers,
        files={"file": ("broken.pdf", b"not a pdf", "application/pdf")},
    )

    assert result.status_code == 202

    row = client.db.documents.rows[result.json()["document_id"]]
    assert row["status"] == "failed"
    assert row["error"]


def test_document_owner_isolation_on_get_delete(client):
    first = register(client, "first@example.com")
    second = register(client, "second@example.com")

    owned = client.post(
        "/upload",
        headers={"Authorization": f"Bearer {first}"},
        files={"file": ("a.txt", b"a", "text/plain")},
    ).json()

    headers = {"Authorization": f"Bearer {second}"}

    assert client.get(
        "/documents/" + owned["document_id"],
        headers=headers,
    ).status_code == 404

    assert client.delete(
        "/documents/" + owned["document_id"],
        headers=headers,
    ).status_code == 404

    assert owned["document_id"] in client.db.documents.rows


def test_document_delete_awaits_gridfs_and_removes_file(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    uploaded = client.post(
        "/upload",
        headers=headers,
        files={"file": ("a.txt", b"a", "text/plain")},
    ).json()

    file_id = client.db.documents.rows[uploaded["document_id"]]["file_id"]

    response = client.delete(
        "/documents/" + uploaded["document_id"],
        headers=headers,
    )

    assert response.status_code == 204
    assert file_id in client.files.deleted
    assert file_id not in client.files.data


def test_document_metadata_insert_failure_removes_uploaded_gridfs_file(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    async def fail_insert(_):
        raise RuntimeError("metadata insert failed")

    client.db.documents.insert_one = fail_insert

    with pytest.raises(RuntimeError, match="metadata insert failed"):
        client.post(
            "/upload",
            headers=headers,
            files={"file": ("a.txt", b"a", "text/plain")},
        )

    assert len(client.files.deleted) == 1
    assert client.files.data == {}


def test_document_delete_surfaces_gridfs_failure_and_retains_metadata(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    uploaded = client.post(
        "/upload",
        headers=headers,
        files={"file": ("a.txt", b"a", "text/plain")},
    ).json()

    async def fail_delete(_):
        raise RuntimeError("GridFS delete failed")

    client.files.delete = fail_delete

    with pytest.raises(RuntimeError, match="GridFS delete failed"):
        client.delete(
            "/documents/" + uploaded["document_id"],
            headers=headers,
        )

    assert uploaded["document_id"] in client.db.documents.rows


def test_document_delete_is_idempotent_when_gridfs_file_is_already_missing(client):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    uploaded = client.post(
        "/upload",
        headers=headers,
        files={"file": ("a.txt", b"a", "text/plain")},
    ).json()

    file_id = client.db.documents.rows[uploaded["document_id"]]["file_id"]
    client.files.data.pop(file_id)

    response = client.delete(
        "/documents/" + uploaded["document_id"],
        headers=headers,
    )

    assert response.status_code == 204
    assert uploaded["document_id"] not in client.db.documents.rows


def test_delete_calls_sync_and_async_integration_stubs(client, monkeypatch):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    uploaded = client.post(
        "/upload",
        headers=headers,
        files={"file": ("a.txt", b"a", "text/plain")},
    ).json()

    calls = []

    class Vectors:
        def delete(self, owner_id, document_id):
            calls.append(("vector", owner_id, document_id))

    class Graph:
        async def delete_document(self, owner_id, document_id):
            calls.append(("graph", owner_id, document_id))

    monkeypatch.setattr(integrations, "vector_store", Vectors())
    monkeypatch.setattr(integrations, "graph_store", Graph())

    assert client.delete(
        "/documents/" + uploaded["document_id"],
        headers=headers,
    ).status_code == 204

    assert [c[0] for c in calls] == ["vector", "graph"]


def test_delete_retains_mongo_document_when_external_cleanup_fails(client, monkeypatch):
    token = register(client)
    headers = {"Authorization": f"Bearer {token}"}

    uploaded = client.post(
        "/upload",
        headers=headers,
        files={"file": ("retry.txt", b"retry", "text/plain")},
    ).json()

    class BrokenVectors:
        def delete(self, owner_id, document_id):
            raise RuntimeError("vector store unavailable")

    monkeypatch.setattr(integrations, "vector_store", BrokenVectors())

    with pytest.raises(RuntimeError, match="vector store unavailable"):
        client.delete(
            "/documents/" + uploaded["document_id"],
            headers=headers,
        )

    assert uploaded["document_id"] in client.db.documents.rows


def test_lifespan_requeues_interrupted_jobs(monkeypatch):
    db = MemoryDB()

    db.documents.rows["d"] = {
        "_id": "d",
        "owner_id": "u",
        "status": "graphing",
    }

    async def idle_worker():
        await asyncio.Event().wait()

    monkeypatch.setattr(mongo, "database", db)
    monkeypatch.setattr(mongo, "connect", lambda: None)
    monkeypatch.setattr(mongo, "close", lambda: None)
    monkeypatch.setattr(Neo4jStore, "connect", lambda self: False)
    monkeypatch.setattr("app.main.ingestion_worker", idle_worker)

    with TestClient(app):
        pass

    row = db.documents.rows["d"]

    assert row["status"] == "queued"
    assert row["error"] is None


def _write_files(tmp_path: Path):
    text = " ".join(f"word{i}" for i in range(430))

    txt = tmp_path / "sample.txt"
    txt.write_text(text, encoding="utf8")

    md = tmp_path / "sample.md"
    md.write_text(text, encoding="utf8")

    doc = Document()
    doc.add_paragraph(text)
    docx = tmp_path / "sample.docx"
    doc.save(docx)

    ppt = Presentation()
    slide = ppt.slides.add_slide(ppt.slide_layouts[6])
    slide.shapes.add_textbox(
        0,
        0,
        8000000,
        1000000,
    ).text_frame.text = text

    pptx = tmp_path / "sample.pptx"
    ppt.save(pptx)

    pdf = tmp_path / "sample.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)

    with pdf.open("wb") as stream:
        writer.write(stream)

    return [
        (txt, "text/plain"),
        (md, "text/markdown"),
        (
            docx,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        (
            pptx,
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ),
        (pdf, "application/pdf"),
    ]


@pytest.mark.parametrize(
    "index",
    range(5),
    ids=["txt", "md", "docx", "pptx", "pdf"],
)
def test_parser_formats_chunk_bounds_overlap_and_metadata(
    tmp_path,
    monkeypatch,
    index,
):
    files = _write_files(tmp_path)
    path, mime = files[index]

    if path.suffix == ".pdf":
        class Page:
            def extract_text(self):
                return " ".join(f"word{i}" for i in range(430))

        class Reader:
            pages = [Page(), Page()]

        monkeypatch.setattr("pypdf.PdfReader", lambda _: Reader())

    chunks = parser.parse_and_chunk(str(path), mime)

    assert len(chunks) >= 2
    assert len(chunks[0].text.split()) <= 200
    assert chunks[0].text.split()[-30:] == chunks[1].text.split()[:30]

    if path.suffix == ".pdf":
        assert chunks[0].page == 1

    if path.suffix == ".pptx":
        assert chunks[0].slide == 1
