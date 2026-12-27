import { useEffect } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { ConfirmState, ToastState } from '../types';

interface ConfirmModalProps extends ConfirmState {
  onCancel: () => void;
}

export function ConfirmModal({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isDanger = false,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[100] flex items-center justify-center p-4 no-print"
      onClick={onCancel}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm overflow-hidden shadow-xl p-7 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-2">
          <h3
            id="confirm-modal-title"
            className="font-display text-xl font-medium tracking-tight text-slate-900"
          >
            {title}
          </h3>
          <p className="text-slate-500 leading-relaxed text-sm">{message}</p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 px-4 py-2.5 rounded-lg font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors text-sm cursor-pointer"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onCancel();
            }}
            className={`flex-1 px-4 py-2.5 rounded-lg font-medium text-white transition-colors text-sm cursor-pointer ${
              isDanger ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface ToastProps extends ToastState {
  onClose: () => void;
}

export function Toast({ message, type, onClose }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onClose, 3500);
    return () => clearTimeout(timer);
  }, [onClose]);

  const bgColor =
    type === 'success' ? 'bg-emerald-700' : type === 'error' ? 'bg-red-700' : 'bg-slate-900';

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.16 }}
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 sm:bottom-8 left-1/2 -translate-x-1/2 ${bgColor} text-white px-4 py-2.5 rounded-xl shadow-lg z-[110] font-medium flex items-center gap-2 text-sm max-w-[calc(100vw-2rem)] no-print`}
    >
      {type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
      {type === 'error' && <ShieldAlert className="w-4 h-4 shrink-0" />}
      {type === 'info' && <Info className="w-4 h-4 shrink-0" />}
      <span className="leading-snug">{message}</span>
    </motion.div>
  );
}
