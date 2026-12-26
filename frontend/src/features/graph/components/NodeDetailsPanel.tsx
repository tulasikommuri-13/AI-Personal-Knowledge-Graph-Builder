import { ChevronDown, ChevronRight, Pencil, Sparkles, Trash2 } from 'lucide-react';
import type {
  DocumentItem,
  GraphNodeDetail,
  NodeExplainResponse,
} from '../../../api/assumedTypes';
import type { GraphEdge } from '../../../api/types';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import {
  CardSkeleton,
  ErrorBanner,
  HangingQuote,
  StatusBadge,
} from '../../../components/ui/Feedback';
import type { HierarchyGraphNode } from '../graphModel';

type NodeDetailsPanelProps = {
  selectedHierarchyNode: HierarchyGraphNode | null;
  nodeDetail: GraphNodeDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  explanation: NodeExplainResponse | null;
  explaining: boolean;
  documents: DocumentItem[];
  graphEdges: GraphEdge[];
  totalNodes: number;
  totalEdges: number;
  onRetryDetail: (id: string) => void;
  onToggleExpand: (nodeId: string) => void;
  onExplain: () => void;
  onExplainFurther: () => void;
  onShowConnections: () => void;
  onEditNode: () => void;
  onRequestDeleteNode: () => void;
  onSelectNeighbor: (nodeId: string) => void;
  onEditEdge: (edge: GraphEdge) => void;
  onRequestDeleteEdge: (edgeId: string, label: string) => void;
  onClose: () => void;
};

export function NodeDetailsPanel({
  selectedHierarchyNode,
  nodeDetail,
  detailLoading,
  detailError,
  explanation,
  explaining,
  documents,
  graphEdges,
  totalNodes,
  totalEdges,
  onRetryDetail,
  onToggleExpand,
  onExplain,
  onExplainFurther,
  onShowConnections,
  onEditNode,
  onRequestDeleteNode,
  onSelectNeighbor,
  onEditEdge,
  onRequestDeleteEdge,
  onClose,
}: NodeDetailsPanelProps) {
  const docMap = new Map(documents.map((d) => [d.id, d]));

  if (!selectedHierarchyNode) {
    return (
      <Card className="flex min-w-0 flex-wrap items-center justify-between gap-2 p-4">
        <div>
          <h2 className="text-[17px] font-semibold text-blue-900">Progressive Node Details</h2>
          <p className="text-[14px] text-blue-800">
            Click any document, topic, or entity node to expand/collapse branches, inspect source
            documents, or ask the AI chat about it.
          </p>
        </div>
        <p className="font-mono-num text-[13px] font-medium text-blue-700">
          {totalNodes} visible nodes · {totalEdges} edges
        </p>
      </Card>
    );
  }

  // Non-entity hierarchy nodes (Root, Document, Topic)
  if (selectedHierarchyNode.kind !== 'entity') {
    const relatedDocs = selectedHierarchyNode.documentIds
      .map((id) => docMap.get(id))
      .filter((d): d is DocumentItem => Boolean(d));

    return (
      <Card className="flex min-w-0 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="wrap-anywhere text-[18px] font-semibold text-blue-900">
                {selectedHierarchyNode.label}
              </h2>
              <StatusBadge
                label={selectedHierarchyNode.kind.toUpperCase()}
                tone="active"
              />
            </div>

            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
            <p className="mt-1 text-[14px] text-blue-800">
              {selectedHierarchyNode.rawTopic?.description ||
                selectedHierarchyNode.rawDocument?.summary ||
                selectedHierarchyNode.subtitle}
            </p>
          </div>

          {selectedHierarchyNode.childCount > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onToggleExpand(selectedHierarchyNode.id)}
            >
              {selectedHierarchyNode.isExpanded ? (
                <>
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  <span>Collapse branch</span>
                </>
              ) : (
                <>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  <span>Expand branch ({selectedHierarchyNode.childCount})</span>
                </>
              )}
            </Button>
          ) : null}
        </div>

        {relatedDocs.length > 0 ? (
          <p className="wrap-anywhere text-[13px] text-blue-700">
            <span className="font-semibold">Source documents:</span>{' '}
            {relatedDocs.map((d) => d.filename).join(', ')}
          </p>
        ) : null}
      </Card>
    );
  }

  // Entity node
  if (detailLoading) {
    return (
      <Card className="p-4">
        <CardSkeleton lines={3} />
      </Card>
    );
  }

  if (detailError) {
    return (
      <Card className="p-4">
        <ErrorBanner
          message={detailError}
          onRetry={() => onRetryDetail(selectedHierarchyNode.id)}
        />
      </Card>
    );
  }

  if (!nodeDetail) return null;

  const relatedDocs = nodeDetail.document_ids
    .map((id) => docMap.get(id))
    .filter((d): d is DocumentItem => Boolean(d));

  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="wrap-anywhere text-[19px] font-semibold text-blue-900">
              {nodeDetail.label}
            </h2>
            <StatusBadge label={nodeDetail.manual ? 'Manual' : nodeDetail.type} tone="active" />
          </div>
          {nodeDetail.description ? (
            <p className="mt-1 text-[14px] text-blue-800">{nodeDetail.description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {selectedHierarchyNode.childCount > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onToggleExpand(selectedHierarchyNode.id)}
            >
              {selectedHierarchyNode.isExpanded ? 'Collapse' : 'Expand'}
            </Button>
          ) : null}
          <Button variant="primary" size="sm" loading={explaining} onClick={onExplain}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Explain</span>
          </Button>
          <Button variant="outline" size="sm" loading={explaining} onClick={onExplainFurther}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Explain further</span>
          </Button>
          <Button variant="outline" size="sm" onClick={onShowConnections}>
            <span>Show connections</span>
          </Button>
          <Button variant="outline" size="sm" onClick={onEditNode}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span>Edit</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={onRequestDeleteNode}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Delete</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {relatedDocs.length > 0 ? (
        <p className="wrap-anywhere text-[13px] text-blue-700">
          <span className="font-semibold">Source documents:</span>{' '}
          {relatedDocs.map((d) => d.filename).join(' · ')}
        </p>
      ) : null}

      {explanation ? (
        <div className="surface-soft flex flex-col gap-2 p-3.5">
          <p className="text-[13px] font-semibold text-blue-900">Concept explanation</p>
          <p className="text-[14px] text-blue-800">{explanation.explanation}</p>
          {explanation.sources[0] ? (
            <div className="pt-1">
              <HangingQuote>{explanation.sources[0].passage}</HangingQuote>
              <p className="wrap-anywhere mt-1 text-[13px] text-blue-700">
                {explanation.sources[0].filename} · p.
                <span className="font-mono-num">{explanation.sources[0].page}</span>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {nodeDetail.mentions && nodeDetail.mentions.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-[14px] font-semibold text-blue-900">Source passages</h3>
          <ul className="flex flex-col gap-2">
            {nodeDetail.mentions.map((mention) => (
              <li
                key={`${mention.document_id}:${mention.chunk_id}`}
                className="surface-soft flex flex-col gap-1.5 p-3"
              >
                <p className="wrap-anywhere text-[12px] font-semibold text-blue-800">
                  {mention.filename}{mention.page ? ` · p.${mention.page}` : mention.slide ? ` · slide ${mention.slide}` : ''}
                </p>
                <HangingQuote>{mention.passage}</HangingQuote>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {nodeDetail.neighbors && nodeDetail.neighbors.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-[14px] font-semibold text-blue-900">Connected entities</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {nodeDetail.neighbors.map((nb) => {
              const rawEdge = graphEdges.find((e) => e.id === nb.edge_id);
              return (
                <li
                  key={nb.edge_id}
                  className="flex flex-col gap-1 rounded-control border border-blue-100 bg-blue-50 px-3 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] text-blue-800">
                      <span className="font-mono-num text-[11px] font-semibold uppercase text-blue-700">
                        {nb.relation}
                      </span>{' '}
                      →{' '}
                      <button
                        type="button"
                        onClick={() => onSelectNeighbor(nb.node.id)}
                        className="font-semibold text-blue-900 underline decoration-blue-300 underline-offset-2 hover:text-blue-600"
                      >
                        {nb.node.label}
                      </button>
                    </span>
                    {typeof nb.confidence === 'number' ? (
                      <span className="font-mono-num text-[12px] text-blue-700">
                        {nb.confidence.toFixed(2)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {rawEdge ? (
                      <Button variant="ghost" size="sm" onClick={() => onEditEdge(rawEdge)}>
                        Edit edge
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() =>
                        onRequestDeleteEdge(nb.edge_id, `${nb.relation} → ${nb.node.label}`)
                      }
                    >
                      Remove
                    </Button>
                  </div>
                  {nb.evidence && nb.evidence.length > 0 ? (
                    <ul className="flex flex-col gap-1 border-t border-blue-100 pt-2">
                      {nb.evidence.slice(0, 2).map((evidence, index) => (
                        <li key={evidence.chunk_id ?? index} className="text-[12px] text-blue-700">
                          <span className="font-semibold">Evidence{evidence.page ? ` · p.${evidence.page}` : evidence.slide ? ` · slide ${evidence.slide}` : ''}: </span>
                          {evidence.passage}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
