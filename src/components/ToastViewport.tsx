import { AnimatePresence, motion } from "motion/react";
import { useReplacerStore } from "../app/store";

export function ToastViewport() {
  const toasts = useReplacerStore((s) => s.toasts);
  const dismissToast = useReplacerStore((s) => s.dismissToast);

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="toast"
          >
            <span>{toast.message}</span>
            <div style={{ display: "flex", gap: 6 }}>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  className="btn primary"
                  style={{ height: 26, padding: "0 10px", fontSize: 12 }}
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                className="btn"
                style={{ height: 26, padding: "0 8px", fontSize: 12 }}
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
