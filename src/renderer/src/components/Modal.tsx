import { useEffect, useRef, type ReactNode } from 'react'

interface ModalProps {
  labelledBy: string
  children: ReactNode
  onClose: () => void
  dismissible?: boolean
  wide?: boolean
}

/**
 * Uses the browser's native modal dialog for focus containment and top-layer
 * rendering. Closing is controlled by the owning view so updates in progress
 * can deliberately refuse accidental dismissal.
 */
export function Modal({
  labelledBy,
  children,
  onClose,
  dismissible = true,
  wide = false
}: ModalProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'modal-wide' : ''}`}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault()
        if (dismissible) onClose()
      }}
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal-card">{children}</div>
    </dialog>
  )
}
