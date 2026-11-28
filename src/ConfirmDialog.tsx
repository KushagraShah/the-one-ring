import { useEffect, useId, useRef } from 'react'

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Go back', onConfirm, onCancel }: { title: string; message: string; confirmLabel?: string; cancelLabel?: string; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const restoreFocus = useRef(true)
  const titleId = useId()
  const messageId = useId()
  useEffect(() => {
    const element = ref.current
    if (!element) return
    element.showModal()
    return () => {
      if (element.open) element.close()
      if (!restoreFocus.current) return
      requestAnimationFrame(() => {
        if (!restoreFocus.current) return
        const origin = opener.current
        const activeDialog = document.activeElement?.closest('dialog[open]')
        if (!origin?.isConnected || !origin.matches('button,input,select,textarea,a[href],[tabindex]') || origin.matches(':disabled') || origin.closest('[hidden],[inert]') || !origin.getClientRects().length || getComputedStyle(origin).visibility !== 'visible' || (activeDialog && !activeDialog.contains(origin))) return
        origin.focus({ preventScroll: true })
      })
    }
  }, [])
  return <dialog ref={ref} className="app-dialog" aria-labelledby={titleId} aria-describedby={messageId} onCancel={event => { event.preventDefault(); onCancel() }}><h2 id={titleId}>{title}</h2><p id={messageId}>{message}</p><div className="dialog-actions"><button type="button" className="outline-button" onClick={onCancel} autoFocus><span aria-hidden="true">×</span> {cancelLabel}</button><button type="button" className="primary" onClick={() => { restoreFocus.current = false; onConfirm() }}>{confirmLabel}</button></div></dialog>
}
