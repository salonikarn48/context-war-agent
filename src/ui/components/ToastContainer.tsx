import { X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-8 right-3 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2 sm:right-4"
    >
      {toasts.map((toast) => {
        const tag = toast.tone === 'success' ? 'OK' : toast.tone === 'error' ? 'ERR' : 'SYS';
        const style =
          toast.tone === 'success'
            ? 'border-emerald-500/60 border-l-2 border-l-emerald-400 text-emerald-100'
            : toast.tone === 'error'
              ? 'border-rose-500/60 border-l-2 border-l-rose-400 text-rose-100'
              : 'border-sky-500/50 border-l-2 border-l-sky-400 text-slate-100';
        const tagTone =
          toast.tone === 'success'
            ? 'text-emerald-300'
            : toast.tone === 'error'
              ? 'text-rose-300'
              : 'text-sky-300';

        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-sm border bg-[#0a0f16] px-3 py-2 font-mono text-[11px] shadow-2xl shadow-black/70 ${style}`}
          >
            <span className={`shrink-0 font-bold tracking-wider ${tagTone}`}>[{tag}]</span>
            <span className="min-w-0 flex-1 font-sans text-xs leading-snug text-slate-200">
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-slate-500 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
