"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen, Inbox, Send, Landmark, Plus, Pencil, Trash2, Download, Check, X, Undo2, Settings2, Receipt,
  Wallet, TrendingUp, TrendingDown, ShieldCheck, BellRing, CheckCheck, ArchiveRestore, History, BarChart3, type LucideIcon,
} from 'lucide-react'
import {
  getMyFounder, getFounders, listMyEntries, getMyTotals, listDeletedEntries, restoreEntry, createEntry, updateEntry,
  deleteEntry, updateMyPayout, approveRequests, submitRequest, submitReversal, cancelRequest, remindRequest, decideRequest,
  listMyRequests, listInbox, listMyDecisions, getInboxCount, listBusinessLedger, exportBusinessLedger,
  getBusinessSummary, getReports, listActivity,
} from '@/app/actions/founder-ledger'
import { ENTRY_TYPES, founderEffect } from '@/lib/founder-ledger'
import { useToast } from '@/components/toast'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import {
  Avatar, Empty, FilterBar, LedgerRow, Pager, SearchBox, Skeleton, StatCard, Tag, btn, downloadCsv, filterField, inr,
  timeAgo, typeLabel, waitingText,
  type BusinessRow, type DecisionRow, type Entry, type Founder, type RequestRow, type Summary,
} from '@/components/founder-ledger/ui'
import { EntryModal, PayoutModal, RejectModal, ReversalModal, type FormMode } from '@/components/founder-ledger/modals'
import { ActivityView, ReportsView, type ActivityRow, type Reports } from '@/components/founder-ledger/views'

type Tab = 'mine' | 'requests' | 'inbox' | 'business' | 'reports' | 'activity'

const EMPTY_SUMMARY: Summary = { founders: [], fundsAdded: 0, paidOut: 0, cashBalance: 0, expenses: 0, salesRevenue: 0, balanceWithSales: 0 }
const MY_DEFAULT = { type: '', status: '', from: '', to: '', q: '', page: 1 }
const BIZ_DEFAULT = { founderId: '', type: '', from: '', to: '', q: '', page: 1 }

export default function FounderLedgerPage() {
  const { showToast } = useToast()
  const [me, setMe] = useState<Founder | null>(null)
  const [denied, setDenied] = useState(false)
  const [tab, setTab] = useState<Tab>('mine')
  const [loading, setLoading] = useState(true)

  const [entries, setEntries] = useState<Entry[]>([])
  const [entriesTotal, setEntriesTotal] = useState(0)
  const [totals, setTotals] = useState<{ type: string; direction: string; amount: number | string }[]>([])
  const [deleted, setDeleted] = useState<Entry[]>([])
  const [requests, setRequests] = useState<RequestRow[]>([])
  const [inbox, setInbox] = useState<RequestRow[]>([])
  const [decisions, setDecisions] = useState<DecisionRow[]>([])
  const [business, setBusiness] = useState<BusinessRow[]>([])
  const [businessTotal, setBusinessTotal] = useState(0)
  const [reversed, setReversed] = useState<Set<string>>(new Set())
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY)
  const [founders, setFounders] = useState<{ id: string; name: string }[]>([])
  const [inboxCount, setInboxCount] = useState(0)
  const [reports, setReports] = useState<Reports | null>(null)
  const [activity, setActivity] = useState<{ rows: ActivityRow[]; total: number }>({ rows: [], total: 0 })
  const [actPage, setActPage] = useState(1)
  const [tick, setTick] = useState(0)

  const [myF, setMyF] = useState(MY_DEFAULT)
  const [bizF, setBizF] = useState(BIZ_DEFAULT)
  const [qMine, setQMine] = useState('')
  const [qBiz, setQBiz] = useState('')
  const [showDeleted, setShowDeleted] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [seenAt, setSeenAt] = useState(0)

  const [form, setForm] = useState<{ entry: Entry | null; mode: FormMode } | null>(null)
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [rejecting, setRejecting] = useState<RequestRow | null>(null)
  const [reversing, setReversing] = useState<BusinessRow | null>(null)
  const [approvingAll, setApprovingAll] = useState(false)
  const [payoutOpen, setPayoutOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const prevInbox = useRef<number | null>(null)

  const patchMy = (p: Partial<typeof MY_DEFAULT>) => setMyF(f => ({ ...f, page: 1, ...p }))
  const patchBiz = (p: Partial<typeof BIZ_DEFAULT>) => setBizF(f => ({ ...f, page: 1, ...p }))

  // Debounce the two search boxes.
  useEffect(() => { const t = setTimeout(() => setMyF(f => f.q === qMine ? f : { ...f, q: qMine, page: 1 }), 350); return () => clearTimeout(t) }, [qMine])
  useEffect(() => { const t = setTimeout(() => setBizF(f => f.q === qBiz ? f : { ...f, q: qBiz, page: 1 }), 350); return () => clearTimeout(t) }, [qBiz])

  const refresh = useCallback(async () => {
    const [e, t, r, i, d, b, s, c, fl, del] = await Promise.all([
      listMyEntries(myF), getMyTotals(myF), listMyRequests(), listInbox(), listMyDecisions(),
      listBusinessLedger(bizF), getBusinessSummary(), getInboxCount(), getFounders(),
      showDeleted ? listDeletedEntries() : Promise.resolve([]),
    ])
    setEntries(e.rows as unknown as Entry[]); setEntriesTotal(e.total); setTotals(t)
    setRequests(r as unknown as RequestRow[]); setInbox(i as unknown as RequestRow[]); setDecisions(d as unknown as DecisionRow[])
    setBusiness(b.rows as unknown as BusinessRow[]); setBusinessTotal(b.total); setReversed(new Set(b.reversed))
    setSummary(s as Summary); setInboxCount(c); setFounders(fl); setDeleted(del as unknown as Entry[])
    prevInbox.current = c
    setTick(n => n + 1)
  }, [myF, bizF, showDeleted])

  useEffect(() => {
    let cancelled = false
    getMyFounder().then(f => {
      if (cancelled) return
      if (!f) { setDenied(true); setLoading(false); return }
      setMe(f as Founder)
      const stored = Number(localStorage.getItem(`founder-ledger:seen:${f.id}`))
      setSeenAt(stored || Date.now())
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!me) return
    let cancelled = false
    ;(async () => {
      await refresh()
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [me, refresh])

  // Lazy tabs
  useEffect(() => {
    if (!me) return
    if (tab === 'reports') getReports().then(r => setReports(r as Reports | null))
    if (tab === 'activity') listActivity(actPage).then(a => setActivity(a as { rows: ActivityRow[]; total: number }))
  }, [me, tab, tick, actPage])

  // In-app notifications: poll for new requests while the page is open.
  useEffect(() => {
    if (!me) return
    const id = setInterval(async () => {
      if (document.hidden) return
      const c = await getInboxCount()
      if (prevInbox.current !== null && c > prevInbox.current) {
        showToast('A founder sent you a new request.', 'success')
        await refresh()
      }
      prevInbox.current = c
      setInboxCount(c)
    }, 60_000)
    return () => clearInterval(id)
  }, [me, refresh, showToast])

  // Opening "My Requests" marks decisions as seen.
  useEffect(() => {
    if (tab !== 'requests' || !me) return
    const now = Date.now()
    localStorage.setItem(`founder-ledger:seen:${me.id}`, String(now))
    const t = setTimeout(() => setSeenAt(now), 1500)
    return () => clearTimeout(t)
  }, [tab, me])

  async function run(fn: () => Promise<{ error?: string }>, ok: string) {
    setBusy(true)
    const res = await fn()
    setBusy(false)
    if (res.error) { showToast(res.error, 'error'); return false }
    showToast(ok, 'success')
    await refresh()
    return true
  }

  if (loading) return <div className="mx-auto w-full max-w-[1200px]"><Skeleton /></div>
  if (denied || !me) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-3xl border border-outline-variant/30 bg-white p-10 text-center shadow-sm">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-forest-deep/10 text-forest-deep"><ShieldCheck className="h-6 w-6" /></span>
        <h1 className="mt-4 text-2xl font-bold text-forest-deep">Founders only</h1>
        <p className="mt-2 text-sm text-on-surface-variant">This section is available to founders. Ask a founder for access.</p>
      </div>
    )
  }

  const others = founders.filter(f => f.id !== me.id).map(f => f.name)
  const othersText = others.length ? new Intl.ListFormat('en').format(others) : 'the other founders'
  const firstName = me.name.split(' ')[0]

  // Business expenses are paid from business funds, so they don't change what the business owes me.
  const mine = totals.filter(e => e.type !== 'BUSINESS_EXPENSE')
  const mineIn = mine.filter(e => e.direction === 'IN').reduce((s, e) => s + Number(e.amount), 0)
  const mineOut = mine.filter(e => e.direction === 'OUT').reduce((s, e) => s + Number(e.amount), 0)
  const mineNet = totals.reduce((s, e) => s + founderEffect(e.type, e.direction, Number(e.amount)), 0)
  const usedPct = summary.fundsAdded > 0 ? Math.min(100, Math.round((summary.paidOut / summary.fundsAdded) * 100)) : 0
  const newlyResolved = requests.filter(r => r.status !== 'PENDING' && r.resolved_at && new Date(r.resolved_at).getTime() > seenAt).length

  const tabs: { id: Tab; label: string; icon: LucideIcon; badge?: number; dot?: boolean }[] = [
    { id: 'mine', label: 'My Ledger', icon: BookOpen },
    { id: 'requests', label: 'My Requests', icon: Send, badge: newlyResolved },
    { id: 'inbox', label: 'Inbox', icon: Inbox, badge: inboxCount },
    { id: 'business', label: 'Business Ledger', icon: Landmark },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'activity', label: 'Activity', icon: History },
  ]
  const myFiltered = !!(myF.type || myF.status || myF.from || myF.to || myF.q)
  const bizFiltered = !!(bizF.founderId || bizF.type || bizF.from || bizF.to || bizF.q)
  const clearMy = () => { setQMine(''); setMyF(MY_DEFAULT) }
  const clearBiz = () => { setQBiz(''); setBizF(BIZ_DEFAULT) }

  const reversalTag = (r: RequestRow) => r.kind === 'REVERSAL' ? <Tag tone="violet">Reversal</Tag> : null
  const reasonFooter = (r: RequestRow) => r.reason ? <p className="mt-3 text-sm text-on-surface-variant"><b className="text-charcoal-text">Reason:</b> {r.reason}</p> : null

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      {/* ------------------------------ hero ------------------------------ */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-forest-deep via-[#34604a] to-[#1d382a] p-6 text-white shadow-xl md:p-10">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-gold-accent/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -left-16 h-64 w-64 rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium tracking-wide backdrop-blur">
                <Landmark className="h-3.5 w-3.5 text-gold-accent" /> Founder Ledger
              </span>
              <div className="flex -space-x-2">{founders.map(f => <Avatar key={f.id} name={f.name} />)}</div>
              <span className="text-xs text-white/70">{founders.length} founder{founders.length === 1 ? '' : 's'}</span>
            </div>
            <div>
              <p className="text-sm text-white/70">Hello, {firstName}. Business cash balance</p>
              <p className={`mt-1 text-5xl font-bold tracking-tight md:text-6xl ${summary.cashBalance < 0 ? 'text-rose-300' : ''}`}>{inr(summary.cashBalance)}</p>
            </div>
            <div className="max-w-md space-y-2">
              <div className="h-2 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-gradient-to-r from-gold-accent to-amber-300 transition-all duration-700" style={{ width: `${usedPct}%` }} />
              </div>
              <p className="text-xs text-white/70">{inr(summary.paidOut)} paid out of {inr(summary.fundsAdded)} funds added ({usedPct}%)</p>
              {summary.salesRevenue > 0 && (
                <p className="text-xs text-white/70">With {inr(summary.salesRevenue)} of delivered website sales: <b className="text-white">{inr(summary.balanceWithSales)}</b></p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col">
            <button className={btn.gold} onClick={() => setForm({ entry: null, mode: 'funds' })}><Plus className="h-4 w-4" /> Add funds to business</button>
            <button className={btn.glass} onClick={() => setForm({ entry: null, mode: 'expense' })}><Receipt className="h-4 w-4" /> Record business expense</button>
            <button className={btn.glass} onClick={() => setPayoutOpen(true)}><Settings2 className="h-4 w-4" /> My payout details</button>
          </div>
        </div>
      </section>

      {/* ------------------------------ tabs ------------------------------ */}
      <nav className="flex gap-1.5 overflow-x-auto rounded-2xl border border-outline-variant/30 bg-white p-1.5 shadow-sm [scrollbar-width:none]" aria-label="Ledger sections">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm transition ${tab === t.id ? 'bg-forest-deep font-semibold text-white shadow-sm' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-forest-deep'}`}>
            <t.icon className="h-4 w-4" /> {t.label}
            {!!t.badge && <span className="rounded-full bg-gold-accent px-2 py-0.5 text-[11px] font-bold text-forest-deep">{t.badge}</span>}
          </button>
        ))}
      </nav>

      {/* ------------------------------ my ledger ------------------------------ */}
      {tab === 'mine' && (
        <section className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="I put into the business" value={inr(mineIn)} icon={TrendingUp} tone="green" />
            <StatCard label="Business paid me" value={inr(mineOut)} icon={TrendingDown} tone="gold" />
            <StatCard label="Business owes me" value={inr(mineNet)} icon={Wallet} tone={mineNet < 0 ? 'bad' : 'neutral'} hint={myFiltered ? 'Net of the entries matching your filters' : 'Net of all your entries'} />
          </div>
          <FilterBar active={myFiltered} onClear={clearMy}>
            <SearchBox value={qMine} onChange={setQMine} placeholder="Search note, category or UPI" />
            <select className={filterField} value={myF.type} onChange={e => patchMy({ type: e.target.value })} aria-label="Type">
              <option value="">All types</option>{ENTRY_TYPES.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
            <select className={filterField} value={myF.status} onChange={e => patchMy({ status: e.target.value })} aria-label="Status">
              <option value="">Any status</option><option value="PRIVATE">Draft</option><option value="REQUESTED">Awaiting approval</option><option value="POSTED">In business ledger</option>
            </select>
            <input type="date" className={filterField} value={myF.from} onChange={e => patchMy({ from: e.target.value })} aria-label="From" />
            <span className="text-xs text-on-surface-variant">to</span>
            <input type="date" className={filterField} value={myF.to} onChange={e => patchMy({ to: e.target.value })} aria-label="To" />
          </FilterBar>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button className={btn.soft} onClick={() => setShowDeleted(s => !s)}>
              <ArchiveRestore className="h-3.5 w-3.5" /> {showDeleted ? 'Hide recently deleted' : 'Recently deleted'}
            </button>
            <button className={btn.primary} onClick={() => setForm({ entry: null, mode: 'general' })}><Plus className="h-4 w-4" /> New entry</button>
          </div>

          {showDeleted && (
            <div className="space-y-3 rounded-3xl border border-dashed border-outline-variant/60 bg-white/60 p-4">
              <p className="text-xs text-on-surface-variant">Deleted in the last 30 days. Restore brings an entry back as a draft.</p>
              {deleted.length === 0 ? <p className="py-4 text-center text-sm text-on-surface-variant">Nothing deleted recently.</p>
                : deleted.map(e => (
                  <LedgerRow key={e.id} item={e} muted
                    actions={<button className={btn.primary} disabled={busy} onClick={() => run(() => restoreEntry(e.id), 'Entry restored.')}><ArchiveRestore className="h-3.5 w-3.5" /> Restore</button>} />
                ))}
            </div>
          )}

          {entries.length === 0 ? (
            <Empty icon={BookOpen} title={myFiltered ? 'No entries match these filters' : 'Your ledger is empty'}
              text={myFiltered ? 'Try clearing the filters.' : 'Record money you put in, expenses you paid, or withdrawals. Only you can see drafts.'}
              action={!myFiltered && <button className={btn.primary} onClick={() => setForm({ entry: null, mode: 'general' })}><Plus className="h-4 w-4" /> Add your first entry</button>} />
          ) : (
            <div className="space-y-3">
              {entries.map(e => (
                <LedgerRow key={e.id} item={e} status={e.status}
                  actions={e.status === 'PRIVATE' ? <>
                    <button className={btn.primary} disabled={busy} onClick={() => run(() => submitRequest(e.id), `Sent to ${othersText} for approval.`)}><Send className="h-3.5 w-3.5" /> Send for approval</button>
                    <button className={btn.soft} onClick={() => setForm({ entry: e, mode: 'general' })} aria-label="Edit"><Pencil className="h-3.5 w-3.5" /> Edit</button>
                    <button className={btn.danger} onClick={() => setDeleting(e)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </> : <span className="text-xs text-on-surface-variant">{e.status === 'REQUESTED' ? 'Locked while approvers decide' : 'Locked: part of the business ledger'}</span>} />
              ))}
              <Pager page={myF.page} total={entriesTotal} onPage={p => setMyF(f => ({ ...f, page: p }))} />
            </div>
          )}
        </section>
      )}

      {/* ------------------------------ my requests ------------------------------ */}
      {tab === 'requests' && (
        requests.length === 0
          ? <Empty icon={Send} title="No requests yet" text="Entries you send for approval show up here with each founder's vote." />
          : <div className="space-y-3">
              {requests.map(r => {
                const pending = r.status === 'PENDING'
                const w = pending ? waitingText(r.created_at) : null
                return (
                  <LedgerRow key={r.id} item={r} status={r.status} votes={r.approvals ?? []} tag={reversalTag(r)} footer={reasonFooter(r)}
                    note={w ? <span className={w.urgent ? 'text-orange-600' : 'text-on-surface-variant'}>{w.text}{r.last_reminded_at ? ` · reminded ${r.reminder_count && r.reminder_count > 1 ? `${r.reminder_count}× · last ` : ''}${timeAgo(r.last_reminded_at)}` : ''}</span>
                      : r.status === 'EXPIRED' ? <span className="text-orange-600">Expired without a decision.{r.kind === 'ENTRY' ? ' The entry is unlocked.' : ''}</span> : undefined}
                    actions={pending ? <>
                      <button className={btn.soft} disabled={busy} title="Remind the approvers"
                        onClick={() => run(() => remindRequest(r.id), 'Reminder sent.')}><BellRing className="h-3.5 w-3.5" /> Remind</button>
                      <button className={btn.soft} disabled={busy} onClick={() => run(() => cancelRequest(r.id), 'Request cancelled.')}><Undo2 className="h-3.5 w-3.5" /> Cancel request</button>
                    </> : undefined} />
                )
              })}
            </div>
      )}

      {/* ------------------------------ inbox ------------------------------ */}
      {tab === 'inbox' && (
        <section className="space-y-4">
          {inbox.length === 0
            ? <Empty icon={Inbox} title="You're all caught up" text="Requests from other founders waiting for your decision will appear here." />
            : <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 shadow-sm">
                  <p className="text-sm text-on-surface-variant"><b className="text-charcoal-text">{inbox.length}</b> request{inbox.length === 1 ? '' : 's'} waiting for you</p>
                  <button className={btn.primary} disabled={busy} onClick={() => setApprovingAll(true)}><CheckCheck className="h-4 w-4" /> Approve all ({inbox.length})</button>
                </div>
                {inbox.map(r => {
                  const w = waitingText(r.created_at)
                  return (
                    <LedgerRow key={r.id} item={r} who={r.requester?.name} votes={r.approvals ?? []} footer={reasonFooter(r)}
                      tag={<>{reversalTag(r)}{r.last_reminded_at && <Tag tone="amber">Reminder{r.reminder_count && r.reminder_count > 1 ? ` ×${r.reminder_count}` : ''} · {timeAgo(r.last_reminded_at)}</Tag>}</>}
                      note={<span className={w.urgent ? 'text-orange-600' : 'text-on-surface-variant'}>
                        {r.kind === 'REVERSAL' ? 'Asks to cancel out a posted entry. ' : ''}{w.text}</span>}
                      actions={<>
                        <button className={btn.primary} disabled={busy} onClick={() => run(() => decideRequest(r.id, 'APPROVED'), 'Approved.')}><Check className="h-4 w-4" /> Approve</button>
                        <button className={btn.danger} disabled={busy} onClick={() => setRejecting(r)}><X className="h-4 w-4" /> Reject</button>
                      </>} />
                  )
                })}
              </div>}

          {decisions.length > 0 && (
            <div className="space-y-3">
              <button className={btn.soft} onClick={() => setShowHistory(s => !s)}>
                <History className="h-3.5 w-3.5" /> {showHistory || inbox.length === 0 ? 'Your past decisions' : `Show your past decisions (${decisions.length})`}
              </button>
              {(showHistory || inbox.length === 0) && decisions.map((d, i) => (
                <LedgerRow key={i} item={d.request} who={d.request.requester?.name} status={d.decision} tag={reversalTag(d.request)}
                  note={<span className="text-on-surface-variant">You {d.decision.toLowerCase()} this {timeAgo(d.decided_at)}. Request is now {d.request.status.toLowerCase()}.</span>}
                  footer={d.comment ? <p className="mt-3 text-sm text-on-surface-variant"><b className="text-charcoal-text">Your comment:</b> {d.comment}</p> : null} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* ------------------------------ business ledger ------------------------------ */}
      {tab === 'business' && (
        <section className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Cash balance" value={inr(summary.cashBalance)} icon={Wallet} tone={summary.cashBalance < 0 ? 'bad' : 'neutral'} hint={summary.cashBalance < 0 ? 'More paid out than funds added' : undefined} />
            <StatCard label="Funds added" value={inr(summary.fundsAdded)} icon={TrendingUp} tone="green" />
            <StatCard label="Paid out of business" value={inr(summary.paidOut)} icon={TrendingDown} tone="rose" />
            <StatCard label="Total expenses" value={inr(summary.expenses)} icon={Receipt} tone="gold" hint="Includes expenses founders paid themselves" />
          </div>

          {summary.founders.length > 0 && (
            <div className="rounded-2xl border border-outline-variant/30 bg-white p-5 shadow-sm">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-on-surface-variant/80">Business owes each founder</p>
              <div className={`grid gap-3 ${summary.founders.length <= 1 ? 'sm:grid-cols-1' : summary.founders.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                {summary.founders.map(f => (
                  <div key={f.id} className="flex items-center gap-3 rounded-xl bg-surface-container-low/70 p-3">
                    <Avatar name={f.name} size="lg" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-charcoal-text">{f.name}</p>
                      <p className={`text-lg font-bold tabular-nums ${f.net < 0 ? 'text-rose-600' : 'text-forest-deep'}`}>{inr(f.net)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <FilterBar active={bizFiltered} onClear={clearBiz}>
            <SearchBox value={qBiz} onChange={setQBiz} placeholder="Search note, category, UPI or account" />
            <select className={filterField} value={bizF.founderId} onChange={e => patchBiz({ founderId: e.target.value })} aria-label="Founder">
              <option value="">All founders</option>{founders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <select className={filterField} value={bizF.type} onChange={e => patchBiz({ type: e.target.value })} aria-label="Type">
              <option value="">All types</option>{ENTRY_TYPES.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
            <input type="date" className={filterField} value={bizF.from} onChange={e => patchBiz({ from: e.target.value })} aria-label="From" />
            <span className="text-xs text-on-surface-variant">to</span>
            <input type="date" className={filterField} value={bizF.to} onChange={e => patchBiz({ to: e.target.value })} aria-label="To" />
          </FilterBar>
          <div className="flex justify-end">
            <button className={btn.soft} disabled={!businessTotal} onClick={async () => {
              const rows = await exportBusinessLedger(bizF)
              downloadCsv(rows as unknown as BusinessRow[], reversed)
            }}><Download className="h-4 w-4" /> Export all {businessTotal} as CSV</button>
          </div>

          {business.length === 0 ? (
            <Empty icon={Landmark} title={bizFiltered ? 'Nothing matches these filters' : 'Nothing posted yet'}
              text={bizFiltered ? 'Try clearing the filters.' : `Entries appear here once ${others.length > 1 ? 'every other founder has' : 'the other founder has'} approved them.`} />
          ) : (
            <div className="space-y-3">
              {business.map(r => {
                const isReversal = !!r.reverses_id
                const isReversed = reversed.has(r.id)
                return (
                  <LedgerRow key={r.id} item={r} who={r.founder?.name} muted={isReversed}
                    tag={isReversal ? <Tag tone="violet">Reversal</Tag> : isReversed ? <Tag>Reversed</Tag> : null}
                    actions={!isReversal && !isReversed
                      ? <button className={btn.soft} disabled={busy} onClick={() => setReversing(r)}><Undo2 className="h-3.5 w-3.5" /> Request reversal</button>
                      : undefined} />
                )
              })}
              <Pager page={bizF.page} total={businessTotal} onPage={p => setBizF(f => ({ ...f, page: p }))} />
            </div>
          )}
        </section>
      )}

      {tab === 'reports' && <ReportsView data={reports} />}
      {tab === 'activity' && <ActivityView rows={activity.rows} total={activity.total} page={actPage} onPage={setActPage} />}

      {/* ------------------------------ dialogs ------------------------------ */}
      {form && (
        <EntryModal
          entry={form.entry} mode={form.mode} defaults={me} othersText={othersText} busy={busy}
          onClose={() => setForm(null)}
          onSave={async (values, sendNow) => {
            if (form.entry) {
              if (await run(() => updateEntry(form.entry!.id, values), 'Saved.')) setForm(null)
              return
            }
            setBusy(true)
            const created = await createEntry(values)
            if (created.error || !created.data) { setBusy(false); showToast(created.error ?? 'Could not save.', 'error'); return }
            if (sendNow) {
              const sent = await submitRequest(created.data.id)
              if (sent.error) showToast(`Saved, but not sent: ${sent.error}`, 'error')
              else showToast(`Sent to ${othersText} for approval.`, 'success')
            } else showToast('Saved.', 'success')
            setBusy(false)
            await refresh()
            setForm(null)
          }} />
      )}

      {rejecting && <RejectModal busy={busy} onClose={() => setRejecting(null)}
        onSubmit={async (comment) => { if (await run(() => decideRequest(rejecting.id, 'REJECTED', comment), 'Request rejected.')) setRejecting(null) }} />}

      {reversing && <ReversalModal row={reversing} othersText={othersText} busy={busy} onClose={() => setReversing(null)}
        onSubmit={async (reason) => { if (await run(() => submitReversal(reversing.id, reason), `Reversal request sent to ${othersText}.`)) setReversing(null) }} />}

      {payoutOpen && <PayoutModal founder={me} busy={busy} onClose={() => setPayoutOpen(false)}
        onSave={async (v) => {
          if (await run(() => updateMyPayout(v), 'Payout details saved.')) { setMe({ ...me, ...v }); setPayoutOpen(false) }
        }} />}

      <ConfirmationDialog isOpen={approvingAll} isDestructive={false} confirmText={`Approve ${inbox.length}`}
        title={`Approve all ${inbox.length} request${inbox.length === 1 ? '' : 's'}?`}
        message={`Total ${inr(inbox.reduce((s, r) => s + Number(r.amount), 0))}${inbox.some(r => r.kind === 'REVERSAL') ? `, including ${inbox.filter(r => r.kind === 'REVERSAL').length} reversal request(s) that cancel out posted entries` : ''}. An entry is posted to the business ledger once every founder has approved it. You can't undo an approval.`}
        onCancel={() => setApprovingAll(false)}
        onConfirm={async () => {
          const ids = inbox.map(r => r.id)
          setApprovingAll(false)
          setBusy(true)
          const res = await approveRequests(ids)
          setBusy(false)
          if (res.error || !res.data) { showToast(res.error ?? 'Could not approve.', 'error'); return }
          const { approved, posted, failed, firstError } = res.data
          if (approved > 0) showToast(`Approved ${approved}${posted ? `. ${posted} posted to the business ledger` : ''}.`, 'success')
          if (failed > 0) showToast(`${failed} could not be approved: ${firstError}`, 'error')
          await refresh()
        }} />

      <ConfirmationDialog isOpen={!!deleting} title="Delete this entry?"
        message="It moves to “Recently deleted” and can be restored for 30 days. Entries already sent to the business ledger cannot be deleted."
        confirmText="Delete" onCancel={() => setDeleting(null)}
        onConfirm={async () => { const d = deleting; setDeleting(null); if (d) await run(() => deleteEntry(d.id), 'Entry deleted.') }} />
    </div>
  )
}
