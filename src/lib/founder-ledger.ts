/**
 * Shared constants, types and validation for the founder ledger.
 * Kept out of the 'use server' actions file because that file may only export
 * async functions.
 */

export const ENTRY_TYPES = [
  'CAPITAL_INVESTED',
  'EXPENSE_PAID',
  'REIMBURSEMENT',
  'WITHDRAWAL',
  'LOAN_GIVEN',
  'LOAN_REPAID',
  'BUSINESS_EXPENSE',
  'OTHER',
] as const

export type EntryType = (typeof ENTRY_TYPES)[number]
export type Direction = 'IN' | 'OUT'

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  CAPITAL_INVESTED: 'Capital invested',
  EXPENSE_PAID: 'Expense paid for business',
  REIMBURSEMENT: 'Reimbursement',
  WITHDRAWAL: 'Withdrawal',
  LOAN_GIVEN: 'Loan given to business',
  LOAN_REPAID: 'Loan repaid',
  BUSINESS_EXPENSE: 'Business expense',
  OTHER: 'Other',
}

/**
 * Direction is fixed by the type (OTHER is free).
 *   IN  = money flows into the business / founder is owed more
 *   OUT = money flows out of the business
 */
export const TYPE_DIRECTION: Record<EntryType, Direction | null> = {
  CAPITAL_INVESTED: 'IN',
  LOAN_GIVEN: 'IN',
  EXPENSE_PAID: 'IN', // founder paid from own pocket: business owes the founder
  REIMBURSEMENT: 'OUT',
  WITHDRAWAL: 'OUT',
  LOAN_REPAID: 'OUT',
  BUSINESS_EXPENSE: 'OUT', // paid from business funds
  OTHER: null,
}

/**
 * Effect of one business-ledger row on the business cash balance.
 * EXPENSE_PAID moves no business cash (the founder paid personally).
 */
export function cashEffect(type: string, direction: string, amount: number): number {
  if (type === 'EXPENSE_PAID') return 0
  return direction === 'IN' ? amount : -amount
}

/**
 * Effect on what the business owes the founder who made the entry.
 * BUSINESS_EXPENSE is paid from business funds, so it never changes it.
 */
export function founderEffect(type: string, direction: string, amount: number): number {
  if (type === 'BUSINESS_EXPENSE') return 0
  return direction === 'IN' ? amount : -amount
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** A pending request older than this becomes EXPIRED (must match the SQL: 14 days). */
export const EXPIRY_DAYS = 14
export const PAGE_SIZE = 25

export interface LedgerRow {
  id?: string
  reverses_id?: string | null
  founder_id: string
  type: string
  direction: string
  amount: number | string
  category?: string | null
  entry_date?: string
}

/**
 * Rows that cancel each other out: a reversed row and the reversal that cancels it.
 * They net to zero, so every total ignores both.
 */
export function voidedIds(rows: LedgerRow[]): Set<string> {
  const v = new Set<string>()
  for (const r of rows) {
    if (r.reverses_id) {
      v.add(r.reverses_id)
      if (r.id) v.add(r.id)
    }
  }
  return v
}

export function computeBusinessTotals(rows: LedgerRow[], founders: { id: string; name: string }[]) {
  const byFounder = new Map(founders.map(f => [f.id, { id: f.id, name: f.name, net: 0 }]))
  const voided = voidedIds(rows)
  let fundsAdded = 0
  let paidOut = 0
  let expenses = 0

  for (const r of rows) {
    if (r.id && voided.has(r.id)) continue
    const amt = Number(r.amount)
    const cash = cashEffect(r.type, r.direction, amt)
    if (cash > 0) fundsAdded += cash
    if (cash < 0) paidOut += -cash
    if (r.type === 'BUSINESS_EXPENSE' || r.type === 'EXPENSE_PAID') expenses += amt
    const f = byFounder.get(r.founder_id)
    if (f) f.net += founderEffect(r.type, r.direction, amt)
  }

  return {
    founders: [...byFounder.values()].map(f => ({ ...f, net: round2(f.net) })),
    fundsAdded: round2(fundsAdded),
    paidOut: round2(paidOut),
    cashBalance: round2(fundsAdded - paidOut),
    expenses: round2(expenses),
  }
}

export interface OrderRow { total_amount: number | string; delivered_at?: string | null; created_at?: string | null }

/**
 * Reports: last 12 months, expenses by category, and a settle-up view.
 * `today` is injectable so the maths can be tested.
 */
export function computeReports(
  rows: LedgerRow[],
  founders: { id: string; name: string }[],
  orders: OrderRow[],
  today: Date = new Date()
) {
  const voided = voidedIds(rows)
  const months: { month: string; label: string; fundsAdded: number; paidOut: number; expenses: number; sales: number }[] = []
  const index = new Map<string, number>()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1))
    const key = d.toISOString().slice(0, 7)
    index.set(key, months.length)
    months.push({
      month: key, fundsAdded: 0, paidOut: 0, expenses: 0, sales: 0,
      label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
    })
  }

  const cats = new Map<string, number>()
  for (const r of rows) {
    if (r.id && voided.has(r.id)) continue
    const amt = Number(r.amount)
    const m = months[index.get((r.entry_date ?? '').slice(0, 7)) ?? -1]
    const cash = cashEffect(r.type, r.direction, amt)
    const isExpense = r.type === 'BUSINESS_EXPENSE' || r.type === 'EXPENSE_PAID'
    if (m) {
      if (cash > 0) m.fundsAdded += cash
      if (cash < 0) m.paidOut += -cash
      if (isExpense) m.expenses += amt
    }
    if (isExpense) {
      const c = (r.category ?? '').trim() || 'Uncategorised'
      cats.set(c, (cats.get(c) ?? 0) + amt)
    }
  }

  let sales = 0
  for (const o of orders) {
    const amt = Number(o.total_amount) || 0
    sales += amt
    const m = months[index.get((o.delivered_at ?? o.created_at ?? '').slice(0, 7)) ?? -1]
    if (m) m.sales += amt
  }

  const totals = computeBusinessTotals(rows, founders)
  const totalOwed = totals.founders.filter(f => f.net > 0).reduce((s, f) => s + f.net, 0)
  const categoryTotal = [...cats.values()].reduce((s, v) => s + v, 0)

  return {
    months: months.map(m => ({ ...m, fundsAdded: round2(m.fundsAdded), paidOut: round2(m.paidOut), expenses: round2(m.expenses), sales: round2(m.sales) })),
    categories: [...cats.entries()]
      .map(([name, total]) => ({ name, total: round2(total), pct: categoryTotal ? Math.round((total / categoryTotal) * 100) : 0 }))
      .sort((a, b) => b.total - a.total),
    settle: {
      founders: totals.founders,
      cashBalance: totals.cashBalance,
      totalOwed: round2(totalOwed),
      shortfall: round2(Math.max(0, totalOwed - totals.cashBalance)),
    },
    sales: round2(sales),
  }
}

/** Strip everything that could break a PostgREST filter or act as a LIKE wildcard. */
export function sanitizeSearch(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[^\p{L}\p{M}\p{N} @.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 50)
}

export interface EntryInput {
  entry_date: string
  type: string
  direction: string
  amount: number | string
  category?: string | null
  note?: string | null
  upi_id?: string | null
  account_no?: string | null
  ifsc?: string | null
}

export interface CleanEntry {
  entry_date: string
  type: EntryType
  direction: Direction
  amount: number
  category: string | null
  note: string | null
  upi_id: string | null
  account_no: string | null
  ifsc: string | null
}

const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/
const ACCOUNT_RE = /^\d{9,18}$/
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
const MAX_AMOUNT = 1_000_000_000

function blankToNull(v: string | null | undefined): string | null {
  const t = (v ?? '').trim()
  return t === '' ? null : t
}

/** Latest calendar date that can be "today" anywhere on Earth (UTC+14). */
function latestAllowedDate(): string {
  return new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Validates the payee fields only. Returns an error string or null. */
export function validatePayee(p: {
  upi_id: string | null
  account_no: string | null
  ifsc: string | null
}): string | null {
  if (p.upi_id && !UPI_RE.test(p.upi_id)) return 'Enter a valid UPI ID (e.g. name@bank).'
  if (p.account_no && !ACCOUNT_RE.test(p.account_no)) return 'Account number must be 9 to 18 digits.'
  if (p.ifsc && !IFSC_RE.test(p.ifsc)) return 'Enter a valid IFSC code (e.g. SBIN0001234).'
  if (p.account_no && !p.ifsc) return 'IFSC is required with an account number.'
  return null
}

export function cleanPayee(input: { upi_id?: string | null; account_no?: string | null; ifsc?: string | null }) {
  return {
    upi_id: blankToNull(input.upi_id),
    account_no: blankToNull(input.account_no)?.replace(/\s+/g, '') ?? null,
    ifsc: blankToNull(input.ifsc)?.toUpperCase() ?? null,
  }
}

export function validateEntry(input: EntryInput): { error: string } | { value: CleanEntry } {
  if (!ENTRY_TYPES.includes(input.type as EntryType)) return { error: 'Invalid entry type.' }
  if (input.direction !== 'IN' && input.direction !== 'OUT') return { error: 'Invalid direction.' }
  const required = TYPE_DIRECTION[input.type as EntryType]
  if (required && input.direction !== required) return { error: 'Direction does not match the entry type.' }

  const amount = typeof input.amount === 'string' ? Number(input.amount) : input.amount
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be greater than 0.' }
  if (amount > MAX_AMOUNT) return { error: 'Amount is too large.' }
  const rounded = Math.round(amount * 100) / 100

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.entry_date ?? '') || Number.isNaN(Date.parse(input.entry_date))) {
    return { error: 'Enter a valid date.' }
  }
  if (input.entry_date > latestAllowedDate()) return { error: 'Date cannot be in the future.' }

  const category = blankToNull(input.category)
  if (category && category.length > 50) return { error: 'Category is too long (max 50).' }
  const note = blankToNull(input.note)
  if (note && note.length > 500) return { error: 'Note is too long (max 500).' }

  if (input.type === 'BUSINESS_EXPENSE' && !category && !note) {
    return { error: 'Say what the expense was for (category or note).' }
  }

  const payee = cleanPayee(input)
  const payeeError = validatePayee(payee)
  if (payeeError) return { error: payeeError }

  return {
    value: {
      entry_date: input.entry_date,
      type: input.type as EntryType,
      direction: input.direction as Direction,
      amount: rounded,
      category,
      note,
      ...payee,
    },
  }
}
