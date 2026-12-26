"""MongoDB and GridFS lifecycle helpers."""
import logging

from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorGridFSBucket

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.metrics import STORE_FAILURES, STORE_OPERATIONS

log = logging.getLogger(__name__)
client = None
database = None
files = None


def connect():
    """Create the Motor client and bind the configured database/GridFS bucket."""
    global client, database, files
    if client is not None:
        return
    settings = get_settings()
    if not settings.mongodb_uri:
        log.info("MongoDB is not configured; document storage is disabled")
        return
    client = AsyncIOMotorClient(settings.mongodb_uri, serverSelectionTimeoutMS=5000)
    database = client[settings.mongodb_db]
    files = AsyncIOMotorGridFSBucket(database)


async def initialize():
    """Verify MongoDB and create indexes for fields used by current API flows."""
    if database is None:
        return False
    try:
        await client.admin.command("ping")
        await _ensure_index(database.users, [("email", 1)], "users_email_unique", unique=True)
        await _ensure_index(database.documents, [("owner_id", 1), ("sha256", 1)],
                            "documents_owner_sha256_unique", unique=True)
        await _ensure_index(database.documents, [("owner_id", 1), ("created_at", -1)],
                            "documents_owner_created")
        await _ensure_index(database.chunks, [("owner_id", 1), ("document_id", 1), ("index", 1)],
                            "chunks_owner_document_index")
        await _ensure_index(database.topics, [("owner_id", 1), ("document_ids", 1)],
                            "topics_owner_documents")
        await _ensure_index(database.duplicates, [("owner_id", 1), ("document_ids", 1)],
                            "duplicates_owner_documents")
        sessions = getattr(database, "chat_sessions", None)
        if sessions is not None:
            await _ensure_index(sessions, [("owner_id", 1), ("updated_at", -1)],
                                "chat_sessions_owner_updated")
    except Exception:
        STORE_OPERATIONS.labels("mongodb", "initialize", "error").inc()
        STORE_FAILURES.labels("mongodb", "initialize").inc()
        raise
    STORE_OPERATIONS.labels("mongodb", "initialize", "success").inc()
    return True


async def _ensure_index(collection, keys, name, unique=False):
    """Reuse an existing key pattern instead of creating a duplicate index."""
    expected = [(key, direction) for key, direction in keys]
    for existing_name, spec in (await collection.index_information()).items():
        existing_keys = [(key, direction) for key, direction in spec.get("key", [])]
        if existing_keys == expected:
            if unique and not spec.get("unique", False):
                log.warning("Existing MongoDB index %s is non-unique; retaining it", existing_name)
            return existing_name
    return await collection.create_index(keys, unique=unique, name=name)


def close():
    global client, database, files
    if client is not None:
        client.close()
    client = database = files = None


def get_database():
    if database is None:
        raise AppError(503, "DATABASE_UNAVAILABLE", "MongoDB is not configured or unavailable.")
    return database


def get_files():
    if files is None:
        raise AppError(503, "FILE_STORAGE_UNAVAILABLE", "Document file storage is not configured or unavailable.")
    return files


def get_file_id(file_id: str) -> ObjectId:
    """Convert the persisted string representation to a GridFS ObjectId."""
    return ObjectId(file_id)
