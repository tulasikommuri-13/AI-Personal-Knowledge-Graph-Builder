from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.ai.audio_transcriber import transcribe_audio


def test_transcribe_audio_success(tmp_path):
    audio_path = tmp_path / "sample.wav"
    audio_path.write_bytes(b"fake audio data")

    response = SimpleNamespace(
        text="Hello everyone.",
        segments=[
            SimpleNamespace(
                start=0.0,
                end=2.5,
                text="Hello everyone."
            )
        ]
    )

    mock_client = MagicMock()
    mock_client.audio.transcriptions.create.return_value = response

    with patch(
        "app.ai.audio_transcriber.Groq",
        return_value=mock_client
    ):
        with patch.dict("os.environ", {"GROQ_API_KEY": "test-key"}):
            result = transcribe_audio(str(audio_path))

    assert result.text == "Hello everyone."
    assert len(result.segments) == 1
    assert result.segments[0].start == 0.0
    assert result.segments[0].end == 2.5


def test_transcribe_audio_missing_file():
    with pytest.raises(FileNotFoundError):
        transcribe_audio("missing.wav")


def test_transcribe_audio_unsupported_format(tmp_path):
    audio_path = tmp_path / "sample.txt"
    audio_path.write_text("not audio")

    with pytest.raises(ValueError):
        transcribe_audio(str(audio_path))


def test_transcribe_audio_empty_file(tmp_path):
    audio_path = tmp_path / "empty.wav"
    audio_path.write_bytes(b"")

    with pytest.raises(ValueError):
        transcribe_audio(str(audio_path))


def test_transcribe_audio_missing_api_key(tmp_path, monkeypatch):
    audio_path = tmp_path / "sample.wav"
    audio_path.write_bytes(b"fake audio data")

    monkeypatch.setattr(
        "app.ai.audio_transcriber.get_settings",
        lambda: SimpleNamespace(groq_api_key=""),
    )
    with patch.dict("os.environ", {}, clear=True):
        with pytest.raises(RuntimeError):
            transcribe_audio(str(audio_path))