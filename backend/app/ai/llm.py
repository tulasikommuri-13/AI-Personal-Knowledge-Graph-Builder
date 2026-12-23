import os
from dotenv import load_dotenv
from langchain_groq import ChatGroq

load_dotenv()

llm = ChatGroq(
    model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
    api_key=os.getenv("GROQ_API_KEY"),
    temperature=0.2
)


def test_llm():
    response = llm.invoke("Explain a knowledge graph in two simple sentences.")
    print("LangChain + Groq working!")
    print(response.content)


if __name__ == "__main__":
    test_llm()