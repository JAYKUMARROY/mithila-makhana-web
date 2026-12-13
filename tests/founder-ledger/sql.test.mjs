// Database tests: the real migrations run on an in-memory Postgres (PGlite).
// Run with: npm run test:ledger
import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeBusinessTotals } from '../../src/lib/founder-ledger.ts'

const sqlDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../supabase')
// PGlite has gen_random_uuid built in, so the pgcrypto line is dropped.
const read = (f) => fs.readFileSync(path.join(sqlDir, f), 'utf8').replace(/CREATE EXTENSION[^;]*;/, '')
const BASE = read('migration-founder-ledger.sql')
const FUNDS = read('migration-founder-ledger-funds-expenses.sql')
const V2 = read('migration-founder-ledger-v2.sql')

async function makeDb({ migrate = true } = {}) {
  const db = new PGlite()
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;')
  if (migrate) { await db.exec(BASE); await db.exec(FUNDS); await db.exec(V2) }
  return db
}

/** Small helper API around one database. */
async function setup(opts) {
  const db = await makeDb(opts)
  const q = async (s, p) => (await db.query(s, p)).rows
  const F = Object.fromEntries((await q('SELECT id, name FROM founders')).map(f => [f.name.split(' ')[0], f.id]))
  const entry = async (f, type = 'CAPITAL_INVESTED', dir = 'IN', amount = 1000, payee = { upi: 'a@okaxis' }, extra = {}) =>
    (await q(
      `INSERT INTO personal_entries (founder_id,entry_date,type,direction,amount,upi_id,account_no,ifsc,note,category)
       VALUES ($1,'2026-01-10',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [f, type, dir, amount, payee.upi ?? null, payee.acct ?? null, payee.ifsc ?? null, extra.note ?? 'n', extra.category ?? null]))[0].id
  const submit = async (f, e) => (await q('SELECT submit_ledger_request($1,$2) AS id', [f, e]))[0].id
  const decide = async (f, r, d, c = null) => (await q('SELECT decide_ledger_request($1,$2,$3,$4) AS s', [f, r, d, c]))[0].s
  const reverse = async (f, l, reason = 'wrong amount') => (await q('SELECT submit_reversal_request($1,$2,$3) AS id', [f, l, reason]))[0].id
  const status = async (table, id) => (await q(`SELECT status FROM ${table} WHERE id=$1`, [id]))[0].status
  const count = async (t = 'business_ledger') => (await q(`SELECT COUNT(*)::int c FROM ${t}`))[0].c
  /** entry -> submit -> everyone else approves -> returns the business_ledger row */
  const post = async (f, type, dir, amount, payee) => {
    const e = await entry(f, type, dir, amount, payee)
    const r = await submit(f, e)
    for (const o of await q('SELECT approver_id FROM ledger_request_approvals WHERE request_id=$1', [r])) await decide(o.approver_id, r, 'APPROVED')
    return (await q('SELECT * FROM business_ledger WHERE request_id=$1', [r]))[0]
  }
  return { db, q, F, entry, submit, decide, reverse, status, count, post }
}

const rejects = async (p, re) => {
  let err
  try { await p } catch (e) { err = e }
  assert.ok(err, 'expected an error but none was thrown')
  assert.match(err.message, re)
}

describe('migrations', () => {
  it('apply in order, and can be re-run without changing anything', async () => {
    const t = await setup()
    await t.db.exec(BASE); await t.db.exec(FUNDS); await t.db.exec(V2)
    assert.equal(await t.count('founders'), 3)
  })
  it('seed the three founders only into an empty table', async () => {
    const t = await setup()
    assert.deepEqual((await t.q('SELECT email FROM founders ORDER BY email')).map(r => r.email), ['jay@gmail.com', 'prince@gmail.com', 'priti@gmail.com'])
    await t.db.query("DELETE FROM founders WHERE email = 'prince@gmail.com'")
    await t.db.exec(BASE)
    assert.equal(await t.count('founders'), 2, 're-running must not bring a removed founder back')
  })
  it('founder emails must be lower case', async () => {
    const t = await setup()
    await rejects(t.db.query("INSERT INTO founders (name,email) VALUES ('X','X@Gmail.com')"), /check/i)
  })
  it('upgrade path: a database that still has the old payee-required rule is fixed by the newer files', async () => {
    const db = await makeDb({ migrate: false })
    const old = BASE
      .replace("CHECK (type = 'BUSINESS_EXPENSE' OR upi_id IS NOT NULL OR account_no IS NOT NULL)", 'CHECK (upi_id IS NOT NULL OR account_no IS NOT NULL)')
      .replace("IF v_entry.type <> 'BUSINESS_EXPENSE' AND v_entry.upi_id IS NULL", 'IF v_entry.upi_id IS NULL')
    await db.exec(old)
    await db.exec(FUNDS); await db.exec(BASE); await db.exec(V2)
    const jay = (await db.query("SELECT id FROM founders WHERE email='jay@gmail.com'")).rows[0].id
    const e = (await db.query("INSERT INTO personal_entries (founder_id,entry_date,type,direction,amount,category) VALUES ($1,'2026-01-10','BUSINESS_EXPENSE','OUT',5,'Tea') RETURNING id", [jay])).rows[0].id
    assert.ok((await db.query('SELECT submit_ledger_request($1,$2)', [jay, e])).rows.length)
  })
})

describe('entry rules', () => {
  let t
  before(async () => { t = await setup() })
  it('direction is fixed by type', async () => {
    await rejects(t.entry(t.F.Priti, 'BUSINESS_EXPENSE', 'IN'), /type_direction/)
    await rejects(t.entry(t.F.Priti, 'CAPITAL_INVESTED', 'OUT'), /type_direction/)
    await t.entry(t.F.Priti, 'OTHER', 'OUT', 5)
  })
  it('rejects an unknown type and a non-positive amount', async () => {
    await rejects(t.entry(t.F.Priti, 'HACK', 'IN'), /type_check/)
    await rejects(t.entry(t.F.Priti, 'OTHER', 'IN', 0), /check/i)
  })
})

describe('approval flow (3 founders)', () => {
  let t, capital, req
  before(async () => { t = await setup(); capital = await t.entry(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 10000, { acct: '123456789012', ifsc: 'SBIN0001234' }) })

  it('funds need a payee; another founder cannot submit your entry', async () => {
    const noPayee = await t.entry(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 1, {})
    await rejects(t.submit(t.F.Priti, noPayee), /UPI ID or account number/)
    await rejects(t.submit(t.F.Jay, capital), /Entry not found/)
  })
  it('submitting locks the entry and asks only the OTHER founders', async () => {
    req = await t.submit(t.F.Priti, capital)
    assert.equal(await t.status('personal_entries', capital), 'REQUESTED')
    const voters = (await t.q('SELECT approver_id FROM ledger_request_approvals WHERE request_id=$1', [req])).map(r => r.approver_id).sort()
    assert.deepEqual(voters, [t.F.Jay, t.F.Prince].sort())
    await rejects(t.submit(t.F.Priti, capital), /already requested/)
  })
  it('nobody can approve their own request, vote twice, or vote without a vote', async () => {
    await rejects(t.decide(t.F.Priti, req, 'APPROVED'), /own request/)
    await rejects(t.decide('00000000-0000-0000-0000-000000000000', req, 'APPROVED'), /no pending vote/)
  })
  it('one approval is not enough; the last approval posts exactly once', async () => {
    assert.equal(await t.decide(t.F.Jay, req, 'APPROVED'), 'PENDING')
    assert.equal(await t.count(), 0)
    await rejects(t.decide(t.F.Jay, req, 'APPROVED'), /no pending vote/)
    assert.equal(await t.decide(t.F.Prince, req, 'APPROVED'), 'APPROVED')
    assert.equal(await t.count(), 1)
    assert.equal(await t.status('personal_entries', capital), 'POSTED')
    const row = (await t.q('SELECT * FROM business_ledger'))[0]
    assert.equal(row.account_no, '123456789012')
    assert.equal(row.approved_by.length, 2)
    await rejects(t.decide(t.F.Prince, req, 'APPROVED'), /no longer pending/)
  })
  it('business expense posts without any payee', async () => {
    const e = await t.entry(t.F.Jay, 'BUSINESS_EXPENSE', 'OUT', 2000, {}, { category: 'Packaging' })
    const r = await t.submit(t.F.Jay, e)
    await t.decide(t.F.Priti, r, 'APPROVED'); await t.decide(t.F.Prince, r, 'APPROVED')
    assert.equal((await t.q("SELECT upi_id FROM business_ledger WHERE type='BUSINESS_EXPENSE'"))[0].upi_id, null)
  })
  it('funds, founder-paid expenses and other types still require a payee in the business ledger', async () => {
    const e = await t.entry(t.F.Jay, 'EXPENSE_PAID', 'IN', 5, {})
    await rejects(t.submit(t.F.Jay, e), /UPI ID or account number/)
    const rid = (await t.q("INSERT INTO ledger_requests (personal_entry_id,requester_id,entry_date,type,direction,amount,status) VALUES ($1,$2,'2026-01-01','CAPITAL_INVESTED','IN',5,'APPROVED') RETURNING id", [capital, t.F.Jay]))[0].id
    await rejects(t.db.query("INSERT INTO business_ledger (request_id,founder_id,entry_date,type,direction,amount,approved_by) VALUES ($1,$2,'2026-01-01','CAPITAL_INVESTED','IN',5,'{}')", [rid, t.F.Jay]), /payee_present/)
  })
  it('the shared maths agree with the database rows (cash 8000, Priti owed 10000)', async () => {
    const rows = await t.q('SELECT id, reverses_id, founder_id, type, direction, amount FROM business_ledger')
    const totals = computeBusinessTotals(rows, Object.entries(t.F).map(([name, id]) => ({ id, name })))
    assert.equal(totals.cashBalance, 8000)
    assert.equal(totals.founders.find(f => f.name === 'Priti').net, 10000)
  })
})

describe('reject, cancel', () => {
  it('a rejection needs a comment, unlocks the entry and writes nothing', async () => {
    const t = await setup()
    const e = await t.entry(t.F.Prince, 'BUSINESS_EXPENSE', 'OUT', 999, {}, { category: 'x' })
    const r = await t.submit(t.F.Prince, e)
    await rejects(t.decide(t.F.Jay, r, 'REJECTED', '  '), /comment is required/)
    assert.equal(await t.decide(t.F.Jay, r, 'REJECTED', 'Too much'), 'REJECTED')
    assert.equal(await t.status('personal_entries', e), 'PRIVATE')
    await rejects(t.decide(t.F.Priti, r, 'APPROVED'), /no longer pending/)
    assert.equal(await t.count(), 0)
    assert.ok(await t.submit(t.F.Prince, e), 'can be resubmitted')
  })
  it('only the requester can cancel; cancelling unlocks', async () => {
    const t = await setup()
    const e = await t.entry(t.F.Prince)
    const r = await t.submit(t.F.Prince, e)
    await rejects(t.q('SELECT cancel_ledger_request($1,$2)', [t.F.Jay, r]), /Request not found/)
    await t.q('SELECT cancel_ledger_request($1,$2)', [t.F.Prince, r])
    assert.equal(await t.status('ledger_requests', r), 'CANCELLED')
    assert.equal(await t.status('personal_entries', e), 'PRIVATE')
    await rejects(t.decide(t.F.Jay, r, 'APPROVED'), /no longer pending/)
  })
})

describe('approve all (several requests decided in a row)', () => {
  it('every request is decided on its own; a stale one fails alone and the rest still post', async () => {
    const t = await setup()
    const reqs = []
    for (let i = 1; i <= 4; i++) reqs.push(await t.submit(t.F.Priti, await t.entry(t.F.Priti, 'CAPITAL_INVESTED', 'IN', i * 100)))
    await t.q('SELECT cancel_ledger_request($1,$2)', [t.F.Priti, reqs[2]])   // withdrawn before the batch runs

    // The server action loops like this: one decision per request, errors collected, loop continues.
    const run = async (founder) => {
      const out = { approved: 0, posted: 0, failed: 0, firstError: null }
      for (const id of reqs) {
        try {
          const s = await t.decide(founder, id, 'APPROVED')
          out.approved++
          if (s === 'APPROVED') out.posted++
        } catch (e) { out.failed++; out.firstError ??= e.message }
      }
      return out
    }
    const jay = await run(t.F.Jay)
    assert.deepEqual([jay.approved, jay.posted, jay.failed], [3, 0, 1])
    assert.match(jay.firstError, /no longer pending/)
    assert.equal(await t.count(), 0, 'one founder is not enough')

    const prince = await run(t.F.Prince)
    assert.deepEqual([prince.approved, prince.posted, prince.failed], [3, 3, 1])
    assert.equal(await t.count(), 3)
    assert.equal((await t.q("SELECT SUM(amount)::int s FROM business_ledger"))[0].s, 100 + 200 + 400)

    const again = await run(t.F.Prince)                                       // double click / second run
    assert.equal(again.approved, 0)
    assert.equal(await t.count(), 3, 'approving twice never posts twice')
  })
})

describe('reversals', () => {
  it('approved reversal books an opposite row against the ORIGINAL founder', async () => {
    const t = await setup()
    const orig = await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 10000)
    const rq = await t.reverse(t.F.Jay, orig.id, 'entered twice')          // Jay (not the original founder) asks
    assert.equal(await t.status('ledger_requests', rq), 'PENDING')
    const voters = (await t.q('SELECT approver_id FROM ledger_request_approvals WHERE request_id=$1', [rq])).map(r => r.approver_id).sort()
    assert.deepEqual(voters, [t.F.Priti, t.F.Prince].sort())
    await rejects(t.decide(t.F.Jay, rq, 'APPROVED'), /own request/)
    await t.decide(t.F.Priti, rq, 'APPROVED')
    assert.equal(await t.count(), 1, 'not posted until everyone approves')
    assert.equal(await t.decide(t.F.Prince, rq, 'APPROVED'), 'APPROVED')
    const rows = await t.q('SELECT * FROM business_ledger ORDER BY posted_at')
    assert.equal(rows.length, 2)
    const rev = rows.find(r => r.reverses_id === orig.id)
    assert.equal(rev.direction, 'OUT')
    assert.equal(rev.founder_id, t.F.Priti)
    assert.equal(Number(rev.amount), 10000)
    const totals = computeBusinessTotals(await t.q('SELECT id, reverses_id, founder_id, type, direction, amount FROM business_ledger'), Object.entries(t.F).map(([name, id]) => ({ id, name })))
    assert.deepEqual([totals.fundsAdded, totals.paidOut, totals.cashBalance], [0, 0, 0])
    assert.ok(totals.founders.every(f => f.net === 0))
  })
  it('a reason is required; a row cannot be reversed twice; a reversal cannot be reversed', async () => {
    const t = await setup()
    const orig = await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 500)
    await rejects(t.reverse(t.F.Jay, orig.id, '   '), /reason is required/)
    const rq = await t.reverse(t.F.Jay, orig.id)
    await rejects(t.reverse(t.F.Prince, orig.id), /already waiting/)
    await t.decide(t.F.Priti, rq, 'APPROVED'); await t.decide(t.F.Prince, rq, 'APPROVED')
    await rejects(t.reverse(t.F.Jay, orig.id), /already been reversed/)
    const reversal = (await t.q('SELECT id FROM business_ledger WHERE reverses_id IS NOT NULL'))[0]
    await rejects(t.reverse(t.F.Jay, reversal.id), /cannot be reversed again/)
    await rejects(t.reverse(t.F.Jay, '00000000-0000-0000-0000-000000000000'), /not found/)
  })
  it('a rejected or cancelled reversal changes nothing and can be asked again', async () => {
    const t = await setup()
    const orig = await t.post(t.F.Priti, 'BUSINESS_EXPENSE', 'OUT', 700, {})
    const r1 = await t.reverse(t.F.Jay, orig.id)
    assert.equal(await t.decide(t.F.Prince, r1, 'REJECTED', 'it was right'), 'REJECTED')
    assert.equal(await t.count(), 1)
    const r2 = await t.reverse(t.F.Jay, orig.id)
    await t.q('SELECT cancel_ledger_request($1,$2)', [t.F.Jay, r2])
    assert.equal(await t.status('ledger_requests', r2), 'CANCELLED')
    assert.equal(await t.count(), 1)
    assert.ok(await t.reverse(t.F.Jay, orig.id))
  })
  it('reversing a business expense returns the money to cash', async () => {
    const t = await setup()
    await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 5000)
    const exp = await t.post(t.F.Jay, 'BUSINESS_EXPENSE', 'OUT', 1000, {})
    const rq = await t.reverse(t.F.Priti, exp.id)
    await t.decide(t.F.Jay, rq, 'APPROVED'); await t.decide(t.F.Prince, rq, 'APPROVED')
    const totals = computeBusinessTotals(await t.q('SELECT id, reverses_id, founder_id, type, direction, amount FROM business_ledger'), Object.entries(t.F).map(([name, id]) => ({ id, name })))
    assert.equal(totals.cashBalance, 5000)
    assert.equal(totals.expenses, 0)
  })
  it('with two founders a single approval posts the reversal', async () => {
    const t = await setup()
    await t.db.query("UPDATE founders SET active=false WHERE email='prince@gmail.com'")
    const orig = await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 100)
    const rq = await t.reverse(t.F.Priti, orig.id)
    assert.equal(await t.decide(t.F.Jay, rq, 'APPROVED'), 'APPROVED')
  })
})

describe('expiry and reminders', () => {
  it('a request pending longer than 14 days expires and unlocks its entry', async () => {
    const t = await setup()
    const old = await t.entry(t.F.Priti)
    const fresh = await t.entry(t.F.Priti)
    const rOld = await t.submit(t.F.Priti, old)
    const rNew = await t.submit(t.F.Priti, fresh)
    await t.db.query("UPDATE ledger_requests SET created_at = NOW() - INTERVAL '15 days' WHERE id = $1", [rOld])
    assert.equal((await t.q('SELECT expire_stale_ledger_requests() AS n'))[0].n, 1)
    assert.equal(await t.status('ledger_requests', rOld), 'EXPIRED')
    assert.equal(await t.status('personal_entries', old), 'PRIVATE')
    assert.equal(await t.status('ledger_requests', rNew), 'PENDING')
    assert.equal(await t.status('personal_entries', fresh), 'REQUESTED')
    assert.equal((await t.q("SELECT COUNT(*)::int c FROM ledger_audit_log WHERE action='REQUEST_EXPIRED'"))[0].c, 1)
    assert.equal((await t.q('SELECT expire_stale_ledger_requests() AS n'))[0].n, 0, 'idempotent')
    assert.ok(await t.submit(t.F.Priti, old), 'an expired entry can be sent again')
  })
  it('an expired reversal expires too, and a stale request cannot be approved', async () => {
    const t = await setup()
    const orig = await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 100)
    const rq = await t.reverse(t.F.Jay, orig.id)
    await t.db.query("UPDATE ledger_requests SET created_at = NOW() - INTERVAL '15 days' WHERE id = $1", [rq])
    await rejects(t.decide(t.F.Priti, rq, 'APPROVED'), /expired/)
    await t.q('SELECT expire_stale_ledger_requests()')
    assert.equal(await t.status('ledger_requests', rq), 'EXPIRED')
    await rejects(t.decide(t.F.Priti, rq, 'APPROVED'), /expired/)
    assert.equal(await t.count(), 1)
    assert.ok(await t.reverse(t.F.Jay, orig.id), 'a fresh reversal can be requested')
  })
  it('reminders: requester only, pending only, no limit on how many', async () => {
    const t = await setup()
    const e = await t.entry(t.F.Priti)
    const r = await t.submit(t.F.Priti, e)
    await rejects(t.q('SELECT remind_ledger_request($1,$2)', [t.F.Jay, r]), /Request not found/)
    await t.q('SELECT remind_ledger_request($1,$2)', [t.F.Priti, r])
    for (let i = 0; i < 5; i++) await t.q('SELECT remind_ledger_request($1,$2)', [t.F.Priti, r]) // back to back
    assert.equal((await t.q('SELECT reminder_count FROM ledger_requests WHERE id=$1', [r]))[0].reminder_count, 6)
    assert.equal((await t.q("SELECT COUNT(*)::int c FROM ledger_audit_log WHERE action='REQUEST_REMINDER'"))[0].c, 6)
    await t.q('SELECT cancel_ledger_request($1,$2)', [t.F.Priti, r])
    await rejects(t.q('SELECT remind_ledger_request($1,$2)', [t.F.Priti, r]), /Only pending/)
  })
})

describe('dynamic number of founders', () => {
  it('two founders: one approver, one approval posts, one rejection closes', async () => {
    const t = await setup()
    await t.db.query("DELETE FROM founders WHERE email = 'prince@gmail.com'")
    const e = await t.entry(t.F.Priti)
    const r = await t.submit(t.F.Priti, e)
    assert.deepEqual((await t.q('SELECT approver_id FROM ledger_request_approvals WHERE request_id=$1', [r])).map(x => x.approver_id), [t.F.Jay])
    assert.equal(await t.decide(t.F.Jay, r, 'APPROVED'), 'APPROVED')
    assert.deepEqual((await t.q('SELECT approved_by FROM business_ledger'))[0].approved_by, [t.F.Jay])
    const e2 = await t.entry(t.F.Jay, 'BUSINESS_EXPENSE', 'OUT', 5, {}, { category: 'x' })
    const r2 = await t.submit(t.F.Jay, e2)
    assert.equal(await t.decide(t.F.Priti, r2, 'REJECTED', 'no'), 'REJECTED')
  })
  it('a founder deactivated mid-request no longer blocks it, and is skipped afterwards', async () => {
    const t = await setup()
    const r = await t.submit(t.F.Priti, await t.entry(t.F.Priti))
    await t.db.query('UPDATE founders SET active = false WHERE id = $1', [t.F.Prince])
    assert.equal(await t.decide(t.F.Jay, r, 'APPROVED'), 'APPROVED')
    assert.deepEqual((await t.q('SELECT approved_by FROM business_ledger'))[0].approved_by, [t.F.Jay])
    const r2 = await t.submit(t.F.Priti, await t.entry(t.F.Priti))
    assert.deepEqual((await t.q('SELECT approver_id FROM ledger_request_approvals WHERE request_id=$1', [r2])).map(x => x.approver_id), [t.F.Jay])
  })
  it('a founder added later is asked too', async () => {
    const t = await setup()
    await t.db.query("INSERT INTO founders (name,email) VALUES ('Asha Devi','asha@gmail.com')")
    const asha = (await t.q("SELECT id FROM founders WHERE email='asha@gmail.com'"))[0].id
    const r = await t.submit(t.F.Priti, await t.entry(t.F.Priti))
    assert.equal((await t.q('SELECT COUNT(*)::int c FROM ledger_request_approvals WHERE request_id=$1', [r]))[0].c, 3)
    await t.decide(t.F.Jay, r, 'APPROVED'); await t.decide(t.F.Prince, r, 'APPROVED')
    assert.equal(await t.count(), 0)
    assert.equal(await t.decide(asha, r, 'APPROVED'), 'APPROVED')
  })
  it('a lone founder cannot submit (nobody to approve)', async () => {
    const t = await setup()
    await t.db.query('UPDATE founders SET active = false WHERE id <> $1', [t.F.Priti])
    await rejects(t.submit(t.F.Priti, await t.entry(t.F.Priti)), /No other active founders/)
  })
})

describe('integrity and permissions', () => {
  let t, ledgerRow, req
  before(async () => {
    t = await setup()
    ledgerRow = await t.post(t.F.Priti, 'CAPITAL_INVESTED', 'IN', 100)
    req = ledgerRow.request_id
  })
  it('business ledger and audit log are append-only', async () => {
    await rejects(t.db.query('UPDATE business_ledger SET amount = 1'), /append-only/)
    await rejects(t.db.query('DELETE FROM business_ledger'), /append-only/)
    await rejects(t.db.query("UPDATE ledger_audit_log SET action='x'"), /append-only/)
    await rejects(t.db.query('DELETE FROM ledger_audit_log'), /append-only/)
  })
  it('a request can never be posted twice', async () => {
    await rejects(t.db.query(
      `INSERT INTO business_ledger (request_id,founder_id,entry_date,type,direction,amount,upi_id,approved_by)
       SELECT request_id,founder_id,entry_date,type,direction,amount,upi_id,approved_by FROM business_ledger LIMIT 1`), /unique|duplicate/i)
  })
  it('every step is audited', async () => {
    assert.ok((await t.q('SELECT COUNT(*)::int c FROM ledger_audit_log'))[0].c >= 3)
  })
  for (const role of ['authenticated', 'anon']) {
    it(`${role}: RLS hides every table and the functions are not callable`, async () => {
      await t.db.exec('GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated')
      await t.db.exec(`SET ROLE ${role}`)
      try {
        for (const tbl of ['business_ledger', 'personal_entries', 'founders', 'ledger_requests', 'ledger_request_approvals', 'ledger_audit_log']) {
          assert.equal((await t.q(`SELECT * FROM ${tbl}`)).length, 0, `${role} can read ${tbl}`)
        }
        await rejects(t.db.query("INSERT INTO personal_entries (founder_id,entry_date,type,direction,amount,upi_id) VALUES ($1,'2026-01-01','OTHER','IN',1,'a@b')", [t.F.Priti]), /row-level security/)
        for (const fn of [
          ['decide_ledger_request($1,$2,$3,null)', [t.F.Jay, req, 'APPROVED']],
          ['submit_ledger_request($1,$2)', [t.F.Priti, req]],
          ['submit_reversal_request($1,$2,$3)', [t.F.Priti, ledgerRow.id, 'x']],
          ['cancel_ledger_request($1,$2)', [t.F.Priti, req]],
          ['remind_ledger_request($1,$2)', [t.F.Priti, req]],
          ['expire_stale_ledger_requests()', []],
        ]) await rejects(t.db.query(`SELECT ${fn[0]}`, fn[1]), /permission denied/)
      } finally {
        await t.db.exec('RESET ROLE')
      }
    })
  }
})
