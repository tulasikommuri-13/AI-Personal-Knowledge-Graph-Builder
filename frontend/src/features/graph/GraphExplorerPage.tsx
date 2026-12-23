import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Link2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import type {
  CrossDocumentConnection,
  DocumentItem,
  GraphNodeDetail,
  NodeExplainResponse,
} from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import type { GraphEdge, GraphNode } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  HangingQuote,
  StatusBadge,
  SuccessBanner,
} from '../../components/ui/Feedback';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { useToast } from '../../hooks/useToast';
import { computeForceLayout } from './forceLayout';

type KnoviNodeData = {
  label: string;
  nodeType: string;
  manual: boolean;
  highlighted: boolean;
  selected: boolean;
};

function ConceptNode({ data }: NodeProps<Node<KnoviNodeData>>) {
  return (
    <div
      className={[
        'animate-node-enter max-w-[200px] rounded-card border px-3.5 py-2.5 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out',
        data.highlighted
          ? 'border-2 border-blue-600 bg-blue-100 text-blue-900 shadow-lift'
          : data.selected
            ? 'border-2 border-blue-600 bg-blue-50 text-blue-900 shadow-lift'
            : 'border-blue-300 bg-blue-25 text-blue-900 shadow-soft hover:border-blue-500',
      ].join(' ')}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-25"
      />
      <p className="text-[14px] font-semibold leading-snug text-blue-900">{data.label}</p>
      <p className="mt-0.5 text-[14px] font-normal leading-tight text-blue-700">
        {data.nodeType}
        {data.manual ? ' · Manual' : ''}
      </p>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-25"
      />
    </div>
  );
}

const nodeTypes = { concept: ConceptNode };

export function GraphExplorerPage() {
  const { notify } = useToast();
  const [searchParams] = useSearchParams();
  const highlightParam = searchParams.get('highlight') || '';
  const initialDocFilter = searchParams.get('document_id') || '';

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

  const [docFilter, setDocFilter] = useState(initialDocFilter);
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

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [graphRes, docsRes, connRes] = await Promise.all([
        api.getGraph({
          document_id: docFilter || undefined,
          type: typeFilter || undefined,
          center: centerNodeId || undefined,
          depth: centerNodeId ? 1 : undefined,
          limit: 200,
        }),
        api.listDocuments(),
        api.getConnections(),
      ]);
      setGraphNodes(graphRes.nodes);
      setGraphEdges(graphRes.edges);
      setTruncated(graphRes.truncated);
      setDocuments(docsRes.documents);
      setConnections(connRes.connections);
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load your knowledge graph. Try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [centerNodeId, docFilter, typeFilter]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const loadNodeDetail = useCallback(async (id: string) => {
    setSelectedNodeId(id);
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

  const layoutPositions = useMemo(
    () => computeForceLayout(graphNodes, graphEdges),
    [graphNodes, graphEdges]
  );

  const flowNodes = useMemo<Node<KnoviNodeData>[]>(
    () =>
      graphNodes.map((n) => ({
        id: n.id,
        type: 'concept',
        position: layoutPositions.get(n.id) ?? { x: 0, y: 0 },
        data: {
          label: n.label,
          nodeType: n.type,
          manual: n.manual,
          highlighted: highlightedIds.has(n.id),
          selected: selectedNodeId === n.id,
        },
      })),
    [graphNodes, highlightedIds, layoutPositions, selectedNodeId]
  );

  const flowEdges = useMemo<Edge[]>(
    () =>
      graphEdges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.type,
        markerEnd: { type: MarkerType.ArrowClosed, color: 'hsl(218 62% 44%)' },
        style: {
          stroke: 'hsl(218 62% 52%)',
          strokeWidth: 1.6,
        },
      })),
    [graphEdges]
  );

  const availableTypes = useMemo(
    () => Array.from(new Set(graphNodes.map((n) => n.type))).sort(),
    [graphNodes]
  );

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
    try {
      await api.deleteNode(nodeDetail.id);
      setStatusMessage(`Deleted concept "${nodeDetail.label}".`);
      notify(`Deleted concept "${nodeDetail.label}".`, 'success');
      setSelectedNodeId(null);
      setNodeDetail(null);
      if (centerNodeId === nodeDetail.id) setCenterNodeId('');
      await loadGraph();
    } catch (err) {
      notify(
        err instanceof AppApiError ? err.message : 'Action needed: could not delete concept.',
        'action'
      );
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
    setEdgeConfidence(String(edge.confidence));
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
    try {
      await api.deleteEdge(edgeId);
      setStatusMessage('Removed connection.');
      notify('Removed connection.', 'success');
      await loadGraph();
      if (selectedNodeId) await loadNodeDetail(selectedNodeId);
    } catch (err) {
      notify(
        err instanceof AppApiError ? err.message : 'Action needed: could not remove connection.',
        'action'
      );
    }
  };

  const handleExplainNode = async () => {
    if (!nodeDetail) return;
    setExplaining(true);
    try {
      const res = await api.explainNode(nodeDetail.id);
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

      {/* Controls toolbar aligned on the left edge */}
      <Card className="p-4">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
            <SelectField
              id="graph-doc-filter"
              label="Filter by document"
              value={docFilter}
              onChange={(event) => {
                setDocFilter(event.target.value);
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

      {/* Main Graph + Detail panel */}
      {loading ? (
        <CardSkeleton lines={6} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadGraph} />
      ) : graphNodes.length === 0 ? (
        <EmptyState
          title="No concepts match this view"
          description="Upload a document or add a manual concept node to start building your knowledge graph."
          action={<Button onClick={openCreateNode}>Add node</Button>}
        />
      ) : (
        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="h-[460px] min-w-0 overflow-hidden sm:h-[540px]">
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              onNodeClick={(_event, node) => {
                void loadNodeDetail(node.id);
              }}
              fitView
              minZoom={0.35}
              maxZoom={2}
              aria-label="Interactive knowledge graph canvas"
            >
              <Background color="hsl(218 65% 84%)" gap={24} size={1.2} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </Card>

          {/* Node inspector */}
          <Card className="flex min-w-0 flex-col gap-4 p-5">
            {!selectedNodeId ? (
              <div className="flex flex-col gap-2">
                <h2 className="text-[18px] font-semibold text-blue-900">Concept details</h2>
                <p className="text-[15px] text-blue-800">
                  Select a node on the canvas to read its summary, expand neighbors, explain how it
                  fits your notes, or edit its relationships.
                </p>
                <p className="font-mono-num pt-1 text-[14px] text-blue-700">
                  {graphNodes.length} nodes · {graphEdges.length} edges
                </p>
              </div>
            ) : detailLoading ? (
              <CardSkeleton lines={4} />
            ) : detailError ? (
              <ErrorBanner message={detailError} onRetry={() => loadNodeDetail(selectedNodeId)} />
            ) : nodeDetail ? (
              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="wrap-anywhere text-[20px] font-semibold text-blue-900">
                      {nodeDetail.label}
                    </h2>
                    <StatusBadge label={nodeDetail.manual ? 'Manual' : nodeDetail.type} />
                  </div>
                  {nodeDetail.description ? (
                    <p className="text-[15px] text-blue-800">{nodeDetail.description}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setCenterNodeId(nodeDetail.id)}>
                    Expand neighbors
                  </Button>
                  <Button variant="primary" size="sm" loading={explaining} onClick={handleExplainNode}>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Explain</span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={openEditNode}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleDeleteNode}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Delete</span>
                  </Button>
                </div>

                {explanation ? (
                  <div className="surface-soft flex flex-col gap-2 p-4">
                    <p className="text-[14px] font-semibold text-blue-900">Concept explanation</p>
                    <p className="text-[15px] text-blue-800">{explanation.explanation}</p>
                    {explanation.sources[0] ? (
                      <div className="pt-1">
                        <HangingQuote>{explanation.sources[0].passage}</HangingQuote>
                        <p className="wrap-anywhere mt-1 text-[14px] text-blue-700">
                          {explanation.sources[0].filename} · p.
                          <span className="font-mono-num">{explanation.sources[0].page}</span>
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {nodeDetail.neighbors && nodeDetail.neighbors.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-[15px] font-semibold text-blue-900">Relationships</h3>
                    <ul className="flex flex-col gap-2">
                      {nodeDetail.neighbors.map((nb) => {
                        const rawEdge = graphEdges.find((e) => e.id === nb.edge_id);
                        return (
                          <li
                            key={nb.edge_id}
                            className="flex flex-col gap-1.5 rounded-control border border-blue-100 bg-blue-50 px-3 py-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[14px] text-blue-800">
                                {nb.relation} →{' '}
                                <button
                                  type="button"
                                  onClick={() => loadNodeDetail(nb.node.id)}
                                  className="font-semibold text-blue-900 underline decoration-blue-300 underline-offset-2 hover:text-blue-600"
                                >
                                  {nb.node.label}
                                </button>
                              </span>
                              <span className="font-mono-num text-[14px] text-blue-700">
                                {nb.confidence.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {rawEdge ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openEditEdge(rawEdge)}
                                >
                                  Edit edge
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteEdge(nb.edge_id)}
                              >
                                Remove
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>
      )}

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
