import logging
import os
from contextlib import contextmanager

from app.ai.llm import _langfuse_client
from app.core.config import get_settings

log = logging.getLogger(__name__)


def _configured_client():
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return None
    settings = get_settings()
    public_key = settings.langfuse_public_key.strip()
    secret_key = settings.langfuse_secret_key.strip()
    host = settings.langfuse_host.strip()
    if not public_key or not secret_key or not host:
        return None
    try:
        return _langfuse_client(public_key, secret_key, host)
    except Exception:
        log.warning("Langfuse is unavailable; continuing without tracing")
        return None


@contextmanager
def trace_span(name: str, *, input_data: dict | None = None, metadata: dict | None = None):
    client = _configured_client()
    if client is None:
        yield None
        return

    try:
        context = client.start_as_current_observation(
            as_type="span", name=name, input=input_data or {}, metadata=metadata or {}
        )
        span = context.__enter__()
    except Exception:
        log.warning("Could not start Langfuse span; continuing without tracing")
        yield None
        return

    try:
        yield span
    except BaseException as exc:
        try:
            context.__exit__(type(exc), exc, exc.__traceback__)
        except Exception:
            log.warning("Could not close Langfuse span after an operation error")
        raise
    else:
        try:
            context.__exit__(None, None, None)
        except Exception:
            log.warning("Could not close Langfuse span; continuing without tracing")


def test_tracing():
    langfuse = _configured_client()
    if langfuse is None:
        return False
    with langfuse.start_as_current_observation(
        as_type="span",
        name="knovi-local-connection-check",
        input={"check": "Langfuse connectivity"}
    ) as span:
        span.update(output={"status": "sent"})

    langfuse.flush()
    return True


if __name__ == "__main__":
    test_tracing()
