# Backend API integration

Base URL: `http://localhost:8000` for local development. FastAPI's interactive
documentation is available at `/docs`; the machine-readable schema is at
`/openapi.json`.

## Authentication and errors

Send the access token returned by registration or login on every protected
request:

```http
Authorization: Bearer <access_token>
```

Errors use this envelope:

```json
{"error":{"code":"NOT_FOUND","message":"Document not found."}}
```

Common responses are `401` for a missing/invalid token, `404` when a resource
does not exist or is owned by someone else, and `422` for invalid request data.
Database outages return `503 DATABASE_UNAVAILABLE`. Do not display server
exception details to end users.

## Health and root

### `GET /`
- **Authentication:** None.
- **Request:** No body or parameters.
- **Response (`200`):** `{"message":"Welcome to AI Personal Knowledge Graph Builder","status":"running"}`
- **Errors:** No endpoint-specific errors.
- **Validation:** None.

### `GET /health`
- **Authentication:** None.
- **Request:** No body or parameters.
- **Response (`200`):** `{"status":"healthy"}`
- **Errors:** No endpoint-specific errors. This is a process health check, not
  a guarantee that optional databases are connected.
- **Validation:** None.

## Authentication

### `POST /auth/register`
- **Authentication:** None.
- **Request:** `{"email":"person@example.com","password":"correct-horse-battery"}`
- **Response (`201`):**
  `{"access_token":"<jwt>","token_type":"bearer","user":{"id":"<id>","email":"person@example.com"}}`
- **Errors:** `409 CONFLICT` if the email is already registered; `422
  VALIDATION_ERROR` for invalid/missing fields.
- **Validation:** Password must contain at least 8 characters. Email is trimmed
  and lowercased; the API currently accepts it as a string and does not enforce
  email syntax.

### `POST /auth/login`
- **Authentication:** None.
- **Request:** `{"email":"person@example.com","password":"correct-horse-battery"}`
- **Response (`200`):** Same shape as registration.
- **Errors:** `401 UNAUTHORIZED` for invalid credentials; `422
  VALIDATION_ERROR` for invalid/missing fields.
- **Validation:** Email is trimmed and lowercased. Password is a string.

### `GET /auth/me`
- **Authentication:** Bearer token required.
- **Request:** No body or parameters.
- **Response (`200`):** `{"id":"<id>","email":"person@example.com"}`
- **Errors:** `401 UNAUTHORIZED` if the token is missing, invalid, expired, or
  belongs to a deleted account.
- **Validation:** None.

## Documents

### `POST /upload`
- **Authentication:** Bearer token required.
- **Request:** Multipart form-data with a `file` field; supported files are
  PDF, DOCX, PPTX, TXT, and MD. Example: `file=@notes.pdf`.
- **Response (`202`):**
  `{"document_id":"<uuid>","filename":"notes.pdf","status":"queued"}`
- **Errors:** `401` unauthenticated; `409 CONFLICT` duplicate upload for this
  owner; `413 FILE_TOO_LARGE` above 10 MB; `415 UNSUPPORTED_MEDIA_TYPE` for an
  unsupported extension/MIME type; `503 DATABASE_UNAVAILABLE`.
- **Validation:** File size is capped at 10 MB. Ingestion runs in the
  background; poll `GET /documents/{document_id}` for its status.

### `GET /documents`
- **Authentication:** Bearer token required.
- **Request:** No body or parameters.
- **Response (`200`):** Array of the current owner's document records. Each
  record includes `owner_id`, `filename`, `mime`, `sha256`, `status`,
  `created_at`, `chunk_count`, and `error` (and omits the internal `file_id`).
- **Errors:** `401`; `503 DATABASE_UNAVAILABLE`.
- **Validation:** Results are owner-scoped.

### `GET /documents/{document_id}`
- **Authentication:** Bearer token required.
- **Request:** Document ID in the path.
- **Response (`200`):** The owner's document record, excluding `file_id`.
- **Errors:** `401`; `404 NOT_FOUND` for missing or other-owner documents;
  `503 DATABASE_UNAVAILABLE`.
- **Validation:** Results are owner-scoped.

### `GET /documents/{document_id}/chunks/{chunk_id}`
- **Authentication:** Bearer token required.
- **Request:** Document and chunk IDs in the path.
- **Response (`200`):** The matching owner-scoped chunk, including its text,
  index, and available page/slide metadata.
- **Errors:** `401`; `404 NOT_FOUND` if the document or chunk is unavailable to
  this owner; `503 DATABASE_UNAVAILABLE`.
- **Validation:** The chunk must belong to both the requested document and the
  authenticated owner.

### `DELETE /documents/{document_id}`
- **Authentication:** Bearer token required.
- **Request:** Document ID in the path.
- **Response (`204`):** No body.
- **Errors:** `401`; `404 NOT_FOUND`; `503 DATABASE_UNAVAILABLE` or a storage
  cleanup failure. A failed cleanup is surfaced and the MongoDB document is
  retained when GridFS deletion has not succeeded, allowing a retry.
- **Validation:** Only the owner can delete the document.

## Knowledge graph

All graph routes require a bearer token and operate only on the authenticated
owner's graph.

### `GET /graph`
- **Authentication:** Bearer token required.
- **Request:** Optional query parameters `document_id`, `entity_type`, and
  `limit` (default `1000`, range `1`-`10000`).
- **Response (`200`):** `{"nodes":[...],"edges":[...]}`. Nodes expose `id`,
  `owner_id`, `name`, `type`, `properties`, `document_ids`, and `chunk_ids`.
  Edges expose `id`, `source`, `target`, `type`, `properties`, `document_ids`,
  and `manual`.
- **Errors:** `401`; `503 GRAPH_UNAVAILABLE`.
- **Validation:** `limit` must be between 1 and 10000.

### `POST /graph/nodes`
- **Authentication:** Bearer token required.
- **Request:** `{"name":"Python","type":"language","properties":{}}`
- **Response (`201`):** Created graph node.
- **Errors:** `401`; `422 VALIDATION_ERROR`; `503 GRAPH_UNAVAILABLE`.
- **Validation:** `name` is required, trimmed, and 1-300 nonblank characters;
  `type` is 1-100 characters (default `"other"`); `properties` is an object.

### `PATCH /graph/nodes/{node_id}`
- **Authentication:** Bearer token required.
- **Request:** `{"properties":{"category":"programming"}}`
- **Response (`200`):** Updated graph node.
- **Errors:** `401`; `404 NOT_FOUND`; `422 VALIDATION_ERROR`;
  `503 GRAPH_UNAVAILABLE`.
- **Validation:** `properties` is required and must be an object.

### `DELETE /graph/nodes/{node_id}`
- **Authentication:** Bearer token required.
- **Request:** Node ID in the path.
- **Response (`204`):** No body.
- **Errors:** `401`; `409 NODE_IN_USE` if the node is missing, not owned by the
  user, or still referenced by a document; `503 GRAPH_UNAVAILABLE`.
- **Validation:** Only owner-scoped nodes can be deleted.

### `POST /graph/relationships`
- **Authentication:** Bearer token required.
- **Request:**
  `{"source":"<node-id>","target":"<node-id>","type":"uses","properties":{}}`
- **Response (`201`):** Created relationship.
- **Errors:** `401`; `404 NOT_FOUND` if either node is unavailable;
  `422 VALIDATION_ERROR`; `503 GRAPH_UNAVAILABLE`.
- **Validation:** `source` and `target` are required nonempty strings; `type`
  is 1-100 characters (default `"related_to"`); `properties` is an object.

### `PATCH /graph/relationships/{edge_id}`
- **Authentication:** Bearer token required.
- **Request:** `{"type":"depends_on","properties":{}}`
- **Response (`200`):** Updated relationship.
- **Errors:** `401`; `404 NOT_FOUND`; `422 VALIDATION_ERROR`;
  `503 GRAPH_UNAVAILABLE`.
- **Validation:** `type` is optional and, when supplied, is 1-100 characters;
  `properties` is an object (default `{}`).

### `DELETE /graph/relationships/{edge_id}`
- **Authentication:** Bearer token required.
- **Request:** Relationship ID in the path.
- **Response (`204`):** No body.
- **Errors:** `401`; `404 NOT_FOUND`; `503 GRAPH_UNAVAILABLE`.
- **Validation:** Only owner-scoped relationships can be deleted.

### `GET /graph/export`
- **Authentication:** Bearer token required.
- **Request:** Query parameter `format` is `json`, `csv`, `graphml`, or
  `markdown` (default `json`); optional `document_id` filters the export.
- **Response (`200`):** Downloadable graph in the selected format.
- **Errors:** `401`; `503 GRAPH_UNAVAILABLE`; `422 VALIDATION_ERROR` for an
  unsupported format.
- **Validation:** `format` must be one of the listed values.

## AI

AI routes require a bearer token. Document-specific routes also require the
document to belong to the caller and have status `ready`. Groq calls are made
server-side; API keys must never be sent by the client.

### `POST /ai/documents/{document_id}/ask`
- **Authentication:** Bearer token required.
- **Request:** `{"question":"What does the document say about Python?"}`
- **Response (`200`):**
  `{"answer":"... [1]","sources":[{"ref":1,"chunk_id":"...","document_id":"...","page":1,"passage":"...","score":0.83}],"found":true}`
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `question` must contain 1-2000 characters. At most 500 chunks
  are considered.

### `POST /ai/documents/{document_id}/summary`
- **Authentication:** Bearer token required.
- **Request:** `{"topic":"Python"}`
- **Response (`200`):** `{"document_id":"...","topic":"Python","summary":"..."}`
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `topic` must contain 1-200 characters. At most 500 chunks are
  considered.

### `POST /ai/documents/{document_id}/explain`
- **Authentication:** Bearer token required.
- **Request:** `{"concept":"Embeddings"}`
- **Response (`200`):**
  `{"document_id":"...","concept":"Embeddings","explanation":"..."}`
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `concept` must contain 1-200 characters. At most 500 chunks
  are considered.

### `POST /ai/documents/{document_id}/quiz`
- **Authentication:** Bearer token required.
- **Request:** `{"num_questions":5}`
- **Response (`200`):**
  `{"document_id":"...","questions":[{"question":"...","options":["A","B","C","D"],"correct_answer":"A","explanation":"...","source_id":"...","page":1}]}`
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `num_questions` must be an integer from 1 through 20; defaults
  to 5. At most 500 chunks are considered.

### `POST /ai/ask`
- **Authentication:** Bearer token required.
- **Request:** `{"question":"How are Python and machine learning connected?","top_k":5}`
- **Response (`200`):** Same `answer`, `sources`, and `found` shape as the
  document-specific ask route. Source entries also include `filename` and
  `vector_score` when available. Retrieval is restricted to the caller's
  indexed chunks and ready documents; graph facts are included when Neo4j is
  available.
- **Errors:** `401`; `422 VALIDATION_ERROR`; `503 RETRIEVAL_UNAVAILABLE` if
  embeddings or vector search are not configured; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `question` is 1-2000 characters; `top_k` is an integer from
  1 through 20 (default 5).

### `GET /ai/documents/{document_id}/related`
- **Authentication:** Bearer token required.
- **Request:** Document ID in the path; optional query parameter `limit`
  (default `5`, range `1`-`10`).
- **Response (`200`):**
  `{"document_id":"...","related_documents":[{"document_id":"...","filename":"...","similarity_score":0.72,"embedding_similarity":0.8,"entity_overlap":0.67,"shared_entities":["Python"]}]}`
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `503 RETRIEVAL_UNAVAILABLE`.
- **Validation:** `limit` must be an integer from 1 through 10. Only the
  caller's ready documents can be returned.

### `POST /ai/audio/transcribe`
- **Authentication:** Bearer token required.
- **Request:** Multipart form-data with a `file` field; supported extensions
  are FLAC, MP3, MP4, MPEG, MPGA, M4A, OGG, WAV, and WebM. Example:
  `file=@meeting.wav`.
- **Response (`200`):** `{"text":"...","segments":[{"start":0.0,"end":2.5,"text":"..."}]}`
- **Errors:** `400 BAD_REQUEST` for an empty file; `401`; `413 FILE_TOO_LARGE`
  above 25 MB; `415 UNSUPPORTED_MEDIA_TYPE`; `500 INTERNAL_ERROR` if the
  transcription provider fails.
- **Validation:** A supported filename extension is required; size is capped at
  25 MB. The temporary upload is removed after processing.

### `POST /ai/documents/{document_id}/notes-audio`
- **Authentication:** Bearer token required.
- **Request:** `{"topic":"Python"}`
- **Response (`200`):** WAV audio bytes (`Content-Type: audio/wav`), downloaded
  as `<document_id>-notes.wav`.
- **Errors:** `401`; `404 DOCUMENT_NOT_FOUND`; `409 DOCUMENT_NOT_READY`;
  `422 VALIDATION_ERROR`; `502 AUDIO_GENERATION_FAILED` if no output file was
  produced; `503 DATABASE_UNAVAILABLE`.
- **Validation:** `topic` must contain 1-200 nonblank characters. Audio is
  generated from the authenticated owner's document only.

## Metrics

### `GET /metrics`
- **Authentication:** None by this application (restrict access at the network
  or monitoring layer in production).
- **Request:** No body or parameters.
- **Response (`200`):** Prometheus text exposition format.
- **Errors:** No endpoint-specific errors.
- **Validation:** None.
