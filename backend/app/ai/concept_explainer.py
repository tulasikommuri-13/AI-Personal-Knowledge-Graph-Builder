
from .llm import invoke_llm


def explain_concept(concept, chunks):

    if not concept.strip():
        raise ValueError("Concept cannot be empty.")

    if not chunks:
        return "No information available about this concept."

    context = ""

    for chunk in chunks:
        context += chunk.text + "\n"

    prompt = f"""
You are an AI knowledge graph assistant.

Explain the concept using only the information below.

Concept: {concept}

Context:
{context}

Explain:
1. What it is.
2. How it works.
3. Its relationships with other concepts.
4. A simple example.

Do not invent information.
If information is missing, clearly mention it.
"""

    response = invoke_llm(
        prompt,
        operation="concept-explanation"
    )

    return response.content


if __name__ == "__main__":

    from app.schemas.models import Chunk

    chunks = [
        Chunk(text="Python is widely used in Machine Learning."),
        Chunk(text="TensorFlow is a framework for Deep Learning.")
    ]

    print(explain_concept("TensorFlow", chunks))
