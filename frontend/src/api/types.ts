export type DocStatus =
  | 'queued'
  | 'parsing'
  | 'extracting'
  | 'embedding'
  | 'graphing'
  | 'ready'
  | 'failed';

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
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  type: string;
  confidence: number;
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
};

export type ChatSource = {
  ref: number;
  document_id: string;
  filename: string;
  page: number;
  chunk_id: string;
  passage: string;
  score: number;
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
