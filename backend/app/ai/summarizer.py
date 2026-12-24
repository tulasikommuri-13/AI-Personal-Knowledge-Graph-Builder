
from .llm import invoke_llm


def summarize_topic(topic, chunks):

    if not topic.strip():
        raise ValueError("Topic cannot be empty.")

    if not chunks:
        return "No information available for this topic."

    context = ""

    for chunk in chunks:
        context += chunk.text + "\n"

    prompt = f"""
You are a knowledge graph assistant.

Summarize the topic using only the provided information.

Topic: {topic}

Information:
{context}

Provide:
1. Short overview.
2. Important concepts.
3. Key relationships.
4. Practical applications.

Do not invent facts.
If information is missing, clearly mention it.
"""

    response = invoke_llm(
        prompt,
        operation="topic-summarization"
    )

    return response.content


if __name__ == "__main__":

    from app.schemas.models import Chunk

    sample_chunks = [
        Chunk(text="Python is widely used in Machine Learning."),
        Chunk(text="TensorFlow is a framework for Deep Learning.")
    ]

    result = summarize_topic("Artificial Intelligence", sample_chunks)

    print("Topic Summary:")
    print(result)
