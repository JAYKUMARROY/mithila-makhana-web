-- =============================================================================
-- Founder ledger
--  * founders              : the people allowed to use the ledger (matched to
--                            the logged-in user by e-mail)
--  * personal_entries      : each founder's own ledger (full CRUD by the owner)
--  * ledger_requests       : a personal entry sent to the other founders
--  * ledger_request_approvals : one vote per other founder
--  * business_ledger       : append-only; a row is written only when EVERY other
--                            active founder has approved a request
--  * ledger_audit_log      : who did what
--
-- All tables have RLS enabled with NO policies: they are reachable only through
-- the service-role client used by server actions (which check the founder
-- identity first). The state-changing functions are SECURITY DEFINER, run in a
-- single transaction, and are executable by service_role only.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS founders (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  email      TEXT NOT NULL CHECK (email = LOWER(email)),
  -- Default payout details, prefilled on new entries. Editable by the founder.
  upi_id     TEXT,
  account_no TEXT,
  ifsc       TEXT,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS founders_email_unique ON founders (LOWER(email));

CREATE TABLE IF NOT EXISTS personal_entries (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  founder_id UUID NOT NULL REFERENCES founders(id),
  entry_date DATE NOT NULL,
  type       TEXT NOT NULL CHECK (type IN
             ('CAPITAL_INVESTED','EXPENSE_PAID','REIMBURSEMENT','WITHDRAWAL','LOAN_GIVEN','LOAN_REPAID','BUSINESS_EXPENSE','OTHER')),
  -- IN  = money the founder put into the business
  -- OUT = money the business paid to the founder
  direction  TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  category   TEXT,
  note       TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  upi_id     TEXT,
  account_no TEXT,
  ifsc       TEXT,
  status     TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (status IN ('PRIVATE','REQUESTED','POSTED')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS personal_entries_founder_idx
  ON personal_entries (founder_id, entry_date DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ledger_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_entry_id UUID NOT NULL REFERENCES personal_entries(id),
  requester_id      UUID NOT NULL REFERENCES founders(id),
  -- Snapshot taken at submit time. The entry is locked while PENDING, so what
  -- the approvers see is exactly what gets posted.
  entry_date DATE NOT NULL,
  type       TEXT NOT NULL,
  direction  TEXT NOT NULL,
  amount     NUMERIC(12,2) NOT NULL,
  category   TEXT,
  note       TEXT,
  upi_id     TEXT,
  account_no TEXT,
  ifsc       TEXT,
  status     TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_requests_one_pending
  ON ledger_requests (personal_entry_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ledger_requests_requester_idx ON ledger_requests (requester_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_request_approvals (
  request_id  UUID NOT NULL REFERENCES ledger_requests(id) ON DELETE CASCADE,
  approver_id UUID NOT NULL REFERENCES founders(id),
  decision    TEXT NOT NULL DEFAULT 'PENDING' CHECK (decision IN ('PENDING','APPROVED','REJECTED')),
  comment     TEXT CHECK (comment IS NULL OR char_length(comment) <= 500),
  decided_at  TIMESTAMPTZ,
  PRIMARY KEY (request_id, approver_id)
);
CREATE INDEX IF NOT EXISTS ledger_approvals_approver_idx
  ON ledger_request_approvals (approver_id) WHERE decision = 'PENDING';

CREATE TABLE IF NOT EXISTS business_ledger (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL UNIQUE REFERENCES ledger_requests(id),
  founder_id UUID NOT NULL REFERENCES founders(id),
  entry_date DATE NOT NULL,
  type       TEXT NOT NULL,
  direction  TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  category   TEXT,
  note       TEXT,
  upi_id     TEXT,
  account_no TEXT,
  ifsc       TEXT,
  approved_by UUID[] NOT NULL,
  posted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Every business-ledger row must say where the money went / came from,
  -- except business expenses, where the payee is optional.
  CONSTRAINT business_ledger_payee_present
    CHECK (type = 'BUSINESS_EXPENSE' OR upi_id IS NOT NULL OR account_no IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS business_ledger_date_idx ON business_ledger (entry_date DESC, posted_at DESC);

CREATE TABLE IF NOT EXISTS ledger_audit_log (
  id         BIGSERIAL PRIMARY KEY,
  actor_id   UUID REFERENCES founders(id),
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  UUID,
  before     JSONB,
  after      JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The business ledger and audit log are append-only.
CREATE OR REPLACE FUNCTION forbid_ledger_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS business_ledger_immutable ON business_ledger;
CREATE TRIGGER business_ledger_immutable
  BEFORE UPDATE OR DELETE ON business_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

DROP TRIGGER IF EXISTS ledger_audit_immutable ON ledger_audit_log;
CREATE TRIGGER ledger_audit_immutable
  BEFORE UPDATE OR DELETE ON ledger_audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

-- Lock everything down: service role only.
ALTER TABLE founders                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE personal_entries          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_requests           ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_request_approvals  ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_ledger           ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_audit_log          ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Seed founders (idempotent)
-- -----------------------------------------------------------------------------
-- Only when the table is empty: after that, the founders table is the source of
-- truth (add/remove/deactivate rows there) and re-running this file changes nothing.
INSERT INTO founders (name, email)
SELECT v.name, v.email
FROM (VALUES
  ('Priti Kumari',  'priti@gmail.com'),
  ('Jay Kumar Roy', 'jay@gmail.com'),
  ('Prince Kumar',  'prince@gmail.com')
) AS v(name, email)
WHERE NOT EXISTS (SELECT 1 FROM founders);

-- -----------------------------------------------------------------------------
-- submit_ledger_request
-- Snapshots a PRIVATE entry into a PENDING request and creates one approval row
-- per other active founder. Locks the entry so it cannot be edited meanwhile.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION submit_ledger_request(p_founder_id UUID, p_entry_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry   personal_entries%ROWTYPE;
  v_req_id  UUID;
  v_others  INT;
BEGIN
  SELECT * INTO v_entry FROM personal_entries
  WHERE id = p_entry_id AND founder_id = p_founder_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF;
  IF v_entry.status <> 'PRIVATE' THEN RAISE EXCEPTION 'Entry is already requested or posted'; END IF;
  IF v_entry.type <> 'BUSINESS_EXPENSE' AND v_entry.upi_id IS NULL AND v_entry.account_no IS NULL THEN
    RAISE EXCEPTION 'Add a UPI ID or account number before sending for approval';
  END IF;

  SELECT COUNT(*) INTO v_others FROM founders WHERE active AND id <> p_founder_id;
  IF v_others = 0 THEN RAISE EXCEPTION 'No other active founders to approve'; END IF;

  INSERT INTO ledger_requests (personal_entry_id, requester_id, entry_date, type, direction,
                               amount, category, note, upi_id, account_no, ifsc)
  VALUES (v_entry.id, p_founder_id, v_entry.entry_date, v_entry.type, v_entry.direction,
          v_entry.amount, v_entry.category, v_entry.note, v_entry.upi_id, v_entry.account_no, v_entry.ifsc)
  RETURNING id INTO v_req_id;

  INSERT INTO ledger_request_approvals (request_id, approver_id)
  SELECT v_req_id, f.id FROM founders f WHERE f.active AND f.id <> p_founder_id;

  UPDATE personal_entries SET status = 'REQUESTED', updated_at = NOW() WHERE id = v_entry.id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id, after)
  VALUES (p_founder_id, 'REQUEST_SUBMITTED', 'ledger_request', v_req_id, to_jsonb(v_entry));

  RETURN v_req_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- cancel_ledger_request: requester withdraws a PENDING request.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION cancel_ledger_request(p_founder_id UUID, p_request_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req ledger_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_req FROM ledger_requests
  WHERE id = p_request_id AND requester_id = p_founder_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status <> 'PENDING' THEN RAISE EXCEPTION 'Only pending requests can be cancelled'; END IF;

  UPDATE ledger_requests SET status = 'CANCELLED', resolved_at = NOW() WHERE id = v_req.id;
  UPDATE personal_entries SET status = 'PRIVATE', updated_at = NOW() WHERE id = v_req.personal_entry_id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id)
  VALUES (p_founder_id, 'REQUEST_CANCELLED', 'ledger_request', v_req.id);
END;
$$;

-- -----------------------------------------------------------------------------
-- decide_ledger_request
-- Records one founder's vote. Any rejection closes the request. When no
-- approval is left pending, the request is approved and the business-ledger
-- row is inserted in the same transaction (request_id is UNIQUE, so it can
-- never be posted twice). Returns the resulting request status.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION decide_ledger_request(
  p_founder_id UUID, p_request_id UUID, p_decision TEXT, p_comment TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req      ledger_requests%ROWTYPE;
  v_pending  INT;
  v_approvers UUID[];
BEGIN
  IF p_decision NOT IN ('APPROVED','REJECTED') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  IF p_decision = 'REJECTED' AND COALESCE(BTRIM(p_comment), '') = '' THEN
    RAISE EXCEPTION 'A comment is required when rejecting';
  END IF;

  SELECT * INTO v_req FROM ledger_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status <> 'PENDING' THEN RAISE EXCEPTION 'Request is no longer pending'; END IF;
  IF v_req.requester_id = p_founder_id THEN RAISE EXCEPTION 'You cannot decide your own request'; END IF;

  UPDATE ledger_request_approvals
     SET decision = p_decision, comment = NULLIF(BTRIM(p_comment), ''), decided_at = NOW()
   WHERE request_id = p_request_id AND approver_id = p_founder_id AND decision = 'PENDING';
  IF NOT FOUND THEN RAISE EXCEPTION 'You have no pending vote on this request'; END IF;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id, after)
  VALUES (p_founder_id, 'REQUEST_' || p_decision, 'ledger_request', p_request_id,
          jsonb_build_object('comment', p_comment));

  IF p_decision = 'REJECTED' THEN
    UPDATE ledger_requests SET status = 'REJECTED', resolved_at = NOW() WHERE id = p_request_id;
    UPDATE personal_entries SET status = 'PRIVATE', updated_at = NOW() WHERE id = v_req.personal_entry_id;
    RETURN 'REJECTED';
  END IF;

  -- Votes still needed = pending votes of founders who are still active.
  -- (A founder deactivated mid-request must not block it forever.)
  SELECT COUNT(*) INTO v_pending
    FROM ledger_request_approvals a
    JOIN founders f ON f.id = a.approver_id
   WHERE a.request_id = p_request_id AND a.decision <> 'APPROVED' AND f.active;
  IF v_pending > 0 THEN RETURN 'PENDING'; END IF;

  SELECT ARRAY_AGG(approver_id) INTO v_approvers
    FROM ledger_request_approvals WHERE request_id = p_request_id AND decision = 'APPROVED';

  INSERT INTO business_ledger (request_id, founder_id, entry_date, type, direction, amount,
                               category, note, upi_id, account_no, ifsc, approved_by)
  VALUES (v_req.id, v_req.requester_id, v_req.entry_date, v_req.type, v_req.direction, v_req.amount,
          v_req.category, v_req.note, v_req.upi_id, v_req.account_no, v_req.ifsc, v_approvers);

  UPDATE ledger_requests SET status = 'APPROVED', resolved_at = NOW() WHERE id = p_request_id;
  UPDATE personal_entries SET status = 'POSTED', updated_at = NOW() WHERE id = v_req.personal_entry_id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id)
  VALUES (p_founder_id, 'POSTED_TO_BUSINESS_LEDGER', 'ledger_request', p_request_id);

  RETURN 'APPROVED';
END;
$$;

-- Only the service role may call these.
REVOKE ALL ON FUNCTION submit_ledger_request(UUID, UUID)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION cancel_ledger_request(UUID, UUID)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION decide_ledger_request(UUID, UUID, TEXT, TEXT)     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION submit_ledger_request(UUID, UUID)              TO service_role;
GRANT EXECUTE ON FUNCTION cancel_ledger_request(UUID, UUID)              TO service_role;
GRANT EXECUTE ON FUNCTION decide_ledger_request(UUID, UUID, TEXT, TEXT)  TO service_role;
