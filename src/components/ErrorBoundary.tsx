import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen w-full flex items-center justify-center p-6 bg-[#F4F4F5] text-[#18181B]"
          dir="rtl"
        >
          <div className="max-w-md w-full bg-white border border-zinc-200/80 rounded-2xl p-6 text-center shadow-sm">
            <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
              <AlertTriangle size={22} />
            </div>
            <h2 className="text-lg font-bold mb-1.5">אירעה שגיאה בטעינת הדף</h2>
            <p className="text-sm text-zinc-600 mb-4 leading-relaxed">
              ניתן לרענן את המסך כדי לחזור לתצוגת הסטטוס של גשר הענן.
            </p>
            {this.state.error?.message && (
              <div
                className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 text-xs font-mono text-red-700 text-left mb-4 overflow-x-auto"
                dir="ltr"
              >
                {this.state.error.message}
              </div>
            )}
            <button
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw size={15} />
              <span>רענן מסך</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
