"""Document search and citation-grounded conversational endpoints."""
import logging
import re
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.rag import answer_with_context
from app.core.errors import AppError
from app.core.security import get_current_user
from app.db.mongo import get_database
from app.schemas.models import Chunk
from app.services import integrations
from app.ai.tracing import trace_span

router = APIRouter(tags=["intelligence"])
log = logging.getLogger(__name__)
ABSTAIN = "I could not find this in your documents."
STOP_WORDS = {"about", "after", "also", "and", "are", "can", "does", "from", "have",
              "how", "into", "its", "what", "when", "where", "which", "with", "would",
              "your", "the", "this", "that", "for", "you", "was", "were", "who"}


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=12000)
    session_id: str | None = None
    document_ids: list[str] = Field(default_factory=list, max_length=100)
    node_ids: list[str] = Field(default_factory=list, max_length=50)


def _owner(user: dict) -> str:
    return str(user["_id"])


async def _load_chunks(owner_id: str, document_ids: list[str] | None = None):
    query: dict = {"owner_id": owner_id}
    if document_ids:
        query["document_id"] = {"$in": list(dict.fromkeys(document_ids))}
    rows = [row async for row in get_database().chunks.find(query)]
    docs = {str(doc["_id"]): doc async for doc in get_database().documents.find(
        {"owner_id": owner_id}, {"filename": 1, "_id": 1})}
    return rows, docs


def _rank_chunks(question: str, rows: list[dict], top_k: int = 6) -> list[tuple[dict, float]]:
    terms = {term.casefold() for term in re.findall(r"[\w'-]+", question)
             if len(term) > 1 and term.casefold() not in STOP_WORDS}
    ranked = []
    for row in rows:
        text = str(row.get("text", ""))
        if not text:
            continue
        text_terms = {term.casefold() for term in re.findall(r"[\w'-]+", text)}
        overlap = len(terms & text_terms)
        if overlap:
            ranked.append((row, overlap / max(1, len(terms))))
    ranked.sort(key=lambda item: (item[1], str(item[0].get("_id", ""))), reverse=True)
    return ranked[:top_k]


async def _retrieve_impl(owner_id: str, question: str, document_ids: list[str] | None, top_k: int = 6):
    rows, docs = await _load_chunks(owner_id, document_ids)
    candidates = _rank_chunks(question, rows, top_k)
    service = integrations.nlp_service
    store = integrations.vector_store
    if service is not None and store is not None:
        try:
            embedding = service.embed([Chunk(text=question)])
            if embedding:
                allowed = document_ids or None
                vector_rows = store.search(owner_id, embedding[0], top_k=top_k,
                                           document_ids=allowed)
                row_by_id = {str(row.get("_id")): row for row in rows}
                candidate_by_id = {str(row.get("_id")): (row, score) for row, score in candidates}
                for result in vector_rows:
                    key = str(result.get("chunk_id", ""))
                    row = row_by_id.get(key)
                    if row is not None:
                        candidate_by_id[key] = (row, float(result.get("score", 0.0)))
                candidates = sorted(candidate_by_id.values(), key=lambda item: item[1], reverse=True)[:top_k]
        except Exception as exc:
            # Keep lexical retrieval usable, but make degraded vector retrieval
            # visible in backend logs instead of silently masking it.
            log.warning("Vector retrieval failed; using lexical ranking (%s)", type(exc).__name__)

    hydrated = []
    for row, score in candidates:
        chunk = Chunk(id=str(row.get("_id") or row.get("id") or ""), text=str(row.get("text", "")),
                      index=int(row.get("index", 0)), page=row.get("page"), slide=row.get("slide"))
        chunk.document_id = str(row.get("document_id", ""))
        chunk.filename = str(docs.get(chunk.document_id, {}).get("filename", "Unknown document"))
        chunk.score = score
        hydrated.append(chunk)
    return hydrated


async def _retrieve(owner_id: str, question: str, document_ids: list[str] | None, top_k: int = 6):
    with trace_span("document-retrieval", input_data={
        "document_scope_count": len(document_ids or []), "top_k": top_k,
    }) as span:
        results = await _retrieve_impl(owner_id, question, document_ids, top_k)
        if span is not None:
            try:
                span.update(output={"result_count": len(results)})
            except Exception:
                # Observability must not make retrieval fail.
                pass
        return results


def _source_payload(source: dict, docs_by_id: dict):
    doc_id = str(source.get("document_id") or "")
    return {**source, "document_id": doc_id,
            "filename": docs_by_id.get(doc_id, {}).get("filename", "Unknown document"),
            "page": source.get("page"), "slide": source.get("slide"),
            "passage": source.get("passage", "")}


@router.get("/search")
async def search_documents(q: str = Query(min_length=1, max_length=2000),
                           k: int = Query(default=10, ge=1, le=50),
                           document_id: str | None = None,
                           user=Depends(get_current_user)):
    owner = _owner(user)
    chunks = await _retrieve(owner, q, [document_id] if document_id else None, k)
    query_terms = list(dict.fromkeys(term for term in re.findall(r"[\w'-]+", q) if len(term) > 1))
    return {"query": q, "results": [
        {"chunk_id": chunk.id, "document_id": chunk.document_id, "filename": chunk.filename,
         "page": chunk.page, "passage": chunk.text, "score": chunk.score,
         "slide": chunk.slide,
         "highlights": [term for term in query_terms if term.casefold() in chunk.text.casefold()]}
        for chunk in chunks
    ]}


@router.post("/chat")
async def chat(payload: ChatRequest, user=Depends(get_current_user)):
    question = payload.question.strip()
    if not question:
        raise AppError(422, "INVALID_QUESTION", "Enter a question to continue.")
    owner = _owner(user)
    db = get_database()
    now = datetime.now(timezone.utc)
    session_id = payload.session_id or str(uuid4())
    session = await db.chat_sessions.find_one({"_id": session_id, "owner_id": owner})
    if payload.session_id and session is None:
        raise AppError(404, "NOT_FOUND", "Conversation not found.")

    scoped_documents = list(dict.fromkeys(payload.document_ids))
    focus = []
    valid_node_ids = []
    if payload.node_ids and integrations.graph_store is not None:
        graph = integrations.graph_store.subgraph(owner, {"limit": 10000})
        node_map = {item["id"]: item for item in graph["nodes"]}
        for node_id in payload.node_ids:
            node = node_map.get(node_id)
            if node is None:
                continue
            valid_node_ids.append(node_id)
            focus.append(node.get("name", ""))
            for document_id in node.get("document_ids", []):
                if document_id not in scoped_documents:
                    scoped_documents.append(document_id)
            for edge in graph["edges"]:
                if edge["source"] == node_id or edge["target"] == node_id:
                    other_id = edge["target"] if edge["source"] == node_id else edge["source"]
                    neighbor = node_map.get(other_id)
                    if neighbor is not None:
                        focus.append(f"{node.get('name', '')} {edge.get('type', 'related to')} {neighbor.get('name', '')}")
    grounded_question = question
    if focus:
        grounded_question += "\nGraph context from selected extracted nodes: " + "; ".join(dict.fromkeys(focus))

    prior_messages = session.get("messages", []) if session else []
    conversation_history = [
        {"role": message.get("role"), "content": message.get("content", "")}
        for message in prior_messages[-8:]
        if message.get("role") in {"user", "assistant"}
    ]
    retrieval_question = "\n".join(
        [message["content"] for message in conversation_history[-4:] if message["content"]]
        + [grounded_question]
    )
    retrieved = await _retrieve(owner, retrieval_question, scoped_documents or None)
    try:
        result = answer_with_context(
            grounded_question,
            retrieved,
            conversation_history=conversation_history,
        ) if retrieved else {
            "answer": ABSTAIN, "sources": [], "found": False}
    except AIUnavailableError:
        result = {"answer": "AI chat is unavailable because the Groq service is not configured. Your uploaded sources remain available in search and node details.",
                  "sources": [], "found": False}
    except AIProviderError:
        result = {"answer": "AI chat is temporarily unavailable. Please try again later.",
                  "sources": [], "found": False}
    except Exception as exc:
        log.warning("RAG answer generation failed (%s)", type(exc).__name__)
        result = {"answer": "AI chat is temporarily unavailable. Please try again later.",
                  "sources": [], "found": False}

    docs_by_id = {chunk.document_id: {"filename": chunk.filename} for chunk in retrieved}
    sources = [_source_payload(source, docs_by_id) for source in result["sources"]]
    user_message = {"id": str(uuid4()), "role": "user", "content": question,
                    "created_at": now, "sources": []}
    assistant_message = {"id": str(uuid4()), "role": "assistant", "content": result["answer"],
                         "created_at": now, "found": bool(result["found"]),
                         "node_ids": [], "sources": sources}
    if session is None:
        session = {"_id": session_id, "owner_id": owner,
                   "title": question[:120], "created_at": now,
                   "updated_at": now, "messages": [user_message, assistant_message]}
        await db.chat_sessions.insert_one(session)
    else:
        await db.chat_sessions.update_one(
            {"_id": session_id, "owner_id": owner},
            {"$push": {"messages": {"$each": [user_message, assistant_message]}},
             "$set": {"updated_at": now}})
    return {"session_id": session_id, "answer": result["answer"],
            "found": bool(result["found"]), "node_ids": valid_node_ids, "sources": sources}


@router.get("/chat/sessions")
async def list_chat_sessions(user=Depends(get_current_user)):
    owner = _owner(user)
    records = [record async for record in get_database().chat_sessions.find(
        {"owner_id": owner}, {"title": 1, "messages": 1, "updated_at": 1}).sort("updated_at", -1)]
    return {"sessions": [{"id": str(row["_id"]), "title": row.get("title", "Conversation"),
                          "message_count": len(row.get("messages", [])),
                          "updated_at": row.get("updated_at")}
                         for row in records]}


@router.get("/chat/sessions/{session_id}")
async def get_chat_session(session_id: str, user=Depends(get_current_user)):
    row = await get_database().chat_sessions.find_one({"_id": session_id, "owner_id": _owner(user)})
    if row is None:
        raise AppError(404, "NOT_FOUND", "Conversation not found.")
    messages = [{**message, "id": str(message.get("id", "")),
                 "created_at": message.get("created_at")} for message in row.get("messages", [])]
    return {"id": session_id, "title": row.get("title", "Conversation"),
            "updated_at": row.get("updated_at"), "messages": messages}
