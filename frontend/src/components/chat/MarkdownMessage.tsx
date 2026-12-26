import type { ReactNode } from 'react';
import type { ChatSource } from '../../api/types';

type Props = {
  content: string;
  sources: ChatSource[];
  onSelectSource: (source: ChatSource) => void;
};

function renderInline(text: string, sources: ChatSource[], onSelectSource: Props['onSelectSource']): ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[(\d+)\])/g);
  return tokens.filter((token): token is string => Boolean(token)).map((token, index) => {
    const citation = token.match(/^\[(\d+)\]$/);
    if (citation) {
      const source = sources.find((item) => item.ref === Number(citation[1]));
      return source ? (
        <button key={index} type="button" onClick={() => onSelectSource(source)} className="mx-0.5 inline-flex rounded border border-blue-300 bg-blue-50 px-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100" aria-label={`[${source.ref}]`}>
          [{source.ref}]
        </button>
      ) : token;
    }
    if (token.startsWith('`')) return <code key={index} className="rounded bg-blue-100 px-1 py-0.5 font-mono text-[0.9em]">{token.slice(1, -1)}</code>;
    if (token.startsWith('**')) return <strong key={index}>{token.slice(2, -2)}</strong>;
    if (token.startsWith('*')) return <em key={index}>{token.slice(1, -1)}</em>;
    return token;
  });
}

export function MarkdownMessage({ content, sources, onSelectSource }: Props) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered = false;
  let code: string[] | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={`p-${blocks.length}`} className="my-2 leading-relaxed">{renderInline(paragraph.join(' '), sources, onSelectSource)}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    const List = ordered ? 'ol' : 'ul';
    blocks.push(<List key={`list-${blocks.length}`} className={`${ordered ? 'list-decimal' : 'list-disc'} my-2 space-y-1 pl-6`}>{list.map((item, index) => <li key={index}>{renderInline(item, sources, onSelectSource)}</li>)}</List>);
    list = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      flushParagraph();
      flushList();
      if (code) {
        blocks.push(<pre key={`code-${blocks.length}`} className="my-3 overflow-x-auto rounded-lg border border-blue-200 bg-blue-50 p-3 text-[13px] leading-relaxed"><code>{code.join('\n')}</code></pre>);
        code = null;
      } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const Tag = `h${heading[1]!.length}` as 'h1' | 'h2' | 'h3';
      blocks.push(<Tag key={`h-${blocks.length}`} className="mb-1 mt-3 font-semibold text-blue-950">{renderInline(heading[2] ?? '', sources, onSelectSource)}</Tag>);
      continue;
    }
    const item = line.match(/^\s*(?:[-*+]\s+|(\d+)\.\s+)(.+)$/);
    if (item) {
      flushParagraph();
      const nextOrdered = Boolean(item[1]);
      if (list.length && ordered !== nextOrdered) flushList();
      ordered = nextOrdered;
      list.push(item[2] ?? '');
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  if (code) blocks.push(<pre key={`code-${blocks.length}`} className="my-3 overflow-x-auto rounded-lg bg-blue-50 p-3 text-[13px]"><code>{code.join('\n')}</code></pre>);
  return <div className="min-w-0 break-words text-blue-900">{blocks}</div>;
}
