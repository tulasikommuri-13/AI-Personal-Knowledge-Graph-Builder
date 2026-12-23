import type {
  AuthUser,
  ChatSessionDetail,
  ChunkResponse,
  CrossDocumentConnection,
  DocumentItem,
  DuplicatePair,
  TopicItem,
} from '../api/assumedTypes';
import type { DocStatus, GraphEdge, GraphNode } from '../api/types';

export const DEMO_USER: AuthUser = {
  id: 'usr-01',
  name: 'Maya Patel',
  email: 'maya@knovi-ai.example',
  created_at: '2026-10-12T09:15:00Z',
};

export function createSeedDocuments(): DocumentItem[] {
  return [
    {
      id: 'doc-rag',
      filename: 'Retrieval-Augmented-Generation-Notes.pdf',
      status: 'ready',
      size_bytes: 1842310,
      page_count: 14,
      node_count: 8,
      chunk_count: 36,
      uploaded_at: '2026-12-10T11:20:00Z',
      summary:
        'Covers hybrid lexical and dense retrieval, chunk overlap strategies, grounded prompting, and citation verification.',
    },
    {
      id: 'doc-kg',
      filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
      status: 'ready',
      size_bytes: 942110,
      page_count: 9,
      node_count: 7,
      chunk_count: 24,
      uploaded_at: '2026-12-14T15:05:00Z',
      summary:
        'Explains entity extraction pipelines, deduplication heuristics, cross-document linking, and human-in-the-loop editing.',
    },
    {
      id: 'doc-notes',
      filename: 'Memory-Consolidation-Reading-Notes.md',
      status: 'ready',
      size_bytes: 68420,
      page_count: 4,
      node_count: 5,
      chunk_count: 11,
      uploaded_at: '2026-12-18T08:40:00Z',
      summary:
        'Personal notes connecting spaced retrieval, associative memory graphs, and active sense-making in research workflows.',
    },
    {
      id: 'doc-eval',
      filename: 'Citation-Faithfulness-Evaluation.pptx',
      status: 'ready',
      size_bytes: 2510420,
      page_count: 18,
      node_count: 4,
      chunk_count: 19,
      uploaded_at: '2026-12-20T16:12:00Z',
      summary:
        'Slide deck outlining precision, recall, attribution accuracy, and abstention metrics when no source supports a claim.',
    },
  ];
}

export function createSeedNodes(): GraphNode[] {
  return [
    { id: 'n-rag', label: 'Retrieval-Augmented Generation', type: 'Concept', document_ids: ['doc-rag', 'doc-eval'], manual: false },
    { id: 'n-embed', label: 'Dense Embeddings', type: 'Method', document_ids: ['doc-rag', 'doc-kg'], manual: false },
    { id: 'n-chunk', label: 'Semantic Chunking', type: 'Method', document_ids: ['doc-rag'], manual: false },
    { id: 'n-citation', label: 'Grounded Citations', type: 'Concept', document_ids: ['doc-rag', 'doc-eval'], manual: false },
    { id: 'n-kg', label: 'Knowledge Graph', type: 'Concept', document_ids: ['doc-kg', 'doc-notes'], manual: false },
    { id: 'n-entity', label: 'Entity Resolution', type: 'Method', document_ids: ['doc-kg'], manual: false },
    { id: 'n-dedup', label: 'Duplicate Merging', type: 'Method', document_ids: ['doc-kg'], manual: false },
    { id: 'n-graphrag', label: 'GraphRAG', type: 'Concept', document_ids: ['doc-rag', 'doc-kg'], manual: true },
    { id: 'n-memory', label: 'Associative Memory', type: 'Theory', document_ids: ['doc-notes', 'doc-kg'], manual: false },
    { id: 'n-spaced', label: 'Spaced Retrieval', type: 'Practice', document_ids: ['doc-notes'], manual: false },
    { id: 'n-abstain', label: 'Abstention Policy', type: 'Metric', document_ids: ['doc-eval'], manual: false },
    { id: 'n-faithful', label: 'Faithfulness Score', type: 'Metric', document_ids: ['doc-eval', 'doc-rag'], manual: false },
  ];
}

export function createSeedEdges(): GraphEdge[] {
  return [
    { id: 'e-1', source: 'n-rag', target: 'n-embed', type: 'uses', confidence: 0.94 },
    { id: 'e-2', source: 'n-rag', target: 'n-chunk', type: 'depends_on', confidence: 0.91 },
    { id: 'e-3', source: 'n-rag', target: 'n-citation', type: 'produces', confidence: 0.89 },
    { id: 'e-4', source: 'n-graphrag', target: 'n-rag', type: 'extends', confidence: 0.93 },
    { id: 'e-5', source: 'n-graphrag', target: 'n-kg', type: 'extends', confidence: 0.95 },
    { id: 'e-6', source: 'n-kg', target: 'n-entity', type: 'requires', confidence: 0.88 },
    { id: 'e-7', source: 'n-entity', target: 'n-dedup', type: 'enables', confidence: 0.86 },
    { id: 'e-8', source: 'n-entity', target: 'n-embed', type: 'uses', confidence: 0.79 },
    { id: 'e-9', source: 'n-kg', target: 'n-memory', type: 'models', confidence: 0.82 },
    { id: 'e-10', source: 'n-spaced', target: 'n-memory', type: 'strengthens', confidence: 0.87 },
    { id: 'e-11', source: 'n-faithful', target: 'n-citation', type: 'evaluates', confidence: 0.92 },
    { id: 'e-12', source: 'n-abstain', target: 'n-faithful', type: 'protects', confidence: 0.84 },
    { id: 'e-13', source: 'n-chunk', target: 'n-embed', type: 'feeds', confidence: 0.9 },
  ];
}

export function createSeedChunks(): ChunkResponse[] {
  return [
    {
      chunk_id: 'chk-rag-01',
      document_id: 'doc-rag',
      filename: 'Retrieval-Augmented-Generation-Notes.pdf',
      page: 3,
      text: 'Retrieval-Augmented Generation pairs dense embeddings with source-grounded prompts so every factual claim can point directly back to a verifiable passage and page number.',
    },
    {
      chunk_id: 'chk-rag-02',
      document_id: 'doc-rag',
      filename: 'Retrieval-Augmented-Generation-Notes.pdf',
      page: 7,
      text: 'Semantic chunking keeps coherent arguments intact instead of slicing sentences mid-thought, raising top-k retrieval precision by over 18% in personal note collections.',
    },
    {
      chunk_id: 'chk-kg-01',
      document_id: 'doc-kg',
      filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
      page: 4,
      text: 'Entity resolution compares surface strings, aliases, and dense embeddings across documents to surface likely duplicates for human review before merging.',
    },
    {
      chunk_id: 'chk-kg-02',
      document_id: 'doc-kg',
      filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
      page: 6,
      text: 'Linking a personal knowledge graph with retrieval turns isolated excerpts into a connected map where cross-document concepts become immediately visible.',
    },
    {
      chunk_id: 'chk-notes-01',
      document_id: 'doc-notes',
      filename: 'Memory-Consolidation-Reading-Notes.md',
      page: 2,
      text: 'Human associative memory works less like a file cabinet and more like a weighted graph where spaced retrieval reinforces meaningful bridges between ideas.',
    },
    {
      chunk_id: 'chk-eval-01',
      document_id: 'doc-eval',
      filename: 'Citation-Faithfulness-Evaluation.pptx',
      page: 11,
      text: 'A trustworthy assistant enforces an abstention policy: when retrieved passages lack sufficient evidence, it clearly says the answer was not found rather than guessing.',
    },
  ];
}

export function createSeedTopics(): TopicItem[] {
  return [
    {
      id: 'top-retrieval',
      name: 'Retrieval & Chunking',
      description: 'How documents are split, embedded, and matched by meaning.',
      node_count: 4,
      document_ids: ['doc-rag', 'doc-kg'],
      summary:
        'Effective retrieval balances coherent semantic chunking with dense embeddings so relevant passages surface accurately across heterogeneous personal files.',
      updated_at: '2026-12-20T09:10:00Z',
    },
    {
      id: 'top-graph',
      name: 'Graph Modeling & Resolution',
      description: 'Entity extraction, deduplication, and cross-document relationships.',
      node_count: 4,
      document_ids: ['doc-kg', 'doc-rag'],
      summary:
        'Knowledge graphs unify concepts extracted from multiple documents. Human-reviewed entity resolution prevents duplicate nodes from fragmenting connections.',
      updated_at: '2026-12-20T12:30:00Z',
    },
    {
      id: 'top-cognition',
      name: 'Memory & Sense-Making',
      description: 'Associative memory theories and spaced retrieval habits.',
      node_count: 2,
      document_ids: ['doc-notes', 'doc-kg'],
      summary:
        'Mirroring associative memory, connected concept maps help researchers revisit ideas deliberately and uncover non-obvious links over time.',
      updated_at: '2026-12-19T18:05:00Z',
    },
    {
      id: 'top-eval',
      name: 'Trust & Citation Quality',
      description: 'Measuring faithfulness and handling missing evidence honestly.',
      node_count: 2,
      document_ids: ['doc-eval', 'doc-rag'],
      summary: null,
      updated_at: '2026-12-21T08:15:00Z',
    },
  ];
}

export function createSeedDuplicates(): DuplicatePair[] {
  return [
    {
      id: 'dup-01',
      confidence: 0.91,
      reason: 'High embedding similarity (0.91) and overlapping source documents.',
      node_a: {
        id: 'n-rag',
        label: 'Retrieval-Augmented Generation',
        type: 'Concept',
        document_ids: ['doc-rag', 'doc-eval'],
        manual: false,
        mention_count: 14,
      },
      node_b: {
        id: 'n-rag-dup',
        label: 'RAG Pipeline',
        type: 'Concept',
        document_ids: ['doc-rag'],
        manual: false,
        mention_count: 4,
      },
      status: 'open',
    },
    {
      id: 'dup-02',
      confidence: 0.84,
      reason: 'Shared alias across notes and architecture draft.',
      node_a: {
        id: 'n-entity',
        label: 'Entity Resolution',
        type: 'Method',
        document_ids: ['doc-kg'],
        manual: false,
        mention_count: 9,
      },
      node_b: {
        id: 'n-dedup',
        label: 'Duplicate Merging',
        type: 'Method',
        document_ids: ['doc-kg'],
        manual: false,
        mention_count: 5,
      },
      status: 'open',
    },
  ];
}

export function createSeedConnections(): CrossDocumentConnection[] {
  return [
    {
      id: 'conn-01',
      concept_id: 'n-embed',
      concept_label: 'Dense Embeddings',
      concept_type: 'Method',
      document_a: { id: 'doc-rag', filename: 'Retrieval-Augmented-Generation-Notes.pdf' },
      document_b: {
        id: 'doc-kg',
        filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
      },
      strength: 0.92,
      summary: 'Both documents rely on dense vector similarity to match related text and concepts.',
    },
    {
      id: 'conn-02',
      concept_id: 'n-citation',
      concept_label: 'Grounded Citations',
      concept_type: 'Concept',
      document_a: { id: 'doc-rag', filename: 'Retrieval-Augmented-Generation-Notes.pdf' },
      document_b: { id: 'doc-eval', filename: 'Citation-Faithfulness-Evaluation.pptx' },
      strength: 0.89,
      summary: 'Evaluation slides score the exact page-level citations proposed in the RAG notes.',
    },
    {
      id: 'conn-03',
      concept_id: 'n-memory',
      concept_label: 'Associative Memory',
      concept_type: 'Theory',
      document_a: { id: 'doc-notes', filename: 'Memory-Consolidation-Reading-Notes.md' },
      document_b: {
        id: 'doc-kg',
        filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
      },
      strength: 0.81,
      summary: 'Reading notes connect human recall networks directly to digital knowledge graph design.',
    },
  ];
}

export function createSeedChatSessions(): ChatSessionDetail[] {
  return [
    {
      id: 'sess-01',
      title: 'How do embeddings connect my documents?',
      updated_at: '2026-12-21T10:25:00Z',
      messages: [
        {
          id: 'm-1',
          role: 'user',
          content: 'How do dense embeddings connect my RAG notes and graph architecture?',
          created_at: '2026-12-21T10:24:00Z',
        },
        {
          id: 'm-2',
          role: 'assistant',
          content:
            'Dense embeddings serve two connected roles across your library. First, they retrieve semantically coherent passages during question answering so answers stay tied to verifiable pages [1]. Second, they compare entity names and aliases across separate documents to flag duplicate concepts for human review before merging [2].',
          created_at: '2026-12-21T10:25:00Z',
          found: true,
          node_ids: ['n-embed', 'n-rag', 'n-entity'],
          sources: [
            {
              ref: 1,
              document_id: 'doc-rag',
              filename: 'Retrieval-Augmented-Generation-Notes.pdf',
              page: 3,
              chunk_id: 'chk-rag-01',
              passage:
                'Retrieval-Augmented Generation pairs dense embeddings with source-grounded prompts so every factual claim can point directly back to a verifiable passage and page number.',
              score: 0.94,
            },
            {
              ref: 2,
              document_id: 'doc-kg',
              filename: 'Personal-Knowledge-Graphs-and-Entity-Resolution-Architecture.docx',
              page: 4,
              chunk_id: 'chk-kg-01',
              passage:
                'Entity resolution compares surface strings, aliases, and dense embeddings across documents to surface likely duplicates for human review before merging.',
              score: 0.89,
            },
          ],
        },
      ],
    },
  ];
}

export const POLL_SEQUENCE: DocStatus[] = [
  'queued',
  'parsing',
  'extracting',
  'embedding',
  'graphing',
  'ready',
];
