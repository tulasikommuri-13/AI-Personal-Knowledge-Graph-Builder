
import uuid
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db import mongo
from app.graph.neo4j_store import Neo4jStore


class Collection:
    def __init__(self):
        self.rows = {}

    def _match(self, row, query):
        for key, value in query.items():
            if isinstance(value, dict) and "$in" in value:
                if row.get(key) not in value["$in"]:
                    return False
            elif row.get(key) != value:
                return False
        return True

    async def find_one(self, query, projection=None):
        row = next(
            (r for r in self.rows.values() if self._match(r, query)),
            None
        )
        return deepcopy(row) if row else None

    async def insert_one(self, row):
        self.rows[row["_id"]] = deepcopy(row)

    async def update_many(self, query, update):
        for row in self.rows.values():
            if self._match(row, query):
                row.update(update.get("$set", {}))

    def find(self, query, projection=None):
        rows = [
            deepcopy(r)
            for r in self.rows.values()
            if self._match(r, query)
        ]

        class Cursor:
            def __aiter__(self):
                self.iterator = iter(rows)
                return self

            async def __anext__(self):
                try:
                    return next(self.iterator)
                except StopIteration:
                    raise StopAsyncIteration

        return Cursor()


class MemoryDB:
    def __init__(self):
        self.users = Collection()
        self.documents = Collection()
        self.chunks = Collection()


@pytest.fixture
def client(monkeypatch):
    db = MemoryDB()

    monkeypatch.setattr(mongo, "database", db)
    monkeypatch.setattr(mongo, "connect", lambda: None)
    monkeypatch.setattr(mongo, "close", lambda: None)
    monkeypatch.setattr(Neo4jStore, "connect", lambda self: False)

    with TestClient(app) as test_client:
        test_client.db = db
        yield test_client


def register(client, email="ai@example.com"):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": "password123"
        }
    )

    assert response.status_code == 201

    return {
        "Authorization": f"Bearer {response.json()['access_token']}"
    }


def add_document(client, owner_id, status="ready"):
    document_id = str(uuid.uuid4())

    client.db.documents.rows[document_id] = {
        "_id": document_id,
        "owner_id": owner_id,
        "filename": "sample.txt",
        "status": status
    }

    client.db.chunks.rows["chunk_1"] = {
        "_id": "chunk_1",
        "document_id": document_id,
        "owner_id": owner_id,
        "text": "Python is used in Machine Learning.",
        "index": 0,
        "page": 1,
        "slide": None
    }

    return document_id


def test_ai_endpoints_require_authentication(client):
    document_id = "unknown"

    endpoints = [
        (f"/ai/documents/{document_id}/ask", {"question": "What is Python?"}),
        (f"/ai/documents/{document_id}/summary", {"topic": "Python"}),
        (f"/ai/documents/{document_id}/explain", {"concept": "Python"}),
        (f"/ai/documents/{document_id}/quiz", {"num_questions": 5})
    ]

    for url, payload in endpoints:
        response = client.post(url, json=payload)
        assert response.status_code == 401


def test_cross_document_ai_endpoints_require_authentication(client):
    assert client.post("/ai/ask", json={"question": "Question?"}).status_code == 401
    assert client.get("/ai/documents/unknown/related").status_code == 401
    assert client.post(
        "/ai/audio/transcribe",
        files={"file": ("speech.wav", b"audio", "audio/wav")},
    ).status_code == 401


def test_cross_document_ai_routes_are_in_openapi():
    paths = app.openapi()["paths"]
    assert "/ai/ask" in paths
    assert "/ai/documents/{document_id}/related" in paths
    assert "/ai/audio/transcribe" in paths
    assert "/ai/documents/{document_id}/notes-audio" in paths


def test_ai_endpoints_reject_another_users_document(client):
    register(client, "first@example.com")
    second_headers = register(client, "second@example.com")

    owner_id = next(
        key for key, value in client.db.users.rows.items()
        if value["email"] == "first@example.com"
    )

    document_id = add_document(client, owner_id)

    endpoints = [
        (f"/ai/documents/{document_id}/ask", {"question": "What is Python?"}),
        (f"/ai/documents/{document_id}/summary", {"topic": "Python"}),
        (f"/ai/documents/{document_id}/explain", {"concept": "Python"}),
        (f"/ai/documents/{document_id}/quiz", {"num_questions": 5}),
        (f"/ai/documents/{document_id}/notes-audio", {"topic": "Python"})
    ]

    for url, payload in endpoints:
        response = client.post(
            url,
            headers=second_headers,
            json=payload
        )

        assert response.status_code == 404


def test_ai_endpoints_reject_documents_not_ready(client):
    headers = register(client)

    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id, status="parsing")

    endpoints = [
        (f"/ai/documents/{document_id}/ask", {"question": "What is Python?"}),
        (f"/ai/documents/{document_id}/summary", {"topic": "Python"}),
        (f"/ai/documents/{document_id}/explain", {"concept": "Python"}),
        (f"/ai/documents/{document_id}/quiz", {"num_questions": 5})
    ]

    for url, payload in endpoints:
        response = client.post(
            url,
            headers=headers,
            json=payload
        )

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "DOCUMENT_NOT_READY"


def test_ai_ask_endpoint_success(client, monkeypatch):
    import app.api.ai as ai

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id)

    monkeypatch.setattr(
        ai,
        "answer_question",
        lambda question, chunks: {
            "answer": "Python is used in Machine Learning. [1]",
            "sources": [{"chunk_id": "chunk_1", "page": 1}],
            "found": True
        }
    )

    response = client.post(
        f"/ai/documents/{document_id}/ask",
        headers=headers,
        json={"question": "Which language is used in Machine Learning?"}
    )

    assert response.status_code == 200
    assert response.json()["found"] is True
    assert "Python" in response.json()["answer"]


def test_ai_summary_endpoint_success(client, monkeypatch):
    import app.api.ai as ai

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id)

    monkeypatch.setattr(
        ai,
        "summarize_topic",
        lambda topic, chunks: "Python is used in Machine Learning."
    )

    response = client.post(
        f"/ai/documents/{document_id}/summary",
        headers=headers,
        json={"topic": "Python"}
    )

    assert response.status_code == 200
    assert response.json()["topic"] == "Python"
    assert "Python" in response.json()["summary"]


def test_ai_explain_endpoint_success(client, monkeypatch):
    import app.api.ai as ai

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id)

    monkeypatch.setattr(
        ai,
        "explain_concept",
        lambda concept, chunks: "Python is a programming language."
    )

    response = client.post(
        f"/ai/documents/{document_id}/explain",
        headers=headers,
        json={"concept": "Python"}
    )

    assert response.status_code == 200
    assert response.json()["concept"] == "Python"
    assert "programming language" in response.json()["explanation"]


def test_ai_quiz_endpoint_success(client, monkeypatch):
    import app.api.ai as ai

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id)

    quiz = {
        "questions": [
            {
                "question": "Where is Python used?",
                "options": [
                    "Machine Learning",
                    "Cooking",
                    "Painting",
                    "Dancing"
                ],
                "correct_answer": "Machine Learning",
                "explanation": "The document states that Python is used in Machine Learning.",
                "source_id": "chunk_1",
                "page": 1
            }
        ]
    }

    monkeypatch.setattr(
        ai,
        "generate_quiz",
        lambda chunks, num_questions: SimpleNamespace(
            model_dump=lambda: quiz
        )
    )

    response = client.post(
        f"/ai/documents/{document_id}/quiz",
        headers=headers,
        json={"num_questions": 1}
    )

    assert response.status_code == 200
    assert response.json()["document_id"] == document_id
    assert len(response.json()["questions"]) == 1
    assert response.json()["questions"][0]["correct_answer"] == "Machine Learning"


def test_ai_quiz_rejects_invalid_question_count(client):
    headers = register(client)

    response = client.post(
        "/ai/documents/test-id/quiz",
        headers=headers,
        json={"num_questions": 25}
    )

    assert response.status_code == 422


def test_cross_document_ask_uses_owner_scoped_vectors_and_graph(client, monkeypatch):
    import app.api.ai as ai
    from app.services import integrations

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    first_document = add_document(client, owner_id)
    second_document = str(uuid.uuid4())
    client.db.documents.rows[second_document] = {
        "_id": second_document,
        "owner_id": owner_id,
        "filename": "second.txt",
        "status": "ready",
    }
    client.db.chunks.rows["chunk_2"] = {
        "_id": "chunk_2",
        "document_id": second_document,
        "owner_id": owner_id,
        "text": "Machine Learning uses Python.",
        "index": 0,
        "page": 2,
    }
    client.db.documents.rows["foreign-document"] = {
        "_id": "foreign-document",
        "owner_id": "another-user",
        "filename": "private.txt",
        "status": "ready",
    }
    client.db.chunks.rows["foreign-chunk"] = {
        "_id": "foreign-chunk",
        "document_id": "foreign-document",
        "owner_id": "another-user",
        "text": "Private content.",
        "index": 0,
    }

    class NLP:
        def embed(self, chunks):
            return [[1.0, 0.0] for _ in chunks]

    class Vectors:
        def search(self, requested_owner, query, top_k):
            assert requested_owner == owner_id
            assert query == [1.0, 0.0]
            return [
                {"chunk_id": "chunk_1", "document_id": first_document, "score": 0.9},
                {"chunk_id": "chunk_2", "document_id": second_document, "score": 0.8},
                {"chunk_id": "foreign-chunk", "document_id": "foreign-document", "score": 0.99},
            ]

    class Graph:
        def subgraph(self, requested_owner, filters):
            assert requested_owner == owner_id
            doc_id = filters["document_id"]
            return {
                "nodes": [
                    {"id": "python", "name": "Python"},
                    {"id": "ml", "name": "Machine Learning"},
                ],
                "edges": [{
                    "id": "edge",
                    "source": "python",
                    "target": "ml",
                    "type": "used_in",
                    "document_ids": [doc_id],
                }],
            }

    captured = {}

    def answer(question, chunks, graph_context=""):
        captured["chunks"] = chunks
        captured["graph_context"] = graph_context
        return {"answer": "Python is used in Machine Learning. [1]", "sources": [], "found": True}

    monkeypatch.setattr(integrations, "nlp_service", NLP())
    monkeypatch.setattr(integrations, "vector_store", Vectors())
    monkeypatch.setattr(integrations, "graph_store", Graph())
    monkeypatch.setattr(ai, "answer_question", answer)

    response = client.post(
        "/ai/ask",
        headers=headers,
        json={"question": "How is Python used?", "top_k": 5},
    )

    assert response.status_code == 200
    assert response.json()["found"] is True
    assert [chunk.id for chunk in captured["chunks"]] == ["chunk_1", "chunk_2"]
    assert "Python --used_in--> Machine Learning" in captured["graph_context"]


def test_related_documents_ranks_only_owner_documents(client, monkeypatch):
    from app.services import integrations

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    source_document = add_document(client, owner_id)
    client.db.documents.rows["related-document"] = {
        "_id": "related-document",
        "owner_id": owner_id,
        "filename": "related.txt",
        "status": "ready",
    }
    client.db.documents.rows["private-document"] = {
        "_id": "private-document",
        "owner_id": "another-user",
        "filename": "private.txt",
        "status": "ready",
    }

    class NLP:
        def embed(self, chunks):
            return [[1.0, 0.0] for _ in chunks]

    class Vectors:
        def search(self, requested_owner, query, top_k):
            assert requested_owner == owner_id
            return [
                {"chunk_id": "chunk_1", "document_id": source_document, "score": 1.0},
                {"chunk_id": "related-chunk", "document_id": "related-document", "score": 0.8},
                {"chunk_id": "private-chunk", "document_id": "private-document", "score": 0.99},
            ]

    class Graph:
        def subgraph(self, requested_owner, filters):
            assert requested_owner == owner_id
            if filters["document_id"] == source_document:
                entity = {"id": "python", "name": "Python", "document_ids": [source_document]}
            else:
                entity = {"id": "python-2", "name": "Python", "document_ids": ["related-document"]}
            return {"nodes": [entity], "edges": []}

    monkeypatch.setattr(integrations, "nlp_service", NLP())
    monkeypatch.setattr(integrations, "vector_store", Vectors())
    monkeypatch.setattr(integrations, "graph_store", Graph())

    response = client.get(
        f"/ai/documents/{source_document}/related",
        headers=headers,
    )

    assert response.status_code == 200
    related = response.json()["related_documents"]
    assert [item["document_id"] for item in related] == ["related-document"]
    assert related[0]["shared_entities"] == ["Python"]


def test_audio_transcription_endpoint_uses_temp_upload_and_returns_transcript(client, monkeypatch):
    from pathlib import Path
    import app.api.ai as ai
    from app.ai.audio_transcriber import AudioTranscript, AudioSegment

    headers = register(client)
    captured = {}

    def transcribe(path):
        captured["path"] = Path(path)
        captured["data"] = captured["path"].read_bytes()
        return AudioTranscript(
            text="Hello.",
            segments=[AudioSegment(start=0, end=1, text="Hello.")],
        )

    monkeypatch.setattr(ai, "transcribe_audio", transcribe)
    response = client.post(
        "/ai/audio/transcribe",
        headers=headers,
        files={"file": ("speech.wav", b"audio bytes", "audio/wav")},
    )

    assert response.status_code == 200
    assert response.json()["text"] == "Hello."
    assert response.json()["segments"][0]["text"] == "Hello."
    assert captured["data"] == b"audio bytes"
    assert not captured["path"].exists()


def test_audio_transcription_endpoint_rejects_invalid_uploads(client, monkeypatch):
    headers = register(client)
    response = client.post(
        "/ai/audio/transcribe",
        headers=headers,
        files={"file": ("notes.txt", b"not audio", "text/plain")},
    )
    assert response.status_code == 415
    response = client.post(
        "/ai/audio/transcribe",
        headers=headers,
        files={"file": ("empty.wav", b"", "audio/wav")},
    )
    assert response.status_code == 400


def test_notes_audio_endpoint_streams_existing_tts_service_output(client, monkeypatch, tmp_path):
    import app.api.ai as ai

    headers = register(client)
    owner_id = next(iter(client.db.users.rows))
    document_id = add_document(client, owner_id)
    audio_path = tmp_path / "notes.wav"
    audio_path.write_bytes(b"generated audio")
    monkeypatch.setattr(
        ai,
        "generate_topic_notes_audio",
        lambda topic, chunks: {"topic": topic, "notes": "Summary", "audio_path": str(audio_path)},
    )

    response = client.post(
        f"/ai/documents/{document_id}/notes-audio",
        headers=headers,
        json={"topic": "Python"},
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/wav"
    assert response.content == b"generated audio"
