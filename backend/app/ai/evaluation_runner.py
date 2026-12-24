
from app.ai.evaluation_dataset import EVALUATION_DATASET
from app.ai.evaluation_corpus import get_evaluation_chunks
from app.ai.semantic_search import create_vector_index, semantic_search


def run_evaluation():

    chunks = get_evaluation_chunks()

    texts = []

    for chunk in chunks:
        texts.append(chunk.text)

    chunk_ids = {}

    for chunk in chunks:
        chunk_ids[chunk.text] = chunk.id

    index = create_vector_index(texts)

    answerable_total = 0
    answerable_hits = 0

    unanswerable_total = 0
    correct_abstentions = 0

    total_expected_sources = 0
    matched_expected_sources = 0

    print("\nM4 RAG RETRIEVAL EVALUATION")
    print("=" * 60)

    for item in EVALUATION_DATASET:

        results = semantic_search(
            item["question"],
            index,
            texts,
            top_k=5,
            threshold=0.5
        )

        retrieved_ids = []

        for result in results:
            chunk_id = chunk_ids.get(result["text"])

            if chunk_id and chunk_id not in retrieved_ids:
                retrieved_ids.append(chunk_id)

        expected_ids = item["expected_sources"]

        print(f"\nQ{item['id']}: {item['question']}")
        print("Expected sources:", expected_ids)
        print("Retrieved sources:", retrieved_ids)

        if item["answerable"]:

            answerable_total += 1

            matched = set(expected_ids).intersection(retrieved_ids)

            total_expected_sources += len(expected_ids)
            matched_expected_sources += len(matched)

            if matched:
                answerable_hits += 1
                print("Result: PASS - Expected source retrieved")
            else:
                print("Result: FAIL - Expected source not retrieved")

        else:

            unanswerable_total += 1

            if not retrieved_ids:
                correct_abstentions += 1
                print("Result: PASS - Correctly abstained")
            else:
                print("Result: FAIL - Irrelevant chunks retrieved")

    print("\n" + "=" * 60)
    print("EVALUATION SUMMARY")

    if answerable_total:
        print(
            "Answerable retrieval accuracy:",
            f"{answerable_hits}/{answerable_total}"
        )

    if total_expected_sources:
        print(
            "Expected source coverage:",
            f"{matched_expected_sources}/{total_expected_sources}"
        )

    if unanswerable_total:
        print(
            "Unanswerable abstention accuracy:",
            f"{correct_abstentions}/{unanswerable_total}"
        )

    print("=" * 60)


if __name__ == "__main__":
    run_evaluation()
