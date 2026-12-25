# Knovi-AI — Personal Knowledge Graph Builder

Knovi-AI ingests personal documents, extracts evidence-backed entities and relationships, stores a shared graph, and lets the owner search or ask questions with source citations.

## Architecture

- **Frontend:** React, TypeScript, Vite and React Flow. The Graph Explorer combines selected documents into a progressive root → documents → topics → entities view and keeps chat beside the graph.
- **API:** FastAPI with JWT authentication, upload/status APIs, owner-scoped graph APIs, search, chat, topic and export routes.
- **Document storage:** MongoDB stores users, document metadata, extracted chunks, topic groups, and chat sessions. GridFS holds uploaded files.
- **Knowledge graph:** Neo4j stores normalized entity identities, relationships, document mentions and extracted evidence. Identical normalized entity names and types share a graph node across documents.
- **Retrieval:** FAISS can persist sentence embeddings when the embedding model is available. Search falls back to exact lexical matching when embeddings are unavailable.
- **AI:** Groq powers relationship extraction, grounded chat and topic summaries when `GROQ_API_KEY` is configured. Requests abstain or report AI unavailability when no supported evidence or service is available.

## Local setup

1. Copy `.env.example` to `.env`. Set MongoDB and Neo4j connection details. Replace the local JWT and Neo4j placeholders. Add a Groq key only if AI extraction, explanations, and generated answers are wanted. Never commit `.env`.
2. Start MongoDB and Neo4j, then install backend dependencies and run the API from `backend/`:

   ```powershell
   python -m pip install -r requirements.txt
   python -m uvicorn app.main:app --reload --port 8000
   ```

3. Install and start the frontend from `frontend/`:

   ```powershell
   npm install
   npm run dev
   ```

   In non-demo development, API calls use `/api/*`; Vite rewrites them to the backend at `http://127.0.0.1:8000`. Set `VITE_API_PROXY_TARGET` if the backend runs elsewhere. Set `VITE_API_URL` to a backend base URL when running outside the Vite dev server.

Open [http://localhost:5173](http://localhost:5173). Demo mode is a clearly labelled frontend mock; production mode requires the configured backend and storage services.

## Verification

From `frontend/`, run `npm test`, `npm run typecheck`, and `npm run build`. From `backend/`, run `python -m pytest -q`.

The backend accepts PDF, DOCX, PPTX, TXT and Markdown uploads up to 10 MB. PDF citations use page numbers, PPTX citations use slide numbers, and formats without stable page metadata cite the source document and excerpt without inventing a page number.
