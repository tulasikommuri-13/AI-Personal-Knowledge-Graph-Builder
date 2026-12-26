import os
from pathlib import Path

from groq import APIConnectionError, APIStatusError, APITimeoutError, AuthenticationError, Groq, RateLimitError
from pydantic import BaseModel, Field

from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.tracing import trace_span
from app.core.config import get_settings

SUPPORTED_AUDIO_FORMATS = {
    ".flac", ".mp3", ".mp4", ".mpeg", ".mpga", ".m4a", ".ogg", ".wav", ".webm"
}
MAX_FILE_SIZE = 25 * 1024 * 1024


class AudioSegment(BaseModel):
    start: float
    end: float
    text: str


class AudioTranscript(BaseModel):
    text: str
    segments: list[AudioSegment] = Field(default_factory=list)


def transcribe_audio(audio_path: str) -> AudioTranscript:
    path = Path(audio_path)
    if not path.is_file():
        raise FileNotFoundError("Audio file not found.")
    if path.suffix.lower() not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError("Unsupported audio format.")
    if path.stat().st_size == 0:
        raise ValueError("Audio file is empty.")
    if path.stat().st_size > MAX_FILE_SIZE:
        raise ValueError("Audio file exceeds the 25 MB upload limit.")

    api_key = os.getenv("GROQ_API_KEY", "").strip() or get_settings().groq_api_key.strip()
    if not api_key:
        raise AIUnavailableError("Audio transcription is unavailable because GROQ_API_KEY is not configured.")

    try:
        with trace_span("audio-transcription", input_data={
            "format": path.suffix.lower(), "file_size_bytes": path.stat().st_size,
        }):
            client = Groq(api_key=api_key)
            with path.open("rb") as audio_file:
                response = client.audio.transcriptions.create(
                    file=audio_file,
                    model="whisper-large-v3-turbo",
                    response_format="verbose_json",
                    timestamp_granularities=["segment"],
                    temperature=0.0,
                )
    except AuthenticationError:
        raise AIProviderError("authentication", "Groq rejected the configured API key.") from None
    except RateLimitError:
        raise AIProviderError("rate_limit", "Groq audio rate limit reached.", retryable=True) from None
    except (APIConnectionError, APITimeoutError):
        raise AIProviderError("network", "Groq audio service could not be reached.", retryable=True) from None
    except APIStatusError:
        raise AIProviderError("provider", "Groq audio transcription failed.") from None

    segments = []
    for segment in response.segments or []:
        if isinstance(segment, dict):
            start, end, text = segment["start"], segment["end"], segment["text"]
        else:
            start, end, text = segment.start, segment.end, segment.text
        segments.append(AudioSegment(start=start, end=end, text=text.strip()))
    return AudioTranscript(text=response.text.strip(), segments=segments)
import os
