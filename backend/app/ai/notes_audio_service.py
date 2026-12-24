
from .summarizer import summarize_topic
from .notes_speaker import generate_notes_audio


def generate_topic_notes_audio(topic, chunks):

    notes = summarize_topic(topic, chunks)

    audio_path = generate_notes_audio(notes)

    return {
        "topic": topic,
        "notes": notes,
        "audio_path": audio_path
    }
