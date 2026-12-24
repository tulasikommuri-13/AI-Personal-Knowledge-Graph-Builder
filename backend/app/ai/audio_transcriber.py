import os
from pathlib import Path

from dotenv import load_dotenv
from groq import Groq
from pydantic import BaseModel, Field


env_path = Path(__file__).resolve().parents[3] / ".env"
load_dotenv(env_path)

SUPPORTED_AUDIO_FORMATS = {
    ".flac", ".mp3", ".mp4", ".mpeg",
    ".mpga", ".m4a", ".ogg", ".wav", ".webm"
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

    if not path.exists() or not path.is_file():
        raise FileNotFoundError("Audio file not found.")

    if path.suffix.lower() not in SUPPORTED_AUDIO_FORMATS:
        raise ValueError("Unsupported audio format.")

    if path.stat().st_size == 0:
        raise ValueError("Audio file is empty.")

    if path.stat().st_size > MAX_FILE_SIZE:
        raise ValueError("Audio file exceeds the 25 MB upload limit.")

    api_key = os.getenv("GROQ_API_KEY")

    if not api_key:
        raise RuntimeError("GROQ_API_KEY is not configured.")

    client = Groq(api_key=api_key)

    with path.open("rb") as audio_file:
        response = client.audio.transcriptions.create(
            file=audio_file,
            model="whisper-large-v3-turbo",
            response_format="verbose_json",
            timestamp_granularities=["segment"],
            temperature=0.0
        )

    segments = []

    for segment in response.segments or []:
        if isinstance(segment, dict):
            start = segment["start"]
            end = segment["end"]
            text = segment["text"]
        else:
            start = segment.start
            end = segment.end
            text = segment.text

        segments.append(
            AudioSegment(
                start=start,
                end=end,
                text=text.strip()
            )
        )

    return AudioTranscript(
        text=response.text.strip(),
        segments=segments
    )