import type {
  ChatSessionDetail,
  ChunkResponse,
  CreateEdgeRequest,
  CreateNodeRequest,
  DocumentItem,
  DuplicatePair,
  LoginRequest,
  RegisterRequest,
  ResolveDuplicateRequest,
  TopicItem,
  UpdateEdgeRequest,
  UpdateNodeRequest,
  UpdateTopicRequest,
} from '../api/assumedTypes';
import type { ChatRequest, GraphEdge, GraphNode } from '../api/types';
import {
  DEMO_USER,
  POLL_SEQUENCE,
  createSeedChatSessions,
  createSeedChunks,
  createSeedConnections,
  createSeedDocuments,
  createSeedDuplicates,
  createSeedEdges,
  createSeedNodes,
  createSeedTopics,
} from './data';

type MockState = {
  user: typeof DEMO_USER;
  documents: DocumentItem[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  chunks: ChunkResponse[];
  topics: TopicItem[];
  duplicates: DuplicatePair[];
  sessions: ChatSessionDetail[];
  nodeDescriptions: Record<string, string>;
  pollCounts: Record<string, number>;
};

function createInitialState(): MockState {
  return {
    user: { ...DEMO_USER },
    documents: createSeedDocuments(),
    nodes: createSeedNodes(),
    edges: createSeedEdges(),
    chunks: createSeedChunks(),
    topics: createSeedTopics(),
    duplicates: createSeedDuplicates(),
    sessions: createSeedChatSessions(),
    nodeDescriptions: {
      'n-rag': 'Combines retrieval from your personal library with grounded generation and page citations.',
      'n-graphrag': 'Extends RAG by traversing linked concepts across multiple documents.',
      'n-kg': 'A structured network of concepts and typed relationships extracted from your files.',
    },
    pollCounts: {},
  };
}

let state: MockState = createInitialState();

export function resetMockState(): void {
  state = createInitialState();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}

function apiError(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status);
}

function hasAuth(request: Request): boolean {
  const header = request.headers.get('Authorization');
  return Boolean(header && header.startsWith('Bearer ') && header.length > 7);
}

function decodeParam(value: string | undefined): string {
  return decodeURIComponent(value ?? '');
}

export async function handleMockRequest(request: Request): Promise<Response | null> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url, 'http://localhost');
  const path = url.pathname.replace(/\/+$/, '') || '/';

  // Health
  if (method === 'GET' && path === '/health') {
    await wait(80);
    return jsonResponse({ status: 'ok', version: '0.1.0-mock' });
  }

  // Auth
  if (method === 'POST' && path === '/auth/login') {
    await wait(160);
    const body = (await request.json()) as Partial<LoginRequest>;
    if (!body.email?.trim() || !body.password?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Enter both your email address and password.');
    }
    state.user = {
      ...state.user,
      email: body.email.trim(),
      name: body.email.split('@')[0]?.replace(/[._-]/g, ' ') || state.user.name,
    };
    return jsonResponse({
      access_token: 'mock-jwt-knovi-ai-token',
      token_type: 'bearer',
      user: state.user,
    });
  }

  if (method === 'POST' && path === '/auth/register') {
    await wait(180);
    const body = (await request.json()) as Partial<RegisterRequest>;
    if (!body.name?.trim() || !body.email?.trim() || !body.password?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Fill in your name, email, and password.');
    }
    state.user = {
      id: `usr-${Date.now()}`,
      name: body.name.trim(),
      email: body.email.trim(),
      created_at: new Date().toISOString(),
    };
    return jsonResponse(
      {
        access_token: 'mock-jwt-knovi-ai-token',
        token_type: 'bearer',
        user: state.user,
      },
      201
    );
  }

  if (method === 'GET' && path === '/auth/me') {
    await wait(80);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse(state.user);
  }

  // Documents
  if (method === 'GET' && path === '/documents') {
    await wait(150);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse({ documents: state.documents });
  }

  if (method === 'POST' && path === '/graph/summary') {
    if (!hasAuth(request)) return apiError(401, 'UNAUTHORIZED', 'Sign in to continue.');
    const body = await request.json() as { document_ids?: string[] };
    const selected = state.documents.filter((doc) => body.document_ids?.includes(doc.id));
    if (!selected.length) return apiError(422, 'VALIDATION_ERROR', 'Select a document first.');
    const visibleIds = new Set(selected.map((doc) => doc.id));
    const concepts = state.nodes.filter((node) => node.document_ids.some((id) => visibleIds.has(id)));
    const conceptNames = concepts.map((node) => node.label);
    const edges = state.edges.filter((edge) => concepts.some((node) => node.id === edge.source)
      && concepts.some((node) => node.id === edge.target));
    const relationships = edges.slice(0, 6).map((edge) => {
      const from = concepts.find((node) => node.id === edge.source)?.label ?? 'Concept';
      const to = concepts.find((node) => node.id === edge.target)?.label ?? 'Concept';
      return `${from} ${edge.type.replaceAll('_', ' ')} ${to}`;
    });
    const summary = `Demo graph notes for ${selected.map((doc) => doc.filename).join(', ')}. Extracted concepts in this preview include ${conceptNames.slice(0, 8).join(', ') || 'no concepts yet'}.${relationships.length ? ` Recorded connections include ${relationships.join('; ')}.` : ''} This is seeded demo content, not an extraction from your uploaded files.`;
    return jsonResponse({ document_ids: selected.map((doc) => doc.id), summary,
      sources: selected.map((doc) => ({ document_id: doc.id, filename: doc.filename })) });
  }

  if (method === 'POST' && path === '/graph/quiz') {
    if (!hasAuth(request)) return apiError(401, 'UNAUTHORIZED', 'Sign in to continue.');
    const body = await request.json() as { document_ids?: string[]; num_questions?: number };
    const selected = state.documents.filter((doc) => body.document_ids?.includes(doc.id));
    if (!selected.length) return apiError(422, 'VALIDATION_ERROR', 'Select a document first.');
    const source = state.chunks.find((chunk) => selected.some((doc) => doc.id === chunk.document_id));
    if (!source) return jsonResponse({ document_ids: selected.map((doc) => doc.id), questions: [] });
    const count = Math.max(1, Math.min(body.num_questions ?? 5, 20));
    return jsonResponse({ document_ids: selected.map((doc) => doc.id), questions: Array.from({ length: count }, (_, index) => ({
      question: `Demo question ${index + 1}: which topic appears in the selected source material?`,
      options: ['Knowledge graph concepts', 'An unrelated topic', 'No source topic', 'None of the above'],
      correct_answer: 'Knowledge graph concepts',
      explanation: 'This sample answer is provided by seeded demo data and is not generated from an uploaded file.',
      source_id: source.chunk_id,
      page: source.page ?? null,
    })) });
  }

  if (method === 'POST' && path === '/upload') {
    await wait(200);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return apiError(400, 'MISSING_FILE', 'Action needed: attach a document before uploading.');
    }
    const id = `doc-${Date.now()}`;
    const doc: DocumentItem = {
      id,
      filename: file.name,
      status: 'queued',
      size_bytes: file.size,
      page_count: 1,
      node_count: 0,
      chunk_count: 0,
      uploaded_at: new Date().toISOString(),
      summary: null,
    };
    state.documents = [doc, ...state.documents];
    state.pollCounts[id] = 0;
    return jsonResponse(
      { document_id: id, filename: doc.filename, status: doc.status },
      202
    );
  }

  const chunkMatch = path.match(/^\/documents\/([^/]+)\/chunks\/([^/]+)$/);
  if (method === 'GET' && chunkMatch) {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const docId = decodeParam(chunkMatch[1]);
    const chunkId = decodeParam(chunkMatch[2]);
    const chunk = state.chunks.find(
      (c) => c.document_id === docId && c.chunk_id === chunkId
    );
    if (!chunk) {
      return apiError(404, 'NOT_FOUND', 'Source passage not found.');
    }
    return jsonResponse(chunk);
  }

  const relatedMatch = path.match(/^\/documents\/([^/]+)\/related$/);
  if (method === 'GET' && relatedMatch) {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(relatedMatch[1]);
    const others = state.documents.filter((d) => d.id !== id && d.status === 'ready').slice(0, 2);
    return jsonResponse({
      document_id: id,
      related: others.map((doc, idx) => ({
        document_id: doc.id,
        filename: doc.filename,
        shared_concepts: idx === 0 ? ['Dense Embeddings', 'Knowledge Graph'] : ['Grounded Citations'],
        score: idx === 0 ? 0.88 : 0.74,
      })),
    });
  }

  const docMatch = path.match(/^\/documents\/([^/]+)$/);
  if (docMatch) {
    const id = decodeParam(docMatch[1]);
    if (method === 'GET') {
      await wait(120);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      const doc = state.documents.find((d) => d.id === id);
      if (!doc) {
        return apiError(404, 'NOT_FOUND', 'Document not found. It may have been deleted.');
      }
      if (doc.status !== 'ready' && doc.status !== 'failed') {
        const nextCount = (state.pollCounts[id] ?? 0) + 1;
        state.pollCounts[id] = nextCount;
        const nextIdx = Math.min(nextCount, POLL_SEQUENCE.length - 1);
        doc.status = POLL_SEQUENCE[nextIdx] ?? 'ready';
        if (doc.status === 'ready') {
          doc.page_count = 6;
          doc.node_count = 4;
          doc.chunk_count = 12;
          doc.summary = `Processed "${doc.filename}" and linked its concepts into your personal knowledge graph.`;
        }
      }
      return jsonResponse(doc);
    }
    if (method === 'DELETE') {
      await wait(140);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      const before = state.documents.length;
      state.documents = state.documents.filter((d) => d.id !== id);
      if (state.documents.length === before) {
        return apiError(404, 'NOT_FOUND', 'Document not found.');
      }
      return new Response(null, { status: 204 });
    }
  }

  // Graph
  if (method === 'GET' && path === '/graph') {
    await wait(150);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const docId = url.searchParams.get('document_id');
    const docIdsParam = url.searchParams.get('document_ids');
    const topicId = url.searchParams.get('topic_id');
    const type = url.searchParams.get('entity_type') ?? url.searchParams.get('type');
    const center = url.searchParams.get('center');
    const limit = Number(url.searchParams.get('limit') || '200');

    let filteredNodes = [...state.nodes];
    if (topicId) {
      const topic = state.topics.find((t) => t.id === topicId);
      if (topic) {
        const topicDocs = new Set(topic.document_ids);
        filteredNodes = filteredNodes.filter((n) =>
          n.document_ids.some((id) => topicDocs.has(id))
        );
      }
    }
    if (docIdsParam) {
      const wanted = new Set(
        docIdsParam
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      );
      filteredNodes = filteredNodes.filter((n) =>
        n.document_ids.some((id) => wanted.has(id))
      );
    }
    if (docId) {
      filteredNodes = filteredNodes.filter((n) => n.document_ids.includes(docId));
    }
    if (type) {
      filteredNodes = filteredNodes.filter((n) => n.type.toLowerCase() === type.toLowerCase());
    }
    if (center) {
      const keepIds = new Set<string>([center]);
      for (const edge of state.edges) {
        if (edge.source === center) keepIds.add(edge.target);
        if (edge.target === center) keepIds.add(edge.source);
      }
      filteredNodes = state.nodes.filter((n) => keepIds.has(n.id));
    }

    const truncated = filteredNodes.length > limit;
    filteredNodes = filteredNodes.slice(0, limit);
    const idSet = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = state.edges.filter((e) => idSet.has(e.source) && idSet.has(e.target));

    return jsonResponse({
      nodes: filteredNodes,
      edges: filteredEdges,
      truncated,
    });
  }

  if (method === 'POST' && path === '/graph/nodes') {
    await wait(140);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as CreateNodeRequest & {
      name?: string;
      properties?: { description?: string };
    };
    const label = body.label ?? body.name ?? '';
    const description = body.description ?? body.properties?.description;
    if (!label.trim() || !body.type?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Provide both a concept label and a type.');
    }
    const node: GraphNode = {
      id: `n-${Date.now()}`,
      label: label.trim(),
      type: body.type.trim(),
      document_ids: body.document_ids ?? [],
      manual: true,
    };
    state.nodes = [...state.nodes, node];
    if (description?.trim()) {
      state.nodeDescriptions[node.id] = description.trim();
    }
    return jsonResponse(node, 201);
  }

  const explainMatch = path.match(/^\/graph\/nodes\/([^/]+)\/explain$/);
  if (method === 'POST' && explainMatch) {
    await wait(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(explainMatch[1]);
    const node = state.nodes.find((n) => n.id === id);
    if (!node) {
      return apiError(404, 'NOT_FOUND', 'Concept node not found.');
    }
    const related = state.edges
      .filter((e) => e.source === id || e.target === id)
      .map((e) => state.nodes.find((n) => n.id === (e.source === id ? e.target : e.source))?.label)
      .filter((v): v is string => Boolean(v));
    const chunk = state.chunks.find((c) => node.document_ids.includes(c.document_id)) ?? state.chunks[0];
    return jsonResponse({
      node_id: id,
      label: node.label,
      explanation: `${node.label} appears as a ${node.type.toLowerCase()} linking ${node.document_ids.length} document(s) in your library. In your notes, it supports accurate recall by anchoring ideas to directly cited passages.`,
      related_concepts: related,
      sources: chunk
        ? [
            {
              ref: 1,
              document_id: chunk.document_id,
              filename: chunk.filename,
              page: chunk.page,
              chunk_id: chunk.chunk_id,
              passage: chunk.text,
              score: 0.91,
            },
          ]
        : [],
    });
  }

  const nodeMatch = path.match(/^\/graph\/nodes\/([^/]+)$/);
  if (nodeMatch) {
    const id = decodeParam(nodeMatch[1]);
    if (method === 'GET') {
      await wait(120);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      const node = state.nodes.find((n) => n.id === id);
      if (!node) {
        return apiError(404, 'NOT_FOUND', 'Concept node not found.');
      }
      const neighbors = state.edges
        .filter((e) => e.source === id || e.target === id)
        .map((e) => {
          const isOut = e.source === id;
          const other = state.nodes.find((n) => n.id === (isOut ? e.target : e.source));
          if (!other) return null;
          return {
            edge_id: e.id,
            direction: isOut ? ('out' as const) : ('in' as const),
            relation: e.type,
            confidence: e.confidence,
            node: other,
          };
        })
        .filter((v): v is NonNullable<typeof v> => Boolean(v));

      const mentions = state.chunks
        .filter((c) => node.document_ids.includes(c.document_id))
        .slice(0, 2)
        .map((c) => ({
          document_id: c.document_id,
          filename: c.filename,
          page: c.page,
          chunk_id: c.chunk_id,
          passage: c.text,
        }));

      return jsonResponse({
        ...node,
        description:
          state.nodeDescriptions[id] ||
          `Extracted ${node.type.toLowerCase()} referenced across ${node.document_ids.length} document(s).`,
        neighbors,
        mentions,
      });
    }
    if (method === 'PATCH') {
      await wait(140);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      const node = state.nodes.find((n) => n.id === id);
      if (!node) {
        return apiError(404, 'NOT_FOUND', 'Concept node not found.');
      }
      const body = (await request.json()) as UpdateNodeRequest;
      if (body.label !== undefined && body.label.trim()) node.label = body.label.trim();
      if (body.type !== undefined && body.type.trim()) node.type = body.type.trim();
      if (body.description !== undefined) state.nodeDescriptions[id] = body.description.trim();
      return jsonResponse(node);
    }
    if (method === 'DELETE') {
      await wait(140);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      state.nodes = state.nodes.filter((n) => n.id !== id);
      state.edges = state.edges.filter((e) => e.source !== id && e.target !== id);
      return new Response(null, { status: 204 });
    }
  }

  if (method === 'POST' && (path === '/graph/edges' || path === '/graph/relationships')) {
    await wait(140);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as CreateEdgeRequest & {
      properties?: { confidence?: number };
    };
    if (!body.source || !body.target || !body.type?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Choose source, target, and relationship label.');
    }
    if (body.source === body.target) {
      return apiError(400, 'SELF_EDGE', 'Choose two different concepts to connect.');
    }
    const edge: GraphEdge = {
      id: `e-${Date.now()}`,
      source: body.source,
      target: body.target,
      type: body.type.trim(),
      confidence: body.confidence ?? body.properties?.confidence ?? 0.9,
    };
    state.edges = [...state.edges, edge];
    return jsonResponse(edge, 201);
  }

  const edgeMatch = path.match(/^\/graph\/(?:edges|relationships)\/([^/]+)$/);
  if (edgeMatch) {
    const id = decodeParam(edgeMatch[1]);
    if (method === 'PATCH') {
      await wait(120);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      const edge = state.edges.find((e) => e.id === id);
      if (!edge) {
        return apiError(404, 'NOT_FOUND', 'Relationship not found.');
      }
      const body = (await request.json()) as UpdateEdgeRequest & {
        properties?: { confidence?: number };
      };
      if (body.type?.trim()) edge.type = body.type.trim();
      const confidence = body.confidence ?? body.properties?.confidence;
      if (typeof confidence === 'number') edge.confidence = confidence;
      return jsonResponse(edge);
    }
    if (method === 'DELETE') {
      await wait(120);
      if (!hasAuth(request)) {
        return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
      }
      state.edges = state.edges.filter((e) => e.id !== id);
      return new Response(null, { status: 204 });
    }
  }

  if (method === 'GET' && path === '/connections') {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse({ connections: createSeedConnections() });
  }

  // Duplicates
  if (method === 'GET' && path === '/duplicates') {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse({ duplicates: state.duplicates.filter((d) => d.status === 'open') });
  }

  const dupMatch = path.match(/^\/duplicates\/([^/]+)\/resolve$/);
  if (method === 'POST' && dupMatch) {
    await wait(150);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(dupMatch[1]);
    const pair = state.duplicates.find((d) => d.id === id);
    if (!pair) {
      return apiError(404, 'NOT_FOUND', 'Duplicate pair not found.');
    }
    const body = (await request.json()) as ResolveDuplicateRequest;
    pair.status = body.action === 'merge' ? 'merged' : 'dismissed';
    return jsonResponse({
      id,
      status: pair.status,
      kept_node_id: body.action === 'merge' ? pair.node_a.id : null,
    });
  }

  // Topics
  if (method === 'GET' && path === '/topics') {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse({ topics: state.topics });
  }

  const topicSummaryMatch = path.match(/^\/topics\/([^/]+)\/summary$/);
  if (method === 'POST' && topicSummaryMatch) {
    await wait(200);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(topicSummaryMatch[1]);
    const topic = state.topics.find((t) => t.id === id);
    if (!topic) {
      return apiError(404, 'NOT_FOUND', 'Topic not found.');
    }
    topic.summary = `Synthesized summary for "${topic.name}": combines ${topic.node_count} connected concepts across ${topic.document_ids.length} document(s), emphasizing grounded citations and transparent evidence.`;
    topic.updated_at = new Date().toISOString();
    return jsonResponse({
      topic_id: id,
      summary: topic.summary,
      updated_at: topic.updated_at,
    });
  }

  const topicMatch = path.match(/^\/topics\/([^/]+)$/);
  if (method === 'PATCH' && topicMatch) {
    await wait(140);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(topicMatch[1]);
    const topic = state.topics.find((t) => t.id === id);
    if (!topic) {
      return apiError(404, 'NOT_FOUND', 'Topic not found.');
    }
    const body = (await request.json()) as UpdateTopicRequest;
    if (body.name?.trim()) topic.name = body.name.trim();
    if (body.description !== undefined) topic.description = body.description.trim();
    topic.updated_at = new Date().toISOString();
    return jsonResponse(topic);
  }

  // Search
  if (method === 'GET' && path === '/search') {
    await wait(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const q = (url.searchParams.get('q') || '').trim();
    const docId = url.searchParams.get('document_id');
    const k = Number(url.searchParams.get('k') || '10');

    if (!q) {
      return jsonResponse({ query: q, results: [] });
    }

    const terms = q
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    const pool = docId ? state.chunks.filter((c) => c.document_id === docId) : state.chunks;
    const scored = pool
      .map((chunk) => {
        const lower = chunk.text.toLowerCase();
        const hits = terms.filter((t) => lower.includes(t));
        const score = hits.length > 0 ? Math.min(0.97, 0.68 + hits.length * 0.11) : 0.42;
        return { chunk, hits, score };
      })
      .filter((item) => item.hits.length > 0 || pool.length <= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);

    return jsonResponse({
      query: q,
      results: scored.map(({ chunk, hits, score }) => ({
        chunk_id: chunk.chunk_id,
        document_id: chunk.document_id,
        filename: chunk.filename,
        page: chunk.page,
        passage: chunk.text,
        score: Number(score.toFixed(2)),
        highlights: hits.length > 0 ? hits : terms.slice(0, 1),
      })),
    });
  }

  // Chat
  if (method === 'GET' && path === '/chat/sessions') {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return jsonResponse({
      sessions: state.sessions.map((s) => ({
        id: s.id,
        title: s.title,
        message_count: s.messages.length,
        updated_at: s.updated_at,
      })),
    });
  }

  const chatSessionMatch = path.match(/^\/chat\/sessions\/([^/]+)$/);
  if (method === 'GET' && chatSessionMatch) {
    await wait(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = decodeParam(chatSessionMatch[1]);
    const session = state.sessions.find((s) => s.id === id);
    if (!session) {
      return apiError(404, 'NOT_FOUND', 'Chat session not found.');
    }
    return jsonResponse(session);
  }

  if (method === 'POST' && path === '/chat') {
    await wait(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as ChatRequest;
    const question = body.question?.trim() ?? '';
    if (!question) {
      return apiError(422, 'EMPTY_QUESTION', 'Enter a question before sending.');
    }

    const qLower = question.toLowerCase();
    const isUnknown =
      qLower.includes('weather') || qLower.includes('mars') || qLower.includes('recipe');

    const candidateChunks =
      body.document_ids.length > 0
        ? state.chunks.filter((c) => body.document_ids.includes(c.document_id))
        : state.chunks;

    const terms = qLower.split(/\s+/).filter((t) => t.length >= 3);
    const rankedChunks = [...candidateChunks].sort((a, b) => {
      const aHits = terms.filter((t) => a.text.toLowerCase().includes(t)).length;
      const bHits = terms.filter((t) => b.text.toLowerCase().includes(t)).length;
      return bHits - aHits;
    });

    const chosen = rankedChunks.slice(0, 2);
    const sources = isUnknown
      ? []
      : chosen.map((chunk, idx) => ({
          ref: idx + 1,
          document_id: chunk.document_id,
          filename: chunk.filename,
          page: chunk.page,
          chunk_id: chunk.chunk_id,
          passage: chunk.text,
          score: idx === 0 ? 0.93 : 0.85,
        }));

    const contextMatch = question.match(/^\[Context: Node "([^"]+)" \(([^)]+)\)\]\s*/);
    const contextLabel = contextMatch?.[1];
    const contextType = contextMatch?.[2];

    const answer = isUnknown
      ? 'I could not find supporting passages for that question in the selected documents. Try uploading a relevant source or rephrasing your question.'
      : contextLabel
        ? `Focusing on ${contextLabel} (${contextType}): this concept connects your uploaded sources through dense embeddings and verifiable page-level citations [1]. Semantic chunking keeps related context together so relationships around ${contextLabel} stay grounded in your notes [2].`
        : `Based on your uploaded sources, dense embeddings link passages with verifiable page-level citations so every answer stays grounded [1]. Semantic chunking further improves retrieval quality by keeping complete arguments together rather than cutting across thoughts [2].`;

    const nodeIds = isUnknown ? [] : ['n-rag', 'n-embed', 'n-chunk', 'n-citation'];

    let session = body.session_id
      ? state.sessions.find((s) => s.id === body.session_id)
      : undefined;
    if (!session) {
      session = {
        id: `sess-${Date.now()}`,
        title: question.length > 48 ? `${question.slice(0, 48)}…` : question,
        updated_at: new Date().toISOString(),
        messages: [],
      };
      state.sessions = [session, ...state.sessions];
    }

    const now = new Date().toISOString();
    session.updated_at = now;
    session.messages.push(
      { id: `m-u-${Date.now()}`, role: 'user', content: question, created_at: now },
      {
        id: `m-a-${Date.now() + 1}`,
        role: 'assistant',
        content: answer,
        created_at: now,
        found: !isUnknown,
        node_ids: nodeIds,
        sources,
      }
    );

    return jsonResponse({
      session_id: session.id,
      answer,
      found: !isUnknown,
      node_ids: nodeIds,
      sources,
    });
  }

  // Export
  if (method === 'GET' && (path === '/export/graph' || path === '/graph/export')) {
    await wait(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const format = url.searchParams.get('format') || 'json';

    if (format === 'csv') {
      const lines = ['source,relation,target,confidence'];
      for (const e of state.edges) {
        lines.push(`"${e.source}","${e.type}","${e.target}",${e.confidence}`);
      }
      return new Response(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="knovi-ai-graph.csv"',
        },
      });
    }

    if (format === 'graphml') {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<graphml xmlns="http://graphml.graphdrawing.org/xmlns">\n  <graph id="knovi-ai" edgedefault="directed">\n${state.nodes.map((n) => `    <node id="${n.id}" />`).join('\n')}\n${state.edges.map((e) => `    <edge id="${e.id}" source="${e.source}" target="${e.target}" />`).join('\n')}\n  </graph>\n</graphml>`;
      return new Response(xml, {
        headers: {
          'Content-Type': 'application/graphml+xml; charset=utf-8',
          'Content-Disposition': 'attachment; filename="knovi-ai-graph.graphml"',
        },
      });
    }

    return new Response(JSON.stringify({ nodes: state.nodes, edges: state.edges }, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="knovi-ai-graph.json"',
      },
    });
  }

  if (method === 'GET' && path === '/export/summaries') {
    await wait(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const md = [
      '# Knovi-AI Topic Summaries',
      '',
      ...state.topics.map(
        (t) => `## ${t.name}\n\n${t.summary ?? '_Summary not generated yet._'}\n`
      ),
    ].join('\n');
    return new Response(md, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="knovi-ai-summaries.md"',
      },
    });
  }

  return null;
}
