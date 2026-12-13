"use client"

import { useState } from 'react'
import { X, Receipt, PiggyBank, BookOpen, Settings2, ChevronDown, Undo2 } from 'lucide-react'
import { ENTRY_TYPES, TYPE_DIRECTION, type EntryType } from '@/lib/founder-ledger'
import {
  Modal, Field, btn, field, typeLabel, localToday, inr, fmtDate,
  type Entry, type Founder, type BusinessRow,
} from './ui'

export type FormMode = 'general' | 'funds' | 'expense'

export type EntryValues = {
  entry_date: string; type: string; direction: string; amount: string; category: string; note: string
  upi_id: string; account_no: string; ifsc: string
}

export function EntryModal({ entry, mode, defaults, othersText, busy, onClose, onSave }: {
  entry: Entry | null; mode: FormMode; defaults: Founder; othersText: string; busy: boolean; onClose: () => void
  onSave: (v: EntryValues, sendNow: boolean) => void
}) {
  const types: EntryType[] =
    mode === 'funds' ? ['CAPITAL_INVESTED', 'LOAN_GIVEN']
    : mode === 'expense' ? ['BUSINESS_EXPENSE']
    : [...ENTRY_TYPES]
  const initialType = (entry?.type as EntryType) ?? types[0] ?? 'EXPENSE_PAID'
  const [sendNow, setSendNow] = useState(mode !== 'general')
  const [error, setError] = useState('')
  const [v, setV] = useState<EntryValues>({
    entry_date: entry?.entry_date ?? localToday(),
    type: initialType,
    direction: entry?.direction ?? TYPE_DIRECTION[initialType] ?? 'IN',
    amount: entry ? String(entry.amount) : '',
    category: entry?.category ?? '', note: entry?.note ?? '',
    upi_id: entry ? entry.upi_id ?? '' : mode === 'expense' ? '' : defaults.upi_id ?? '',
    account_no: entry ? entry.account_no ?? '' : mode === 'expense' ? '' : defaults.account_no ?? '',
    ifsc: entry ? entry.ifsc ?? '' : mode === 'expense' ? '' : defaults.ifsc ?? '',
  })
  const set = (k: keyof EntryValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV(p => ({ ...p, [k]: e.target.value }))
  const fixedDirection = TYPE_DIRECTION[v.type as EntryType]
  const isExpense = v.type === 'BUSINESS_EXPENSE'
  const hasPayee = !!(v.upi_id.trim() || v.account_no.trim())
  const [showPayee, setShowPayee] = useState(!isExpense || hasPayee)

  const title = entry ? 'Edit entry' : mode === 'funds' ? 'Add funds to business' : mode === 'expense' ? 'Record business expense' : 'New entry'
  const subtitle = mode === 'funds' ? 'Money you are putting into the business' : mode === 'expense' ? 'Money spent from business funds' : 'A private entry in your own ledger'

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (sendNow && !entry && !isExpense && !hasPayee) { setError('Add a UPI ID or account number to send this for approval.'); return }
    setError('')
    onSave({ ...v, direction: fixedDirection ?? v.direction }, sendNow)
  }

  return (
    <Modal title={title} subtitle={subtitle} icon={mode === 'expense' || isExpense ? Receipt : mode === 'funds' ? PiggyBank : BookOpen}
      tone={mode === 'funds' ? 'emerald' : mode === 'expense' ? 'rose' : 'forest'} onClose={onClose}>
      <form className="space-y-5" onSubmit={submit}>
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-semibold text-on-surface-variant/60">₹</span>
          <input required autoFocus type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="0.00" aria-label="Amount"
            className={`${field} py-4 pl-10 text-3xl font-bold tabular-nums`} value={v.amount} onChange={set('amount')} />
        </div>

        {mode === 'funds' && !entry ? (
          <div className="grid grid-cols-2 gap-3">
            {types.map(t => (
              <button type="button" key={t} onClick={() => setV(p => ({ ...p, type: t, direction: 'IN' }))}
                className={`rounded-xl border p-3 text-left text-sm transition ${v.type === t ? 'border-emerald-600 bg-emerald-50 ring-4 ring-emerald-600/10' : 'border-outline-variant/50 hover:bg-surface-container-low'}`}>
                <span className="block font-semibold text-charcoal-text">{typeLabel(t)}</span>
                <span className="text-[11px] text-on-surface-variant">{t === 'CAPITAL_INVESTED' ? 'Your share in the business' : 'To be paid back to you'}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><input required type="date" className={field} value={v.entry_date} max={localToday()} onChange={set('entry_date')} /></Field>
          {mode === 'general' ? (
            <Field label="Type">
              <select className={field} value={v.type} onChange={e => setV(p => ({ ...p, type: e.target.value, direction: TYPE_DIRECTION[e.target.value as EntryType] ?? p.direction }))}>
                {types.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Type"><div className={`${field} bg-surface-container-low`}>{typeLabel(v.type)}</div></Field>
          )}
        </div>

        {mode === 'general' && !fixedDirection && (
          <Field label="Direction">
            <select className={field} value={v.direction} onChange={set('direction')}>
              <option value="IN">Money in (founder → business)</option><option value="OUT">Money out (business → founder)</option>
            </select>
          </Field>
        )}

        <Field label={isExpense ? 'What was it for?' : 'Category (optional)'} hint={isExpense ? 'For example: packaging, transport, marketing' : undefined}>
          <input className={field} maxLength={50} value={v.category} onChange={set('category')} />
        </Field>
        <Field label="Note (optional)"><textarea className={field} rows={2} maxLength={500} value={v.note} onChange={set('note')} /></Field>

        <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low/60">
          <button type="button" onClick={() => setShowPayee(s => !s)} className="flex w-full items-center justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-sm font-semibold text-charcoal-text">
                {isExpense ? 'Paid to' : mode === 'funds' ? 'Paid into' : 'Payee details'}{' '}
                <span className="font-normal text-on-surface-variant">{isExpense ? '(optional)' : '(required to send for approval)'}</span>
              </span>
              <span className="text-[11px] text-on-surface-variant">UPI ID or bank account</span>
            </span>
            <ChevronDown className={`h-4 w-4 text-on-surface-variant transition ${showPayee ? 'rotate-180' : ''}`} />
          </button>
          {showPayee && (
            <div className="space-y-3 border-t border-outline-variant/30 p-4">
              <Field label="UPI ID"><input className={field} placeholder="name@bank" value={v.upi_id} onChange={set('upi_id')} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Account number"><input className={field} inputMode="numeric" value={v.account_no} onChange={set('account_no')} /></Field>
                <Field label="IFSC"><input className={field} placeholder="SBIN0001234" value={v.ifsc} onChange={set('ifsc')} /></Field>
              </div>
            </div>
          )}
        </div>

        {!entry && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-forest-deep/5 p-3.5 text-sm text-charcoal-text">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-forest-deep" checked={sendNow} onChange={e => setSendNow(e.target.checked)} />
            <span>Send to <b>{othersText}</b> for approval now<span className="block text-[11px] text-on-surface-variant">It reaches the business ledger once they approve.</span></span>
          </label>
        )}

        {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className={btn.soft} onClick={onClose}>Cancel</button>
          <button type="submit" className={btn.primary} disabled={busy}>{busy ? 'Saving…' : sendNow && !entry ? 'Save & send' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function RejectModal({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (c: string) => void }) {
  const [c, setC] = useState('')
  return (
    <Modal title="Reject request" subtitle="The requester will see your reason" icon={X} tone="rose" onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); onSubmit(c) }}>
        <Field label="Reason"><textarea required autoFocus className={field} rows={3} maxLength={500} value={c} onChange={e => setC(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.soft} onClick={onClose}>Cancel</button>
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50" disabled={busy || !c.trim()}>Reject request</button>
        </div>
      </form>
    </Modal>
  )
}

export function ReversalModal({ row, othersText, busy, onClose, onSubmit }: {
  row: BusinessRow; othersText: string; busy: boolean; onClose: () => void; onSubmit: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <Modal title="Request a reversal" subtitle="Posted entries are never edited. A reversal cancels one out." icon={Undo2} tone="rose" onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); onSubmit(reason) }}>
        <div className="rounded-xl bg-surface-container-low p-4 text-sm">
          <p className="font-semibold text-charcoal-text">{typeLabel(row.type)} · {inr(row.amount)}</p>
          <p className="text-xs text-on-surface-variant">{fmtDate(row.entry_date)} · {row.founder?.name}</p>
        </div>
        <Field label="Why should this be reversed?" hint={`${othersText} must approve before the original entry is cancelled out.`}>
          <textarea required autoFocus className={field} rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: wrong amount entered" />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.soft} onClick={onClose}>Cancel</button>
          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50" disabled={busy || !reason.trim()}>Send reversal request</button>
        </div>
      </form>
    </Modal>
  )
}

export function PayoutModal({ founder, busy, onClose, onSave }: {
  founder: Founder; busy: boolean; onClose: () => void
  onSave: (v: { upi_id: string; account_no: string; ifsc: string }) => void
}) {
  const [v, setV] = useState({ upi_id: founder.upi_id ?? '', account_no: founder.account_no ?? '', ifsc: founder.ifsc ?? '' })
  return (
    <Modal title="My payout details" subtitle="Prefilled on your new entries" icon={Settings2} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); onSave(v) }}>
        <Field label="UPI ID"><input className={field} placeholder="name@bank" value={v.upi_id} onChange={e => setV({ ...v, upi_id: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Account number"><input className={field} inputMode="numeric" value={v.account_no} onChange={e => setV({ ...v, account_no: e.target.value })} /></Field>
          <Field label="IFSC"><input className={field} value={v.ifsc} onChange={e => setV({ ...v, ifsc: e.target.value })} /></Field>
        </div>
        <p className="text-[11px] text-on-surface-variant">Each entry keeps its own copy, so changing this later does not alter past entries.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.soft} onClick={onClose}>Cancel</button>
          <button type="submit" className={btn.primary} disabled={busy}>Save</button>
        </div>
      </form>
    </Modal>
  )
}
