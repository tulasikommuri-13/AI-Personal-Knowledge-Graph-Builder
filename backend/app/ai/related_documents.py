
import numpy as np
from .embeddings import embed


def calculate_entity_overlap(source_entities, document_entities):

    if not source_entities:
        return 0.0

    source_set = set(source_entities)
    document_set = set(document_entities)

    overlap = source_set.intersection(document_set)

    return len(overlap) / len(source_set)


def rank_related_documents(source_text, source_entities, documents, top_k=5):

    if not source_text.strip():
        raise ValueError("Source text cannot be empty.")

    if not documents:
        return []

    source_vector = np.array(
        embed([source_text])[0],
        dtype="float32"
    )

    results = []

    for document in documents:

        document_vector = np.array(
            embed([document["text"]])[0],
            dtype="float32"
        )

        embedding_similarity = float(
            np.dot(source_vector, document_vector)
        )

        entity_overlap = calculate_entity_overlap(
            source_entities,
            document.get("entities", [])
        )

        final_score = (
            0.6 * entity_overlap +
            0.4 * embedding_similarity
        )

        results.append({
            "document_id": document["document_id"],
            "filename": document["filename"],
            "entity_overlap": entity_overlap,
            "embedding_similarity": embedding_similarity,
            "similarity_score": final_score
        })

    results.sort(
        key=lambda item: item["similarity_score"],
        reverse=True
    )

    return results[:top_k]


if __name__ == "__main__":

    source = "Python is used in Machine Learning."

    source_entities = ["Python", "Machine Learning"]

    documents = [
        {
            "document_id": "d1",
            "filename": "python_notes.pdf",
            "text": "Python is a popular programming language for Machine Learning.",
            "entities": ["Python", "Machine Learning"]
        },
        {
            "document_id": "d2",
            "filename": "deep_learning.pdf",
            "text": "TensorFlow is used for Deep Learning.",
            "entities": ["TensorFlow", "Deep Learning"]
        },
        {
            "document_id": "d3",
            "filename": "history.pdf",
            "text": "Ancient Indian history and culture.",
            "entities": ["History", "Culture"]
        }
    ]

    results = rank_related_documents(
        source,
        source_entities,
        documents
    )

    print("Related Documents:")

    for result in results:
        print(result)
