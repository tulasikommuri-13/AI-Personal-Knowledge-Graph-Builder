
from app.ai.evaluation_dataset import EVALUATION_DATASET
from app.ai.evaluation_corpus import get_evaluation_chunks
from app.ai.semantic_search import create_vector_index, semantic_search


chunks = get_evaluation_chunks()
texts = [chunk.text for chunk in chunks]

index = create_vector_index(texts)

print("\nSIMILARITY SCORE DIAGNOSTICS")
print("=" * 70)

for item in EVALUATION_DATASET:

    results = semantic_search(
        item["question"],
        index,
        texts,
        top_k=5,
        threshold=0.0
    )

    print(f"\nQ{item['id']}: {item['question']}")
    print("Answerable:", item["answerable"])

    for result in results:
        chunk = next(
            c for c in chunks if c.text == result["text"]
        )

        print(
            f"  {chunk.id}: {result['score']:.4f}"
        )
