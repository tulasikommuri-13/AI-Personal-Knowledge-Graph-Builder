
from unittest.mock import patch

from app.ai.notes_audio_service import generate_topic_notes_audio


def test_generate_topic_notes_audio():

    with patch(
        "app.ai.notes_audio_service.summarize_topic",
        return_value="Python is used in machine learning."
    ) as mock_summary:

        with patch(
            "app.ai.notes_audio_service.generate_notes_audio",
            return_value="generated_audio/notes.wav"
        ) as mock_audio:

            result = generate_topic_notes_audio(
                "Machine Learning",
                ["sample chunks"]
            )

    assert result["topic"] == "Machine Learning"
    assert result["notes"] == "Python is used in machine learning."
    assert result["audio_path"] == "generated_audio/notes.wav"

    mock_summary.assert_called_once()
    mock_audio.assert_called_once_with(
        "Python is used in machine learning."
    )
