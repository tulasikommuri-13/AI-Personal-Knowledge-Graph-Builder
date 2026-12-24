
import os
from pathlib import Path
from dotenv import load_dotenv
from langchain_groq import ChatGroq
from langfuse.langchain import CallbackHandler

env_path = Path(__file__).resolve().parents[3] / ".env"
load_dotenv(env_path, override=False)

llm = ChatGroq(
    model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
    api_key=os.getenv("GROQ_API_KEY"),
    temperature=0.2
)


def invoke_llm(prompt, operation="llm-call"):
    handler = CallbackHandler()

    response = llm.invoke(
        prompt,
        config={
            "callbacks": [handler],
            "run_name": operation
        }
    )

    return response


def test_llm():
    response = invoke_llm(
        "Explain a knowledge graph in two simple sentences.",
        "knowledge-graph-test"
    )

    print("LangChain + Groq + Langfuse working!")
    print(response.content)


if __name__ == "__main__":
    test_llm()
