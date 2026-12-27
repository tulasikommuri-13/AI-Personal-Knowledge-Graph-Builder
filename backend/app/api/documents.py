
"""Document upload and management endpoints."""

import asyncio
import hashlib
import logging
import os
import tempfile
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, File, UploadFile
from gridfs.errors import NoFile

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import get_current_user
from app.db.mongo import get_database, get_file_id, get_files
from app.ingestion.grouping import remove_document_provenance
from app.ingestion.parser import parse_and_chunk
from app.schemas.models import UploadResponse

router = APIRouter(tags=["documents"])
log = logging.getLogger(__name__)

ALLOWED = {
    ".pdf",
    "application/pdf",
    ".docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt",
    "text/plain",
    ".md",
    "text/markdown",
}


def _validate_document(data: bytes, filename: str, mime: str) -> None:
    """Validate the uploaded document using the existing parser."""
    suffix = os.path.splitext(filename)[1].lower()

    fd, path = tempfile.mkstemp(suffix=suffix)

    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)

        chunks = parse_and_chunk(path, mime)

        if not chunks:
            raise ValueError("The uploaded document contains no readable text.")

    finally:
        if os.path.exists(path):
            os.unlink(path)


@router.post("/upload", response_model=UploadResponse, status_code=202)
async def upload(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    name = os.path.basename(file.filename or "upload")
    ext = os.path.splitext(name)[1].lower()
    mime = (file.content_type or "").lower()

    if ext not in ALLOWED and mime not in ALLOWED:
        raise AppError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Supported files: PDF, DOCX, PPTX, TXT, MD.",
        )

    data = await file.read(get_settings().max_upload_bytes + 1)

    if len(data) > get_settings().max_upload_bytes:
        raise AppError(
            413,
            "FILE_TOO_LARGE",
            "Maximum upload size is 10 MB.",
        )

    digest = hashlib.sha256(data).hexdigest()
    db = get_database()
    owner = str(user["_id"])

    if await db.documents.find_one(
        {
            "owner_id": owner,
            "sha256": digest,
        }
    ):
        raise AppError(
            409,
            "CONFLICT",
            "This file has already been uploaded.",
        )

    doc_id = str(uuid4())
    attempt_id = str(uuid4())
    now = datetime.now(timezone.utc)

    # Validate before queueing so corrupt files are recorded as failed.
    validation_error = None

    try:
        await asyncio.to_thread(
            _validate_document,
            data,
            name,
            mime,
        )
    except Exception as exc:
        validation_error = str(exc)[:500]
        log.warning(
            "Document validation failed for %s: %s",
            name,
            validation_error,
        )

    bucket = get_files()

    grid_id = await bucket.upload_from_stream(
        name,
        data,
        metadata={
            "owner_id": owner,
            "document_id": doc_id,
        },
    )

    initial_status = "failed" if validation_error else "queued"

    record = {
        "_id": doc_id,
        "owner_id": owner,
        "filename": name,
        "mime": mime,
        "sha256": digest,
        "file_id": str(grid_id),
        "status": initial_status,
        "attempt_id": attempt_id,
        "created_at": now,
        "updated_at": now,
        "started_at": None,
        "completed_at": None,
        "size_bytes": len(data),
        "chunk_count": 0,
        "page_count": 0,
        "node_count": 0,
        "error": validation_error,
        "failure_stage": "validation" if validation_error else None,
        "status_history": [
            {
                "status": initial_status,
                "at": now,
                "attempt_id": attempt_id,
            }
        ],
    }

    try:
        await db.documents.insert_one(record)

    except Exception:
        try:
            await bucket.delete(grid_id)
        except Exception:
            log.exception(
                "Could not clean up GridFS data after document record creation failed"
            )
        raise

    return {
        "document_id": doc_id,
        "filename": name,
        "status": initial_status,
    }


@router.get("/documents")
async def list_documents(user=Depends(get_current_user)):
    cur = get_database().documents.find(
        {"owner_id": str(user["_id"])},
        {"file_id": 0},
    )

    return [item async for item in cur]


@router.get("/documents/{document_id}")
async def get_document(
    document_id: str,
    user=Depends(get_current_user),
):
    item = await get_database().documents.find_one(
        {
            "_id": document_id,
            "owner_id": str(user["_id"]),
        },
        {"file_id": 0},
    )

    if not item:
        raise AppError(404, "NOT_FOUND", "Document not found.")

    return item


@router.post("/documents/{document_id}/retry", status_code=202)
async def retry_document(
    document_id: str,
    user=Depends(get_current_user),
):
    owner = str(user["_id"])
    db = get_database()

    doc = await db.documents.find_one(
        {
            "_id": document_id,
            "owner_id": owner,
        }
    )

    if not doc:
        raise AppError(404, "NOT_FOUND", "Document not found.")

    if doc.get("status") not in {
        "queued",
        "failed",
        "completed",
        "ready",
    }:
        raise AppError(
            409,
            "PROCESSING_IN_PROGRESS",
            "Only queued, failed, or completed documents can be retried.",
        )

    attempt_id = str(uuid4())
    now = datetime.now(timezone.utc)

    result = await db.documents.update_one(
        {
            "_id": document_id,
            "owner_id": owner,
            "status": doc.get("status"),
        },
        {
            "$set": {
                "status": "queued",
                "attempt_id": attempt_id,
                "updated_at": now,
                "started_at": None,
                "completed_at": None,
                "error": None,
                "failure_stage": None,
            },
            "$push": {
                "status_history": {
                    "status": "queued",
                    "at": now,
                    "attempt_id": attempt_id,
                }
            },
        },
    )

    if getattr(result, "matched_count", 1) == 0:
        raise AppError(
            409,
            "PROCESSING_IN_PROGRESS",
            "The document status changed. Refresh and try again.",
        )

    return {
        "document_id": document_id,
        "filename": doc["filename"],
        "status": "queued",
    }


@router.get("/documents/{document_id}/chunks/{chunk_id}")
async def get_chunk(
    document_id: str,
    chunk_id: str,
    user=Depends(get_current_user),
):
    owner = str(user["_id"])
    db = get_database()

    if not await db.documents.find_one(
        {
            "_id": document_id,
            "owner_id": owner,
        }
    ):
        raise AppError(404, "NOT_FOUND", "Document not found.")

    chunk = await db.chunks.find_one(
        {
            "_id": chunk_id,
            "document_id": document_id,
            "owner_id": owner,
        }
    )

    if not chunk:
        raise AppError(404, "NOT_FOUND", "Chunk not found.")

    return chunk


@router.delete("/documents/{document_id}", status_code=204)
async def delete_document(
    document_id: str,
    user=Depends(get_current_user),
):
    owner = str(user["_id"])
    db = get_database()

    doc = await db.documents.find_one(
        {
            "_id": document_id,
            "owner_id": owner,
        }
    )

    if not doc:
        raise AppError(404, "NOT_FOUND", "Document not found.")

    from app.services import integrations

    await _call_optional(
        integrations.vector_store,
        "delete",
        owner,
        document_id,
    )

    await _call_optional(
        integrations.graph_store,
        "delete_document",
        owner,
        document_id,
    )

    if doc.get("file_id"):
        try:
            await get_files().delete(get_file_id(doc["file_id"]))
        except NoFile:
            log.info(
                "GridFS file for document %s was already absent",
                document_id,
            )

    await remove_document_provenance(
        db,
        owner,
        document_id,
    )

    await db.chunks.delete_many(
        {
            "document_id": document_id,
            "owner_id": owner,
        }
    )

    await db.documents.delete_one(
        {
            "_id": document_id,
            "owner_id": owner,
        }
    )


async def _call(fn, *args):
    import inspect

    result = fn(*args)

    if inspect.isawaitable(result):
        await result


async def _call_optional(adapter, method_name, *args):
    """Call an optional synchronous or asynchronous storage adapter method."""
    method = getattr(adapter, method_name, None) if adapter is not None else None

    if callable(method):
        await _call(method, *args)
