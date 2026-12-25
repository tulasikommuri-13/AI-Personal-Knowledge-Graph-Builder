import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link2, MessageSquare, Plus } from 'lucide-react';
import type {
  CrossDocumentConnection,
  DocumentItem,
  GraphNodeDetail,
  NodeExplainResponse,
  TopicItem,
} from '../../api/assumedTypes';
import { AppApiError, isDemoMode } from '../../api/client';
import { api } from '../../api/endpoints';
import type { GraphEdge, GraphNode } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  SuccessBanner,
} from '../../components/ui/Feedback';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { useChatConversation } from '../../hooks/useChatConversation';
import { useToast } from '../../hooks/useToast';
import { buildVisibleMindMap, ROOT_NODE_ID } from './graphModel';
import type { HierarchyGraphNode } from './graphModel';
import { DocumentUploadPanel } from './components/DocumentUploadPanel';
import { IntegratedChatPanel } from './components/IntegratedChatPanel';
import { KnowledgeGraphCanvas } from './components/KnowledgeGraphCanvas';
import { NodeDetailsPanel } from './components/NodeDetailsPanel';
import { GraphLearningPanel } from './components/GraphLearningPanel';
import type { GraphViewMode } from './components/GraphToolbar';

export function GraphExplorerPage() {
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightParam = searchParams.get('highlight') || '';
  const initialDocFilter = searchParams.get('document_id') || '';
  const initialTopicFilter = searchParams.get('topic_id') || '';

  const highlightedIds = useMemo(
    () =>
      new Set(
        highlightParam
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      ),
    [highlightParam]
  );

  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [connections, setConnections] = useState<CrossDocumentConnection[]>([]);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(initialDocFilter ? [initialDocFilter] : []);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set([ROOT_NODE_ID, ...(initialDocFilter ? [`doc:${initialDocFilter}`] : [])])
  );
  const [showAllEntities, setShowAllEntities] = useState(false);
  const [conceptSearch, setConceptSearch] = useState('');
  const [searchHighlightIds, setSearchHighlightIds] = useState<Set<string>>(new Set());
  const [connectionHighlightIds, setConnectionHighlightIds] = useState<Set<string>>(new Set());
  const [connectionHighlightEdgeIds, setConnectionHighlightEdgeIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<GraphViewMode>('embedded');
  const [generating, setGenerating] = useState(false);
  const [graphSummary, setGraphSummary] = useState<string | null>(null);
  const [summarySources, setSummarySources] = useState<{ document_id: string; filename: string }[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [docFilter, setDocFilter] = useState(initialDocFilter);
  const [topicFilter, setTopicFilter] = useState(initialTopicFilter);
  const [typeFilter, setTypeFilter] = useState('');
  const [centerNodeId, setCenterNodeId] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [nodeDetail, setNodeDetail] = useState<GraphNodeDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [explanation, setExplanation] = useState<NodeExplainResponse | null>(null);
  const [explaining, setExplaining] = useState(false);

  const [showConnections, setShowConnections] = useState(false);
  const [chatPanelOpen, setChatPanelOpen] = useState(true);
  const [useSelectedNodeContext, setUseSelectedNodeContext] = useState(true);
  const [confirmDeleteNodeOpen, setConfirmDeleteNodeOpen] = useState(false);
  const [deletingNode, setDeletingNode] = useState(false);
  const [deleteEdgeTarget, setDeleteEdgeTarget] = useState<{ id: string; label: string } | null>(null);
  const [deletingEdge, setDeletingEdge] = useState(false);

  const {
    messages: chatMessages,
    selectedSource: chatSelectedSource,
    sending: chatSending,
    error: chatError,
    setSelectedSource: setChatSelectedSource,
    resetConversation: resetGraphChat,
    sendQuestion: sendGraphQuestion,
  } = useChatConversation();

  // Add / edit node dialog
  const [nodeDialogMode, setNodeDialogMode] = useState<'create' | 'edit' | null>(null);
  const [nodeLabel, setNodeLabel] = useState('');
  const [nodeType, setNodeType] = useState('Concept');
  const [nodeDescription, setNodeDescription] = useState('');
  const [nodeFormError, setNodeFormError] = useState<string | null>(null);
  const [savingNode, setSavingNode] = useState(false);

  // Add / edit edge dialog
  const [edgeDialogMode, setEdgeDialogMode] = useState<'create' | 'edit' | null>(null);
  const [editingEdge, setEditingEdge] = useState<GraphEdge | null>(null);
  const [edgeSource, setEdgeSource] = useState('');
  const [edgeTarget, setEdgeTarget] = useState('');
  const [edgeType, setEdgeType] = useState('related_to');
  const [edgeConfidence, setEdgeConfidence] = useState('0.9');
  const [edgeFormError, setEdgeFormError] = useState<string | null>(null);
  const [savingEdge, setSavingEdge] = useState(false);

  const loadGraph = useCallback(async (documentIdsOverride?: string[]): Promise<boolean> => {
    setLoading(true);
    setError(null);
    try {
      const documentIds = documentIdsOverride ?? (selectedDocIds.length > 0 ? selectedDocIds : docFilter ? [docFilter] : []);
      const graphQueries = documentIds.length > 0
        ? documentIds.map((documentId) => api.getGraph({
            topic_id: topicFilter || undefined,
            document_id: documentId,
            type: typeFilter || undefined,
            center: centerNodeId || undefined,
            depth: centerNodeId ? 1 : undefined,
            limit: 200,
          }))
        : [api.getGraph({
            topic_id: topicFilter || undefined,
            type: typeFilter || undefined,
            center: centerNodeId || undefined,
            depth: centerNodeId ? 1 : undefined,
            limit: 200,
          })];
      const [graphResults, docsRes, connRes, topicsRes] = await Promise.all([
        Promise.all(graphQueries),
        api.listDocuments(),
        api.getConnections(),
        api.getTopics(),
      ]);
      setGraphNodes(Array.from(new Map(graphResults.flatMap((result) => result.nodes).map((node) => [node.id, node])).values()));
      setGraphEdges(Array.from(new Map(graphResults.flatMap((result) => result.edges).map((edge) => [edge.id, edge])).values()));
      setTruncated(graphResults.some((result) => result.truncated));
      setDocuments(docsRes.documents);
      setConnections(connRes.connections);
      setTopics(topicsRes.topics);
      return true;
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load your knowledge graph. Try again.'
      );
      return false;
    } finally {
      setLoading(false);
    }
  }, [centerNodeId, docFilter, selectedDocIds, topicFilter, typeFilter]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const loadNodeDetail = useCallback(async (id: string) => {
    setSelectedNodeId(id);
    setUseSelectedNodeContext(true);
    setDetailLoading(true);
    setDetailError(null);
    setExplanation(null);
    try {
      const detail = await api.getNode(id);
      setNodeDetail(detail);
    } catch (err) {
      setDetailError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load concept details. Try again.'
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const hierarchy = useMemo(
    () => buildVisibleMindMap({
      documents,
      selectedDocIds,
      topics,
      entities: graphNodes,
      edges: graphEdges,
      expandedIds,
      showAllEntities,
    }),
    [documents, selectedDocIds, topics, graphNodes, graphEdges, expandedIds, showAllEntities]
  );
  const combinedHighlightedIds = useMemo(
    () =>
      new Set([
        ...highlightedIds,
        ...searchHighlightIds,
        ...connectionHighlightIds,
      ]),
    [highlightedIds, searchHighlightIds, connectionHighlightIds]
  );
  const searchMatches = useMemo(() => {
    const query = conceptSearch.trim().toLowerCase();
    if (!query) return [];
    return graphNodes
      .filter((node) =>
        node.label.toLowerCase().includes(query)
        || node.aliases?.some((alias) => alias.toLowerCase().includes(query))
      )
      .slice(0, 8);
  }, [conceptSearch, graphNodes]);
  const selectedHierarchyNode = hierarchy.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const availableTypes = useMemo(
    () => Array.from(new Set(graphNodes.map((n) => n.type))).sort(),
    [graphNodes]
  );
  const handleHierarchyNodeClick = (node: HierarchyGraphNode) => {
    setSelectedNodeId(node.id);
    setUseSelectedNodeContext(true);
    if (node.kind === 'entity') void loadNodeDetail(node.id);
    else {
      setNodeDetail(null);
      setDetailError(null);
    }
  };
  const toggleExpanded = (nodeId: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };
  const expandAll = () => setExpandedIds(new Set(hierarchy.allExpandableIds));
  const collapseAll = () => setExpandedIds(new Set());
  const resetLayout = () =>
    setExpandedIds(new Set([
      ROOT_NODE_ID,
      ...selectedDocIds.map((id) => `doc:${id}`),
    ]));
  const updateDocuments = async () => {
    const result = await api.listDocuments();
    setDocuments(result.documents);
    return result.documents;
  };
  const selectDocuments = (ids: string[]) => {
    setSelectedDocIds(ids);
    setExpandedIds(new Set([ROOT_NODE_ID, ...ids.map((id) => `doc:${id}`)]));
    setGraphSummary(null);
    setSummarySources([]);
    setSummaryError(null);
  };
  const generateGraphForDocuments = async (ids: string[]) => {
    setGenerating(true);
    setSelectedDocIds(ids);
    setExpandedIds(new Set([ROOT_NODE_ID, ...ids.map((id) => `doc:${id}`)]));
    setDocFilter('');
    setCenterNodeId('');
    setGraphSummary(null);
    setSummarySources([]);
    setSummaryError(null);
    setSummaryLoading(true);
    try {
      const loaded = await loadGraph(ids);
      setExpandedIds(new Set([ROOT_NODE_ID]));
      if (loaded) {
        try {
          const result = await api.generateGraphSummary(ids);
          setGraphSummary(result.summary);
          setSummarySources(result.sources);
        } catch (err) {
          setSummaryError(err instanceof AppApiError ? err.message : 'Could not generate graph notes from these documents.');
        }
      }
    } finally {
      setGenerating(false);
      setSummaryLoading(false);
    }
  };

  const generateGraphSummary = async () => {
    if (!selectedDocIds.length || summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const result = await api.generateGraphSummary(selectedDocIds);
      setGraphSummary(result.summary);
      setSummarySources(result.sources);
    } catch (err) {
      setSummaryError(err instanceof AppApiError ? err.message : 'Could not generate graph notes from these documents.');
    } finally {
      setSummaryLoading(false);
    }
  };
  const openCreateNode = () => {
    setNodeLabel('');
    setNodeType('Concept');
    setNodeDescription('');
    setNodeFormError(null);
    setNodeDialogMode('create');
  };

  const openEditNode = () => {
    if (!nodeDetail) return;
    setNodeLabel(nodeDetail.label);
    setNodeType(nodeDetail.type);
    setNodeDescription(nodeDetail.description ?? '');
    setNodeFormError(null);
    setNodeDialogMode('edit');
  };

  const submitNode = async (event: FormEvent) => {
    event.preventDefault();
    if (!nodeLabel.trim() || !nodeType.trim()) {
      setNodeFormError('Action needed: enter both a concept label and a type.');
      return;
    }
    setSavingNode(true);
    setNodeFormError(null);
    try {
      if (nodeDialogMode === 'create') {
        const created = await api.createNode({
          label: nodeLabel.trim(),
          type: nodeType.trim(),
          description: nodeDescription.trim() || undefined,
        });
        setStatusMessage(`Added concept "${created.label}".`);
        notify(`Added concept "${created.label}".`, 'success');
        setNodeDialogMode(null);
        await loadGraph();
        await loadNodeDetail(created.id);
      } else if (nodeDialogMode === 'edit' && nodeDetail) {
        const updated = await api.updateNode(nodeDetail.id, {
          label: nodeLabel.trim(),
          type: nodeType.trim(),
          description: nodeDescription.trim() || undefined,
        });
        setStatusMessage(`Updated concept "${updated.label}".`);
        notify(`Updated concept "${updated.label}".`, 'success');
        setNodeDialogMode(null);
        await loadGraph();
        await loadNodeDetail(updated.id);
      }
    } catch (err) {
      setNodeFormError(
        err instanceof AppApiError ? err.message : 'Action needed: could not save concept.'
      );
    } finally {
      setSavingNode(false);
    }
  };

  const handleDeleteNode = async () => {
    if (!nodeDetail) return;
    setDeletingNode(true);
    try {
      await api.deleteNode(nodeDetail.id);
      setStatusMessage(`Deleted concept "${nodeDetail.label}".`);
      notify(`Deleted concept "${nodeDetail.label}".`, 'success');
      setSelectedNodeId(null);
      setNodeDetail(null);
      setConfirmDeleteNodeOpen(false);
      if (centerNodeId === nodeDetail.id) setCenterNodeId('');
      await loadGraph();
    } catch (err) {
      notify(
        err instanceof AppApiError ? err.message : 'Action needed: could not delete concept.',
        'action'
      );
    } finally {
      setDeletingNode(false);
    }
  };

  const openCreateEdge = () => {
    setEditingEdge(null);
    setEdgeSource(selectedNodeId || graphNodes[0]?.id || '');
    setEdgeTarget(graphNodes.find((n) => n.id !== (selectedNodeId || graphNodes[0]?.id))?.id || '');
    setEdgeType('related_to');
    setEdgeConfidence('0.9');
    setEdgeFormError(null);
    setEdgeDialogMode('create');
  };

  const openEditEdge = (edge: GraphEdge) => {
    setEditingEdge(edge);
    setEdgeSource(edge.source);
    setEdgeTarget(edge.target);
    setEdgeType(edge.type);
    setEdgeConfidence(String(edge.confidence ?? 0.9));
    setEdgeFormError(null);
    setEdgeDialogMode('edit');
  };

  const submitEdge = async (event: FormEvent) => {
    event.preventDefault();
    const confidence = Number(edgeConfidence);
    if (!edgeType.trim()) {
      setEdgeFormError('Action needed: enter a relationship type.');
      return;
    }
    if (Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
      setEdgeFormError('Action needed: confidence must be a number between 0 and 1.');
      return;
    }
    if (edgeDialogMode === 'create' && (!edgeSource || !edgeTarget || edgeSource === edgeTarget)) {
      setEdgeFormError('Action needed: choose two different concepts to connect.');
      return;
    }

    setSavingEdge(true);
    setEdgeFormError(null);
    try {
      if (edgeDialogMode === 'create') {
        await api.createEdge({
          source: edgeSource,
          target: edgeTarget,
          type: edgeType.trim(),
          confidence,
        });
        setStatusMessage(`Added "${edgeType.trim()}" connection.`);
        notify(`Added "${edgeType.trim()}" connection.`, 'success');
      } else if (edgeDialogMode === 'edit' && editingEdge) {
        await api.updateEdge(editingEdge.id, {
          type: edgeType.trim(),
          confidence,
        });
        setStatusMessage(`Updated connection to "${edgeType.trim()}".`);
        notify(`Updated connection to "${edgeType.trim()}".`, 'success');
      }
      setEdgeDialogMode(null);
      await loadGraph();
      if (selectedNodeId) await loadNodeDetail(selectedNodeId);
    } catch (err) {
      setEdgeFormError(
        err instanceof AppApiError ? err.message : 'Action needed: could not save connection.'
      );
    } finally {
      setSavingEdge(false);
    }
  };

  const handleDeleteEdge = async (edgeId: string) => {
    setDeletingEdge(true);
    try {
      await api.deleteEdge(edgeId);
      setStatusMessage('Removed connection.');
      notify('Removed connection.', 'success');
      setDeleteEdgeTarget(null);
      await loadGraph();
      if (selectedNodeId) await loadNodeDetail(selectedNodeId);
    } catch (err) {
      notify(
        err instanceof AppApiError ? err.message : 'Action needed: could not remove connection.',
        'action'
      );
    } finally {
      setDeletingEdge(false);
    }
  };

  const handleGraphChatSend = async (trimmedQuestion: string): Promise<boolean> => {
    const contextNode = useSelectedNodeContext ? nodeDetail : null;
    const contextPrefix = contextNode
      ? `[Context: Node "${contextNode.label}" (${contextNode.type})]`
      : undefined;
    const scopedDocs =
      contextNode && contextNode.document_ids.length > 0
        ? contextNode.document_ids
      : selectedDocIds.length > 0
        ? selectedDocIds
        : docFilter ? [docFilter] : [];

    return sendGraphQuestion({
      question: trimmedQuestion,
      documentIds: scopedDocs,
      nodeIds: contextNode ? [contextNode.id] : [],
      contextPrefix,
    });
  };

  const handleExplainNode = async (depth: 'brief' | 'deep' = 'brief') => {
    if (!nodeDetail) return;
    setExplaining(true);
    try {
      const res = await api.explainNode(nodeDetail.id, depth);
      setExplanation(res);
    } catch (err) {
      notify(
        err instanceof AppApiError ? err.message : 'Action needed: could not explain this concept.',
        'action'
      );
    } finally {
      setExplaining(false);
    }
  };

  const handleShowConnections = () => {
    if (!nodeDetail) return;
    const neighborIds = nodeDetail.neighbors?.map((item) => item.node.id) ?? [];
    const edgeIds = nodeDetail.neighbors?.map((item) => item.edge_id) ?? [];
    setConnectionHighlightIds(new Set([nodeDetail.id, ...neighborIds]));
    setConnectionHighlightEdgeIds(new Set(edgeIds));
    setStatusMessage(`Showing ${neighborIds.length} direct connection(s) for ${nodeDetail.label}.`);
  };

  const handleSearchSelect = (node: GraphNode) => {
    setShowAllEntities(true);
    setConceptSearch('');
    setSearchHighlightIds(new Set([node.id]));
    setSelectedNodeId(node.id);
    setUseSelectedNodeContext(true);
    void loadNodeDetail(node.id);
  };

  const graphChatPanel = (
    <IntegratedChatPanel
      className="h-[580px] min-h-0"
      messages={chatMessages}
      sending={chatSending}
      error={chatError}
      selectedSource={chatSelectedSource}
      onSelectSource={setChatSelectedSource}
      onSend={handleGraphChatSend}
      onClearChat={resetGraphChat}
      contextLabel={nodeDetail && useSelectedNodeContext ? `${nodeDetail.label} (${nodeDetail.type})` : null}
      onClearContext={() => setUseSelectedNodeContext(false)}
      footerMeta={nodeDetail && useSelectedNodeContext ? `Scoped to ${nodeDetail.label}` : `${hierarchy.nodes.length} visible graph nodes`}
      placeholder={nodeDetail && useSelectedNodeContext ? `Ask about "${nodeDetail.label}" and its connections…` : 'Ask about concepts, entities, or relationships…'}
    />
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Graph Explorer</h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Pan and zoom to inspect concepts extracted from your documents. Select any node to view
          citations, expand its neighbors, explain it, or edit connections.
        </p>
      </header>

      {statusMessage ? <SuccessBanner message={statusMessage} /> : null}
      {isDemoMode() ? (
        <div role="status" className="surface-soft px-4 py-3 text-[14px] text-blue-800">
          Demo mode: graph, document, topic, connection, and chat responses use mock data.
        </div>
      ) : null}
      {truncated ? (
        <div role="status" className="surface-soft px-4 py-3 text-[14px] font-medium text-blue-900">
          Showing the first <span className="font-mono-num">200</span> nodes. Apply a document or
          type filter to narrow the view.
        </div>
      ) : null}
      {highlightedIds.size > 0 ? (
        <div role="status" className="surface-soft px-4 py-3 text-[14px] font-medium text-blue-900">
          Highlighting <span className="font-mono-num">{highlightedIds.size}</span> concept(s) cited
          in your latest chat answer.
        </div>
      ) : null}
      {topicFilter ? (
        <div
          role="status"
          className="surface-soft flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px] font-medium text-blue-900"
        >
          <span>Showing concepts linked to the selected topic.</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setTopicFilter('');
              const next = new URLSearchParams(searchParams);
              next.delete('topic_id');
              setSearchParams(next, { replace: true });
            }}
          >
            Show all topics
          </Button>
        </div>
      ) : null}

      {/* Controls toolbar aligned on the left edge */}
      <Card className="p-4">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:max-w-3xl lg:grid-cols-3">
            <SelectField
              id="graph-doc-filter"
              label="Filter by document"
              value={docFilter}
              onChange={(event) => {
                setDocFilter(event.target.value);
                setSelectedDocIds(event.target.value ? [event.target.value] : []);
                setExpandedIds(new Set([
                  ROOT_NODE_ID,
                  ...(event.target.value ? [`doc:${event.target.value}`] : []),
                ]));
                setCenterNodeId('');
              }}
            >
              <option value="">All documents</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </SelectField>

            <div className="relative">
              <TextField
                id="graph-concept-search"
                label="Search concepts"
                value={conceptSearch}
                onChange={(event) => setConceptSearch(event.target.value)}
                placeholder="Find a concept…"
              />
              {searchMatches.length > 0 ? (
                <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-control border border-blue-200 bg-white p-1 shadow-lift">
                  {searchMatches.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => handleSearchSelect(node)}
                      className="flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-[14px] text-blue-900 hover:bg-blue-50"
                    >
                      <span className="font-semibold">{node.label}</span>
                      <span className="text-[12px] text-blue-700">{node.type}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <SelectField
              id="graph-type-filter"
              label="Filter by type"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
            >
              <option value="">All concept types</option>
              {availableTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowAllEntities((prev) => !prev)}
            >
              {showAllEntities ? 'Show top concepts' : 'Expand graph'}
            </Button>
            {centerNodeId ? (
              <Button variant="outline" size="sm" onClick={() => setCenterNodeId('')}>
                Reset focus
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setShowConnections((prev) => !prev)}>
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>Connections</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openCreateEdge} disabled={graphNodes.length < 2}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add edge</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateNode}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add node</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="lg:hidden"
              onClick={() => setChatPanelOpen((prev) => !prev)}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>{chatPanelOpen ? 'Hide AI Chat' : 'Show AI Chat'}</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Cross-document connections */}
      {showConnections ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold text-blue-900">Cross-document connections</h2>
            <Button variant="ghost" size="sm" onClick={() => setShowConnections(false)}>
              Hide
            </Button>
          </div>
          {connections.length === 0 ? (
            <p className="mt-2 text-[15px] text-blue-800">
              No cross-document bridges found yet. Upload more documents to link concepts.
            </p>
          ) : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {connections.map((conn) => (
                <div key={conn.id} className="surface-soft flex flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => loadNodeDetail(conn.concept_id)}
                      className="text-left text-[16px] font-semibold text-blue-900 underline decoration-blue-300 underline-offset-4 hover:text-blue-600"
                    >
                      {conn.concept_label}
                    </button>
                    <span className="font-mono-num text-[14px] text-blue-700">
                      {conn.strength.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[14px] text-blue-800">{conn.summary}</p>
                  <p className="wrap-anywhere text-[14px] text-blue-700">
                    Links {conn.document_a.filename} ↔ {conn.document_b.filename}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      <DocumentUploadPanel
        documents={documents}
        selectedDocIds={selectedDocIds}
        onToggleDoc={(id) => selectDocuments(selectedDocIds.includes(id) ? selectedDocIds.filter((item) => item !== id) : [...selectedDocIds, id])}
        onSelectAll={selectDocuments}
        onDocumentsUpdated={updateDocuments}
        onGenerateGraph={generateGraphForDocuments}
        generating={generating}
      />
      <GraphLearningPanel
        documentIds={selectedDocIds}
        summary={graphSummary}
        summarySources={summarySources}
        summaryLoading={summaryLoading}
        summaryError={summaryError}
        onGenerateSummary={() => void generateGraphSummary()}
      />
      {/* Main Graph + Integrated AI Chat & Inspector panel */}
      {loading ? (
        <CardSkeleton lines={6} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadGraph} />
      ) : graphNodes.length === 0 && documents.length === 0 ? (
        <EmptyState
          title="No concepts match this view"
          description="Upload a document or add a manual concept node to start building your knowledge graph."
          action={<Button onClick={openCreateNode}>Add node</Button>}
        />
      ) : (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(320px,3fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            <KnowledgeGraphCanvas
              hierarchyNodes={hierarchy.nodes}
              hierarchyEdges={hierarchy.edges}
              selectedNodeId={selectedNodeId}
              highlightedIds={combinedHighlightedIds}
              highlightedEdgeIds={connectionHighlightEdgeIds}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              onNodeClick={handleHierarchyNodeClick}
              onExpandAll={expandAll}
              onCollapseAll={collapseAll}
              onResetLayout={resetLayout}
              chatOpen={chatPanelOpen}
              onToggleChat={() => setChatPanelOpen((open) => !open)}
              fullscreenChatSlot={graphChatPanel}
            />
          </div>
          <div className="flex min-h-0 flex-col gap-5 lg:sticky lg:top-6">
            <NodeDetailsPanel
              selectedHierarchyNode={selectedHierarchyNode}
              nodeDetail={nodeDetail}
              detailLoading={detailLoading}
              detailError={detailError}
              explanation={explanation}
              explaining={explaining}
              documents={documents}
              graphEdges={graphEdges}
              totalNodes={hierarchy.nodes.length}
              totalEdges={hierarchy.edges.length}
              onRetryDetail={(id) => void loadNodeDetail(id)}
              onToggleExpand={toggleExpanded}
              onExplain={() => void handleExplainNode('brief')}
              onExplainFurther={() => void handleExplainNode('deep')}
              onShowConnections={handleShowConnections}
              onEditNode={openEditNode}
              onRequestDeleteNode={() => setConfirmDeleteNodeOpen(true)}
              onSelectNeighbor={(id) => void loadNodeDetail(id)}
              onEditEdge={openEditEdge}
              onRequestDeleteEdge={(id, label) => setDeleteEdgeTarget({ id, label })}
              onClose={() => setSelectedNodeId(null)}
            />
            {viewMode !== 'fullscreen' ? (
              chatPanelOpen ? graphChatPanel : (
                <Button variant="outline" size="sm" className="justify-self-end" onClick={() => setChatPanelOpen(true)}>
                  Show AI Chat
                </Button>
              )
            ) : null}
          </div>
        </div>
      )}
      {/* Delete node confirmation dialog */}
      <Dialog
        open={confirmDeleteNodeOpen}
        title="Delete concept node?"
        description="This removes the concept and its connected edges from your knowledge graph."
        onClose={() => setConfirmDeleteNodeOpen(false)}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setConfirmDeleteNodeOpen(false)}
              disabled={deletingNode}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDeleteNode} loading={deletingNode}>
              Delete concept
            </Button>
          </>
        }
      >
        {nodeDetail ? (
          <p className="wrap-anywhere text-[16px] font-medium text-blue-900">{nodeDetail.label}</p>
        ) : null}
      </Dialog>

      {/* Delete edge confirmation dialog */}
      <Dialog
        open={Boolean(deleteEdgeTarget)}
        title="Remove connection?"
        description="This removes the relationship between these two concepts."
        onClose={() => setDeleteEdgeTarget(null)}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeleteEdgeTarget(null)}
              disabled={deletingEdge}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => deleteEdgeTarget && void handleDeleteEdge(deleteEdgeTarget.id)}
              loading={deletingEdge}
            >
              Remove connection
            </Button>
          </>
        }
      >
        {deleteEdgeTarget ? (
          <p className="wrap-anywhere text-[16px] font-medium text-blue-900">
            {deleteEdgeTarget.label}
          </p>
        ) : null}
      </Dialog>

      {/* Create / Edit node dialog */}
      <Dialog
        open={nodeDialogMode !== null}
        title={nodeDialogMode === 'edit' ? 'Edit concept node' : 'Add concept node'}
        description="Manually created concepts stay labeled as manual inside your graph."
        onClose={() => setNodeDialogMode(null)}
      >
        <form onSubmit={submitNode} className="flex flex-col gap-4">
          {nodeFormError ? <ErrorBanner message={nodeFormError} /> : null}
          <TextField
            id="node-label"
            label="Concept label"
            value={nodeLabel}
            onChange={(event) => setNodeLabel(event.target.value)}
            placeholder="e.g. Hybrid Search"
            required
          />
          <TextField
            id="node-type"
            label="Concept type"
            value={nodeType}
            onChange={(event) => setNodeType(event.target.value)}
            placeholder="Concept, Method, Metric, Theory"
            required
          />
          <TextAreaField
            id="node-description"
            label="Description (optional)"
            value={nodeDescription}
            onChange={(event) => setNodeDescription(event.target.value)}
            placeholder="Short note explaining this concept"
          />
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setNodeDialogMode(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingNode}>
              {nodeDialogMode === 'edit' ? 'Save changes' : 'Create node'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Create / Edit edge dialog */}
      <Dialog
        open={edgeDialogMode !== null}
        title={edgeDialogMode === 'edit' ? 'Edit connection' : 'Add connection'}
        description="Connect two concepts with a clear relationship label."
        onClose={() => setEdgeDialogMode(null)}
      >
        <form onSubmit={submitEdge} className="flex flex-col gap-4">
          {edgeFormError ? <ErrorBanner message={edgeFormError} /> : null}
          {edgeDialogMode === 'create' ? (
            <>
              <SelectField
                id="edge-source"
                label="From concept"
                value={edgeSource}
                onChange={(event) => setEdgeSource(event.target.value)}
              >
                {graphNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                id="edge-target"
                label="To concept"
                value={edgeTarget}
                onChange={(event) => setEdgeTarget(event.target.value)}
              >
                {graphNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </SelectField>
            </>
          ) : null}
          <TextField
            id="edge-type"
            label="Relationship label"
            value={edgeType}
            onChange={(event) => setEdgeType(event.target.value)}
            placeholder="uses, extends, evaluates"
            required
          />
          <TextField
            id="edge-confidence"
            label="Confidence (0 to 1)"
            type="number"
            min="0"
            max="1"
            step="0.05"
            value={edgeConfidence}
            onChange={(event) => setEdgeConfidence(event.target.value)}
            required
          />
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEdgeDialogMode(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingEdge}>
              {edgeDialogMode === 'edit' ? 'Save connection' : 'Create connection'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
