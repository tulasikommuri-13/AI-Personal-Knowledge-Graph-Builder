from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ENV = Path(__file__).resolve().parents[3] / ".env"

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ENV,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App / CORS
    app_name: str = "AI Personal Knowledge Graph Builder"
    environment: str = "development"
    frontend_url: str = "http://localhost:5173"
    cors_origins: list[str] = [
        "http://localhost:5173",
        "https://knovi-ai-frontend-sanchari2.vercel.app",
        "https://knovi-ai-frontend.vercel.app",
    ]
    log_level: str = "INFO"

    # Auth
    jwt_secret: str = "change-me-in-dev"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24

    # Monitoring
    metrics_token: str = ""

    # Upload limits
    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB

    # Databases
    mongodb_uri: str = ""
    mongodb_db: str = "knovi_ai"
    neo4j_uri: str = ""
    neo4j_username: str = ""
    neo4j_password: str = ""
    faiss_index_dir: str = ""

    # LLM & Tracing
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"


@lru_cache
def get_settings() -> Settings:
    return Settings()
