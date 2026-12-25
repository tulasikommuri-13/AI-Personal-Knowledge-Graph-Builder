"""Lazy local sentence embeddings, loaded only when vector search is used."""
from functools import lru_cache

from app.core.config import get_settings


@lru_cache(maxsize=1)
def _model():
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        raise RuntimeError("Sentence-transformers is not installed.") from exc
    settings = get_settings()
    model_name = settings.embedding_model or "sentence-transformers/all-MiniLM-L6-v2"
    return SentenceTransformer(model_name)


def embed(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    vectors = _model().encode(texts, normalize_embeddings=True, convert_to_numpy=True)
    return vectors.tolist()
