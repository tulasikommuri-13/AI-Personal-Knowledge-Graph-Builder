
"""FastAPI application setup and lifecycle management."""

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncIterator

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from starlette.responses import Response

from app.ai.ai_service import AIService
from app.api import ai, auth, documents, graph, health, intelligence, learning, workspace
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.metrics import (
    HTTP_LATENCY,
    HTTP_REQUESTS,
    STORE_FAILURES,
    STORE_OPERATIONS,
)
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
        # Re-queue ingestion jobs interrupted by a previous shutdown.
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

            modified_count = getattr(result, "modified_count", 0)

            if modified_count:
                logger.info(
                    "Re-queued %s interrupted ingestion job(s)",
                    modified_count,
                )

        # Connect optional Neo4j graph storage.
        try:
            connected_graph = graph_store.connect()

            if connected_graph:
                integrations.register_graph_store(graph_store)

        except Exception:
            logger.error(
                "Neo4j unavailable; starting without graph storage"
            )

        # Initialize optional FAISS vector storage.
        try:
            if integrations.vector_store is None:
                from app.vector.faiss_store import FaissVectorStore

                vector_store = FaissVectorStore(
                    settings.faiss_index_dir or None
                )

                integrations.register_vector_store(vector_store)

        except Exception:
            logger.exception(
                "FAISS unavailable; starting without vector storage"
            )

        # Start the background ingestion worker when MongoDB is available.
        if mongo.database is not None:
            worker_task = asyncio.create_task(ingestion_worker())
            logger.info("Ingestion worker scheduled")

        yield

    except Exception:
        logger.exception("Application lifespan encountered an error")
        raise

    finally:
        # Stop the ingestion worker.
        if worker_task is not None:
            worker_task.cancel()

            try:
                await worker_task
            except asyncio.CancelledError:
                pass

        # Close Neo4j connection.
        if connected_graph:
            graph_store.close()

        # Close FAISS only if its implementation supports close().
        if vector_store is not None:
            close_vector_store = getattr(
                vector_store,
                "close",
                None,
            )

            if callable(close_vector_store):
                close_vector_store()

        # Close MongoDB connection.
        mongo.close()

app = FastAPI(
    title="Knovi-AI",
    description="Personal Knowledge Graph Builder",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

@app.middleware("http")
async def metrics_middleware(request: Request, call_next):
    """Record request count, latency, and storage failures."""
    import time

    start_time = time.perf_counter()
    status_code = 500

    try:
        response = await call_next(request)
        status_code = response.status_code
        return response

    except Exception:
        status_code = 500
        raise

    finally:
        elapsed = time.perf_counter() - start_time

        HTTP_REQUESTS.labels(
            method=request.method,
            route=request.url.path,
            status=str(status_code),
        ).inc()

        HTTP_LATENCY.labels(
            method=request.method,
            route=request.url.path,
        ).observe(elapsed)

@app.get("/metrics", include_in_schema=False)
async def metrics(authorization: str | None = Header(default=None)):
    """Expose Prometheus metrics only to authenticated monitoring services."""
    expected = settings.metrics_token

    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Metrics authentication is not configured",
        )

    if authorization != f"Bearer {expected}":
        raise HTTPException(status_code=401, detail="Unauthorized")

    return Response(
        generate_latest(),
        media_type=CONTENT_TYPE_LATEST,
    )

app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(ai.router)
app.include_router(graph.router)
app.include_router(health.router)
app.include_router(intelligence.router)
app.include_router(learning.router)
app.include_router(workspace.router)