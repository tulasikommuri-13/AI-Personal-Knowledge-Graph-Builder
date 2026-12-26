import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force';
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';
import type { GraphEdge, GraphNode } from '../../api/types';

type LayoutNode = SimulationNodeDatum & { id: string };
type LayoutLink = SimulationLinkDatum<LayoutNode> & { source: string | LayoutNode; target: string | LayoutNode };

export function computeForceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[]
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;

  const simNodes: LayoutNode[] = nodes.map((n, index) => {
    const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2;
    const radius = 140 + (index % 3) * 60;
    return {
      id: n.id,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const simLinks: LayoutLink[] = edges
    .filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target))
    .map((e) => ({ source: e.source, target: e.target }));

  const simulation = forceSimulation<LayoutNode>(simNodes)
    .force(
      'link',
      forceLink<LayoutNode, LayoutLink>(simLinks)
        .id((d) => d.id)
        .distance(270)
        .strength(0.7)
    )
    .force('charge', forceManyBody().strength(-780))
    .force('center', forceCenter(0, 0))
    .force('collide', forceCollide(138).iterations(3))
    .stop();

  for (let i = 0; i < 240; i += 1) {
    simulation.tick();
  }

  for (const node of simNodes) {
    positions.set(node.id, {
      x: Math.round(node.x ?? 0),
      y: Math.round(node.y ?? 0),
    });
  }

  return positions;
}
