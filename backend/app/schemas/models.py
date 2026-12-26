from datetime import datetime, timezone
from enum import Enum
from typing import Any, Protocol, Sequence
from pydantic import BaseModel, Field

class DocumentStatus(str, Enum):
    queued='queued'
    processing='processing'
    text_extraction='text_extraction'
    chunking='chunking'
    concept_extraction='concept_extraction'
    relationship_extraction='relationship_extraction'
    embedding_generation='embedding_generation'
    neo4j_persistence='neo4j_persistence'
    completed='completed'
    failed='failed'
    # Compatibility for documents created by earlier releases.
    parsing='parsing'
    extracting='extracting'
    embedding='embedding'
    graphing='graphing'
    ready='ready'

class Chunk(BaseModel):
    id: str | None = None
    text: str
    index: int = 0
    page: int | None = None
    slide: int | None = None
    document_id: str | None = None
    filename: str | None = None
    score: float | None = None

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
    def upsert(self, owner_id: str, document_id: str, chunks: list[Chunk],
               embeddings: Sequence[Sequence[float]] | None = None) -> Any: ...
    def search(self, owner_id: str, query_embedding: Sequence[float], top_k: int = 5,
               document_ids: Sequence[str] | None = None) -> list[dict[str, Any]]: ...
    def delete(self, owner_id: str, document_id: str) -> Any: ...
class GraphStore(Protocol):
    def upsert_document(self, owner_id: str, document_id: str, chunks: list[Chunk],
                        entities: list[Entity] | ExtractionResult) -> Any: ...
    def subgraph(self, owner_id: str, filters: dict[str, Any] | None = None) -> dict[str, Any]: ...
    def delete_document(self, owner_id: str, document_id: str) -> Any: ...
    def create_node(self, owner_id: str, name: str, entity_type: str = 'other',
                    properties: dict[str, Any] | None = None) -> dict[str, Any]: ...
    def update_node(self, owner_id: str, node_id: str,
                    properties: dict[str, Any]) -> dict[str, Any] | None: ...
    def create_relationship(self, owner_id: str, source_id: str, target_id: str,
                            relation_type: str = 'related_to',
                            properties: dict[str, Any] | None = None) -> dict[str, Any] | None: ...
    def update_relationship(self, owner_id: str, edge_id: str,
                            relation_type: str | None = None,
                            properties: dict[str, Any] | None = None) -> dict[str, Any] | None: ...
    def delete_relationship(self, owner_id: str, edge_id: str) -> bool: ...
    def delete_node(self, owner_id: str, node_id: str) -> bool: ...
class NLPServices(Protocol):
    def extract_relations(self, chunks: list[Chunk]) -> ExtractionResult: ...
    def embed(self, chunks: list[Chunk]) -> Any: ...
    def answer(self, question: str) -> Any: ...
    def summarize_topic(self, topic: str) -> Any: ...
