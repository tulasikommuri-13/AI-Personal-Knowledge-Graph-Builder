
import inspect
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from app.ai.audio_transcriber import (
    MAX_FILE_SIZE as MAX_AUDIO_FILE_SIZE,
    SUPPORTED_AUDIO_FORMATS,
    transcribe_audio,
)
from app.ai.notes_audio_service import generate_topic_notes_audio
from app.api.auth import get_current_user
from app.core.errors import AppError
from app.db.mongo import get_database
from app.schemas.models import Chunk, ChunkDetail
from app.services import integrations
from starlette.background import BackgroundTask

from app.ai.rag import answer_question
from app.ai.related_documents import calculate_entity_overlap
from app.ai.summarizer import summarize_topic
from app.ai.concept_explainer import explain_concept
from app.ai.quiz_generator import generate_quiz


router = APIRouter(prefix="/ai", tags=["AI"])


class QuestionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)

    @field_validator("question")
    @classmethod
    def question_must_not_be_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Question cannot be blank.")
        return value


class SummaryRequest(BaseModel):
    topic: str = Field(min_length=1, max_length=200)

    @field_validator("topic")
    @classmethod
    def topic_must_not_be_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Topic cannot be blank.")
        return value


class ExplanationRequest(BaseModel):
    concept: str = Field(min_length=1, max_length=200)

    @field_validator("concept")
    @classmethod
    def concept_must_not_be_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Concept cannot be blank.")
        return value


class QuizRequest(BaseModel):
    num_questions: int = Field(default=5, ge=1, le=20)


class CrossDocumentQuestionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=20)

    @field_validator("question")
    @classmethod
    def question_must_not_be_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Question cannot be blank.")
        return value


def get_owner(user):
    return str(user["_id"])


async def _invoke(fn, *args, **kwargs):
    if inspect.iscoroutinefunction(fn):
        return await fn(*args, **kwargs)
    result = await run_in_threadpool(fn, *args, **kwargs)
    if inspect.isawaitable(result):
        return await result
    return result


def _embedding_rows(value):
    if isinstance(value, dict):
        value = value.get("embeddings", value.get("vectors"))
    if hasattr(value, "tolist"):
        value = value.tolist()
    if not value:
        raise AppError(503, "EMBEDDINGS_UNAVAILABLE", "The embedding service returned no vectors.")
    if isinstance(value[0], (int, float)):
        return [value]
    return value


def _graph_facts(graph, document_id):
    nodes = {node["id"]: node.get("name", node["id"]) for node in graph.get("nodes", [])}
    facts = []
    for edge in graph.get("edges", []):
        if document_id not in edge.get("document_ids", []):
            continue
        source = nodes.get(edge.get("source"), edge.get("source", ""))
        target = nodes.get(edge.get("target"), edge.get("target", ""))
        facts.append(f"{source} --{edge.get('type', 'related_to')}--> {target} (document {document_id})")
        if len(facts) == 20:
            break
    return facts


def _cleanup_audio(path: str) -> None:
    Path(path).unlink(missing_ok=True)


async def _document_graph(owner_id, document_id):
    if integrations.graph_store is None:
        return {"nodes": [], "edges": []}
    return await _invoke(
        integrations.graph_store.subgraph,
        owner_id,
        {"document_id": document_id, "limit": 1000},
    )


def _get_database():
    try:
        return get_database()
    except RuntimeError as exc:
        raise AppError(503, "DATABASE_UNAVAILABLE", "MongoDB is not configured.") from exc


async def get_document_chunks(document_id, owner_id):
    db = _get_database()

    document = await db.documents.find_one({
        "_id": document_id,
        "owner_id": owner_id
    })

    if not document:
        raise AppError(
            404,
            "DOCUMENT_NOT_FOUND",
            "Document not found."
        )

    if document.get("status") not in {"ready", "completed"}:
        raise AppError(
            409,
            "DOCUMENT_NOT_READY",
            "Document processing is not complete."
        )

    records = [
        record
        async for record in db.chunks.find({
            "document_id": document_id,
            "owner_id": owner_id
        })
    ]

    records.sort(key=lambda record: record.get("index", 0))
    records = records[:500]

    chunks = []

    for record in records:
        chunks.append(
            ChunkDetail(
                id=record.get("_id"),
                document_id=document_id,
                text=record.get("text", ""),
                index=record.get("index", 0),
                page=record.get("page"),
                slide=record.get("slide")
            )
        )

    return chunks


@router.post("/ask")
async def ask_across_documents(
    request: CrossDocumentQuestionRequest,
    user=Depends(get_current_user),
):
    """Answer using this owner's FAISS matches and their linked graph facts."""
    if integrations.vector_store is None or integrations.nlp_service is None:
        raise AppError(503, "RETRIEVAL_UNAVAILABLE", "Vector retrieval is not configured.")

    owner_id = get_owner(user)
    query_vectors = _embedding_rows(
        await _invoke(integrations.nlp_service.embed, [Chunk(text=request.question)])
    )
    hits = await _invoke(
        integrations.vector_store.search,
        owner_id,
        query_vectors[0],
        request.top_k,
    )
    if not hits:
        return answer_question(request.question, [])

    chunk_ids = list(dict.fromkeys(str(hit["chunk_id"]) for hit in hits))
    document_ids = list(dict.fromkeys(str(hit["document_id"]) for hit in hits))
    db = _get_database()
    chunk_rows = [
        row async for row in db.chunks.find({
            "_id": {"$in": chunk_ids},
            "owner_id": owner_id,
        })
    ]
    document_rows = [
        row async for row in db.documents.find({
            "_id": {"$in": document_ids},
            "owner_id": owner_id,
            "status": {"$in": ["ready", "completed"]},
        })
    ]
    chunks_by_id = {str(row["_id"]): row for row in chunk_rows}
    documents_by_id = {str(row["_id"]): row for row in document_rows}

    chunks = []
    hit_by_chunk_id = {}
    for hit in hits:
        chunk_id = str(hit["chunk_id"])
        document_id = str(hit["document_id"])
        record = chunks_by_id.get(chunk_id)
        if (
            record is None
            or record.get("document_id") != document_id
            or document_id not in documents_by_id
            or chunk_id in hit_by_chunk_id
        ):
            continue
        hit_by_chunk_id[chunk_id] = hit
        chunks.append(ChunkDetail(
            id=chunk_id,
            document_id=document_id,
            text=record.get("text", ""),
            index=record.get("index", 0),
            page=record.get("page"),
            slide=record.get("slide"),
        ))

    if not chunks:
        return answer_question(request.question, [])

    graph_facts = []
    graph_results = []
    for document_id in dict.fromkeys(chunk.document_id for chunk in chunks):
        graph = await _document_graph(owner_id, document_id)
        graph_results.append((document_id, graph))
        graph_facts.extend(_graph_facts(graph, document_id))

    # Include the stored source chunks behind extracted relationships so a
    # graph-assisted answer still cites real document excerpts.
    evidence_chunk_ids = []
    for document_id, graph in graph_results:
        for edge in graph.get("edges", []):
            if document_id not in edge.get("document_ids", []):
                continue
            evidence = edge.get("properties", {}).get("evidence", [])
            for item in evidence if isinstance(evidence, list) else []:
                if isinstance(item, dict) and item.get("document_id") == document_id and item.get("chunk_id"):
                    evidence_chunk_ids.append(str(item["chunk_id"]))
    evidence_chunk_ids = list(dict.fromkeys(evidence_chunk_ids))[:20]
    missing_chunk_ids = [chunk_id for chunk_id in evidence_chunk_ids if chunk_id not in hit_by_chunk_id]
    if missing_chunk_ids:
        evidence_rows = [row async for row in db.chunks.find({
            "_id": {"$in": missing_chunk_ids},
            "owner_id": owner_id,
            "document_id": {"$in": list(documents_by_id)},
        })]
        for record in evidence_rows:
            chunk_id = str(record.get("_id", ""))
            chunks.append(ChunkDetail(
                id=chunk_id,
                document_id=str(record.get("document_id", "")),
                text=record.get("text", ""),
                index=record.get("index", 0),
                page=record.get("page"),
                slide=record.get("slide"),
            ))
            hit_by_chunk_id[chunk_id] = None
    graph_context = "\n".join(list(dict.fromkeys(graph_facts))[:20])

    result = await _invoke(
        answer_question,
        request.question,
        chunks,
        graph_context=graph_context,
    )
    for source in result.get("sources", []):
        document_id = source.get("document_id")
        if document_id in documents_by_id:
            source["filename"] = documents_by_id[document_id].get("filename")
        hit = hit_by_chunk_id.get(str(source.get("chunk_id")))
        if hit is not None:
            source["vector_score"] = hit.get("score")
    return result


@router.get("/documents/{document_id}/related")
async def find_related_documents(
    document_id: str,
    user=Depends(get_current_user),
    limit: int = Query(5, ge=1, le=10),
):
    """Find this owner's nearest other documents, ranked with graph overlap."""
    source_chunks = await get_document_chunks(document_id, get_owner(user))
    if not source_chunks:
        return {"document_id": document_id, "related_documents": []}
    if integrations.vector_store is None or integrations.nlp_service is None:
        raise AppError(503, "RETRIEVAL_UNAVAILABLE", "Vector retrieval is not configured.")

    owner_id = get_owner(user)
    if len(source_chunks) > 10:
        sample_indices = [round(index * (len(source_chunks) - 1) / 9) for index in range(10)]
        sampled_chunks = [source_chunks[index] for index in sample_indices]
    else:
        sampled_chunks = source_chunks
    vectors = _embedding_rows(await _invoke(integrations.nlp_service.embed, sampled_chunks))
    vector_scores = {}
    for vector in vectors:
        matches = await _invoke(
            integrations.vector_store.search,
            owner_id,
            vector,
            min(limit * 10 + 1, 100),
        )
        for match in matches:
            matched_document_id = str(match["document_id"])
            if matched_document_id == document_id:
                continue
            vector_scores[matched_document_id] = max(
                vector_scores.get(matched_document_id, float("-inf")),
                float(match["score"]),
            )

    if not vector_scores:
        return {"document_id": document_id, "related_documents": []}

    candidate_ids = sorted(
        vector_scores,
        key=vector_scores.get,
        reverse=True,
    )[:min(limit * 3, 30)]
    records = [
        row async for row in get_database().documents.find({
            "_id": {"$in": candidate_ids},
            "owner_id": owner_id,
            "status": {"$in": ["ready", "completed"]},
        })
    ]
    records_by_id = {str(record["_id"]): record for record in records}
    source_graph = await _document_graph(owner_id, document_id)
    source_entities = [
        node.get("name", "")
        for node in source_graph.get("nodes", [])
        if document_id in node.get("document_ids", [])
    ]

    ranked = []
    for candidate_id, vector_score in vector_scores.items():
        record = records_by_id.get(candidate_id)
        if record is None:
            continue
        candidate_entities = []
        if integrations.graph_store is not None:
            graph = await _document_graph(owner_id, candidate_id)
            candidate_entities = [
                node.get("name", "")
                for node in graph.get("nodes", [])
                if candidate_id in node.get("document_ids", [])
            ]
        shared_entities = sorted(set(source_entities) & set(candidate_entities))
        entity_overlap = calculate_entity_overlap(source_entities, candidate_entities)
        similarity = max(0.0, vector_score)
        final_score = (
            0.6 * entity_overlap + 0.4 * similarity
            if source_entities
            else similarity
        )
        ranked.append({
            "document_id": candidate_id,
            "filename": record.get("filename", ""),
            "similarity_score": final_score,
            "embedding_similarity": vector_score,
            "entity_overlap": entity_overlap,
            "shared_entities": shared_entities,
        })
    ranked.sort(key=lambda item: item["similarity_score"], reverse=True)
    return {"document_id": document_id, "related_documents": ranked[:limit]}


@router.post("/audio/transcribe")
async def transcribe_audio_upload(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    filename = Path(file.filename or "").name
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_AUDIO_FORMATS:
        raise AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Supported audio formats: FLAC, MP3, MP4, MPEG, MPGA, M4A, OGG, WAV, and WebM.")

    data = await file.read(MAX_AUDIO_FILE_SIZE + 1)
    if len(data) > MAX_AUDIO_FILE_SIZE:
        raise AppError(413, "FILE_TOO_LARGE", "Maximum audio upload size is 25 MB.")
    if not data:
        raise AppError(400, "BAD_REQUEST", "Audio file is empty.")

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as stream:
        temp_path = Path(stream.name)
        stream.write(data)
    try:
        transcript = await _invoke(transcribe_audio, str(temp_path))
    finally:
        temp_path.unlink(missing_ok=True)

    return transcript.model_dump()


@router.post(
    "/documents/{document_id}/notes-audio",
    response_class=FileResponse,
)
async def generate_document_notes_audio(
    document_id: str,
    request: SummaryRequest,
    user=Depends(get_current_user),
):
    chunks = await get_document_chunks(document_id, get_owner(user))
    result = await _invoke(generate_topic_notes_audio, request.topic, chunks)
    audio_path = Path(result["audio_path"])
    if not audio_path.is_file():
        raise AppError(502, "AUDIO_GENERATION_FAILED", "The audio service did not produce an audio file.")
    return FileResponse(
        audio_path,
        media_type="audio/wav",
        filename=f"{document_id}-notes.wav",
        background=BackgroundTask(_cleanup_audio, str(audio_path)),
    )


@router.post("/documents/{document_id}/ask")
async def ask_document_question(
    document_id: str,
    request: QuestionRequest,
    user=Depends(get_current_user)
):
    chunks = await get_document_chunks(
        document_id,
        get_owner(user)
    )

    return await _invoke(answer_question, request.question, chunks)


@router.post("/documents/{document_id}/summary")
async def summarize_document_topic(
    document_id: str,
    request: SummaryRequest,
    user=Depends(get_current_user)
):
    chunks = await get_document_chunks(
        document_id,
        get_owner(user)
    )

    summary = await _invoke(summarize_topic, request.topic, chunks)

    return {
        "document_id": document_id,
        "topic": request.topic,
        "summary": summary
    }


@router.post("/documents/{document_id}/explain")
async def explain_document_concept(
    document_id: str,
    request: ExplanationRequest,
    user=Depends(get_current_user)
):
    chunks = await get_document_chunks(
        document_id,
        get_owner(user)
    )

    explanation = await _invoke(explain_concept, request.concept, chunks)

    return {
        "document_id": document_id,
        "concept": request.concept,
        "explanation": explanation
    }


@router.post("/documents/{document_id}/quiz")
async def generate_document_quiz(
    document_id: str,
    request: QuizRequest,
    user=Depends(get_current_user)
):
    chunks = await get_document_chunks(
        document_id,
        get_owner(user)
    )

    result = await _invoke(
        generate_quiz,
        chunks,
        request.num_questions
    )

    return {
        "document_id": document_id,
        **result.model_dump()
    }
