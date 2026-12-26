from .notes_speaker import generate_notes_audio
from .summarizer import summarize_topic


def generate_topic_notes_audio(topic, chunks):
    notes = summarize_topic(topic, chunks)
    audio_path = generate_notes_audio(notes)
    return {"topic": topic, "notes": notes, "audio_path": audio_path}


def generate_summary_audio(summary: str, output_path: str) -> str:
    """Speak an already-generated graph summary without generating it twice."""
    return generate_notes_audio(summary, output_path)
