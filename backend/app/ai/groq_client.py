import os
from dotenv import load_dotenv
from groq import Groq

load_dotenv()

api_key = os.getenv("GROQ_API_KEY")
model = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")

if not api_key:
    raise ValueError("GROQ_API_KEY not found. Check your .env file.")

client = Groq(api_key=api_key)


def test_groq():
    response = client.chat.completions.create(
        model=model,
        messages=[
            {"role": "user", "content": "Say hello in one short sentence."}
        ],
        temperature=0.2
    )

    print("Groq connection successful!")
    print("Model:", model)
    print("Response:", response.choices[0].message.content)


if __name__ == "__main__":
    test_groq()