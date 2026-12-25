// Frontend-facing API types. `endpoints.ts` normalizes the backend's stored-record
// representation into these UI response shapes.

import type { ChatSource, DocStatus, GraphEdge, GraphNode } from './types';

// ASSUMED: GET /health
export type HealthResponse = {
  status: 'ok' | 'degraded';
  version?: string;
};

// ASSUMED: POST /auth/register, POST /auth/login, GET /auth/me
export type AuthUser = {
  id: string;
  email: string;
  name: string;
  created_at?: string;
};

export type LoginRequest = {
  email: string;
  password: string;
};

export type RegisterRequest = {
  name: string;
  email: string;
  password: string;
};

export type AuthResponse = {
  access_token: string;
  token_type?: string;
  user: AuthUser;
};

// ASSUMED: GET /documents, GET /documents/{id}
export type DocumentItem = {
  id: string;
  filename: string;
  status: DocStatus;
  size_bytes: number;
  page_count: number;
  slide_count?: number;
  node_count: number;
  chunk_count: number;
  uploaded_at: string;
  error_message?: string | null;
  summary?: string | null;
};

export type DocumentListResponse = {
  documents: DocumentItem[];
};

// ASSUMED: GET /documents/{id}/chunks/{chunk_id}
export type ChunkResponse = {
  chunk_id: string;
  document_id: string;
  filename: string;
  page?: number;
  slide?: number;
  text: string;
};

// ASSUMED: GET /documents/{id}/related
export type RelatedDocument = {
  document_id: string;
  filename: string;
  shared_concepts: string[];
  score: number;
};

export type RelatedDocumentsResponse = {
  document_id: string;
  related: RelatedDocument[];
};

// ASSUMED: Graph details, mutations, explain, connections
export type GraphNodeDetail = GraphNode & {
  description?: string | null;
  aliases?: string[];
  topic_id?: string | null;
  neighbors?: {
    edge_id: string;
    direction: 'in' | 'out';
    relation: string;
    confidence?: number;
    evidence?: { chunk_id?: string; page?: number; slide?: number; passage?: string }[];
    node: GraphNode;
  }[];
  mentions?: {
    document_id: string;
    filename: string;
    page?: number;
    slide?: number;
    chunk_id: string;
    passage: string;
  }[];
};

export type CreateNodeRequest = {
  label: string;
  type: string;
  description?: string;
  document_ids?: string[];
};

export type UpdateNodeRequest = {
  label?: string;
  type?: string;
  description?: string;
};

export type CreateEdgeRequest = {
  source: string;
  target: string;
  type: string;
  confidence?: number;
};

export type UpdateEdgeRequest = {
  type?: string;
  confidence?: number;
};

export type NodeExplainResponse = {
  node_id: string;
  label: string;
  explanation: string;
  related_concepts: string[];
  sources: ChatSource[];
};

export type CrossDocumentConnection = {
  id: string;
  concept_id: string;
  concept_label: string;
  concept_type: string;
  document_a: { id: string; filename: string };
  document_b: { id: string; filename: string };
  strength: number;
  summary: string;
};

export type ConnectionsResponse = {
  connections: CrossDocumentConnection[];
};

// ASSUMED: GET /duplicates, POST /duplicates/{id}/resolve
export type DuplicatePair = {
  id: string;
  confidence: number;
  reason: string;
  node_a: GraphNode & { mention_count: number };
  node_b: GraphNode & { mention_count: number };
  status: 'open' | 'merged' | 'dismissed';
};

export type DuplicatesResponse = {
  duplicates: DuplicatePair[];
};

export type ResolveDuplicateRequest = {
  action: 'merge' | 'dismiss';
};

export type ResolveDuplicateResponse = {
  id: string;
  status: 'merged' | 'dismissed';
  kept_node_id?: string | null;
};

// ASSUMED: GET /topics, PATCH /topics/{id}, POST /topics/{id}/summary
export type TopicItem = {
  id: string;
  name: string;
  description: string;
  node_count: number;
  document_ids: string[];
  summary: string | null;
  updated_at: string;
};

export type TopicsResponse = {
  topics: TopicItem[];
};

export type UpdateTopicRequest = {
  name?: string;
  description?: string;
};

export type TopicSummaryResponse = {
  topic_id: string;
  summary: string;
  updated_at: string;
};

// ASSUMED: GET /search
export type SearchResult = {
  chunk_id: string;
  document_id: string;
  filename: string;
  page?: number;
  slide?: number;
  passage: string;
  score?: number;
  highlights: string[];
};

export type SearchResponse = {
  query: string;
  results: SearchResult[];
};

// ASSUMED: GET /chat/sessions, GET /chat/sessions/{id}
export type ChatSessionSummary = {
  id: string;
  title: string;
  message_count: number;
  updated_at: string;
};

export type ChatSessionsResponse = {
  sessions: ChatSessionSummary[];
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  found?: boolean;
  node_ids?: string[];
  sources?: ChatSource[];
};

export type ChatSessionDetail = {
  id: string;
  title: string;
  updated_at: string;
  messages: ChatMessage[];
};

// ASSUMED: Export options
export type GraphExportFormat = 'json' | 'csv' | 'graphml';

export type GraphQuery = {
  topic_id?: string;
  document_id?: string;
  type?: string;
  center?: string;
  depth?: number;
  limit?: number;
};

// Re-export convenience types used by UI
export type { GraphEdge, GraphNode };
