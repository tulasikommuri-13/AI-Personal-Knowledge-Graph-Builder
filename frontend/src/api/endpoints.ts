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
import { apiDownloadBlob, apiRequest } from './client';
import type {
  ChatRequest,
  ChatResponse,
  GraphEdge,
  GraphNode,
  GraphResponse,
  UploadResponse,
} from './types';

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
  listDocuments: () => apiRequest<DocumentListResponse>('/documents'),
  getDocument: (id: string, signal?: AbortSignal) =>
    apiRequest<DocumentItem>(`/documents/${encodeURIComponent(id)}`, { signal }),
  deleteDocument: (id: string) =>
    apiRequest<void>(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getChunk: (documentId: string, chunkId: string) =>
    apiRequest<ChunkResponse>(
      `/documents/${encodeURIComponent(documentId)}/chunks/${encodeURIComponent(chunkId)}`
    ),
  getRelatedDocuments: (id: string) =>
    apiRequest<RelatedDocumentsResponse>(`/documents/${encodeURIComponent(id)}/related`),

  // Graph
  getGraph: (query: GraphQuery = {}) =>
    apiRequest<GraphResponse>('/graph', {
      query: {
        topic_id: query.topic_id,
        document_id: query.document_id,
        type: query.type,
        center: query.center,
        depth: query.depth,
        limit: query.limit ?? 200,
      },
    }),
  getNode: (id: string) => apiRequest<GraphNodeDetail>(`/graph/nodes/${encodeURIComponent(id)}`),
  createNode: (payload: CreateNodeRequest) =>
    apiRequest<GraphNode>('/graph/nodes', { method: 'POST', body: payload }),
  updateNode: (id: string, payload: UpdateNodeRequest) =>
    apiRequest<GraphNode>(`/graph/nodes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  deleteNode: (id: string) =>
    apiRequest<void>(`/graph/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createEdge: (payload: CreateEdgeRequest) =>
    apiRequest<GraphEdge>('/graph/edges', { method: 'POST', body: payload }),
  updateEdge: (id: string, payload: UpdateEdgeRequest) =>
    apiRequest<GraphEdge>(`/graph/edges/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  deleteEdge: (id: string) =>
    apiRequest<void>(`/graph/edges/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  explainNode: (id: string) =>
    apiRequest<NodeExplainResponse>(`/graph/nodes/${encodeURIComponent(id)}/explain`, {
      method: 'POST',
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
