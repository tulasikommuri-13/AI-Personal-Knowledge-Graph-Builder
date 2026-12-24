from pathlib import Path
from dotenv import load_dotenv
from langfuse import get_client

env_path = Path(__file__).resolve().parents[3] / ".env"
load_dotenv(env_path)

langfuse = get_client()


def test_tracing():
    with langfuse.start_as_current_observation(
        as_type="span",
        name="langfuse-connection-test",
        input={"message": "Testing Langfuse"}
    ) as span:
        span.update(output={"status": "success"})

    langfuse.flush()
    print("Langfuse trace sent!")


if __name__ == "__main__":
    test_tracing()