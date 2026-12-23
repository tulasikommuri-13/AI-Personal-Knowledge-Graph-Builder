import { HttpResponse, delay, http } from 'msw';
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

function apiError(status: number, code: string, message: string) {
  return HttpResponse.json({ error: { code, message } }, { status });
}

function hasAuth(request: Request): boolean {
  const header = request.headers.get('Authorization');
  return Boolean(header && header.startsWith('Bearer ') && header.length > 7);
}

const MATCH_PREFIX = '*';

export const handlers = [
  // Health
  http.get(`${MATCH_PREFIX}/health`, async () => {
    await delay(120);
    return HttpResponse.json({ status: 'ok', version: '0.1.0-mock' });
  }),

  // Auth
  http.post(`${MATCH_PREFIX}/auth/login`, async ({ request }) => {
    await delay(280);
    const body = (await request.json()) as Partial<LoginRequest>;
    if (!body.email?.trim() || !body.password?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Enter both your email address and password.');
    }
    state.user = {
      ...state.user,
      email: body.email.trim(),
      name: body.email.split('@')[0]?.replace(/[._-]/g, ' ') || state.user.name,
    };
    return HttpResponse.json({
      access_token: 'mock-jwt-knovi-ai-token',
      token_type: 'bearer',
      user: state.user,
    });
  }),

  http.post(`${MATCH_PREFIX}/auth/register`, async ({ request }) => {
    await delay(300);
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
    return HttpResponse.json(
      {
        access_token: 'mock-jwt-knovi-ai-token',
        token_type: 'bearer',
        user: state.user,
      },
      { status: 201 }
    );
  }),

  http.get(`${MATCH_PREFIX}/auth/me`, async ({ request }) => {
    await delay(120);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json(state.user);
  }),

  // Documents
  http.get(`${MATCH_PREFIX}/documents`, async ({ request }) => {
    await delay(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json({ documents: state.documents });
  }),

  http.post(`${MATCH_PREFIX}/upload`, async ({ request }) => {
    await delay(300);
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
    return HttpResponse.json(
      { document_id: id, filename: doc.filename, status: doc.status },
      { status: 202 }
    );
  }),

  http.get(`${MATCH_PREFIX}/documents/:id`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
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
    return HttpResponse.json(doc);
  }),

  http.delete(`${MATCH_PREFIX}/documents/:id`, async ({ request, params }) => {
    await delay(200);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const before = state.documents.length;
    state.documents = state.documents.filter((d) => d.id !== id);
    if (state.documents.length === before) {
      return apiError(404, 'NOT_FOUND', 'Document not found.');
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${MATCH_PREFIX}/documents/:id/chunks/:chunkId`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const chunk = state.chunks.find(
      (c) => c.document_id === String(params.id) && c.chunk_id === String(params.chunkId)
    );
    if (!chunk) {
      return apiError(404, 'NOT_FOUND', 'Source passage not found.');
    }
    return HttpResponse.json(chunk);
  }),

  http.get(`${MATCH_PREFIX}/documents/:id/related`, async ({ request, params }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const others = state.documents.filter((d) => d.id !== id && d.status === 'ready').slice(0, 2);
    return HttpResponse.json({
      document_id: id,
      related: others.map((doc, idx) => ({
        document_id: doc.id,
        filename: doc.filename,
        shared_concepts: idx === 0 ? ['Dense Embeddings', 'Knowledge Graph'] : ['Grounded Citations'],
        score: idx === 0 ? 0.88 : 0.74,
      })),
    });
  }),

  // Graph
  http.get(`${MATCH_PREFIX}/graph`, async ({ request }) => {
    await delay(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const url = new URL(request.url);
    const docId = url.searchParams.get('document_id');
    const type = url.searchParams.get('type');
    const center = url.searchParams.get('center');
    const limit = Number(url.searchParams.get('limit') || '200');

    let filteredNodes = [...state.nodes];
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

    return HttpResponse.json({
      nodes: filteredNodes,
      edges: filteredEdges,
      truncated,
    });
  }),

  http.get(`${MATCH_PREFIX}/graph/nodes/:id`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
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

    return HttpResponse.json({
      ...node,
      description:
        state.nodeDescriptions[id] ||
        `Extracted ${node.type.toLowerCase()} referenced across ${node.document_ids.length} document(s).`,
      neighbors,
      mentions,
    });
  }),

  http.post(`${MATCH_PREFIX}/graph/nodes`, async ({ request }) => {
    await delay(200);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as CreateNodeRequest;
    if (!body.label?.trim() || !body.type?.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Provide both a concept label and a type.');
    }
    const node: GraphNode = {
      id: `n-${Date.now()}`,
      label: body.label.trim(),
      type: body.type.trim(),
      document_ids: body.document_ids ?? [],
      manual: true,
    };
    state.nodes = [...state.nodes, node];
    if (body.description?.trim()) {
      state.nodeDescriptions[node.id] = body.description.trim();
    }
    return HttpResponse.json(node, { status: 201 });
  }),

  http.patch(`${MATCH_PREFIX}/graph/nodes/:id`, async ({ request, params }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const node = state.nodes.find((n) => n.id === id);
    if (!node) {
      return apiError(404, 'NOT_FOUND', 'Concept node not found.');
    }
    const body = (await request.json()) as UpdateNodeRequest;
    if (body.label !== undefined && body.label.trim()) node.label = body.label.trim();
    if (body.type !== undefined && body.type.trim()) node.type = body.type.trim();
    if (body.description !== undefined) state.nodeDescriptions[id] = body.description.trim();
    return HttpResponse.json(node);
  }),

  http.delete(`${MATCH_PREFIX}/graph/nodes/:id`, async ({ request, params }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    state.nodes = state.nodes.filter((n) => n.id !== id);
    state.edges = state.edges.filter((e) => e.source !== id && e.target !== id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${MATCH_PREFIX}/graph/edges`, async ({ request }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as CreateEdgeRequest;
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
      confidence: body.confidence ?? 0.9,
    };
    state.edges = [...state.edges, edge];
    return HttpResponse.json(edge, { status: 201 });
  }),

  http.patch(`${MATCH_PREFIX}/graph/edges/:id`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const edge = state.edges.find((e) => e.id === id);
    if (!edge) {
      return apiError(404, 'NOT_FOUND', 'Relationship not found.');
    }
    const body = (await request.json()) as UpdateEdgeRequest;
    if (body.type?.trim()) edge.type = body.type.trim();
    if (typeof body.confidence === 'number') edge.confidence = body.confidence;
    return HttpResponse.json(edge);
  }),

  http.delete(`${MATCH_PREFIX}/graph/edges/:id`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    state.edges = state.edges.filter((e) => e.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${MATCH_PREFIX}/graph/nodes/:id/explain`, async ({ request, params }) => {
    await delay(280);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const node = state.nodes.find((n) => n.id === id);
    if (!node) {
      return apiError(404, 'NOT_FOUND', 'Concept node not found.');
    }
    const related = state.edges
      .filter((e) => e.source === id || e.target === id)
      .map((e) => state.nodes.find((n) => n.id === (e.source === id ? e.target : e.source))?.label)
      .filter((v): v is string => Boolean(v));
    const chunk = state.chunks.find((c) => node.document_ids.includes(c.document_id)) ?? state.chunks[0];
    return HttpResponse.json({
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
  }),

  http.get(`${MATCH_PREFIX}/connections`, async ({ request }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json({ connections: createSeedConnections() });
  }),

  // Duplicates
  http.get(`${MATCH_PREFIX}/duplicates`, async ({ request }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json({ duplicates: state.duplicates.filter((d) => d.status === 'open') });
  }),

  http.post(`${MATCH_PREFIX}/duplicates/:id/resolve`, async ({ request, params }) => {
    await delay(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const pair = state.duplicates.find((d) => d.id === id);
    if (!pair) {
      return apiError(404, 'NOT_FOUND', 'Duplicate pair not found.');
    }
    const body = (await request.json()) as ResolveDuplicateRequest;
    pair.status = body.action === 'merge' ? 'merged' : 'dismissed';
    return HttpResponse.json({
      id,
      status: pair.status,
      kept_node_id: body.action === 'merge' ? pair.node_a.id : null,
    });
  }),

  // Topics
  http.get(`${MATCH_PREFIX}/topics`, async ({ request }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json({ topics: state.topics });
  }),

  http.patch(`${MATCH_PREFIX}/topics/:id`, async ({ request, params }) => {
    await delay(180);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const topic = state.topics.find((t) => t.id === id);
    if (!topic) {
      return apiError(404, 'NOT_FOUND', 'Topic not found.');
    }
    const body = (await request.json()) as UpdateTopicRequest;
    if (body.name?.trim()) topic.name = body.name.trim();
    if (body.description !== undefined) topic.description = body.description.trim();
    topic.updated_at = new Date().toISOString();
    return HttpResponse.json(topic);
  }),

  http.post(`${MATCH_PREFIX}/topics/:id/summary`, async ({ request, params }) => {
    await delay(320);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const id = String(params.id);
    const topic = state.topics.find((t) => t.id === id);
    if (!topic) {
      return apiError(404, 'NOT_FOUND', 'Topic not found.');
    }
    topic.summary = `Synthesized summary for "${topic.name}": combines ${topic.node_count} connected concepts across ${topic.document_ids.length} document(s), emphasizing grounded citations and transparent evidence.`;
    topic.updated_at = new Date().toISOString();
    return HttpResponse.json({
      topic_id: id,
      summary: topic.summary,
      updated_at: topic.updated_at,
    });
  }),

  // Search
  http.get(`${MATCH_PREFIX}/search`, async ({ request }) => {
    await delay(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const docId = url.searchParams.get('document_id');
    const k = Number(url.searchParams.get('k') || '10');

    if (!q) {
      return HttpResponse.json({ query: q, results: [] });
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

    return HttpResponse.json({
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
  }),

  // Chat
  http.get(`${MATCH_PREFIX}/chat/sessions`, async ({ request }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    return HttpResponse.json({
      sessions: state.sessions.map((s) => ({
        id: s.id,
        title: s.title,
        message_count: s.messages.length,
        updated_at: s.updated_at,
      })),
    });
  }),

  http.get(`${MATCH_PREFIX}/chat/sessions/:id`, async ({ request, params }) => {
    await delay(160);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const session = state.sessions.find((s) => s.id === String(params.id));
    if (!session) {
      return apiError(404, 'NOT_FOUND', 'Chat session not found.');
    }
    return HttpResponse.json(session);
  }),

  http.post(`${MATCH_PREFIX}/chat`, async ({ request }) => {
    await delay(320);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const body = (await request.json()) as ChatRequest;
    const question = body.question?.trim() ?? '';
    if (!question) {
      return apiError(422, 'EMPTY_QUESTION', 'Enter a question before sending.');
    }

    const qLower = question.toLowerCase();
    const isUnknown = qLower.includes('weather') || qLower.includes('mars') || qLower.includes('recipe');

    const candidateChunks =
      body.document_ids.length > 0
        ? state.chunks.filter((c) => body.document_ids.includes(c.document_id))
        : state.chunks;

    const chosen = candidateChunks.slice(0, 2);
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

    const answer = isUnknown
      ? 'I could not find supporting passages for that question in the selected documents. Try uploading a relevant source or rephrasing your question.'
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

    return HttpResponse.json({
      session_id: session.id,
      answer,
      found: !isUnknown,
      node_ids: nodeIds,
      sources,
    });
  }),

  // Export
  http.get(`${MATCH_PREFIX}/export/graph`, async ({ request }) => {
    await delay(220);
    if (!hasAuth(request)) {
      return apiError(401, 'UNAUTHORIZED', 'Action needed: sign in again to continue.');
    }
    const url = new URL(request.url);
    const format = url.searchParams.get('format') || 'json';

    if (format === 'csv') {
      const lines = ['source,relation,target,confidence'];
      for (const e of state.edges) {
        lines.push(`"${e.source}","${e.type}","${e.target}",${e.confidence}`);
      }
      return new HttpResponse(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="knovi-ai-graph.csv"',
        },
      });
    }

    if (format === 'graphml') {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<graphml xmlns="http://graphml.graphdrawing.org/xmlns">\n  <graph id="knovi-ai" edgedefault="directed">\n${state.nodes.map((n) => `    <node id="${n.id}" />`).join('\n')}\n${state.edges.map((e) => `    <edge id="${e.id}" source="${e.source}" target="${e.target}" />`).join('\n')}\n  </graph>\n</graphml>`;
      return new HttpResponse(xml, {
        headers: {
          'Content-Type': 'application/graphml+xml; charset=utf-8',
          'Content-Disposition': 'attachment; filename="knovi-ai-graph.graphml"',
        },
      });
    }

    return new HttpResponse(JSON.stringify({ nodes: state.nodes, edges: state.edges }, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="knovi-ai-graph.json"',
      },
    });
  }),

  http.get(`${MATCH_PREFIX}/export/summaries`, async ({ request }) => {
    await delay(220);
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
    return new HttpResponse(md, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="knovi-ai-summaries.md"',
      },
    });
  }),
];
