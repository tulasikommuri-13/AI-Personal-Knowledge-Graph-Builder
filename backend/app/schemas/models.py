from datetime import datetime, timezone
from enum import Enum
from typing import Any, Protocol
from pydantic import BaseModel, Field

class DocumentStatus(str, Enum):
    queued='queued'; parsing='parsing'; extracting='extracting'; embedding='embedding'; graphing='graphing'; ready='ready'; failed='failed'

class Chunk(BaseModel):
    id: str | None = None
    text: str
    index: int = 0
    page: int | None = None
    slide: int | None = None

class Entity(BaseModel):
    name: str
    type: str = 'other'
    chunk_ids: list[str] = Field(default_factory=list)
    properties: dict[str, Any] = Field(default_factory=dict)

class Relation(BaseModel):
    source: str
    target: str
    type: str = 'related_to'
    properties: dict[str, Any] = Field(default_factory=dict)

class ExtractionResult(BaseModel):
    entities: list[Entity] = Field(default_factory=list)
    relations: list[Relation] = Field(default_factory=list)

class RegisterRequest(BaseModel):
    email: str
    password: str = Field(min_length=8)

class LoginRequest(BaseModel):
    email: str
    password: str

class UserPublic(BaseModel):
    id: str
    email: str

class AuthResponse(BaseModel):
    access_token: str
    token_type: str = 'bearer'
    user: UserPublic

class UploadResponse(BaseModel):
    document_id: str
    filename: str
    status: DocumentStatus = DocumentStatus.queued

class DocumentRecord(BaseModel):
    id: str
    owner_id: str
    filename: str
    status: DocumentStatus
    sha256: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    error: str | None = None
    chunk_count: int = 0

class ChunkDetail(Chunk):
    document_id: str

class VectorStore(Protocol):
    def delete(self, owner_id: str, document_id: str) -> Any: ...
class GraphStore(Protocol):
    def delete_document(self, owner_id: str, document_id: str) -> Any: ...
class NLPServices(Protocol):
    def extract_relations(self, chunks: list[Chunk]) -> ExtractionResult: ...
    def embed(self, chunks: list[Chunk]) -> Any: ...
    def answer(self, question: str) -> Any: ...
    def summarize_topic(self, topic: str) -> Any: ...
