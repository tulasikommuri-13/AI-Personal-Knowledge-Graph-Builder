
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.ai import notes_speaker


def test_normalize_speech_text_removes_markdown_and_symbol_noise():
    spoken = notes_speaker.normalize_speech_text(
        "## Key points\n- **First** item\n- `second-item`\n\n---\nDone 🎧"
    )

    assert spoken == "Key points, First item, second item. Done"
    assert all(symbol not in spoken for symbol in ("#", "*", "`", "-", "🎧"))


def test_generate_notes_audio_success(tmp_path, monkeypatch):

    mock_response = MagicMock()

    def save_audio(path):
        Path(path).write_bytes(b"fake wav audio")

    mock_response.write_to_file.side_effect = save_audio

    mock_client = MagicMock()
    mock_client.audio.speech.create.return_value = mock_response

    monkeypatch.setattr(notes_speaker, "Groq", lambda api_key: mock_client)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")

    output_path = tmp_path / "notes.wav"

    result = notes_speaker.generate_notes_audio(
        "Machine learning helps computers learn from data.",
        str(output_path)
    )

    assert result == str(output_path)
    assert output_path.exists()
    assert output_path.read_bytes() == b"fake wav audio"

    mock_client.audio.speech.create.assert_called_once()


def test_generate_notes_audio_empty_notes():

    with pytest.raises(ValueError, match="Notes cannot be empty"):
        notes_speaker.generate_notes_audio("")


def test_generate_notes_audio_missing_api_key(monkeypatch):

    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(
        notes_speaker,
        "get_settings",
        lambda: SimpleNamespace(groq_api_key=""),
    )

    with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
        notes_speaker.generate_notes_audio("Test notes")
