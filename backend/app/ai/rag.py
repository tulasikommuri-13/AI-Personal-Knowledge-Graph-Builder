
from .llm import invoke_llm
from .tracing import trace_span
import re


def answer_with_context(question, chunks, graph_context=""):
    """Answer from already-retrieved chunks and accept only supplied citations."""
    if not question.strip():
        raise ValueError("Question cannot be empty.")
    if not chunks:
        return {"answer": "I could not find this in your documents.", "sources": [], "found": False}

    sources = []
    context = []
    for ref, chunk in enumerate(chunks, start=1):
        sources.append({
            "ref": ref,
            "chunk_id": chunk.id,
            "document_id": getattr(chunk, "document_id", None),
            "page": chunk.page,
            "slide": chunk.slide,
            "passage": chunk.text,
            "score": getattr(chunk, "score", None),
        })
        context.append(f"Source [{ref}]: {chunk.text}")

    graph_section = graph_context.strip() or "No extracted graph relationships were retrieved."
    prompt = f"""Answer the question using only the supplied source excerpts.
The graph context can help connect concepts, but every factual claim must be supported by the source excerpts below and cited with their numbered markers such as [1]. Do not cite the graph context directly. Do not use outside knowledge or infer unsupported facts. If the excerpts do not answer the question, respond exactly: I could not find this in your documents.

Extracted graph context:
{graph_section}

Source excerpts:
{chr(10).join(context)}

Question: {question}
Answer:"""
    with trace_span("rag-answer", input_data={"source_count": len(chunks)}):
        response = invoke_llm(prompt, operation="rag-answer")
    answer = response.content.strip()
    if not answer or "I could not find this in your documents." in answer:
        return {"answer": "I could not find this in your documents.", "sources": [], "found": False}

    cited = {int(match) for match in re.findall(r"\[(\d+)\]", answer)}
    if not cited or any(ref < 1 or ref > len(sources) for ref in cited):
        return {"answer": "I could not verify citations for this answer, so I cannot provide a grounded response.",
                "sources": [], "found": False}
    return {"answer": answer, "sources": [sources[ref - 1] for ref in sorted(cited)], "found": True}


def answer_question(question, chunks, top_k=3, graph_context=""):
    if not question.strip():
        raise ValueError("Question cannot be empty.")

    if not chunks:
        return {
            "answer": "No documents are available.",
            "sources": [],
            "found": False
        }

    terms = {term.casefold() for term in re.findall(r"[\w'-]+", question) if len(term) > 1}
    ranked = []
    for chunk in chunks:
        content = {term.casefold() for term in re.findall(r"[\w'-]+", chunk.text) if len(term) > 1}
        overlap = len(terms & content)
        if overlap:
            ranked.append((chunk, overlap / max(1, len(terms))))
    ranked.sort(key=lambda item: item[1], reverse=True)
    if not ranked:
        return {
            "answer": "I could not find this in your documents.",
            "sources": [],
            "found": False
        }
    selected = [chunk for chunk, _ in ranked[:max(1, top_k)]]
    return answer_with_context(question, selected, graph_context=graph_context)
