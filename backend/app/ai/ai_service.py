
from app.schemas.models import Chunk, ExtractionResult, Entity
from .embeddings import embed as generate_embeddings
from .relation_extractor import extract_relationships
from .rag import answer_question
from .summarizer import summarize_topic


class AIService:

    def extract_relations(self, chunks: list[Chunk]) -> ExtractionResult:

        result = ExtractionResult()

        for chunk in chunks:

            extracted = extract_relationships(chunk.text)

            for relation in extracted.relations:

                result.relations.append(relation)

                source_exists = False
                target_exists = False

                for entity in result.entities:
                    if entity.name == relation.source:
                        source_exists = True

                    if entity.name == relation.target:
                        target_exists = True

                if not source_exists:
                    result.entities.append(
                        Entity(name=relation.source, type="concept")
                    )

                if not target_exists:
                    result.entities.append(
                        Entity(name=relation.target, type="concept")
                    )

        return result

    def embed(self, chunks: list[Chunk]):

        if not chunks:
            return []

        texts = []

        for chunk in chunks:
            texts.append(chunk.text)

        return generate_embeddings(texts)

    def answer(self, question: str, chunks: list[Chunk]):

        return answer_question(
            question=question,
            chunks=chunks
        )

    def summarize_topic(self, topic: str, chunks: list[Chunk]):

        return summarize_topic(
            topic=topic,
            chunks=chunks
        )


if __name__ == "__main__":

    service = AIService()

    sample_chunks = [
        Chunk(
            id="chunk_1",
            text="Python is widely used in Machine Learning.",
            page=1
        ),
        Chunk(
            id="chunk_2",
            text="TensorFlow is a framework for Deep Learning.",
            page=2
        )
    ]

    print("Testing AI Service")

    print("\n1. Embeddings:")
    vectors = service.embed(sample_chunks)
    print("Number of embeddings:", len(vectors))

    print("\n2. Relationship extraction:")
    relations = service.extract_relations(sample_chunks)
    print(relations.model_dump())

    print("\n3. Topic summarization:")
    summary = service.summarize_topic(
        "Artificial Intelligence",
        sample_chunks
    )
    print(summary)
