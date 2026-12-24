from sentence_transformers import SentenceTransformer

MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"

model = SentenceTransformer(MODEL_NAME)


def embed(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []

    vectors = model.encode(
        texts,
        normalize_embeddings=True,
        convert_to_numpy=True
    )

    return vectors.tolist()


if __name__ == "__main__":
    texts = [
        "Machine learning helps computers learn.",
        "Knowledge graphs connect related information."
    ]

    vectors = embed(texts)

    print("Embedding model loaded successfully!")
    print("Number of vectors:", len(vectors))
    print("Vector dimensions:", len(vectors[0]))
    print("First 5 values:", vectors[0][:5])