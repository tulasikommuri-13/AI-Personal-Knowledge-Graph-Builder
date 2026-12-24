
from app.schemas.models import Chunk


EVALUATION_CHUNKS = [
    Chunk(
        id="chunk_1",
        index=0,
        page=1,
        text=(
            "Python is a high-level programming language. "
            "It is widely used in Machine Learning. "
            "Python is also commonly used to develop applications "
            "with TensorFlow."
        )
    ),

    Chunk(
        id="chunk_2",
        index=1,
        page=2,
        text=(
            "Machine Learning is a subfield of Artificial Intelligence "
            "where algorithms learn patterns from data. "
            "Deep Learning is a specialized subfield of Machine Learning."
        )
    ),

    Chunk(
        id="chunk_3",
        index=2,
        page=3,
        text=(
            "Deep Learning is a specialized area of Machine Learning "
            "that uses neural networks with multiple layers."
        )
    ),

    Chunk(
        id="chunk_4",
        index=3,
        page=4,
        text=(
            "TensorFlow is a framework for Deep Learning. "
            "It is used to build and train Deep Learning models."
        )
    ),

    Chunk(
        id="chunk_5",
        index=4,
        page=5,
        text=(
            "Artificial Intelligence enables computers to perform "
            "tasks that typically require human intelligence."
        )
    )
]


def get_evaluation_chunks():
    return EVALUATION_CHUNKS
