# M3 Integration Contract

This contract matches the FastAPI ingestion and document deletion call sites currently in the repository. No M4 implementation was present during the audit, so M4 should use these names and formats unless the team agrees on a versioned change.

## GraphStore

```python
from typing import Any
from app.schemas.models import Chunk, Entity, ExtractionResult

upsert_document(owner_id: str, document_id: str,
                chunks: list[Chunk],
                entities: list[Entity] | ExtractionResult) -> None
subgraph(owner_id: str, filters: dict | None = None) -> dict
delete_document(owner_id: str, document_id: str) -> None
create_node(owner_id: str, name: str, entity_type: str = "other",
            properties: dict[str, Any] | None = None) -> dict
update_node(owner_id: str, node_id: str,
            properties: dict[str, Any]) -> dict | None
create_relationship(owner_id: str, source_id: str, target_id: str,
                    relation_type: str = "related_to",
                    properties: dict[str, Any] | None = None) -> dict | None
update_relationship(owner_id: str, edge_id: str,
                    relation_type: str | None = None,
                    properties: dict[str, Any] | None = None) -> dict | None
delete_relationship(owner_id: str, edge_id: str) -> bool
delete_node(owner_id: str, node_id: str) -> bool
```

`subgraph` returns `{"nodes": [...], "edges": [...]}`. Nodes have stable string `id`, `owner_id`, `name`, `type`, `properties`, `document_ids`, and `chunk_ids`. Edges have stable string `id`, `source`, `target`, `type`, `properties`, `document_ids`, and `manual`. Filters may include `document_id`, `entity_type`, and `limit`. The owner is always required and is never taken from filters.

Entities are deduplicated by normalized `(owner_id, name, type)` identity, preserving existing properties and adding missing fields. Entity and relationship document provenance is retained, so deleting one document removes only that document's provenance and any graph item with no remaining provenance. Relationship identity includes its endpoints and normalized relation type. M4 can call `create_node`, `update_node`, `create_relationship`, `update_relationship`, `delete_relationship`, and `delete_node` for owner-scoped manual edits; node deletion is rejected while a document references that node.

## VectorStore

```python
from typing import Sequence

upsert(owner_id: str, document_id: str, chunks: list[Chunk],
       embeddings: Sequence[Sequence[float]] | None = None) -> None
search(owner_id: str, query_embedding: Sequence[float], top_k: int = 5,
       document_ids: Sequence[str] | None = None) -> list[dict]
delete(owner_id: str, document_id: str) -> None
```

`upsert` uses supplied embeddings. If omitted, the store may only encode chunks when explicitly configured with an embedding function; it must not silently choose a model. Search returns results ordered by descending cosine similarity, each with `chunk_id`, `document_id`, `owner_id`, `score`, and `text` plus available chunk metadata. Owner filtering is mandatory; optional document filtering is applied before returning results. Empty indexes return an empty list.

## Integration behavior

`nlp_service.embed(chunks)` may return a numeric matrix or a mapping containing an `embeddings` matrix. The ingestion pipeline passes the resulting vectors to `vector_store.upsert`. If neither vectors nor an explicit store encoder are available, vector insertion is skipped with a warning; no embedding model is silently selected. Graph ingestion and document status handling continue.

Both stores may be synchronous or asynchronous. Existing API deletion calls continue to use `delete(owner_id, document_id)` and `delete_document(owner_id, document_id)` respectively.

Example direct M4 usage:

```python
from app.vector.faiss_store import FaissVectorStore
from app.graph.neo4j_store import Neo4jStore

vectors = FaissVectorStore()
vectors.upsert(owner_id, document_id, chunks, embeddings)
matches = vectors.search(owner_id, query_embedding, top_k=5)

graph = Neo4jStore()
graph.connect()
graph.upsert_document(owner_id, document_id, chunks, entities)
view = graph.subgraph(owner_id, {"document_id": document_id})
```

The API startup lifecycle creates and registers configured stores automatically; M4 should normally consume `app.services.integrations.vector_store` and `graph_store` rather than create duplicate clients.

## Configuration

Neo4j uses `NEO4J_URI`, `NEO4J_USERNAME`, and `NEO4J_PASSWORD`. MongoDB uses `MONGODB_URI` and `MONGODB_DB` (default `knovi_ai`). `FAISS_INDEX_DIR` optionally sets a durable local persistence directory (for example `backend/data/faiss`); it defaults to an in-memory index. The suggested project-local directory is ignored by Git. No credentials belong in this document.

## Install and run

From the repository root in PowerShell:

```powershell
python -m pip install -r backend/requirements.txt
python -m pytest -q backend/tests
```

Run the API from `backend` with `python -m uvicorn app.main:app --reload`. `/metrics` exposes Prometheus text format. The existing `/health` endpoint is unchanged.

Example Prometheus scrape configuration:

```yaml
scrape_configs:
  - job_name: knovi-backend
    metrics_path: /metrics
    static_configs:
      - targets: ["localhost:8000"]
```

Suggested Grafana panels:

- Request rate: `sum by (route) (rate(knovi_http_requests_total[5m]))`
- Request latency p95: `histogram_quantile(0.95, sum by (le, route) (rate(knovi_http_request_duration_seconds_bucket[5m])))`
- Ingestion transitions: `sum by (status) (increase(knovi_ingestion_status_total[15m]))`
- Storage errors: `sum by (store, operation) (increase(knovi_store_failures_total[15m]))`
- Storage operation rate: `sum by (store, operation, result) (rate(knovi_store_operations_total[5m]))`

## Known limits

FAISS is a local index and does not provide distributed replication. Persistence must be backed by a durable volume in deployment. Entity linking is exact and type-aware; duplicate candidates are persisted for review and are not fuzzy auto-merges. Topics require at least two extracted entities to co-occur in a source chunk. Relationship edges are only created when the configured NLP relation extractor returns them. A live Neo4j or MongoDB connection was not used for unit tests.
