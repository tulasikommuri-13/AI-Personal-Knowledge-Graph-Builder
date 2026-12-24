
from groq import (
    RateLimitError,
    APIConnectionError,
    APITimeoutError,
    InternalServerError
)

from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.exceptions import OutputParserException
from langchain_core.prompts import PromptTemplate

from tenacity import (
    retry,
    stop_after_attempt,
    wait_exponential,
    retry_if_exception_type
)

from app.schemas.models import ExtractionResult, Relation
from .llm import invoke_llm
from .extraction_schemas import RelationshipExtraction


parser = PydanticOutputParser(
    pydantic_object=RelationshipExtraction
)


prompt = PromptTemplate(
    template="""
You are an information extraction assistant.

Extract meaningful relationships explicitly stated in the text.

Rules:
1. Identify the source concept.
2. Identify the relationship.
3. Identify the target concept.
4. Use short lowercase relationship names.
5. Do not invent information.
6. If no relationships are present, return an empty list.

Text:
{text}

{format_instructions}
""",
    input_variables=["text"],
    partial_variables={
        "format_instructions": parser.get_format_instructions()
    }
)


@retry(
    retry=retry_if_exception_type((
        RateLimitError,
        APIConnectionError,
        APITimeoutError,
        InternalServerError,
        OutputParserException
    )),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    stop=stop_after_attempt(3),
    reraise=True
)
def extract_relationships(text: str) -> ExtractionResult:

    if not text.strip():
        return ExtractionResult()

    formatted_prompt = prompt.format(text=text)

    response = invoke_llm(
        formatted_prompt,
        operation="relationship-extraction"
    )

    extracted = parser.parse(response.content)

    relations = [
        Relation(
            source=item.source,
            target=item.target,
            type=item.relationship.lower()
        )
        for item in extracted.relationships
    ]

    return ExtractionResult(relations=relations)


if __name__ == "__main__":

    sample_text = """
    Python is widely used in Machine Learning.
    TensorFlow is a framework for Deep Learning.
    """

    result = extract_relationships(sample_text)

    print("Relationship extraction successful!")
    print(result.model_dump_json(indent=2))
