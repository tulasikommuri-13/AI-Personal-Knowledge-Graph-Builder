import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Button } from '../ui/Button';

type State = { hasError: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-[100svh] max-w-2xl flex-col items-start justify-center gap-4 px-5 py-12">
          <h1 className="text-[28px] font-semibold text-blue-900">
            Action needed: something went wrong
          </h1>
          <p className="text-[16px] text-blue-800">
            This screen ran into an unexpected error. Reload the page to continue working in Knovi-AI.
          </p>
          <Button onClick={() => window.location.reload()}>Reload page</Button>
        </main>
      );
    }
    return this.props.children;
  }
}
