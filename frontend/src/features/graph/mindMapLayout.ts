import type { HierarchyGraphEdge, HierarchyGraphNode } from './graphModel';

/**
 * Computes a clean, non-overlapping hierarchical mind-map layout
 * grouped by level: Root -> Documents -> Topics -> Entities.
 */
export function computeMindMapLayout(
  nodes: HierarchyGraphNode[],
  edges: HierarchyGraphEdge[],
  viewportWidth = 900
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;

  const isCompact = viewportWidth < 640;
  const colGap = isCompact ? 210 : 250;
  const rowGap = isCompact ? 135 : 155;

  const byKind = {
    root: nodes.filter((n) => n.kind === 'root'),
    document: nodes.filter((n) => n.kind === 'document'),
    topic: nodes.filter((n) => n.kind === 'topic'),
    entity: nodes.filter((n) => n.kind === 'entity'),
  };

  // Build parent lookup from hierarchy edges to keep children aligned under parents
  const parentMap = new Map<string, string>();
  for (const edge of edges) {
    if (edge.kind === 'hierarchy' && !parentMap.has(edge.target)) {
      parentMap.set(edge.target, edge.source);
    }
  }

  const placeRow = (rowNodes: HierarchyGraphNode[], y: number, sortByParent = false) => {
    if (rowNodes.length === 0) return;

    const ordered = sortByParent
      ? [...rowNodes].sort((a, b) => {
          const pxA = positions.get(parentMap.get(a.id) ?? '')?.x ?? 0;
          const pxB = positions.get(parentMap.get(b.id) ?? '')?.x ?? 0;
          if (pxA !== pxB) return pxA - pxB;
          return a.label.localeCompare(b.label);
        })
      : rowNodes;

    // Wrap into sub-rows if a tier has many nodes so the graph stays balanced
    const maxPerRow = isCompact ? 3 : 6;
    const chunks: HierarchyGraphNode[][] = [];
    for (let i = 0; i < ordered.length; i += maxPerRow) {
      chunks.push(ordered.slice(i, i + maxPerRow));
    }

    chunks.forEach((chunk, chunkIdx) => {
      const totalWidth = (chunk.length - 1) * colGap;
      const startX = -totalWidth / 2;
      const subY = y + chunkIdx * (rowGap * 0.85);
      chunk.forEach((node, idx) => {
        positions.set(node.id, {
          x: Math.round(startX + idx * colGap),
          y: Math.round(subY),
        });
      });
    });
  };

  placeRow(byKind.root, 0);
  placeRow(byKind.document, rowGap, true);

  const docMaxY = Math.max(rowGap, ...byKind.document.map((n) => positions.get(n.id)?.y ?? rowGap));
  placeRow(byKind.topic, docMaxY + rowGap, true);

  const topicBaseY =
    byKind.topic.length > 0
      ? Math.max(...byKind.topic.map((n) => positions.get(n.id)?.y ?? docMaxY + rowGap)) + rowGap
      : docMaxY + rowGap;

  placeRow(byKind.entity, topicBaseY, true);

  return positions;
}
