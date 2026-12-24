
import os
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from groq import Groq


env_path = Path(__file__).resolve().parents[3] / ".env"
load_dotenv(env_path)


def generate_notes_audio(notes: str, output_path: str | None = None) -> str:

    if not notes or not notes.strip():
        raise ValueError("Notes cannot be empty.")

    api_key = os.getenv("GROQ_API_KEY")

    if not api_key:
        raise RuntimeError("GROQ_API_KEY is not configured.")

    if output_path:
        audio_path = Path(output_path)
    else:
        audio_dir = Path(__file__).resolve().parents[3] / "generated_audio"
        audio_dir.mkdir(parents=True, exist_ok=True)
        audio_path = audio_dir / f"notes_{uuid4().hex}.wav"

    audio_path.parent.mkdir(parents=True, exist_ok=True)

    client = Groq(api_key=api_key)

    response = client.audio.speech.create(
        model="canopylabs/orpheus-v1-english",
        voice="troy",
        input=notes,
        response_format="wav"
    )

    response.write_to_file(str(audio_path))

    return str(audio_path)
