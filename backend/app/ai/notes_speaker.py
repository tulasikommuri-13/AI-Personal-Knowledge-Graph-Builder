import os
import tempfile
from pathlib import Path

from groq import APIConnectionError, APIStatusError, APITimeoutError, AuthenticationError, Groq, RateLimitError

from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.tracing import trace_span
from app.core.config import get_settings


MAX_SPEECH_CHARS = 1000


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
    notes = _truncate_for_speech(notes.strip())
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
