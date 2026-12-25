import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
};

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-blue-600 text-white border border-blue-600 hover:bg-blue-700 hover:border-blue-700 active:bg-blue-800 disabled:bg-blue-200 disabled:border-blue-200 disabled:text-blue-700',
  secondary:
    'bg-blue-100 text-blue-900 border border-blue-200 hover:bg-blue-200 active:bg-blue-300 disabled:bg-blue-50 disabled:text-blue-500',
  outline:
    'bg-blue-25 text-blue-800 border border-blue-300 hover:bg-blue-50 hover:border-blue-400 active:bg-blue-100 disabled:text-blue-400 disabled:border-blue-100',
  ghost:
    'bg-transparent text-blue-800 border border-transparent hover:bg-blue-100 active:bg-blue-200 disabled:text-blue-400',
  danger:
    'bg-blue-600 text-white border border-blue-600 hover:bg-blue-700 hover:border-blue-700 active:bg-blue-800 disabled:bg-blue-200 disabled:border-blue-200 disabled:text-blue-700',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-[14px] min-h-[36px]',
  md: 'px-4 py-2 text-[15px] min-h-[42px]',
  lg: 'px-5 py-2.5 text-[16px] min-h-[46px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={[
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium',
        'transition-[transform,opacity,background-color,border-color] duration-150 ease-out active:scale-[0.99]',
        'disabled:cursor-not-allowed disabled:active:scale-100',
        variantClasses[variant],
        sizeClasses[size],
        className,
      ].join(' ')}
      {...rest}
    >
      {loading ? 'Working…' : children}
    </button>
  );
}
