import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { MessageSquare, Minimize } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useToast } from '../../../hooks/useToast';
import type { HierarchyGraphEdge, HierarchyGraphNode } from '../graphModel';
import { computeMindMapLayout } from '../mindMapLayout';
import { DocumentNode, RootNode, type MindMapNodeData } from './DocumentNode';
import { EntityNode } from './EntityNode';
import { GraphToolbar, type GraphViewMode } from './GraphToolbar';
import { TopicNode } from './TopicNode';

const nodeTypes = {
  root: RootNode,
  document: DocumentNode,
  topic: TopicNode,
  entity: EntityNode,
};

type KnowledgeGraphCanvasProps = {
  hierarchyNodes: HierarchyGraphNode[];
  hierarchyEdges: HierarchyGraphEdge[];
  selectedNodeId: string | null;
  highlightedIds: Set<string>;
  highlightedEdgeIds?: Set<string>;
  viewMode: GraphViewMode;
  onChangeViewMode: (mode: GraphViewMode) => void;
  onNodeClick: (node: HierarchyGraphNode) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onResetLayout: () => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  fullscreenChatSlot?: React.ReactNode;
};

function InnerGraphCanvas({
  hierarchyNodes,
  hierarchyEdges,
  selectedNodeId,
  highlightedIds,
  highlightedEdgeIds = new Set(),
  viewMode,
  onChangeViewMode,
  onNodeClick,
  onExpandAll,
  onCollapseAll,
  onResetLayout,
  chatOpen,
  onToggleChat,
  fullscreenChatSlot,
}: KnowledgeGraphCanvasProps) {
  const { zoomIn, zoomOut, fitView, setCenter } = useReactFlow();
  const { notify } = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  const fullscreenRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(960);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setViewportWidth(w);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && viewMode === 'fullscreen') {
        onChangeViewMode('embedded');
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [onChangeViewMode, viewMode]);

  useEffect(() => {
    if (viewMode !== 'fullscreen') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.fullscreenElement) return;
      onChangeViewMode('embedded');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onChangeViewMode, viewMode]);

  const toggleFullscreen = useCallback(async () => {
    if (viewMode === 'fullscreen') {
      if (document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {
          // The fixed overlay remains available when native fullscreen is blocked.
        }
      }
      onChangeViewMode('embedded');
      return;
    }

    onChangeViewMode('fullscreen');
    window.requestAnimationFrame(async () => {
      const element = fullscreenRef.current;
      if (!element?.requestFullscreen) return;
      try {
        await element.requestFullscreen();
      } catch {
        // CSS fixed-overlay mode is the supported fallback.
      }
    });
  }, [onChangeViewMode, viewMode]);

  const positions = useMemo(
    () => computeMindMapLayout(hierarchyNodes, hierarchyEdges, viewportWidth),
    [hierarchyNodes, hierarchyEdges, viewportWidth]
  );

  const flowNodes = useMemo<Node<MindMapNodeData>[]>(
    () =>
      hierarchyNodes.map((hn) => {
        const pos = positions.get(hn.id) ?? { x: 0, y: 0 };
        return {
          id: hn.id,
          type: hn.kind,
          zIndex: 2,
          position: pos,
          data: {
            label: hn.label,
            subtitle: hn.subtitle,
            selected: selectedNodeId === hn.id,
            highlighted: highlightedIds.has(hn.id),
            isExpanded: hn.isExpanded,
            hasHiddenChildren: hn.hasHiddenChildren,
            childCount: hn.childCount,
            documentCount: hn.documentIds.length,
            manual: hn.rawNode?.manual,
          },
        };
      }),
    [hierarchyNodes, highlightedIds, positions, selectedNodeId]
  );

  const flowEdges = useMemo<Edge[]>(
    () =>
      hierarchyEdges.map((he) => {
        const isRelation = he.kind === 'relation';
        const isHighlighted = highlightedEdgeIds.has(he.id);
        return {
          id: he.id,
          source: he.source,
          target: he.target,
          label: isHighlighted ? he.label : undefined,
          type: 'smoothstep',
          zIndex: 0,
          animated: isRelation,
          markerEnd: isRelation
            ? { type: MarkerType.ArrowClosed, color: 'hsl(218 62% 44%)' }
            : undefined,
          style: {
            stroke: isHighlighted
              ? 'hsl(218 80% 35%)'
              : isRelation ? 'hsl(218 62% 44%)' : 'hsl(218 65% 74%)',
            strokeWidth: isHighlighted ? 3.2 : isRelation ? 1.8 : 1.4,
            strokeDasharray: isRelation ? undefined : '4 3',
          },
          labelBgStyle: { fill: 'hsl(218 100% 99%)', fillOpacity: 0.96 },
          labelBgPadding: [5, 3],
          labelBgBorderRadius: 4,
          labelStyle: {
            fill: isRelation ? 'hsl(218 55% 24%)' : 'hsl(218 45% 40%)',
            fontSize: 11,
            fontWeight: isRelation ? 600 : 500,
          },
        };
      }),
    [hierarchyEdges, highlightedEdgeIds]
  );

  const nodeLookup = useMemo(
    () => new Map(hierarchyNodes.map((n) => [n.id, n])),
    [hierarchyNodes]
  );

  const handleFit = useCallback(() => {
    void fitView({ padding: 0.2, duration: 280 });
  }, [fitView]);

  const handleCenter = useCallback(() => {
    const targetId = selectedNodeId && positions.has(selectedNodeId) ? selectedNodeId : hierarchyNodes[0]?.id;
    const pos = targetId ? positions.get(targetId) : undefined;
    if (pos) {
      void setCenter(pos.x + 100, pos.y + 40, { zoom: 1, duration: 280 });
    } else {
      handleFit();
    }
  }, [handleFit, hierarchyNodes, positions, selectedNodeId, setCenter]);

  // Refit smoothly when node count or view mode changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.18, duration: 260 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [hierarchyNodes.length, viewMode, viewportWidth, fitView]);

  const handleExportSvg = useCallback(() => {
    const xs = Array.from(positions.values()).map((p) => p.x);
    const ys = Array.from(positions.values()).map((p) => p.y);
    const minX = Math.min(0, ...xs) - 80;
    const minY = Math.min(0, ...ys) - 60;
    const maxX = Math.max(400, ...xs) + 300;
    const maxY = Math.max(300, ...ys) + 160;
    const width = maxX - minX;
    const height = maxY - minY;

    const escapeXml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const edgeSvg = hierarchyEdges
      .map((e) => {
        const p1 = positions.get(e.source);
        const p2 = positions.get(e.target);
        if (!p1 || !p2) return '';
        const x1 = p1.x + 100;
        const y1 = p1.y + 52;
        const x2 = p2.x + 100;
        const y2 = p2.y;
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#6b93d6" stroke-width="1.5" />`;
      })
      .join('\n');

    const nodeSvg = hierarchyNodes
      .map((n) => {
        const p = positions.get(n.id) ?? { x: 0, y: 0 };
        const fill = n.kind === 'root' ? '#2c62bd' : n.kind === 'topic' ? '#e8f0fc' : '#ffffff';
        const textFill = n.kind === 'root' ? '#ffffff' : '#162742';
        return `<g transform="translate(${p.x},${p.y})">
  <rect width="200" height="58" rx="12" fill="${fill}" stroke="#7aa2e3" stroke-width="1.5" />
  <text x="12" y="24" font-family="Inter, sans-serif" font-size="13" font-weight="600" fill="${textFill}">${escapeXml(n.label.slice(0, 26))}</text>
  <text x="12" y="42" font-family="Inter, sans-serif" font-size="11" fill="${textFill}" opacity="0.8">${escapeXml(n.subtitle.slice(0, 30))}</text>
</g>`;
      })
      .join('\n');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">
<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#f8fbff" />
${edgeSvg}
${nodeSvg}
</svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'knovi-ai-knowledge-graph.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Exported knowledge graph as SVG.', 'success');
  }, [hierarchyEdges, hierarchyNodes, notify, positions]);

  const heightClass =
    viewMode === 'fullscreen'
      ? 'h-full flex-1'
      : viewMode === 'expanded'
        ? 'h-[620px] sm:h-[700px]'
        : 'h-[480px] sm:h-[580px]';

  const canvasCard = (
    <div ref={containerRef} className={`relative min-w-0 overflow-hidden ${heightClass}`}>
      <Card className="relative h-full min-w-0 overflow-hidden">
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto">
          <GraphToolbar
            viewMode={viewMode}
            onZoomIn={() => void zoomIn({ duration: 200 })}
            onZoomOut={() => void zoomOut({ duration: 200 })}
            onFitView={handleFit}
            onCenterGraph={handleCenter}
            onResetLayout={() => {
              onResetLayout();
              handleFit();
            }}
            onExpandAll={onExpandAll}
            onCollapseAll={onCollapseAll}
            onToggleExpandedView={() =>
              onChangeViewMode(viewMode === 'expanded' ? 'embedded' : 'expanded')
            }
            onToggleFullscreen={() => void toggleFullscreen()}
            onExportSvg={handleExportSvg}
          />
        </div>

        {viewMode === 'fullscreen' ? (
          <div className="pointer-events-auto flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onToggleChat}>
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>{chatOpen ? 'Hide AI Chat' : 'Show AI Chat'}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void toggleFullscreen()}
            >
              <Minimize className="h-4 w-4" aria-hidden="true" />
              <span>Exit full screen</span>
            </Button>
          </div>
        ) : null}
      </div>

      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onNodeClick={(_event, node) => {
          const found = nodeLookup.get(node.id);
          if (found) onNodeClick(found);
        }}
        fitView
        panOnDrag
        zoomOnPinch
        zoomOnScroll
        minZoom={0.25}
        maxZoom={2.2}
        aria-label="Interactive knowledge graph canvas"
      >
        <Background color="hsl(218 65% 84%)" gap={24} size={1.2} />
      </ReactFlow>
      </Card>
    </div>
  );

  if (viewMode === 'fullscreen') {
    return (
      <div
        ref={fullscreenRef}
        role="region"
        aria-label="Full screen knowledge graph"
        className="fixed inset-0 z-50 flex flex-col gap-3 bg-blue-25 p-3 sm:p-5 [fullscreen]:h-screen [fullscreen]:w-screen"
      >
        <div
          className={[
            'grid min-h-0 flex-1 gap-4',
            chatOpen && fullscreenChatSlot
              ? 'lg:grid-cols-[minmax(0,7fr)_minmax(320px,3fr)]'
              : 'grid-cols-1',
          ].join(' ')}
        >
          {canvasCard}
          {chatOpen ? fullscreenChatSlot : null}
        </div>
      </div>
    );
  }

  return canvasCard;
}

export function KnowledgeGraphCanvas(props: KnowledgeGraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerGraphCanvas {...props} />
    </ReactFlowProvider>
  );
}
