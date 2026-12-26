import os
import tempfile
from pathlib import Path

from groq import APIConnectionError, APIStatusError, APITimeoutError, AuthenticationError, Groq, RateLimitError

from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.tracing import trace_span
from app.core.config import get_settings


MAX_SPEECH_CHARS = 1000


def normalize_speech_text(notes: str) -> str:
    """Remove Markdown notation and turn visual structure into spoken pauses."""
    import re

    text = re.sub(r"```[^\n]*\n([\s\S]*?)```", r"\1 ", notes)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]*>", " ", text)
    text = re.sub(r"(?m)^\s*[-*_]{3,}\s*$", "\n", text)
    text = re.sub(r"(?m)^\s{0,3}#{1,6}\s*", "", text)
    text = re.sub(r"(?m)^\s*>\s?", "", text)
    text = re.sub(r"(?m)^\s*(?:[-*+]|\d+[.)])\s+", "", text)
    text = re.sub(r"[`*_~]", "", text)
    text = re.sub(r"[\u2010-\u2015-]+", " ", text)
    text = re.sub(r"[•◦▪●◆▶]", " ", text)
    text = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]", "", text)
    text = re.sub(r"\n{2,}", ". ", text).replace("\n", ", ")
    text = re.sub(r"\s+([,.;!?])", r"\1", text)
    text = re.sub(r"([,;:])(?=\S)", r"\1 ", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def _truncate_for_speech(notes: str) -> str:
    if len(notes) <= MAX_SPEECH_CHARS:
        return notes
    truncated = notes[:MAX_SPEECH_CHARS]
    boundary = max(
        truncated.rfind(". "),
        truncated.rfind("? "),
        truncated.rfind("! "),
        truncated.rfind("\n"),
    )
    if boundary >= MAX_SPEECH_CHARS // 2:
        return truncated[:boundary + 1].rstrip()
    return truncated.rsplit(" ", 1)[0].rstrip()


def generate_notes_audio(notes: str, output_path: str | None = None) -> str:
    if not notes or not notes.strip():
        raise ValueError("Notes cannot be empty.")
    notes = normalize_speech_text(notes)
    if not notes:
        raise ValueError("Notes cannot be empty after formatting is removed.")
    notes = _truncate_for_speech(notes)
    api_key = os.getenv("GROQ_API_KEY", "").strip() or get_settings().groq_api_key.strip()
    if not api_key:
        raise AIUnavailableError("Notes audio is unavailable because GROQ_API_KEY is not configured.")

    if output_path:
        audio_path = Path(output_path)
    else:
        descriptor, path = tempfile.mkstemp(prefix="knovi-notes-", suffix=".wav")
        os.close(descriptor)
        audio_path = Path(path)
    audio_path.parent.mkdir(parents=True, exist_ok=True)

    try:
        with trace_span("audio-speech-generation", input_data={"text_length": len(notes)}):
            response = Groq(api_key=api_key).audio.speech.create(
                model="canopylabs/orpheus-v1-english",
                voice="troy",
                input=notes,
                response_format="wav",
            )
            response.write_to_file(str(audio_path))
    except AuthenticationError:
        raise AIProviderError("authentication", "Groq rejected the configured API key.") from None
    except RateLimitError:
        raise AIProviderError("rate_limit", "Groq speech rate limit reached.", retryable=True) from None
    except (APIConnectionError, APITimeoutError):
        raise AIProviderError("network", "Groq speech service could not be reached.", retryable=True) from None
    except APIStatusError as exc:
        if exc.status_code == 413:
            raise AIProviderError(
                "rate_limit",
                "Groq speech request exceeded its input limit. Reduce the notes length.",
                retryable=True,
            ) from None
        raise AIProviderError("provider", "Groq speech generation failed.") from None
    return str(audio_path)
import os
