import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { isChunkLoadError, triggerChunkRecoveryReload } from '../utils/chunkRecovery';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  message: string;
  detail: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    message: '',
    detail: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    if (isChunkLoadError(error)) {
      return {
        hasError: true,
        isChunkError: true,
        message:
          'Versi terbaru aplikasi Homyx telah tersedia atau koneksi sempat terputus saat memuat halaman.',
        detail: 'Silakan muat ulang halaman untuk membuka versi terbaru.',
      };
    }

    let message = error.message || 'Terjadi kendala tak terduga.';
    let detail: string | null = null;

    try {
      const parsed = JSON.parse(message) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error;
        detail = [
          parsed.operationType ? `Operation: ${parsed.operationType}` : null,
          parsed.path ? `Path: ${parsed.path}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
      }
    } catch {
      // Plain error message
    }

    return { hasError: true, isChunkError: false, message, detail };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, errorInfo);
    if (isChunkLoadError(error)) {
      triggerChunkRecoveryReload();
    }
  }

  private handleReset = (): void => {
    if (this.state.isChunkError) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, isChunkError: false, message: '', detail: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {this.state.isChunkError ? 'Pembaruan Aplikasi Tersedia' : 'Terjadi Kendala'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 break-words">
                  {this.state.message}
                </p>
                {this.state.detail && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 break-words">
                    {this.state.detail}
                  </p>
                )}
                <div className="mt-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={this.handleReset}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{this.state.isChunkError ? 'Muat Ulang Halaman' : 'Coba Lagi'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
