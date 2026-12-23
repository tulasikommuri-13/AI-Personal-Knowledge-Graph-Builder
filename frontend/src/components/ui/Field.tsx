import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

type FieldProps = {
  label: string;
  id: string;
  error?: string | null;
  hint?: string;
};

export function TextField({
  label,
  id,
  error,
  hint,
  className = '',
  ...rest
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium text-blue-900">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={[
          'min-h-[44px] w-full min-w-0 rounded-control border bg-white px-3.5 py-2 text-[16px] text-blue-900',
          'placeholder:text-blue-400',
          error ? 'border-blue-800' : 'border-blue-200 hover:border-blue-400',
          className,
        ].join(' ')}
        {...rest}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[14px] font-medium text-blue-900">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[14px] text-blue-700">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextAreaField({
  label,
  id,
  error,
  hint,
  className = '',
  ...rest
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium text-blue-900">
        {label}
      </label>
      <textarea
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={[
          'min-h-[96px] w-full min-w-0 resize-y rounded-control border bg-white px-3.5 py-2.5 text-[16px] text-blue-900',
          'placeholder:text-blue-400',
          error ? 'border-blue-800' : 'border-blue-200 hover:border-blue-400',
          className,
        ].join(' ')}
        {...rest}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[14px] font-medium text-blue-900">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[14px] text-blue-700">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  id,
  error,
  hint,
  className = '',
  children,
  ...rest
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium text-blue-900">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={Boolean(error)}
        className={[
          'min-h-[44px] w-full min-w-0 rounded-control border border-blue-200 bg-white px-3 py-2 text-[16px] text-blue-900',
          'hover:border-blue-400',
          className,
        ].join(' ')}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p role="alert" className="text-[14px] font-medium text-blue-900">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[14px] text-blue-700">{hint}</p>
      ) : null}
    </div>
  );
}
