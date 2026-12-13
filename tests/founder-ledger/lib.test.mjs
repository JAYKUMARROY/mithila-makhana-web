// Unit tests for the founder-ledger business rules (no database needed).
// Run with: npm run test:ledger
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateEntry, computeBusinessTotals, computeReports, voidedIds, cashEffect, founderEffect,
  sanitizeSearch, TYPE_DIRECTION, EXPIRY_DAYS,
} from '../../src/lib/founder-ledger.ts'

const base = { entry_date: '2026-01-05', amount: 100, upi_id: 'vendor@ybl' }
const v = (i) => validateEntry({ ...base, ...i })

describe('validateEntry', () => {
  it('accepts a well-formed entry and rounds the amount to 2 decimals', () => {
    const r = v({ type: 'CAPITAL_INVESTED', direction: 'IN', amount: '120.456' })
    assert.equal(r.value.amount, 120.46)
  })
  it('rejects zero, negative, non-numeric and absurd amounts', () => {
    for (const amount of [0, -1, 'abc', NaN, Infinity, 2e9]) {
      assert.ok(v({ type: 'OTHER', direction: 'IN', amount }).error, `amount ${amount}`)
    }
  })
  it('rejects an unknown type or direction', () => {
    assert.match(v({ type: 'HACK', direction: 'IN' }).error, /type/i)
    assert.match(v({ type: 'OTHER', direction: 'SIDEWAYS' }).error, /direction/i)
  })
  it('forces the direction by type (OTHER is free)', () => {
    assert.match(v({ type: 'CAPITAL_INVESTED', direction: 'OUT' }).error, /does not match/)
    assert.match(v({ type: 'BUSINESS_EXPENSE', direction: 'IN', category: 'x' }).error, /does not match/)
    assert.ok(v({ type: 'OTHER', direction: 'IN' }).value && v({ type: 'OTHER', direction: 'OUT' }).value)
    assert.equal(TYPE_DIRECTION.BUSINESS_EXPENSE, 'OUT')
  })
  it('business expense: needs a category or note, but no payee', () => {
    assert.match(v({ type: 'BUSINESS_EXPENSE', direction: 'OUT', upi_id: '' }).error, /what the expense was for/)
    assert.ok(v({ type: 'BUSINESS_EXPENSE', direction: 'OUT', upi_id: '', category: 'Packaging' }).value)
    assert.ok(v({ type: 'BUSINESS_EXPENSE', direction: 'OUT', upi_id: '', note: 'Boxes' }).value)
  })
  it('a payee, when given, must be well-formed', () => {
    assert.match(v({ type: 'OTHER', direction: 'IN', upi_id: 'bad id' }).error, /UPI/)
    assert.match(v({ type: 'OTHER', direction: 'IN', upi_id: '', account_no: '12345' }).error, /9 to 18 digits/)
    assert.match(v({ type: 'OTHER', direction: 'IN', upi_id: '', account_no: '123456789012' }).error, /IFSC is required/)
    const ok = v({ type: 'OTHER', direction: 'IN', upi_id: '', account_no: '123 456 789 012', ifsc: 'sbin0001234' })
    assert.equal(ok.value.account_no, '123456789012')
    assert.equal(ok.value.ifsc, 'SBIN0001234')
  })
  it('date: today anywhere on Earth is allowed, two days ahead is not', () => {
    const d = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 10)
    assert.ok(v({ type: 'OTHER', direction: 'IN', entry_date: d(14 * 3600e3) }).value)
    assert.match(v({ type: 'OTHER', direction: 'IN', entry_date: d(48 * 3600e3) }).error, /future/)
    assert.match(v({ type: 'OTHER', direction: 'IN', entry_date: 'yesterday' }).error, /date/i)
  })
  it('limits note and category length', () => {
    assert.match(v({ type: 'OTHER', direction: 'IN', note: 'x'.repeat(501) }).error, /Note/)
    assert.match(v({ type: 'OTHER', direction: 'IN', category: 'x'.repeat(51) }).error, /Category/)
  })
})

describe('cash and founder effects', () => {
  it('founder-paid expense moves no business cash but is owed to the founder', () => {
    assert.equal(cashEffect('EXPENSE_PAID', 'IN', 500), 0)
    assert.equal(founderEffect('EXPENSE_PAID', 'IN', 500), 500)
  })
  it('business expense lowers cash and never changes what a founder is owed', () => {
    assert.equal(cashEffect('BUSINESS_EXPENSE', 'OUT', 500), -500)
    assert.equal(founderEffect('BUSINESS_EXPENSE', 'OUT', 500), 0)
  })
  it('capital adds cash; withdrawal lowers what is owed', () => {
    assert.equal(cashEffect('CAPITAL_INVESTED', 'IN', 500), 500)
    assert.equal(founderEffect('WITHDRAWAL', 'OUT', 500), -500)
  })
})

const P = 'p', J = 'j'
const founders = [{ id: P, name: 'Priti' }, { id: J, name: 'Jay' }]

describe('computeBusinessTotals', () => {
  const rows = [
    { id: 'a', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'IN', amount: '10000' },
    { id: 'b', founder_id: J, type: 'BUSINESS_EXPENSE', direction: 'OUT', amount: '2000' },
    { id: 'c', founder_id: P, type: 'EXPENSE_PAID', direction: 'IN', amount: '500' },
  ]
  it('worked example: cash 8000, expenses 2500, Priti owed 10500, Jay 0', () => {
    const t = computeBusinessTotals(rows, founders)
    assert.deepEqual([t.fundsAdded, t.paidOut, t.cashBalance, t.expenses], [10000, 2000, 8000, 2500])
    assert.deepEqual(Object.fromEntries(t.founders.map(f => [f.name, f.net])), { Priti: 10500, Jay: 0 })
  })
  it('empty ledger is all zeros', () => {
    const t = computeBusinessTotals([], [])
    assert.deepEqual([t.fundsAdded, t.paidOut, t.cashBalance, t.expenses], [0, 0, 0, 0])
  })
  it('reports a negative balance instead of hiding it, without float noise', () => {
    const t = computeBusinessTotals([
      { id: 'x', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'IN', amount: '0.1' },
      { id: 'y', founder_id: P, type: 'BUSINESS_EXPENSE', direction: 'OUT', amount: '0.3' },
    ], founders)
    assert.equal(t.cashBalance, -0.2)
  })
  it('a reversed row and its reversal cancel out of every total', () => {
    const withReversal = [
      ...rows,
      { id: 'd', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'IN', amount: '999' },
      { id: 'e', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'OUT', amount: '999', reverses_id: 'd' },
    ]
    assert.deepEqual([...voidedIds(withReversal)].sort(), ['d', 'e'])
    assert.deepEqual(computeBusinessTotals(withReversal, founders), computeBusinessTotals(rows, founders))
  })
  it('reversing a business expense gives the money back', () => {
    const t = computeBusinessTotals([
      ...rows,
      { id: 'r1', founder_id: J, type: 'BUSINESS_EXPENSE', direction: 'OUT', amount: '2000', reverses_id: 'b' },
    ].map(r => r.id === 'r1' ? { ...r, direction: 'IN' } : r), founders)
    assert.equal(t.expenses, 500)      // only the founder-paid 500 remains
    assert.equal(t.cashBalance, 10000)
  })
})

describe('computeReports', () => {
  const rows = [
    { id: 'a', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'IN', amount: 10000, entry_date: '2026-05-10' },
    { id: 'b', founder_id: J, type: 'BUSINESS_EXPENSE', direction: 'OUT', amount: 2000, entry_date: '2026-06-02', category: 'Packaging' },
    { id: 'c', founder_id: P, type: 'EXPENSE_PAID', direction: 'IN', amount: 500, entry_date: '2026-06-03', category: 'Packaging' },
    { id: 'd', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'IN', amount: 999, entry_date: '2026-04-01' },
    { id: 'e', founder_id: P, type: 'CAPITAL_INVESTED', direction: 'OUT', amount: 999, entry_date: '2026-04-02', reverses_id: 'd' },
    { id: 'f', founder_id: J, type: 'BUSINESS_EXPENSE', direction: 'OUT', amount: 100, entry_date: '2026-06-04', category: '  ' },
  ]
  const orders = [{ total_amount: '1200', delivered_at: '2026-06-10T10:00:00Z' }]
  const r = computeReports(rows, founders, orders, new Date('2026-06-15T00:00:00Z'))

  it('covers exactly the last 12 months, oldest first', () => {
    assert.equal(r.months.length, 12)
    assert.equal(r.months[0].month, '2025-07')
    assert.equal(r.months[11].month, '2026-06')
  })
  it('buckets by month and ignores cancelled-out pairs', () => {
    const m = Object.fromEntries(r.months.map(x => [x.month, x]))
    assert.equal(m['2026-05'].fundsAdded, 10000)
    assert.equal(m['2026-04'].fundsAdded, 0)
    assert.equal(m['2026-06'].paidOut, 2100)
    assert.equal(m['2026-06'].expenses, 2600)
    assert.equal(m['2026-06'].sales, 1200)
  })
  it('breaks expenses down by category, blank categories grouped as Uncategorised', () => {
    assert.deepEqual(r.categories.map(c => [c.name, c.total]), [['Packaging', 2500], ['Uncategorised', 100]])
    assert.equal(r.categories[0].pct + r.categories[1].pct, 100)
  })
  it('settle-up: who is owed, and the cash shortfall', () => {
    assert.equal(r.settle.cashBalance, 7900)
    assert.equal(r.settle.totalOwed, 10500)
    assert.equal(r.settle.shortfall, 2600)
  })
  it('sales are reported separately', () => assert.equal(r.sales, 1200))
})

describe('sanitizeSearch', () => {
  it('removes characters that could break a PostgREST filter or act as wildcards', () => {
    assert.equal(sanitizeSearch('a,b(c)%_x'), 'abcx')
    assert.equal(sanitizeSearch('x"),id.neq.0,(y'), 'xid.neq.0y')
  })
  it('keeps letters, digits, spaces, @ . - and non-latin text', () => {
    assert.equal(sanitizeSearch('  vendor@ybl  10-5 '), 'vendor@ybl 10-5')
    assert.equal(sanitizeSearch('मखाना'), 'मखाना')
  })
  it('handles empty input and caps the length', () => {
    assert.equal(sanitizeSearch(undefined), '')
    assert.equal(sanitizeSearch('x'.repeat(200)).length, 50)
  })
})

describe('constants stay in step with the SQL', () => {
  it('expiry is 14 days', () => {
    assert.equal(EXPIRY_DAYS, 14)
  })
})
