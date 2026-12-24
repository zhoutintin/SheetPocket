import { CheckCircle2, CircleX, Info, X } from 'lucide-react'
import type { ToastState } from '../types'

export function Toast({
  toast,
  onDismiss
}: {
  toast: ToastState
  onDismiss: () => void
}): React.JSX.Element {
  const icon =
    toast.tone === 'success' ? (
      <CheckCircle2 size={17} aria-hidden="true" />
    ) : toast.tone === 'error' ? (
      <CircleX size={17} aria-hidden="true" />
    ) : (
      <Info size={17} aria-hidden="true" />
    )
  return (
    <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
      <span className="toast-icon">{icon}</span>
      <span className="toast-message">{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  )
}
