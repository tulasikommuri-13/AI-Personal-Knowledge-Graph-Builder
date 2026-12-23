import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';

type CardProps = HTMLAttributes<HTMLDivElement> & {
  tone?: 'default' | 'soft';
  staggerIndex?: number;
  children: ReactNode;
};

export function Card({
  tone = 'default',
  staggerIndex,
  className = '',
  style,
  children,
  ...rest
}: CardProps) {
  const mergedStyle: CSSProperties =
    staggerIndex !== undefined
      ? ({ ...style, '--stagger': staggerIndex } as CSSProperties)
      : { ...style };

  return (
    <div
      style={mergedStyle}
      className={[
        'min-w-0',
        tone === 'soft' ? 'surface-soft' : 'surface-card',
        staggerIndex !== undefined ? 'animate-stagger-item' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}
