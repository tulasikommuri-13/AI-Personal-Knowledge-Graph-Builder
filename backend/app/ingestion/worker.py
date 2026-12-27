
"""MongoDB-backed worker for recovering document ingestion jobs."""

import asyncio
import logging

from app.db.mongo import get_database
from app.ingestion.pipeline import run_ingestion

logger = logging.getLogger(__name__)


async def ingestion_worker():
    """Continuously process queued jobs stored in MongoDB."""

    logger.info("Persistent ingestion worker started")

    while True:
        try:
            db = get_database()

            job = None

            async for document in db.documents.find(
                {"status": "queued"}
            ).limit(1):
                job = document
                break

            if job is not None:
                logger.info(
                    "Picking up ingestion job for document %s",
                    job["_id"],
                )

                await run_ingestion(
                    str(job["_id"]),
                    str(job["owner_id"]),
                    job.get("attempt_id"),
                )

                continue

        except asyncio.CancelledError:
            logger.info("Ingestion worker stopped")
            raise

        except Exception:
            logger.exception("Ingestion worker encountered an error")

        await asyncio.sleep(5)
