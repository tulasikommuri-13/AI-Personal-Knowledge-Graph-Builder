import type {
  AuthResponse,
  AuthUser,
  ChatSessionDetail,
  ChatSessionsResponse,
  ChunkResponse,
  ConnectionsResponse,
  CreateEdgeRequest,
  CreateNodeRequest,
  DocumentItem,
  DocumentListResponse,
  DuplicatesResponse,
  GraphExportFormat,
  GraphNodeDetail,
  GraphQuery,
  HealthResponse,
  LoginRequest,
  NodeExplainResponse,
  RegisterRequest,
  RelatedDocumentsResponse,
  ResolveDuplicateRequest,
  ResolveDuplicateResponse,
  SearchResponse,
  TopicItem,
  TopicSummaryResponse,
  TopicsResponse,
  UpdateEdgeRequest,
  UpdateNodeRequest,
  UpdateTopicRequest,
} from './assumedTypes';
import { apiDownloadBlob, apiRequest, apiRequestBlob, AppApiError } from './client';
import type {
  ChatRequest,
  ChatResponse,
  GraphEdge,
  GraphNode,
  GraphResponse,
  UploadResponse,
} from './types';

type BackendDocument = Partial<DocumentItem> & {
  _id?: string;
  created_at?: string;
  error?: string | null;
  size_bytes?: number;
  page_count?: number;
  slide_count?: number;
  node_count?: number;
};

function normalizeDocument(value: BackendDocument): DocumentItem {
  return {
    id: value.id ?? value._id ?? '',
    filename: value.filename ?? 'Untitled document',
    status: value.status ?? 'queued',
    size_bytes: value.size_bytes ?? 0,
    page_count: value.page_count ?? 0,
    slide_count: value.slide_count ?? 0,
    node_count: value.node_count ?? 0,
    chunk_count: value.chunk_count ?? 0,
    uploaded_at: value.uploaded_at ?? value.created_at ?? '',
    error_message: value.error_message ?? value.error ?? null,
    summary: value.summary ?? null,
  };
}

function normalizeGraphNode(value: Record<string, unknown>): GraphNode {
  const properties = typeof value.properties === 'object' && value.properties !== null
    ? value.properties as Record<string, unknown>
    : {};
  return {
    id: String(value.id ?? ''),
    label: String(value.label ?? value.name ?? ''),
    type: String(value.type ?? 'other'),
    document_ids: Array.isArray(value.document_ids) ? value.document_ids.map(String) : [],
    manual: Boolean(value.manual),
    description: typeof properties.description === 'string' ? properties.description : undefined,
    category: typeof properties.category === 'string' ? properties.category : undefined,
    confidence: typeof properties.confidence === 'number' ? properties.confidence : undefined,
    relevance: typeof properties.relevance === 'number' ? properties.relevance : undefined,
    aliases: Array.isArray(properties.aliases)
      ? properties.aliases.map(String)
      : undefined,
  };
}

function normalizeGraphEdge(value: Record<string, unknown>): GraphEdge {
  const properties = typeof value.properties === 'object' && value.properties !== null
    ? value.properties as Record<string, unknown>
    : {};
  return {
    id: String(value.id ?? ''),
    source: String(value.source ?? ''),
    target: String(value.target ?? ''),
    type: String(value.type ?? 'related_to'),
    confidence: typeof properties.confidence === 'number'
      ? properties.confidence
      : typeof value.confidence === 'number' ? value.confidence : undefined,
  };
}

async function loadGraph(query: GraphQuery = {}): Promise<GraphResponse> {
  const result = await apiRequest<{ nodes: Record<string, unknown>[]; edges: Record<string, unknown>[]; truncated?: boolean }>('/graph', {
    query: {
      topic_id: query.topic_id,
      document_id: query.document_id,
      entity_type: query.type,
      center: query.center,
      depth: query.depth,
      limit: query.limit ?? 200,
    },
  });
  return {
    nodes: result.nodes.map(normalizeGraphNode),
    edges: result.edges.map(normalizeGraphEdge),
    truncated: result.truncated ?? false,
  };
}

export const api = {
  // Health
  health: () => apiRequest<HealthResponse>('/health', { auth: false }),

  // Auth
  register: (payload: RegisterRequest) =>
    apiRequest<AuthResponse>('/auth/register', { method: 'POST', body: payload, auth: false }),
  login: (payload: LoginRequest) =>
    apiRequest<AuthResponse>('/auth/login', { method: 'POST', body: payload, auth: false }),
  me: () => apiRequest<AuthUser>('/auth/me'),

  // Documents
  uploadDocument: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<UploadResponse>('/upload', {
      method: 'POST',
      body: formData,
      isFormData: true,
    });
  },
  retryDocument: (id: string) =>
    apiRequest<UploadResponse>(`/documents/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),
  listDocuments: async () => {
    const result = await apiRequest<BackendDocument[] | DocumentListResponse>('/documents');
    const documents = Array.isArray(result) ? result : result.documents;
    return { documents: documents.map(normalizeDocument) };
  },
  getDocument: async (id: string, signal?: AbortSignal) =>
    normalizeDocument(await apiRequest<BackendDocument>(`/documents/${encodeURIComponent(id)}`, { signal })),
  deleteDocument: (id: string) =>
    apiRequest<void>(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getChunk: async (documentId: string, chunkId: string) => {
    const row = await apiRequest<ChunkResponse & { _id?: string; text: string; page?: number | null }>(
      `/documents/${encodeURIComponent(documentId)}/chunks/${encodeURIComponent(chunkId)}`
    );
    return { ...row, chunk_id: row.chunk_id ?? row._id ?? chunkId, page: row.page ?? undefined };
  },
  getRelatedDocuments: async (id: string) => {
    try {
      const result = await apiRequest<{
        document_id: string;
        related_documents: {
          document_id: string;
          filename: string;
          shared_entities: string[];
          similarity_score: number;
        }[];
      }>(`/ai/documents/${encodeURIComponent(id)}/related`, { query: { limit: 5 } });
      return {
        document_id: result.document_id,
        related: result.related_documents.map((item) => ({
          document_id: item.document_id,
          filename: item.filename,
          shared_concepts: item.shared_entities,
          score: item.similarity_score,
        })),
      } satisfies RelatedDocumentsResponse;
    } catch (error) {
      if (!(error instanceof AppApiError) || error.code !== 'RETRIEVAL_UNAVAILABLE') throw error;
      return apiRequest<RelatedDocumentsResponse>(`/documents/${encodeURIComponent(id)}/related`);
    }
  },

  // Graph
  getGraph: loadGraph,
  getNode: (id: string) => apiRequest<GraphNodeDetail>(`/graph/nodes/${encodeURIComponent(id)}`),
  createNode: async (payload: CreateNodeRequest) =>
    normalizeGraphNode(await apiRequest<Record<string, unknown>>('/graph/nodes', {
      method: 'POST', body: payload,
    })),
  updateNode: async (id: string, payload: UpdateNodeRequest) =>
    normalizeGraphNode(await apiRequest<Record<string, unknown>>(`/graph/nodes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    })),
  deleteNode: (id: string) =>
    apiRequest<void>(`/graph/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createEdge: async (payload: CreateEdgeRequest) =>
    normalizeGraphEdge(await apiRequest<Record<string, unknown>>('/graph/edges', {
      method: 'POST', body: payload,
    })),
  updateEdge: async (id: string, payload: UpdateEdgeRequest) =>
    normalizeGraphEdge(await apiRequest<Record<string, unknown>>(`/graph/edges/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    })),
  deleteEdge: (id: string) =>
    apiRequest<void>(`/graph/edges/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  explainNode: (id: string, depth: 'brief' | 'deep' = 'brief') =>
    apiRequest<NodeExplainResponse>(`/graph/nodes/${encodeURIComponent(id)}/explain`, {
      method: 'POST',
      query: { depth },
    }),
  getConnections: () => apiRequest<ConnectionsResponse>('/connections'),

  // Duplicates
  getDuplicates: () => apiRequest<DuplicatesResponse>('/duplicates'),
  resolveDuplicate: (id: string, payload: ResolveDuplicateRequest) =>
    apiRequest<ResolveDuplicateResponse>(`/duplicates/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: payload,
    }),

  // Topics
  getTopics: () => apiRequest<TopicsResponse>('/topics'),
  updateTopic: (id: string, payload: UpdateTopicRequest) =>
    apiRequest<TopicItem>(`/topics/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  generateTopicSummary: (id: string) =>
    apiRequest<TopicSummaryResponse>(`/topics/${encodeURIComponent(id)}/summary`, {
      method: 'POST',
    }),

  // Graph learning: summaries, spoken playback, and source-grounded quizzes
  generateGraphSummary: (document_ids: string[]) =>
    apiRequest<{ document_ids: string[]; summary: string; sources: { document_id: string; filename: string }[] }>(
      '/graph/summary', { method: 'POST', body: { document_ids } }
    ),
  generateGraphSummaryAudio: (summary: string) =>
    apiRequestBlob('/graph/summary/audio', { method: 'POST', body: { summary } }),
  generateGraphQuiz: (document_ids: string[], num_questions = 5) =>
    apiRequest<{
      document_ids: string[];
      questions: {
        question: string;
        options: string[];
        correct_answer: string;
        explanation: string;
        source_id: string;
        page: number | null;
      }[];
    }>('/graph/quiz', { method: 'POST', body: { document_ids, num_questions } }),
  askDocument: (documentId: string, question: string) =>
    apiRequest<{ answer: string; found: boolean; sources: ChatResponse['sources'] }>(
      `/ai/documents/${encodeURIComponent(documentId)}/ask`, { method: 'POST', body: { question } }
    ),
  askAcrossDocuments: (question: string, top_k = 5) =>
    apiRequest<{ answer: string; found: boolean; sources: ChatResponse['sources'] }>(
      '/ai/ask', { method: 'POST', body: { question, top_k } }
    ),
  summarizeDocument: (documentId: string, topic: string) =>
    apiRequest<{ document_id: string; topic: string; summary: string }>(
      `/ai/documents/${encodeURIComponent(documentId)}/summary`, { method: 'POST', body: { topic } }
    ),
  explainDocumentConcept: (documentId: string, concept: string) =>
    apiRequest<{ document_id: string; concept: string; explanation: string }>(
      `/ai/documents/${encodeURIComponent(documentId)}/explain`, { method: 'POST', body: { concept } }
    ),
  generateDocumentQuiz: (documentId: string, num_questions = 5) =>
    apiRequest<{ document_id: string; questions: {
      question: string; options: string[]; correct_answer: string; explanation: string;
      source_id: string; page: number | null;
    }[] }>(`/ai/documents/${encodeURIComponent(documentId)}/quiz`, {
      method: 'POST', body: { num_questions },
    }),
  generateDocumentNotesAudio: (documentId: string, topic: string) =>
    apiRequestBlob(`/ai/documents/${encodeURIComponent(documentId)}/notes-audio`, {
      method: 'POST', body: { topic },
    }),
  transcribeAudio: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<{ text: string; segments: { start: number; end: number; text: string }[] }>(
      '/ai/audio/transcribe', { method: 'POST', body: formData, isFormData: true }
    );
  },

  // Search & Chat
  search: (q: string, k = 10, documentId?: string) =>
    apiRequest<SearchResponse>('/search', {
      query: { q, k, document_id: documentId },
    }),
  chat: (payload: ChatRequest) =>
    apiRequest<ChatResponse>('/chat', { method: 'POST', body: payload }),
  getChatSessions: () => apiRequest<ChatSessionsResponse>('/chat/sessions'),
  getChatSession: (id: string) =>
    apiRequest<ChatSessionDetail>(`/chat/sessions/${encodeURIComponent(id)}`),

  // Export (authenticated blob download)
  exportGraph: (format: GraphExportFormat) =>
    apiDownloadBlob('/export/graph', { format }, `knovi-ai-graph.${format}`),
  exportSummaries: () =>
    apiDownloadBlob('/export/summaries', { format: 'md' }, 'knovi-ai-summaries.md'),
};
