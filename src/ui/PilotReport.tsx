// OLIMPO-113: a real report. The database keeps a copy of what was reported, which only the staff reads.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ReportReason } from '../domain/models'
import { t } from '../i18n/index'
import { AccountError } from '../services/account-errors'
import type { CommunityService } from '../services/contracts'
import type { createDrafts } from '../services/room-feed'
import type { ReportTarget } from './PilotCity'
import { reasons } from './ReportDialog'

export default function PilotReport({ target, community, drafts, explain, onCancel, onDone }: {
  target: ReportTarget
  community: CommunityService
  drafts: ReturnType<typeof createDrafts>
  explain: (failure: unknown) => string
  onCancel: () => void
  onDone: (already: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const draftName = `report:${target.targetId}`
  const [kept] = useState(() => drafts.getForm<{ reason: ReportReason | ''; note: string }>(draftName))
  const [reason, setReason] = useState<ReportReason | ''>(kept?.reason ?? '')
  const [note, setNote] = useState(kept?.note ?? '')
  const change = (next: { reason: ReportReason | ''; note: string }) => { setReason(next.reason); setNote(next.note); drafts.setForm(draftName, next) }
  const cancel = () => { if (!busy) { drafts.setForm(draftName, null); onCancel() } }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!reason || busy) return
    setBusy(true)
    setError('')
    try {
      await community.report({ targetType: target.targetType, targetId: target.targetId, reason, note })
      drafts.setForm(draftName, null)
      onDone(false)
    } catch (failure) {
      if (failure instanceof AccountError && failure.code === 'already-reported') { drafts.setForm(draftName, null); onDone(true); return }
      setError(explain(failure))
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="report-dialog" aria-labelledby="pilot-report-title" onCancel={(event) => { event.preventDefault(); cancel() }}>
    <form onSubmit={submit}>
      <h2 id="pilot-report-title">{t('Denunciar')} {target.label}</h2>
      {kept && <p className="pilot-notice" role="status">{t('Recuperamos o que você ainda não tinha enviado.')}</p>}
      <label htmlFor="pilot-report-reason">{t('Motivo da denúncia')}</label>
      <select id="pilot-report-reason" required autoFocus value={reason} onChange={(event) => change({ reason: event.target.value as ReportReason | '', note })}>
        <option value="" disabled>{t('Selecione um motivo')}</option>
        {reasons.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
      <label htmlFor="pilot-report-note">{t('Observação opcional')} <span>{t('até 240 caracteres')}</span></label>
      <textarea id="pilot-report-note" value={note} maxLength={240} rows={3} onChange={(event) => change({ reason, note: event.target.value })} placeholder={t('Acrescente um contexto breve, sem dados pessoais.')} />
      <p className="safety-note">{t('A equipe do piloto recebe a denúncia com uma cópia do que foi denunciado. A outra pessoa não é avisada. Ainda não há prazo de resposta definido. Em caso de perigo, procure as autoridades (no Brasil, Disque 100 ou 190).')}</p>
      <div role="alert">{error && <p className="pilot-error">{error}</p>}</div>
      <div className="report-dialog-actions"><button type="button" className="report-cancel-button" disabled={busy} onClick={cancel}>{t('Cancelar')}</button><button type="submit" className="report-confirm-button" disabled={!reason || busy}>{busy ? t('Enviando…') : t('Enviar denúncia')}</button></div>
    </form>
  </dialog>
}
