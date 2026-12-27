import React from 'react';
import { XCircle } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('Uncaught application error:', error, errorInfo);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      let friendlyMessage = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as { error?: string };
        if (parsed?.error) {
          friendlyMessage = parsed.error;
        }
      } catch {
        // Keep plain message
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-sm p-8 space-y-6 border border-slate-200">
            <div className="w-14 h-14 bg-red-50 rounded-xl flex items-center justify-center mx-auto border border-red-100">
              <XCircle className="text-red-600 w-7 h-7" />
            </div>
            <div className="text-center space-y-2">
              <h2 className="font-display text-2xl font-medium text-slate-900">
                Something went wrong
              </h2>
              <p className="text-slate-500 text-sm leading-relaxed">
                Uni Quiz Space ran into an unexpected problem. Reloading usually resolves it.
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl overflow-auto max-h-32 text-xs font-mono text-slate-600 break-words">
              {friendlyMessage}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full bg-emerald-600 text-white py-3 rounded-xl text-sm font-semibold hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
