"use client"

import { BarChart3, History, Scale, ShoppingBag, AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { computeReports } from '@/lib/founder-ledger'
import { Avatar, Empty, Pager, inr, timeAgo, typeLabel } from './ui'

export type Reports = ReturnType<typeof computeReports>

export interface ActivityRow {
  id: number; created_at: string; action: string; actor: string
  type: string | null; amount: number | null; direction: string | null; comment: string | null
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export function ReportsView({ data }: { data: Reports | null }) {
  if (!data) return <Empty icon={BarChart3} title="Reports are not available" text="Could not load the report data. Try again in a moment." />

  const max = Math.max(1, ...data.months.flatMap(m => [m.fundsAdded, m.paidOut, m.sales]))
  const hasData = data.months.some(m => m.fundsAdded || m.paidOut || m.sales || m.expenses)
  const bar = (v: number) => `${Math.max(v > 0 ? 3 : 0, Math.round((v / max) * 100))}%`

  return (
    <section className="space-y-5">
      <div className="rounded-3xl border border-outline-variant/30 bg-white p-5 shadow-sm md:p-6">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-semibold text-forest-deep"><BarChart3 className="h-4 w-4" /> Last 12 months</h3>
          <div className="flex flex-wrap gap-4 text-xs text-on-surface-variant">
            <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Funds added</span>
            <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Paid out</span>
            <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-gold-accent" /> Sales (delivered orders)</span>
          </div>
        </div>
        {!hasData ? (
          <p className="py-10 text-center text-sm text-on-surface-variant">Nothing to chart yet. Figures appear here once entries are posted.</p>
        ) : (
          <div className="mt-4 overflow-x-auto pb-1">
            <div className="flex min-w-[640px] items-end gap-2">
              {data.months.map(m => (
                <div key={m.month} className="flex flex-1 flex-col items-center gap-2"
                  title={`${m.label}\nFunds added ${inr(m.fundsAdded)}\nPaid out ${inr(m.paidOut)}\nExpenses ${inr(m.expenses)}\nSales ${inr(m.sales)}`}>
                  <div className="flex h-44 w-full items-end justify-center gap-1">
                    <span className="w-1/4 rounded-t bg-emerald-500 transition-all duration-500" style={{ height: bar(m.fundsAdded) }} />
                    <span className="w-1/4 rounded-t bg-rose-500 transition-all duration-500" style={{ height: bar(m.paidOut) }} />
                    <span className="w-1/4 rounded-t bg-gold-accent transition-all duration-500" style={{ height: bar(m.sales) }} />
                  </div>
                  <span className="text-[11px] text-on-surface-variant">{m.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-3xl border border-outline-variant/30 bg-white p-5 shadow-sm md:p-6">
          <h3 className="mb-4 flex items-center gap-2 text-base font-semibold text-forest-deep"><ShoppingBag className="h-4 w-4" /> Where the money went</h3>
          {data.categories.length === 0 ? (
            <p className="py-6 text-center text-sm text-on-surface-variant">No expenses recorded yet.</p>
          ) : (
            <ul className="space-y-3.5">
              {data.categories.slice(0, 8).map(c => (
                <li key={c.name}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-charcoal-text">{c.name}</span>
                    <span className="shrink-0 tabular-nums text-on-surface-variant">{inr(c.total)} · {c.pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-container-low">
                    <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-400 transition-all duration-500" style={{ width: `${Math.max(2, c.pct)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-3xl border border-outline-variant/30 bg-white p-5 shadow-sm md:p-6">
          <h3 className="mb-4 flex items-center gap-2 text-base font-semibold text-forest-deep"><Scale className="h-4 w-4" /> Settle-up</h3>
          <ul className="space-y-3">
            {data.settle.founders.map(f => (
              <li key={f.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-container-low/70 p-3">
                <span className="flex items-center gap-3"><Avatar name={f.name} size="lg" /><span className="text-sm font-medium text-charcoal-text">{f.name}</span></span>
                <span className="text-right text-sm">
                  {f.net === 0 ? <span className="text-on-surface-variant">Settled</span>
                    : f.net > 0 ? <><span className="block text-[11px] text-on-surface-variant">Business owes</span><b className="tabular-nums text-forest-deep">{inr(f.net)}</b></>
                    : <><span className="block text-[11px] text-on-surface-variant">Owes the business</span><b className="tabular-nums text-rose-600">{inr(-f.net)}</b></>}
                </span>
              </li>
            ))}
          </ul>
          <div className={`mt-4 flex items-start gap-2.5 rounded-xl p-3.5 text-sm ${data.settle.shortfall > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
            {data.settle.shortfall > 0 ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
            <p>
              {data.settle.totalOwed === 0 ? 'The business owes nothing to any founder.'
                : data.settle.shortfall > 0
                  ? `Cash balance ${inr(data.settle.cashBalance)} is ${inr(data.settle.shortfall)} short of the ${inr(data.settle.totalOwed)} owed to founders.`
                  : `Cash balance ${inr(data.settle.cashBalance)} covers the ${inr(data.settle.totalOwed)} owed to founders.`}
            </p>
          </div>
          <p className="mt-3 text-[11px] text-on-surface-variant">Capital a founder invested counts as owed back. Treat it as equity if that is not what you intend.</p>
        </div>
      </div>

      <p className="text-center text-xs text-on-surface-variant">
        Sales are delivered website orders ({inr(data.sales)} in total). They are reported separately and are not part of the founder cash balance.
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

function describe(a: ActivityRow): string {
  const what = a.type ? `${typeLabel(a.type).toLowerCase()}${a.amount != null ? ` ${inr(a.amount)}` : ''}` : 'a request'
  switch (a.action) {
    case 'ENTRY_CREATED': return `added a private entry (${what})`
    case 'ENTRY_UPDATED': return `edited a private entry (${what})`
    case 'ENTRY_DELETED': return 'deleted a private entry'
    case 'ENTRY_RESTORED': return 'restored a private entry'
    case 'REQUEST_SUBMITTED': return `sent ${what} for approval`
    case 'REVERSAL_SUBMITTED': return `asked to reverse ${what}`
    case 'REQUEST_APPROVED': return `approved ${what}`
    case 'REQUEST_REJECTED': return `rejected ${what}`
    case 'REQUEST_CANCELLED': return `cancelled ${what}`
    case 'REQUEST_REMINDER': return `sent a reminder about ${what}`
    case 'REQUEST_EXPIRED': return `expired after waiting too long (${what})`
    case 'POSTED_TO_BUSINESS_LEDGER': return `posted ${what} to the business ledger`
    default: return a.action.toLowerCase().replace(/_/g, ' ')
  }
}

const DOT: Record<string, string> = {
  POSTED_TO_BUSINESS_LEDGER: 'bg-emerald-500', REQUEST_APPROVED: 'bg-emerald-500',
  REQUEST_REJECTED: 'bg-rose-500', REQUEST_EXPIRED: 'bg-orange-500', REVERSAL_SUBMITTED: 'bg-rose-400',
  REQUEST_SUBMITTED: 'bg-amber-500', REQUEST_REMINDER: 'bg-amber-400',
}

export function ActivityView({ rows, total, page, onPage }: { rows: ActivityRow[]; total: number; page: number; onPage: (p: number) => void }) {
  if (rows.length === 0) {
    return <Empty icon={History} title="No activity yet" text="Requests, approvals and postings are recorded here. Your private entries are only visible to you." />
  }
  return (
    <section className="space-y-4">
      <ol className="relative space-y-1 rounded-3xl border border-outline-variant/30 bg-white p-4 shadow-sm md:p-6">
        {rows.map(a => (
          <li key={a.id} className="flex items-start gap-3.5 rounded-xl px-2 py-3 transition hover:bg-surface-container-low/60">
            <span className="relative mt-0.5"><Avatar name={a.actor} /><i className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white ${DOT[a.action] ?? 'bg-slate-400'}`} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-charcoal-text"><b>{a.actor}</b> {describe(a)}</p>
              {a.comment && <p className="mt-0.5 text-xs italic text-on-surface-variant">“{a.comment}”</p>}
            </div>
            <time dateTime={a.created_at} title={new Date(a.created_at).toLocaleString('en-IN')} className="shrink-0 text-xs text-on-surface-variant">{timeAgo(a.created_at)}</time>
          </li>
        ))}
      </ol>
      <Pager page={page} total={total} onPage={onPage} />
    </section>
  )
}
