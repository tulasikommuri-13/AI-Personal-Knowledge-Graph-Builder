
"""FastAPI application setup and lifecycle management."""

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pymongo.errors import PyMongoError
from starlette.responses import Response

from app.ai.ai_service import AIService
from app.api import ai, auth, documents, graph, health, intelligence, learning, workspace
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.metrics import HTTP_LATENCY, HTTP_REQUESTS, STORE_FAILURES, STORE_OPERATIONS
from app.db import mongo
from app.graph.neo4j_store import Neo4jStore
from app.ingestion.worker import ingestion_worker
from app.services import integrations

logger = logging.getLogger(__name__)
settings = get_settings()

INTERRUPTED_STATUSES = [
    "processing",
    "text_extraction",
    "chunking",
    "concept_extraction",
    "relationship_extraction",
    "embedding_generation",
    "neo4j_persistence",
    "parsing",
    "extracting",
    "embedding",
    "graphing",
]


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize AI services and optional storage."""
    configure_logging(settings.log_level)

    integrations.nlp_service = AIService()

    graph_store = Neo4jStore()
    connected_graph = False
    vector_store = None
    worker_task = None

    try:
        mongo.connect()
        if mongo.client is not None:
            await mongo.initialize()
    except Exception as exc:
        mongo.close()
        logger.error(
            "MongoDB connection setup failed; starting without storage (%s)",
            type(exc).__name__,
        )

    try:
        if mongo.database is not None:
            result = await mongo.database.documents.update_many(
                {"status": {"$in": INTERRUPTED_STATUSES}},
                {
                    "$set": {
                        "status": "queued",
                        "error": None,
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
            )

            if result.modified_count:
                logger.info(
                    "Re-queued %s interrupted ingestion job(s)",
                    result.modified_count,
                )

        try:
            connected_graph = graph_store.connect()
            if connected_graph:
                integrations.register_graph_store(graph_store)
        except Exception:
            logger.error("Neo4j unavailable; starting without graph storage")

        try:
            if integrations.vector_store is None:
                from app.vector.faiss_store import FaissVectorStore

                vector_store = FaissVectorStore(
                    settings.faiss_index_dir or None
                )
                integrations.register_vector_store(vector_store)
        except Exception:
            logger.exception("FAISS unavailable; starting without vector storage")

        if mongo.database is not None:
            worker_task = asyncio.create_task(ingestion_worker())
            logger.info("Ingestion worker scheduled")

        yield

    except Exception:
        logger.exception("Application lifespan encountered an error")
        raise

    finally:
        if worker_task is not None:
            worker_task.cancel()
            try:
                await worker_task
            except asyncio.CancelledError:
                logger.info("Ingestion worker cancelled")

        if connected_graph and integrations.graph_store is graph_store:
            integrations.register_graph_store(None)

        if vector_store is not None and integrations.vector_store is vector_store:
            integrations.register_vector_store(None)

        integrations.nlp_service = None

        if connected_graph:
            try:
                graph_store.close()
            except Exception:
                logger.exception("Neo4j shutdown failed")

        try:
            mongo.close()
        except Exception:
            logger.exception("MongoDB shutdown failed")


app = FastAPI(
    title="AI Personal Knowledge Graph Builder",
    version="1.0.0",
    lifespan=lifespan,
)


@app.exception_handler(PyMongoError)
async def mongo_error_handler(_: Request, _exc: PyMongoError) -> JSONResponse:
    STORE_OPERATIONS.labels("mongodb", "request", "error").inc()
    STORE_FAILURES.labels("mongodb", "request").inc()

    logger.error("MongoDB operation failed")

    return JSONResponse(
        status_code=503,
        content={
            "error": {
                "code": "DATABASE_UNAVAILABLE",
                "message": "Database operation failed.",
            }
        },
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=list(
        dict.fromkeys([
            settings.frontend_url,
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ])
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)


@app.middleware("http")
async def request_logging(request: Request, call_next) -> Response:
    import time

    started = time.perf_counter()
    response = await call_next(request)

    route = getattr(request.scope.get("route"), "path", "unmatched")

    HTTP_REQUESTS.labels(
        request.method,
        route,
        str(response.status_code),
    ).inc()

    HTTP_LATENCY.labels(
        request.method,
        route,
    ).observe(time.perf_counter() - started)

    logger.info(
        "%s %s %s",
        request.method,
        request.url.path,
        response.status_code,
    )

    return response


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(graph.router)
app.include_router(ai.router)
app.include_router(intelligence.router)
app.include_router(learning.router)
app.include_router(workspace.router)


@app.get("/metrics", include_in_schema=False)
async def metrics() -> Response:
    return Response(
        generate_latest(),
        media_type=CONTENT_TYPE_LATEST,
    )


@app.get("/")
async def home() -> dict[str, str]:
    return {
        "message": "Welcome to AI Personal Knowledge Graph Builder",
        "status": "running",
    }
