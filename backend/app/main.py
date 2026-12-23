"""FastAPI application setup and lifecycle management."""

from contextlib import asynccontextmanager
import logging
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import Response

from app.api import auth, documents, health
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.db import mongo

logger = logging.getLogger(__name__)
settings = get_settings()
INTERRUPTED_STATUSES = [
    "queued",
    "parsing",
    "extracting",
    "embedding",
    "graphing",
]


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize optional storage and mark interrupted jobs after restarts."""
    configure_logging(settings.log_level)

    try:
        mongo.connect()
    except Exception:
        logger.exception("MongoDB connection setup failed; starting without storage")

    try:
        if mongo.database is not None:
            await mongo.database.documents.update_many(
                {"status": {"$in": INTERRUPTED_STATUSES}},
                {
                    "$set": {
                        "status": "failed",
                        "error": "Ingestion interrupted by service restart.",
                    }
                },
            )
        yield
    except Exception:
        logger.exception("Application lifespan encountered an error")
        raise
    finally:
        try:
            mongo.close()
        except Exception:
            logger.exception("MongoDB shutdown failed")


app = FastAPI(
    title="AI Personal Knowledge Graph Builder",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_exception_handlers(app)


@app.middleware("http")
async def request_logging(request: Request, call_next) -> Response:
    response = await call_next(request)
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


@app.get("/")
async def home() -> dict[str, str]:
    return {
        "message": "Welcome to AI Personal Knowledge Graph Builder",
        "status": "running",
    }

