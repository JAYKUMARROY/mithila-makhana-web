'use server'

import { requireFounder } from '@/lib/auth'
import { checkRateLimit } from '@/lib/rate-limit'
import {
  validateEntry, cleanPayee, validatePayee, computeBusinessTotals, computeReports, sanitizeSearch,
  PAGE_SIZE, type EntryInput,
} from '@/lib/founder-ledger'

type Result<T = true> = { data: T; error?: undefined } | { error: string; data?: undefined }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ENTRY_COLUMNS =
  'id, entry_date, type, direction, amount, category, note, upi_id, account_no, ifsc, status, created_at, updated_at'
const REQUEST_COLUMNS =
  'id, requester_id, kind, reason, reverses_ledger_id, last_reminded_at, reminder_count, entry_date, type, direction, amount, category, note, upi_id, account_no, ifsc, status, created_at, resolved_at'
const BUSINESS_COLUMNS =
  'id, founder_id, reverses_id, entry_date, type, direction, amount, category, note, upi_id, account_no, ifsc, posted_at, founder:founders!founder_id ( name )'
const EXPORT_CAP = 10000

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v)
}

function pageRange(page: number | undefined) {
  const p = Number.isInteger(page) && (page as number) > 0 ? (page as number) : 1
  return { page: p, from: (p - 1) * PAGE_SIZE, to: p * PAGE_SIZE - 1 }
}

/** Guard + per-founder write throttle. Returns founder context or an error. */
async function guard(write: boolean) {
  const ctx = await requireFounder()
  if (ctx.error || !ctx.founder) return { error: 'Unauthorized' as const }
  if (write) {
    const rl = await checkRateLimit(`founder-ledger:${ctx.founder.id}`, 60, 60_000)
    if (!rl.allowed) return { error: `Too many requests. Try again in ${rl.retryAfter}s.` }
  }
  return { supabase: ctx.supabase, founder: ctx.founder }
}

type Ctx = { supabase: NonNullable<Awaited<ReturnType<typeof requireFounder>>['supabase']>; founder: NonNullable<Awaited<ReturnType<typeof requireFounder>>['founder']> }

/** Messages raised by our SQL functions (SQLSTATE P0001) are safe to show. */
function rpcError(err: { code?: string; message: string }, fallback: string): string {
  if (err.code === 'P0001') return err.message
  console.error('founder-ledger rpc failed:', err.message)
  return fallback
}

/** Expire stale requests. Failure (e.g. migration not applied yet) must never break a page. */
async function sweepExpired(g: Ctx) {
  try { await g.supabase.rpc('expire_stale_ledger_requests') } catch { /* ignore */ }
}

/**
 * Minimal chain shape shared by every PostgREST filter builder. The helpers below
 * accept and return the caller's own builder type, so .order()/.range() keep working
 * (a direct generic constraint is too deep for TypeScript on queries with embedded joins).
 */
interface Chain {
  eq(c: string, v: string): Chain
  gte(c: string, v: string): Chain
  lte(c: string, v: string): Chain
  or(f: string): Chain
}

/** Search value is sanitised, then quoted so it can never alter the filter structure. */
function searchFilter(cols: string[], raw: string | undefined): string | null {
  const s = sanitizeSearch(raw)
  if (!s) return null
  return cols.map(c => `${c}.ilike."*${s}*"`).join(',')
}

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export async function getMyFounder() {
  const g = await guard(false)
  if (g.error !== undefined) return null
  return g.founder
}

export async function getFounders() {
  const g = await guard(false)
  if (g.error !== undefined) return []
  const { data } = await g.supabase.from('founders').select('id, name').eq('active', true).order('name')
  return data ?? []
}

export async function updateMyPayout(input: { upi_id?: string | null; account_no?: string | null; ifsc?: string | null }): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  const payee = cleanPayee(input)
  const err = validatePayee(payee)
  if (err) return { error: err }

  const { error } = await g.supabase.from('founders').update(payee).eq('id', g.founder.id)
  if (error) {
    console.error('updateMyPayout failed:', error.message)
    return { error: 'Could not save payout details.' }
  }
  return { data: true }
}

// ---------------------------------------------------------------------------
// Personal ledger (owner-only CRUD)
// ---------------------------------------------------------------------------

export interface MyEntryFilters {
  type?: string
  status?: string
  from?: string
  to?: string
  q?: string
  page?: number
}

function applyMyFilters<T>(query: T, f: MyEntryFilters): T {
  let q = query as unknown as Chain
  if (f.type) q = q.eq('type', f.type)
  if (f.status) q = q.eq('status', f.status)
  if (f.from && DATE_RE.test(f.from)) q = q.gte('entry_date', f.from)
  if (f.to && DATE_RE.test(f.to)) q = q.lte('entry_date', f.to)
  const s = searchFilter(['note', 'category', 'upi_id'], f.q)
  if (s) q = q.or(s)
  return q as unknown as T
}

export async function listMyEntries(filters: MyEntryFilters = {}) {
  const g = await guard(false)
  if (g.error !== undefined) return { rows: [], total: 0 }
  const { from, to } = pageRange(filters.page)

  const base = g.supabase
    .from('personal_entries')
    .select(ENTRY_COLUMNS, { count: 'exact' })
    .eq('founder_id', g.founder.id)
    .is('deleted_at', null)
  const { data, count } = await applyMyFilters(base, filters)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to)

  return { rows: data ?? [], total: count ?? 0 }
}

/** Totals over EVERY entry matching the filters (not just the visible page). */
export async function getMyTotals(filters: MyEntryFilters = {}) {
  const g = await guard(false)
  if (g.error !== undefined) return []
  const base = g.supabase
    .from('personal_entries')
    .select('type, direction, amount')
    .eq('founder_id', g.founder.id)
    .is('deleted_at', null)
  const { data } = await applyMyFilters(base, filters).limit(EXPORT_CAP)
  return data ?? []
}

export async function listDeletedEntries() {
  const g = await guard(false)
  if (g.error !== undefined) return []
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data } = await g.supabase
    .from('personal_entries')
    .select(`${ENTRY_COLUMNS}, deleted_at`)
    .eq('founder_id', g.founder.id)
    .not('deleted_at', 'is', null)
    .gte('deleted_at', since)
    .order('deleted_at', { ascending: false })
    .limit(100)
  return data ?? []
}

export async function restoreEntry(id: string): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(id)) return { error: 'Invalid entry.' }

  const { data, error } = await g.supabase
    .from('personal_entries')
    .update({ deleted_at: null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('founder_id', g.founder.id)
    .not('deleted_at', 'is', null)
    .select('id')
  if (error) {
    console.error('restoreEntry failed:', error.message)
    return { error: 'Could not restore the entry.' }
  }
  if (!data || data.length === 0) return { error: 'Entry not found.' }

  await g.supabase.from('ledger_audit_log').insert({
    actor_id: g.founder.id, action: 'ENTRY_RESTORED', entity: 'personal_entry', entity_id: id,
  })
  return { data: true }
}

export async function createEntry(input: EntryInput): Promise<Result<{ id: string }>> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  const v = validateEntry(input)
  if ('error' in v) return { error: v.error }

  const { data, error } = await g.supabase
    .from('personal_entries')
    .insert({ ...v.value, founder_id: g.founder.id })
    .select('id')
    .single()
  if (error || !data) {
    console.error('createEntry failed:', error?.message)
    return { error: 'Could not save the entry.' }
  }

  await g.supabase.from('ledger_audit_log').insert({
    actor_id: g.founder.id, action: 'ENTRY_CREATED', entity: 'personal_entry', entity_id: data.id, after: v.value,
  })
  return { data: { id: data.id } }
}

export async function updateEntry(id: string, input: EntryInput): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(id)) return { error: 'Invalid entry.' }
  const v = validateEntry(input)
  if ('error' in v) return { error: v.error }

  // The status filter makes this atomic with submit_ledger_request's row lock:
  // an entry that is requested or posted can no longer be changed.
  const { data, error } = await g.supabase
    .from('personal_entries')
    .update({ ...v.value, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('founder_id', g.founder.id)
    .eq('status', 'PRIVATE')
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('updateEntry failed:', error.message)
    return { error: 'Could not update the entry.' }
  }
  if (!data || data.length === 0) {
    return { error: 'Entry not found, or it is locked because it was sent for approval.' }
  }

  await g.supabase.from('ledger_audit_log').insert({
    actor_id: g.founder.id, action: 'ENTRY_UPDATED', entity: 'personal_entry', entity_id: id, after: v.value,
  })
  return { data: true }
}

/** Soft delete (restorable for 30 days). Only PRIVATE entries. */
export async function deleteEntry(id: string): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(id)) return { error: 'Invalid entry.' }

  const { data, error } = await g.supabase
    .from('personal_entries')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('founder_id', g.founder.id)
    .eq('status', 'PRIVATE')
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('deleteEntry failed:', error.message)
    return { error: 'Could not delete the entry.' }
  }
  if (!data || data.length === 0) {
    return { error: 'Entry not found, or it was already sent to the business ledger.' }
  }

  await g.supabase.from('ledger_audit_log').insert({
    actor_id: g.founder.id, action: 'ENTRY_DELETED', entity: 'personal_entry', entity_id: id,
  })
  return { data: true }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export async function submitRequest(entryId: string): Promise<Result<{ id: string }>> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(entryId)) return { error: 'Invalid entry.' }

  const { data, error } = await g.supabase.rpc('submit_ledger_request', {
    p_founder_id: g.founder.id, p_entry_id: entryId,
  })
  if (error) return { error: rpcError(error, 'Could not send the request.') }
  return { data: { id: data as string } }
}

/** Ask the other founders to cancel out a row that is already in the business ledger. */
export async function submitReversal(ledgerId: string, reason: string): Promise<Result<{ id: string }>> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(ledgerId)) return { error: 'Invalid entry.' }
  if (typeof reason !== 'string' || !reason.trim()) return { error: 'Please give a reason for the reversal.' }
  if (reason.length > 500) return { error: 'Reason is too long (max 500).' }

  const { data, error } = await g.supabase.rpc('submit_reversal_request', {
    p_founder_id: g.founder.id, p_ledger_id: ledgerId, p_reason: reason,
  })
  if (error) return { error: rpcError(error, 'Could not send the reversal request.') }
  return { data: { id: data as string } }
}

export async function cancelRequest(requestId: string): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(requestId)) return { error: 'Invalid request.' }

  const { error } = await g.supabase.rpc('cancel_ledger_request', {
    p_founder_id: g.founder.id, p_request_id: requestId,
  })
  if (error) return { error: rpcError(error, 'Could not cancel the request.') }
  return { data: true }
}

export async function remindRequest(requestId: string): Promise<Result> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(requestId)) return { error: 'Invalid request.' }

  const { error } = await g.supabase.rpc('remind_ledger_request', {
    p_founder_id: g.founder.id, p_request_id: requestId,
  })
  if (error) return { error: rpcError(error, 'Could not send the reminder.') }
  return { data: true }
}

export async function decideRequest(
  requestId: string, decision: 'APPROVED' | 'REJECTED', comment?: string
): Promise<Result<{ status: string }>> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!isUuid(requestId)) return { error: 'Invalid request.' }
  if (decision !== 'APPROVED' && decision !== 'REJECTED') return { error: 'Invalid decision.' }
  if (comment && comment.length > 500) return { error: 'Comment is too long (max 500).' }

  const { data, error } = await g.supabase.rpc('decide_ledger_request', {
    p_founder_id: g.founder.id, p_request_id: requestId, p_decision: decision, p_comment: comment ?? null,
  })
  if (error) return { error: rpcError(error, 'Could not record your decision.') }
  return { data: { status: data as string } }
}

const APPROVE_ALL_CAP = 100

/**
 * Approve several requests at once. The caller passes the exact ids it showed the
 * user, so a request that arrived after the confirmation is never approved unseen.
 * Each one is decided on its own (one database transaction each); one failing does
 * not stop the rest, and the result says how many succeeded.
 */
export async function approveRequests(
  ids: string[]
): Promise<Result<{ approved: number; posted: number; failed: number; firstError: string | null }>> {
  const g = await guard(true)
  if (g.error !== undefined) return { error: g.error }
  if (!Array.isArray(ids) || ids.length === 0) return { error: 'Nothing to approve.' }
  const unique = [...new Set(ids)]
  if (unique.length > APPROVE_ALL_CAP) return { error: `You can approve up to ${APPROVE_ALL_CAP} requests at a time.` }
  if (!unique.every(isUuid)) return { error: 'Invalid request.' }

  let approved = 0
  let posted = 0
  let failed = 0
  let firstError: string | null = null
  for (const id of unique) {
    const { data, error } = await g.supabase.rpc('decide_ledger_request', {
      p_founder_id: g.founder.id, p_request_id: id, p_decision: 'APPROVED', p_comment: null,
    })
    if (error) {
      failed++
      firstError ??= rpcError(error, 'Could not approve one of the requests.')
      continue
    }
    approved++
    if (data === 'APPROVED') posted++
  }
  return { data: { approved, posted, failed, firstError } }
}

/** Requests I sent, with each approver's vote. */
export async function listMyRequests() {
  const g = await guard(false)
  if (g.error !== undefined) return []
  await sweepExpired(g)
  const { data } = await g.supabase
    .from('ledger_requests')
    .select(`${REQUEST_COLUMNS}, approvals:ledger_request_approvals ( approver_id, decision, comment, decided_at, approver:founders ( name ) )`)
    .eq('requester_id', g.founder.id)
    .order('created_at', { ascending: false })
    .limit(100)
  return data ?? []
}

/** Pending requests that wait for my vote. */
export async function listInbox() {
  const g = await guard(false)
  if (g.error !== undefined) return []
  await sweepExpired(g)

  const { data: mine } = await g.supabase
    .from('ledger_request_approvals')
    .select('request_id')
    .eq('approver_id', g.founder.id)
    .eq('decision', 'PENDING')
  const ids = (mine ?? []).map(r => r.request_id)
  if (ids.length === 0) return []

  const { data } = await g.supabase
    .from('ledger_requests')
    .select(`${REQUEST_COLUMNS}, requester:founders!requester_id ( name ), approvals:ledger_request_approvals ( decision, approver:founders ( name ) )`)
    .in('id', ids)
    .eq('status', 'PENDING')
    .order('created_at', { ascending: true })
  return data ?? []
}

/** Requests I already voted on (newest first). */
export async function listMyDecisions() {
  const g = await guard(false)
  if (g.error !== undefined) return []
  const { data } = await g.supabase
    .from('ledger_request_approvals')
    .select(`decision, comment, decided_at, request:ledger_requests!inner ( ${REQUEST_COLUMNS}, requester:founders!requester_id ( name ) )`)
    .eq('approver_id', g.founder.id)
    .neq('decision', 'PENDING')
    .order('decided_at', { ascending: false })
    .limit(100)
  return data ?? []
}

export async function getInboxCount(): Promise<number> {
  const g = await guard(false)
  if (g.error !== undefined) return 0
  await sweepExpired(g)
  const { data } = await g.supabase
    .from('ledger_request_approvals')
    .select('request_id, request:ledger_requests!inner ( status )')
    .eq('approver_id', g.founder.id)
    .eq('decision', 'PENDING')
    .eq('request.status', 'PENDING')
  return data?.length ?? 0
}

// ---------------------------------------------------------------------------
// Business ledger (read-only for every founder; changes only via approved requests)
// ---------------------------------------------------------------------------

export interface BusinessFilters {
  founderId?: string
  type?: string
  from?: string
  to?: string
  q?: string
  page?: number
}

function applyBusinessFilters<T>(query: T, f: BusinessFilters): T {
  let q = query as unknown as Chain
  if (f.founderId && isUuid(f.founderId)) q = q.eq('founder_id', f.founderId)
  if (f.type) q = q.eq('type', f.type)
  if (f.from && DATE_RE.test(f.from)) q = q.gte('entry_date', f.from)
  if (f.to && DATE_RE.test(f.to)) q = q.lte('entry_date', f.to)
  const s = searchFilter(['note', 'category', 'upi_id', 'account_no'], f.q)
  if (s) q = q.or(s)
  return q as unknown as T
}

export async function listBusinessLedger(filters: BusinessFilters = {}) {
  const g = await guard(false)
  if (g.error !== undefined) return { rows: [], total: 0, reversed: [] as string[] }
  const { from, to } = pageRange(filters.page)

  const base = g.supabase.from('business_ledger').select(BUSINESS_COLUMNS, { count: 'exact' })
  const { data, count } = await applyBusinessFilters(base, filters)
    .order('entry_date', { ascending: false })
    .order('posted_at', { ascending: false })
    .range(from, to)
  const { data: rev } = await g.supabase.from('business_ledger').select('reverses_id').not('reverses_id', 'is', null)
  return {
    rows: data ?? [],
    total: count ?? 0,
    // ids of rows that have been cancelled out by a reversal
    reversed: (rev ?? []).map(r => r.reverses_id as string),
  }
}

/** Everything matching the filters (no paging) for CSV export. */
export async function exportBusinessLedger(filters: BusinessFilters = {}) {
  const g = await guard(false)
  if (g.error !== undefined) return []
  const { data } = await applyBusinessFilters(g.supabase.from('business_ledger').select(BUSINESS_COLUMNS), filters)
    .order('entry_date', { ascending: false })
    .limit(EXPORT_CAP)
  return data ?? []
}

async function fetchAllBusinessRows(g: Ctx) {
  const { data } = await g.supabase
    .from('business_ledger')
    .select('id, reverses_id, founder_id, type, direction, amount, category, entry_date')
    .limit(EXPORT_CAP)
  return data ?? []
}

/** Delivered website orders count as sales. Failure here must not break the ledger. */
async function fetchSales(g: Ctx) {
  try {
    const { data } = await g.supabase
      .from('orders')
      .select('total_amount, delivered_at, created_at')
      .eq('status', 'DELIVERED')
      .limit(EXPORT_CAP)
    return data ?? []
  } catch {
    return []
  }
}

/**
 * Business totals. Cash balance = funds added - everything paid out of the
 * business. Expenses include both business-paid and founder-paid expenses.
 * Per-founder `net` is what the business owes that founder. Reversed rows and
 * their reversals cancel out and are ignored. `salesRevenue` is delivered
 * website orders and is reported separately from the founder cash balance.
 */
export async function getBusinessSummary() {
  const empty = { founders: [], fundsAdded: 0, paidOut: 0, cashBalance: 0, expenses: 0, salesRevenue: 0, balanceWithSales: 0 }
  const g = await guard(false)
  if (g.error !== undefined) return empty

  const [rows, { data: founders }, orders] = await Promise.all([
    fetchAllBusinessRows(g),
    g.supabase.from('founders').select('id, name').eq('active', true).order('name'),
    fetchSales(g),
  ])
  const t = computeBusinessTotals(rows, founders ?? [])
  const salesRevenue = Math.round(orders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0) * 100) / 100
  return { ...t, salesRevenue, balanceWithSales: Math.round((t.cashBalance + salesRevenue) * 100) / 100 }
}

export async function getReports() {
  const g = await guard(false)
  if (g.error !== undefined) return null
  const [rows, { data: founders }, orders] = await Promise.all([
    fetchAllBusinessRows(g),
    g.supabase.from('founders').select('id, name').eq('active', true).order('name'),
    fetchSales(g),
  ])
  return computeReports(rows, founders ?? [], orders)
}

// ---------------------------------------------------------------------------
// Activity feed (audit log). Personal-entry events are private to their owner.
// ---------------------------------------------------------------------------

export async function listActivity(page?: number) {
  const g = await guard(false)
  if (g.error !== undefined) return { rows: [], total: 0 }
  const { from, to } = pageRange(page)

  const { data, count } = await g.supabase
    .from('ledger_audit_log')
    .select('id, created_at, action, entity, entity_id, after, actor:founders!actor_id ( name )', { count: 'exact' })
    .or(`entity.neq.personal_entry,actor_id.eq.${g.founder.id}`)
    .order('created_at', { ascending: false })
    .range(from, to)

  const rows = data ?? []
  const reqIds = [...new Set(rows.filter(r => r.entity === 'ledger_request' && r.entity_id).map(r => r.entity_id as string))]
  const reqMap = new Map<string, { type: string; amount: number; direction: string; kind: string }>()
  if (reqIds.length) {
    const { data: reqs } = await g.supabase.from('ledger_requests').select('id, type, amount, direction, kind').in('id', reqIds)
    for (const r of reqs ?? []) reqMap.set(r.id, r)
  }

  // Only expose a few safe fields (never payee details) from the stored JSON.
  return {
    total: count ?? 0,
    rows: rows.map(r => {
      const after = (r.after ?? {}) as Record<string, unknown>
      const req = r.entity_id ? reqMap.get(r.entity_id as string) : undefined
      const actor = r.actor as { name: string } | { name: string }[] | null
      return {
        id: r.id as number,
        created_at: r.created_at as string,
        action: r.action as string,
        actor: (Array.isArray(actor) ? actor[0]?.name : actor?.name) ?? 'System',
        type: (after.type as string | undefined) ?? req?.type ?? null,
        amount: (after.amount as number | undefined) ?? req?.amount ?? null,
        direction: (after.direction as string | undefined) ?? req?.direction ?? null,
        comment: typeof after.comment === 'string' ? after.comment : typeof after.reason === 'string' ? after.reason : null,
      }
    }),
  }
}
