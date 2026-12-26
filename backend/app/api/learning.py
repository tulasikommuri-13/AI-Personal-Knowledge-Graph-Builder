"""Graph summaries, spoken notes, quizzes, and audio transcription."""
import os
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from starlette.background import BackgroundTask

from app.ai.graph_summary import summarize_graph
from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.notes_audio_service import generate_summary_audio
from app.ai.quiz_generator import generate_quiz
from app.core.errors import AppError
from app.core.security import get_current_user
from app.db.mongo import get_database
from app.schemas.models import Chunk
from app.services import integrations

router = APIRouter(tags=["graph learning"])


class DocumentSelection(BaseModel):
    document_ids: list[str] = Field(min_length=1, max_length=50)

    @field_validator("document_ids")
    @classmethod
    def normalize_document_ids(cls, values: list[str]) -> list[str]:
        normalized = list(dict.fromkeys(value.strip() for value in values if value.strip()))
        if not normalized:
            raise ValueError("Select at least one document.")
        return normalized


class QuizRequest(DocumentSelection):
    num_questions: int = Field(default=5, ge=1, le=20)


class SummaryAudioRequest(BaseModel):
    summary: str = Field(min_length=1, max_length=12000)

    @field_validator("summary")
    @classmethod
    def summary_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Summary cannot be blank.")
        return value


def _owner(user: dict) -> str:
    return str(user["_id"])


async def _ready_documents_and_chunks(document_ids: list[str], owner_id: str):
    db = get_database()
    docs = [row async for row in db.documents.find({
        "_id": {"$in": document_ids}, "owner_id": owner_id,
        "status": {"$in": ["ready", "completed"]},
    })]
    documents = {str(row["_id"]): row for row in docs}
    if len(documents) != len(document_ids):
        raise AppError(404, "DOCUMENT_NOT_FOUND", "One or more ready documents were not found.")

    rows = [row async for row in db.chunks.find({
        "document_id": {"$in": document_ids}, "owner_id": owner_id,
    })]
    rows.sort(key=lambda row: (str(row.get("document_id", "")), int(row.get("index", 0))))
    chunks = [Chunk(
        id=str(row.get("_id", "")),
        document_id=str(row.get("document_id", "")),
        filename=documents.get(str(row.get("document_id", "")), {}).get("filename", "Document"),
        text=str(row.get("text", "")),
        index=int(row.get("index", 0)),
        page=row.get("page"),
        slide=row.get("slide"),
    ) for row in rows]
    if not chunks:
        raise AppError(409, "NO_SOURCE_CONTENT", "These documents do not have extracted source text yet.")
    return db, documents, chunks


def _cleanup_audio(path: str) -> None:
    Path(path).unlink(missing_ok=True)


@router.post("/graph/summary")
async def create_graph_summary(payload: DocumentSelection, user=Depends(get_current_user)):
    owner_id = _owner(user)
    db, documents, chunks = await _ready_documents_and_chunks(payload.document_ids, owner_id)
    nodes: list[dict] = []
    edges: list[dict] = []
    graph_store = integrations.graph_store
    if graph_store is not None:
        for document_id in payload.document_ids:
            result = await run_in_threadpool(
                graph_store.subgraph, owner_id, {"document_id": document_id, "limit": 1000}
            )
            nodes.extend(result.get("nodes", []))
            edges.extend(result.get("edges", []))

    node_by_id = {node.get("id"): node for node in nodes}
    unique_nodes = list(node_by_id.values())
    unique_edges = list({edge.get("id"): edge for edge in edges}.values())
    try:
        summary = await run_in_threadpool(summarize_graph, chunks, unique_nodes, unique_edges)
    except AIUnavailableError:
        raise AppError(503, "AI_UNAVAILABLE", "Graph summaries require a configured Groq service.") from None
    except AIProviderError:
        raise AppError(503, "AI_UNAVAILABLE", "The Groq service is temporarily unavailable.") from None
    except Exception:
        raise AppError(502, "SUMMARY_GENERATION_FAILED", "Could not generate a graph summary from these sources.") from None

    await db.documents.update_many(
        {
            "_id": {"$in": payload.document_ids},
            "owner_id": owner_id,
            "status": {"$in": ["ready", "completed"]},
        },
        {"$set": {"summary": summary}},
    )
    return {
        "document_ids": payload.document_ids,
        "summary": summary,
        "sources": [{"document_id": doc_id, "filename": documents[doc_id].get("filename", "Document")}
                    for doc_id in payload.document_ids],
    }


@router.post("/graph/summary/audio", response_class=FileResponse)
async def create_graph_summary_audio(payload: SummaryAudioRequest, user=Depends(get_current_user)):
    del user  # Authentication is required; summary text was generated in the authenticated graph flow.
    descriptor, path = tempfile.mkstemp(prefix="knovi-graph-notes-", suffix=".wav")
    os.close(descriptor)
    try:
        await run_in_threadpool(generate_summary_audio, payload.summary, path)
        if not Path(path).is_file() or Path(path).stat().st_size == 0:
            raise AppError(502, "AUDIO_GENERATION_FAILED", "The speech service did not produce audio.")
        return FileResponse(
            path,
            media_type="audio/wav",
            filename="knovi-graph-summary.wav",
            background=BackgroundTask(_cleanup_audio, path),
        )
    except AIUnavailableError:
        _cleanup_audio(path)
        raise AppError(503, "AI_UNAVAILABLE", "Summary audio requires a configured Groq service.") from None
    except AIProviderError:
        _cleanup_audio(path)
        raise AppError(503, "AUDIO_GENERATION_FAILED", "The Groq speech service is temporarily unavailable.") from None
    except AppError:
        _cleanup_audio(path)
        raise
    except Exception:
        _cleanup_audio(path)
        raise AppError(502, "AUDIO_GENERATION_FAILED", "Could not generate audio for this graph summary.") from None


@router.post("/graph/quiz")
async def create_graph_quiz(payload: QuizRequest, user=Depends(get_current_user)):
    _, _, chunks = await _ready_documents_and_chunks(payload.document_ids, _owner(user))
    try:
        result = await run_in_threadpool(generate_quiz, chunks, payload.num_questions)
    except AIUnavailableError:
        raise AppError(503, "AI_UNAVAILABLE", "Quiz generation requires a configured Groq service.") from None
    except AIProviderError:
        raise AppError(503, "AI_UNAVAILABLE", "The Groq service is temporarily unavailable.") from None
    except Exception:
        raise AppError(502, "QUIZ_GENERATION_FAILED", "Could not generate a source-grounded quiz.") from None
    return {"document_ids": payload.document_ids, **result.model_dump()}
