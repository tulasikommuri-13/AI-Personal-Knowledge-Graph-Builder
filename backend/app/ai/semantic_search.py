
import faiss
import numpy as np

from .embeddings import embed


documents = [
    "Python is widely used in Machine Learning.",
    "TensorFlow is a framework for Deep Learning.",
    "Java is an object-oriented programming language."
]


def create_vector_index(texts):
    if not texts:
        raise ValueError("No documents provided.")

    vectors = embed(texts)

    vectors = np.array(vectors, dtype="float32")

    dimension = vectors.shape[1]

    index = faiss.IndexFlatIP(dimension)

    index.add(vectors)

    return index


def semantic_search(query, index, texts, top_k=2, threshold=0.5):
    if not query.strip():
        return []

    query_vector = embed([query])

    query_vector = np.array(query_vector, dtype="float32")

    scores, indices = index.search(
        query_vector,
        min(top_k, index.ntotal)
    )

    results = []

    for i in range(len(indices[0])):
        position = indices[0][i]

        if position != -1 and scores[0][i] >= threshold:
            results.append({
                "text": texts[position],
                "score": float(scores[0][i])
            })

    return results


if __name__ == "__main__":
    index = create_vector_index(documents)

    query = input("Enter your search question: ")

    results = semantic_search(
        query,
        index,
        documents,
        top_k=2,
        threshold=0.5
    )

    print("\nSemantic Search Results:")

    if not results:
        print("No sufficiently relevant results found.")

    for result in results:
        print("Text:", result["text"])
        print("Similarity Score:", result["score"])
        print()
