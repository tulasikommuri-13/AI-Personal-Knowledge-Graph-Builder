"""Lazy Groq client access with a clear missing-configuration failure."""
from functools import lru_cache
from typing import Any

from groq import APIConnectionError, APIStatusError, APITimeoutError, AuthenticationError, RateLimitError

from app.core.config import get_settings


class AIUnavailableError(RuntimeError):
    """Raised when a requested AI operation cannot be configured."""


class AIProviderError(RuntimeError):
    """Safe, categorized failures returned by the configured AI provider."""

    def __init__(self, category: str, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.category = category
        self.retryable = retryable


@lru_cache(maxsize=4)
def _client(model: str, api_key: str) -> Any:
    try:
        from langchain_groq import ChatGroq
    except ImportError as exc:
        raise AIUnavailableError("AI dependencies are not installed.") from exc
    return ChatGroq(
        model=model,
        api_key=api_key,
        temperature=0.2,
        reasoning_effort="low",
        reasoning_format="hidden",
        max_tokens=1024,
    )


@lru_cache(maxsize=1)
def _langfuse_client(public_key: str, secret_key: str, host: str) -> Any:
    from langfuse import Langfuse

    return Langfuse(public_key=public_key, secret_key=secret_key, host=host)


def _trace_callback(settings: Any) -> Any | None:
    public_key = getattr(settings, "langfuse_public_key", "").strip()
    secret_key = getattr(settings, "langfuse_secret_key", "").strip()
    host = getattr(settings, "langfuse_host", "").strip()
    if not public_key or not secret_key or not host:
        return None
    try:
        _langfuse_client(public_key, secret_key, host)
        from langfuse.langchain import CallbackHandler

        return CallbackHandler(public_key=public_key)
    except Exception:
        # Tracing is optional and must never block a Groq operation.
        return None


def invoke_llm(prompt: str, operation: str = "llm-call") -> Any:
    settings = get_settings()
    if not settings.groq_api_key.strip():
        raise AIUnavailableError("AI answers are unavailable because GROQ_API_KEY is not configured.")

    client = _client(settings.groq_model, settings.groq_api_key)
    config: dict[str, Any] = {"run_name": operation}
    callback = _trace_callback(settings)
    if callback is not None:
        config["callbacks"] = [callback]
    try:
        return client.invoke(prompt, config=config)
    except AuthenticationError:
        raise AIProviderError(
            "authentication", "Groq rejected the configured API key. Verify GROQ_API_KEY."
        ) from None
    except RateLimitError:
        raise AIProviderError(
            "rate_limit", "Groq rate limit reached. Retry after the provider limit resets.", retryable=True
        ) from None
    except (APIConnectionError, APITimeoutError):
        raise AIProviderError(
            "network", "Groq could not be reached. Check network access and retry.", retryable=True
        ) from None
    except APIStatusError as exc:
        status_code = exc.status_code
        print(f"\n[GROQ DEBUG] HTTP Status: {status_code}")
        print(f"[GROQ DEBUG] Response: {exc.response.text[:2000]}\n")

        if status_code in (400, 404):
            category = "configuration"
            message = f"Groq rejected the model or request (HTTP {status_code})."
            retryable = False
        elif status_code == 429:
            category = "rate_limit"
            message = "Groq rate limit or quota exceeded."
            retryable = True
        elif status_code >= 500:
            category = "provider"
            message = "Groq is temporarily unavailable."
            retryable = True
        else:
            category = "provider"
            message = f"Groq request failed (HTTP {status_code})."
            retryable = False

        raise AIProviderError(category, message, retryable=retryable) from None
