export type DocStatus =
  | 'queued'
  | 'processing'
  | 'text_extraction'
  | 'chunking'
  | 'concept_extraction'
  | 'relationship_extraction'
  | 'embedding_generation'
  | 'neo4j_persistence'
  | 'completed'
  | 'failed'
  | 'parsing'
  | 'extracting'
  | 'embedding'
  | 'graphing'
  | 'ready';

export type UploadResponse = {
  document_id: string;
  filename: string;
  status: DocStatus;
};

export type GraphNode = {
  id: string;
  label: string;
  type: string;
  document_ids: string[];
  manual: boolean;
  description?: string;
  category?: string;
  confidence?: number;
  relevance?: number;
  aliases?: string[];
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  type: string;
  confidence?: number;
};

export type GraphResponse = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  truncated: boolean;
};

export type ChatRequest = {
  question: string;
  session_id: string | null;
  document_ids: string[];
  node_ids?: string[];
};

export type ChatSource = {
  ref: number;
  document_id: string;
  filename: string;
  page?: number;
  slide?: number;
  chunk_id: string;
  passage: string;
  score?: number;
};

export type ChatResponse = {
  session_id: string;
  answer: string;
  found: boolean;
  node_ids: string[];
  sources: ChatSource[];
};

export type ApiError = {
  error: {
    code: string;
    message: string;
  };
};
