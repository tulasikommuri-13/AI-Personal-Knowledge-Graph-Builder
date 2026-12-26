import type { DocumentItem, TopicItem } from '../../api/assumedTypes';
import type { GraphEdge, GraphNode } from '../../api/types';

export type HierarchyNodeKind = 'root' | 'document' | 'topic' | 'entity';

export type HierarchyGraphNode = {
  id: string;
  kind: HierarchyNodeKind;
  label: string;
  subtitle: string;
  documentIds: string[];
  rawNode?: GraphNode;
  rawDocument?: DocumentItem;
  rawTopic?: TopicItem;
  childCount: number;
  hasHiddenChildren: boolean;
  isExpanded: boolean;
};

export type HierarchyGraphEdge = {
  id: string;
  source: string;
  target: string;
  label: string;
  kind: 'hierarchy' | 'relation';
  confidence?: number;
  documentIds?: string[];
};

export const ROOT_NODE_ID = 'kb-root';

export function buildVisibleMindMap(params: {
  documents: DocumentItem[];
  selectedDocIds: string[];
  topics: TopicItem[];
  entities: GraphNode[];
  edges: GraphEdge[];
  expandedIds: Set<string>;
  showAllEntities?: boolean;
}): {
  nodes: HierarchyGraphNode[];
  edges: HierarchyGraphEdge[];
  allExpandableIds: string[];
} {
  const {
    documents,
    selectedDocIds,
    entities,
    edges,
    expandedIds,
    showAllEntities = false,
  } = params;

  const activeDocs =
    selectedDocIds.length > 0
      ? documents.filter((d) => selectedDocIds.includes(d.id))
      : documents;
  const activeDocIdSet = new Set(activeDocs.map((d) => d.id));

  const activeEntities = entities
    .filter(
      (e) => e.document_ids.length === 0 || e.document_ids.some((id) => activeDocIdSet.has(id))
    )
    .sort(
      (a, b) =>
        (b.relevance ?? b.confidence ?? 0) - (a.relevance ?? a.confidence ?? 0)
        || b.label.localeCompare(a.label)
    );
  const activeEntityMap = new Map(activeEntities.map((e) => [e.id, e]));

  const nodes: HierarchyGraphNode[] = [];
  const outEdges: HierarchyGraphEdge[] = [];
  const visibleNodeIds = new Set<string>();
  const allExpandableIds: string[] = [ROOT_NODE_ID];

  const rootExpanded = expandedIds.has(ROOT_NODE_ID);
  nodes.push({
    id: ROOT_NODE_ID,
    kind: 'root',
    label: 'Knowledge Base',
    subtitle: `${activeDocs.length} document${activeDocs.length === 1 ? '' : 's'} · ${activeEntities.length} entities`,
    documentIds: activeDocs.map((d) => d.id),
    childCount: activeDocs.length,
    hasHiddenChildren: !rootExpanded && activeDocs.length > 0,
    isExpanded: rootExpanded,
  });
  visibleNodeIds.add(ROOT_NODE_ID);

  if (!rootExpanded) {
    return { nodes, edges: outEdges, allExpandableIds };
  }

  // Level 1: Document nodes
  for (const doc of activeDocs) {
    const docNodeId = `doc:${doc.id}`;
    const docEntities = activeEntities.filter((e) => e.document_ids.includes(doc.id));
    const childCount = docEntities.length;
    if (childCount > 0) allExpandableIds.push(docNodeId);
    const isExpanded = expandedIds.has(docNodeId);

    nodes.push({
      id: docNodeId,
      kind: 'document',
      label: doc.filename,
      subtitle: `${doc.node_count || docEntities.length} concepts · ${doc.page_count > 0 ? `${doc.page_count} pages` : doc.slide_count ? `${doc.slide_count} slides` : 'page count unavailable'}`,
      documentIds: [doc.id],
      rawDocument: doc,
      childCount,
      hasHiddenChildren: !isExpanded && childCount > 0,
      isExpanded,
    });
    visibleNodeIds.add(docNodeId);
    outEdges.push({
      id: `edge:${ROOT_NODE_ID}->${docNodeId}`,
      source: ROOT_NODE_ID,
      target: docNodeId,
      label: 'CONTAINS',
      kind: 'hierarchy',
      documentIds: [doc.id],
    });
  }

  // Level 2: the most important concepts directly under each expanded document.
  const defaultEntityLimit = 20;
  for (const doc of activeDocs) {
    const docNodeId = `doc:${doc.id}`;
    if (!expandedIds.has(docNodeId)) continue;

    const directEntities = activeEntities.filter((e) => e.document_ids.includes(doc.id));
    const visibleEntities = showAllEntities
      ? directEntities
      : directEntities.slice(0, defaultEntityLimit);
    for (const entity of visibleEntities) {
      if (!visibleNodeIds.has(entity.id)) {
        const entityNeighbors = edges.filter(
          (ed) =>
            (ed.source === entity.id || ed.target === entity.id) &&
            activeEntityMap.has(ed.source) &&
            activeEntityMap.has(ed.target)
        );
        if (entityNeighbors.length > 0) allExpandableIds.push(entity.id);
        const isEntityExpanded = expandedIds.has(entity.id);
        nodes.push({
          id: entity.id,
          kind: 'entity',
          label: entity.label,
          subtitle: entity.type,
          documentIds: entity.document_ids,
          rawNode: entity,
          childCount: entityNeighbors.length,
          hasHiddenChildren: !isEntityExpanded && entityNeighbors.length > 0,
          isExpanded: isEntityExpanded,
        });
        visibleNodeIds.add(entity.id);
      }

      outEdges.push({
        id: `edge:${docNodeId}->${entity.id}`,
        source: docNodeId,
        target: entity.id,
        label: 'MENTIONED_IN',
        kind: 'hierarchy',
        documentIds: entity.document_ids,
      });
    }
  }

  // Level 4: Expand any clicked entity's 1-hop connected entities that are not yet visible
  for (const entity of activeEntities) {
    if (!visibleNodeIds.has(entity.id) || !expandedIds.has(entity.id)) continue;
    for (const edge of edges) {
      const neighborId =
        edge.source === entity.id
          ? edge.target
          : edge.target === entity.id
            ? edge.source
            : null;
      if (!neighborId) continue;
      const neighbor = activeEntityMap.get(neighborId);
      if (!neighbor || visibleNodeIds.has(neighbor.id)) continue;

      const neighborDegree = edges.filter(
        (ed) =>
          (ed.source === neighbor.id || ed.target === neighbor.id) &&
          activeEntityMap.has(ed.source) &&
          activeEntityMap.has(ed.target)
      ).length;
      if (neighborDegree > 0) allExpandableIds.push(neighbor.id);

      nodes.push({
        id: neighbor.id,
        kind: 'entity',
        label: neighbor.label,
        subtitle: neighbor.type,
        documentIds: neighbor.document_ids,
        rawNode: neighbor,
        childCount: neighborDegree,
        hasHiddenChildren: !expandedIds.has(neighbor.id) && neighborDegree > 0,
        isExpanded: expandedIds.has(neighbor.id),
      });
      visibleNodeIds.add(neighbor.id);
    }
  }

  // Also include manual/orphan entities that have no document_ids if root is expanded
  for (const entity of activeEntities) {
    if (entity.manual && entity.document_ids.length === 0 && !visibleNodeIds.has(entity.id)) {
      nodes.push({
        id: entity.id,
        kind: 'entity',
        label: entity.label,
        subtitle: entity.type,
        documentIds: [],
        rawNode: entity,
        childCount: 0,
        hasHiddenChildren: false,
        isExpanded: false,
      });
      visibleNodeIds.add(entity.id);
      outEdges.push({
        id: `edge:${ROOT_NODE_ID}->${entity.id}`,
        source: ROOT_NODE_ID,
        target: entity.id,
        label: 'RELATED_TO',
        kind: 'hierarchy',
      });
    }
  }

  // Add real extracted entity-to-entity relationships between visible entity nodes
  for (const edge of edges) {
    if (visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)) {
      const src = activeEntityMap.get(edge.source);
      const tgt = activeEntityMap.get(edge.target);
      const sharedDocs =
        src && tgt
          ? src.document_ids.filter((d) => tgt.document_ids.includes(d))
          : [];
      outEdges.push({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.type.toUpperCase(),
        kind: 'relation',
        confidence: edge.confidence,
        documentIds:
          sharedDocs.length > 0
            ? sharedDocs
            : [...(src?.document_ids ?? []), ...(tgt?.document_ids ?? [])],
      });
    }
  }

  return { nodes, edges: outEdges, allExpandableIds };
}
