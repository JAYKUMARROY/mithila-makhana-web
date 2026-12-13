"use client"

import { useState } from 'react'
import {
  X, Check, Clock, ChevronDown, ChevronLeft, ChevronRight, Search, FilterX, Undo2, Receipt, PiggyBank,
  HandCoins, Banknote, CircleDollarSign, type LucideIcon,
} from 'lucide-react'
import { ENTRY_TYPE_LABELS, EXPIRY_DAYS, PAGE_SIZE } from '@/lib/founder-ledger'

// ---------------------------------------------------------------------------
// types
// ---------------------------------------------------------------------------

export interface Founder { id: string; name: string; email: string; upi_id: string | null; account_no: string | null; ifsc: string | null }
export interface Entry {
  id: string; entry_date: string; type: string; direction: 'IN' | 'OUT'; amount: number | string
  category: string | null; note: string | null; upi_id: string | null; account_no: string | null; ifsc: string | null
  status: 'PRIVATE' | 'REQUESTED' | 'POSTED'; deleted_at?: string | null
}
export interface Approval { approver_id?: string; decision: string; comment?: string | null; approver?: { name: string } | null }
export interface RequestRow extends Omit<Entry, 'status'> {
  status: string; kind?: 'ENTRY' | 'REVERSAL'; reason?: string | null; created_at: string; resolved_at?: string | null
  last_reminded_at?: string | null; reminder_count?: number
  requester?: { name: string } | null; approvals?: Approval[]
}
export interface DecisionRow { decision: string; comment: string | null; decided_at: string; request: RequestRow }
export interface BusinessRow extends Omit<Entry, 'status'> { founder?: { name: string } | null; posted_at: string; reverses_id?: string | null }
export interface Summary {
  founders: { id: string; name: string; net: number }[]
  fundsAdded: number; paidOut: number; cashBalance: number; expenses: number; salesRevenue: number; balanceWithSales: number
}
export type Payee = { upi_id: string | null; account_no: string | null; ifsc: string | null }

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

export const inr = (n: number | string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n))
export const typeLabel = (t: string) => ENTRY_TYPE_LABELS[t as keyof typeof ENTRY_TYPE_LABELS] ?? t
export const maskAccount = (a: string) => `••••${a.slice(-4)}`
export const payeeLine = (r: Payee) =>
  [r.upi_id, r.account_no ? `A/c ${maskAccount(r.account_no)}` : null].filter(Boolean).join('  ·  ')
export const initials = (name: string) => name.split(/\s+/).map(n => n[0]).join('').slice(0, 2).toUpperCase()
export const localToday = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in the user's own timezone
export const fmtDate = (d: string) =>
  new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  const d = Math.floor(s / 86400)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/** "Waiting 3 days · expires in 11 days" for a pending request. */
export function waitingText(createdAt: string): { text: string; urgent: boolean } {
  const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000)
  const left = Math.max(0, EXPIRY_DAYS - days)
  return {
    text: `Waiting ${days === 0 ? 'since today' : `${days} day${days === 1 ? '' : 's'}`} · expires in ${left} day${left === 1 ? '' : 's'}`,
    urgent: left <= 3,
  }
}

export const TYPE_ICON: Record<string, LucideIcon> = {
  CAPITAL_INVESTED: PiggyBank, LOAN_GIVEN: HandCoins, EXPENSE_PAID: Receipt, BUSINESS_EXPENSE: Receipt,
  REIMBURSEMENT: Undo2, WITHDRAWAL: Banknote, LOAN_REPAID: HandCoins, OTHER: CircleDollarSign,
}

const AVATAR_TONES = [
  'from-emerald-500 to-teal-600', 'from-amber-400 to-orange-500', 'from-sky-500 to-indigo-600',
  'from-rose-400 to-pink-600', 'from-violet-500 to-purple-600',
]
const avatarTone = (name: string) => AVATAR_TONES[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_TONES.length]

export const field = 'w-full rounded-xl border border-outline-variant/50 bg-white px-3.5 py-2.5 text-sm text-charcoal-text placeholder:text-on-surface-variant/50 transition focus:border-forest-deep focus:outline-none focus:ring-4 focus:ring-forest-deep/10 disabled:bg-surface-container-low'
export const filterField = 'rounded-lg border border-transparent bg-surface-container-low px-3 py-2 text-sm text-charcoal-text transition hover:border-outline-variant/60 focus:border-forest-deep focus:outline-none focus:ring-4 focus:ring-forest-deep/10'
export const btn = {
  primary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-forest-deep px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-forest-deep/90 hover:shadow-md active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
  gold: 'inline-flex items-center justify-center gap-2 rounded-xl bg-gold-accent px-4 py-2.5 text-sm font-semibold text-forest-deep shadow-sm transition hover:brightness-105 hover:shadow-md active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
  glass: 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-medium text-white backdrop-blur transition hover:bg-white/20 active:scale-[0.98]',
  soft: 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-forest-deep transition hover:bg-forest-deep/10 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
}

export function csvCell(v: unknown): string {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // neutralise spreadsheet formulas
  return `"${s.replace(/"/g, '""')}"`
}

export function downloadCsv(rows: BusinessRow[], reversed: Set<string>) {
  const header = ['Date', 'Founder', 'Type', 'Direction', 'Amount', 'Category', 'Note', 'UPI ID', 'Account No', 'IFSC', 'Status']
  const lines = rows.map(r => [
    r.entry_date, r.founder?.name, typeLabel(r.type), r.direction, r.amount, r.category, r.note, r.upi_id, r.account_no, r.ifsc,
    r.reverses_id ? 'Reversal' : reversed.has(r.id) ? 'Reversed' : '',
  ].map(csvCell).join(','))
  const blob = new Blob([[header.map(csvCell).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `business-ledger-${localToday()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const s = size === 'sm' ? 'h-6 w-6 text-[10px]' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-8 w-8 text-xs'
  return (
    <span title={name} className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white ring-2 ring-white ${s} ${avatarTone(name)}`}>
      {initials(name)}
    </span>
  )
}

const PILL: Record<string, string> = {
  PRIVATE: 'bg-slate-100 text-slate-600 ring-slate-200',
  CANCELLED: 'bg-slate-100 text-slate-600 ring-slate-200',
  REQUESTED: 'bg-amber-50 text-amber-700 ring-amber-200',
  PENDING: 'bg-amber-50 text-amber-700 ring-amber-200',
  POSTED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-200',
  EXPIRED: 'bg-orange-50 text-orange-700 ring-orange-200',
}
const PILL_LABEL: Record<string, string> = { PRIVATE: 'Draft', REQUESTED: 'Awaiting approval', POSTED: 'In business ledger' }

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset ${PILL[status] ?? PILL.PRIVATE}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {PILL_LABEL[status] ?? status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  )
}

export function Tag({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'amber' | 'violet' }) {
  const c = tone === 'amber' ? 'bg-amber-100 text-amber-800' : tone === 'violet' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-600'
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${c}`}>{children}</span>
}

export function Votes({ approvals }: { approvals: Approval[] }) {
  if (!approvals.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {approvals.map((a, i) => {
        const tone = a.decision === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : a.decision === 'REJECTED' ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-slate-50 text-slate-500 ring-slate-200'
        const Icon = a.decision === 'APPROVED' ? Check : a.decision === 'REJECTED' ? X : Clock
        return (
          <span key={i} title={a.comment ?? undefined} className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-[11px] ring-1 ring-inset ${tone}`}>
            <Avatar name={a.approver?.name ?? '?'} size="sm" />
            {a.approver?.name?.split(' ')[0] ?? '—'}
            <Icon className="h-3 w-3" />
          </span>
        )
      })}
    </div>
  )
}

export function Modal({ title, subtitle, icon: Icon, tone = 'forest', onClose, children }: {
  title: string; subtitle?: string; icon: LucideIcon; tone?: 'forest' | 'emerald' | 'rose'; onClose: () => void; children: React.ReactNode
}) {
  const bg = tone === 'emerald' ? 'from-emerald-600 to-teal-700' : tone === 'rose' ? 'from-rose-600 to-orange-600' : 'from-forest-deep to-[#3f6b52]'
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="animate-in fade-in zoom-in-95 slide-in-from-bottom-4 max-h-[92vh] w-full max-w-lg overflow-hidden rounded-t-3xl bg-white shadow-2xl duration-200 sm:rounded-3xl">
        <div className={`relative flex items-center gap-3 bg-gradient-to-r px-6 py-5 text-white ${bg}`}>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lg font-semibold">{title}</h3>
            {subtitle && <p className="truncate text-xs text-white/75">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="max-h-[calc(92vh-5rem)] overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant/80">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-on-surface-variant/70">{hint}</span>}
    </label>
  )
}

export function StatCard({ label, value, icon: Icon, tone = 'neutral', hint }: {
  label: string; value: string; icon: LucideIcon; tone?: 'neutral' | 'green' | 'rose' | 'gold' | 'bad'; hint?: string
}) {
  const chip = tone === 'green' ? 'bg-emerald-100 text-emerald-700' : tone === 'rose' ? 'bg-rose-100 text-rose-700'
    : tone === 'gold' ? 'bg-amber-100 text-amber-700' : tone === 'bad' ? 'bg-rose-100 text-rose-700' : 'bg-forest-deep/10 text-forest-deep'
  return (
    <div className="group rounded-2xl border border-outline-variant/30 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-on-surface-variant">{label}</p>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${chip}`}><Icon className="h-4 w-4" /></span>
      </div>
      <p className={`mt-3 text-2xl font-bold tracking-tight ${tone === 'bad' ? 'text-rose-600' : 'text-forest-deep'}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-on-surface-variant/70">{hint}</p>}
    </div>
  )
}

export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-3xl border border-dashed border-outline-variant/60 bg-white/60 px-6 py-14 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-forest-deep/10 text-forest-deep"><Icon className="h-7 w-7" /></span>
      <h3 className="mt-4 text-lg font-semibold text-forest-deep">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-on-surface-variant">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Skeleton() {
  return (
    <div className="space-y-4 p-1">
      <div className="h-56 animate-pulse rounded-[2rem] bg-forest-deep/10" />
      <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />)}</div>
      {[0, 1, 2, 3].map(i => <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />)}
    </div>
  )
}

export function FilterBar({ children, active, onClear }: { children: React.ReactNode; active: boolean; onClear: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-outline-variant/30 bg-white p-2.5 shadow-sm">
      {children}
      {active && <button onClick={onClear} className={`${btn.soft} ml-auto`}><FilterX className="h-3.5 w-3.5" /> Clear</button>}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[200px] flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant/60" />
      <input type="search" className={`${filterField} w-full pl-9`} placeholder={placeholder} aria-label={placeholder}
        maxLength={50} value={value} onChange={e => onChange(e.target.value)} />
    </div>
  )
}

export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  if (total <= PAGE_SIZE) return null
  const pages = Math.ceil(total / PAGE_SIZE)
  const from = (page - 1) * PAGE_SIZE + 1
  const to = Math.min(total, page * PAGE_SIZE)
  return (
    <div className="flex items-center justify-between rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 text-sm shadow-sm">
      <span className="text-on-surface-variant">{from}–{to} of {total}</span>
      <div className="flex items-center gap-1">
        <button className={btn.soft} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /> Prev</button>
        <span className="px-2 text-xs text-on-surface-variant">{page} / {pages}</span>
        <button className={btn.soft} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">Next <ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  )
}

/** One ledger line. Click to expand the full details. */
export function LedgerRow({ item, who, status, votes, actions, footer, tag, note, muted }: {
  item: Omit<Entry, 'status'>
  who?: string; status?: string; votes?: Approval[]; actions?: React.ReactNode; footer?: React.ReactNode
  tag?: React.ReactNode; note?: React.ReactNode; muted?: boolean
}) {
  const [open, setOpen] = useState(false)
  const Icon = TYPE_ICON[item.type] ?? CircleDollarSign
  const isIn = item.direction === 'IN'
  const isExpense = item.type === 'BUSINESS_EXPENSE'
  const chip = isExpense ? 'bg-rose-100 text-rose-600' : isIn ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
  const detail = [
    ['Category', item.category], ['Note', item.note], ['UPI ID', item.upi_id], ['Account number', item.account_no], ['IFSC', item.ifsc],
  ].filter(([, v]) => v) as [string, string][]

  return (
    <div className={`overflow-hidden rounded-2xl border border-outline-variant/30 bg-white shadow-sm transition hover:shadow-md ${muted ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <button onClick={() => setOpen(o => !o)} className="flex min-w-0 flex-1 basis-64 items-center gap-4 text-left" aria-expanded={open}>
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${chip}`}><Icon className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="truncate font-semibold text-charcoal-text">{typeLabel(item.type)}</span>
              {tag}
              {item.category && <span className="hidden truncate rounded-full bg-surface-container-low px-2 py-0.5 text-[11px] text-on-surface-variant sm:inline">{item.category}</span>}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-on-surface-variant">
              <span>{fmtDate(item.entry_date)}</span>
              {who && <><span>·</span><span className="inline-flex items-center gap-1.5"><Avatar name={who} size="sm" />{who}</span></>}
              {payeeLine(item) && <><span>·</span><span className="truncate">{payeeLine(item)}</span></>}
            </span>
            {note && <span className="mt-1 block text-xs">{note}</span>}
          </span>
        </button>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className={`text-lg font-bold tabular-nums ${muted ? 'line-through' : ''} ${isExpense ? 'text-rose-600' : isIn ? 'text-emerald-600' : 'text-amber-600'}`}>
              {isIn ? '+' : '−'}{inr(item.amount)}
            </p>
            {status && <div className="mt-1 flex justify-end"><StatusPill status={status} /></div>}
          </div>
          <ChevronDown className={`h-4 w-4 shrink-0 text-on-surface-variant/60 transition ${open ? 'rotate-180' : ''}`} />
        </div>

        {(votes?.length || actions) ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-outline-variant/20 pt-3">
            {votes?.length ? <Votes approvals={votes} /> : <span />}
            {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
          </div>
        ) : null}
      </div>

      {open && (
        <div className="animate-in fade-in slide-in-from-top-1 border-t border-outline-variant/20 bg-surface-container-low/60 px-5 py-4 duration-150">
          {detail.length ? (
            <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
              {detail.map(([k, v]) => (
                <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant/70">{k}</dt><dd className="mt-0.5 break-words text-charcoal-text">{v}</dd></div>
              ))}
            </dl>
          ) : <p className="text-sm text-on-surface-variant">No extra details.</p>}
          {votes?.some(v => v.comment) && (
            <ul className="mt-3 space-y-1 text-sm">
              {votes.filter(v => v.comment).map((v, i) => <li key={i} className="text-on-surface-variant"><b className="text-charcoal-text">{v.approver?.name}:</b> “{v.comment}”</li>)}
            </ul>
          )}
          {footer}
        </div>
      )}
    </div>
  )
}
