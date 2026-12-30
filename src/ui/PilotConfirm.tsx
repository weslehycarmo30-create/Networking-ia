// OLIMPO-114: asks before a serious action of the staff, and shows here if the server refuses it.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../i18n/index'

export type Confirmation = { title: string; text: string; action: string; run: () => Promise<void> }

export default function PilotConfirm({ request, explain, onClose }: { request: Confirmation; explain: (failure: unknown) => string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try { await request.run(); onClose() } catch (failure) { setError(explain(failure)); setBusy(false) }
  }

  return <dialog ref={dialog} className="report-dialog" aria-labelledby="pilot-confirm-title" aria-describedby="pilot-confirm-text" onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
    <form onSubmit={submit}>
      <h2 id="pilot-confirm-title">{request.title}</h2>
      <p id="pilot-confirm-text">{request.text}</p>
      <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
      <div className="report-dialog-actions"><button type="button" autoFocus className="report-cancel-button" disabled={busy} onClick={onClose}>{t('Cancelar')}</button><button type="submit" className="report-confirm-button" disabled={busy}>{busy ? t('Enviando…') : request.action}</button></div>
    </form>
  </dialog>
}
