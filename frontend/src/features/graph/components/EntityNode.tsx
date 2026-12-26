import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { MindMapNodeData } from './DocumentNode';

export function EntityNode({ data }: NodeProps<Node<MindMapNodeData>>) {
  const isCrossDoc = (data.documentCount ?? 0) > 1;
  const category = data.subtitle.toLowerCase();
  const categoryClass =
    category.includes('technology')
      ? 'border-blue-400 bg-blue-25'
      : category.includes('method')
        ? 'border-violet-400 bg-violet-50'
        : category.includes('organization')
          ? 'border-amber-400 bg-amber-50'
          : category.includes('product')
            ? 'border-emerald-400 bg-emerald-50'
            : category.includes('theory')
              ? 'border-rose-400 bg-rose-50'
              : category.includes('topic')
                ? 'border-cyan-400 bg-cyan-50'
                : 'border-blue-300 bg-blue-25';

  return (
    <div
      title={`${data.label} · ${data.subtitle}`}
      className={[
        'animate-node-enter max-w-[210px] rounded-card border px-3.5 py-2.5 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out',
        data.highlighted
          ? 'scale-[1.03] border-2 border-blue-600 bg-blue-100 text-blue-900 shadow-lift'
          : data.selected
            ? 'scale-[1.03] border-2 border-blue-600 bg-blue-50 text-blue-900 shadow-lift'
            : `${categoryClass} text-blue-900 shadow-soft hover:border-blue-500 hover:shadow-lift`,
      ].join(' ')}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-25"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-blue-700">
          {data.subtitle}
          {data.manual ? ' · Manual' : ''}
        </span>
        {data.childCount > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-800">
            {data.isExpanded ? (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="font-mono-num">{data.childCount}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[14px] font-semibold leading-snug text-blue-900">{data.label}</p>
      {isCrossDoc ? (
        <p className="mt-1 text-[11px] font-medium text-blue-600">
          Linked in {data.documentCount} docs
        </p>
      ) : null}
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-25"
      />
    </div>
  );
}
