
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import PromptTemplate

from groq import RateLimitError, APIConnectionError, APITimeoutError, InternalServerError

from tenacity import (
    retry,
    stop_after_attempt,
    wait_exponential,
    retry_if_exception_type
)

from .llm import llm
from .extraction_schemas import ExtractionResult


parser = PydanticOutputParser(pydantic_object=ExtractionResult)


prompt = PromptTemplate(
    template="""
You are an information extraction assistant.

Extract meaningful relationships explicitly stated in the text.

Rules:
1. Identify the source concept.
2. Identify the relationship.
3. Identify the target concept.
4. Use short uppercase relationship names.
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
        InternalServerError
    )),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    stop=stop_after_attempt(3),
    reraise=True
)
def extract_relationships(text: str) -> ExtractionResult:
    formatted_prompt = prompt.format(text=text)

    response = llm.invoke(formatted_prompt)

    result = parser.parse(response.content)

    return result


if __name__ == "__main__":
    sample_text = """
    Python is widely used in Machine Learning.
    TensorFlow is a framework for Deep Learning.
    """

    result = extract_relationships(sample_text)

    print("AI relationship extraction successful!")
    print(result.model_dump_json(indent=2))
