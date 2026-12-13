-- =============================================================================
-- Founder ledger v2
-- Run AFTER migration-founder-ledger.sql and migration-founder-ledger-funds-expenses.sql.
-- Idempotent: safe to run more than once. Does not change existing data.
--
--  1. Reversals       : a posted business-ledger row can be cancelled out by a
--                       reversal request that the other founders approve. Rows
--                       are never edited; the reversal is a new opposite row.
--  2. Expiry          : a request still pending after 14 days becomes EXPIRED and
--                       its entry is unlocked.
--  3. Reminders       : the requester can nudge approvers as often as they like.
--  4. Audit index     : for the activity feed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
ALTER TABLE ledger_requests DROP CONSTRAINT IF EXISTS ledger_requests_status_check;
ALTER TABLE ledger_requests ADD CONSTRAINT ledger_requests_status_check
  CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED'));

ALTER TABLE ledger_requests ALTER COLUMN personal_entry_id DROP NOT NULL;
ALTER TABLE ledger_requests ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'ENTRY';
ALTER TABLE ledger_requests ADD COLUMN IF NOT EXISTS reverses_ledger_id UUID REFERENCES business_ledger(id);
ALTER TABLE ledger_requests ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE ledger_requests ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;
ALTER TABLE ledger_requests ADD COLUMN IF NOT EXISTS reminder_count INT NOT NULL DEFAULT 0;

ALTER TABLE ledger_requests DROP CONSTRAINT IF EXISTS ledger_requests_kind_check;
ALTER TABLE ledger_requests ADD CONSTRAINT ledger_requests_kind_check CHECK (
  (kind = 'ENTRY'    AND personal_entry_id IS NOT NULL AND reverses_ledger_id IS NULL) OR
  (kind = 'REVERSAL' AND personal_entry_id IS NULL     AND reverses_ledger_id IS NOT NULL)
);
ALTER TABLE ledger_requests DROP CONSTRAINT IF EXISTS ledger_requests_reason_len;
ALTER TABLE ledger_requests ADD CONSTRAINT ledger_requests_reason_len
  CHECK (reason IS NULL OR char_length(reason) <= 500);

CREATE UNIQUE INDEX IF NOT EXISTS ledger_requests_one_pending_reversal
  ON ledger_requests (reverses_ledger_id) WHERE status = 'PENDING' AND kind = 'REVERSAL';

-- A business-ledger row can be reversed at most once (UNIQUE), and the reversal
-- row points back at the row it cancels.
ALTER TABLE business_ledger ADD COLUMN IF NOT EXISTS reverses_id UUID UNIQUE REFERENCES business_ledger(id);

CREATE INDEX IF NOT EXISTS ledger_audit_created_idx ON ledger_audit_log (created_at DESC);

-- -----------------------------------------------------------------------------
-- expire_stale_ledger_requests: PENDING for more than p_days -> EXPIRED.
-- Called before lists are read, so no scheduler is needed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION expire_stale_ledger_requests(p_days INT DEFAULT 14)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT;
BEGIN
  WITH exp AS (
    UPDATE ledger_requests
       SET status = 'EXPIRED', resolved_at = NOW()
     WHERE status = 'PENDING' AND created_at < NOW() - make_interval(days => p_days)
    RETURNING id, personal_entry_id
  ), unlock AS (
    UPDATE personal_entries SET status = 'PRIVATE', updated_at = NOW()
     WHERE id IN (SELECT personal_entry_id FROM exp WHERE personal_entry_id IS NOT NULL)
  ), audit AS (
    INSERT INTO ledger_audit_log (action, entity, entity_id)
    SELECT 'REQUEST_EXPIRED', 'ledger_request', id FROM exp
  )
  SELECT COUNT(*) INTO v_count FROM exp;
  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- submit_reversal_request: ask the other founders to cancel out a posted row.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION submit_reversal_request(p_founder_id UUID, p_ledger_id UUID, p_reason TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row    business_ledger%ROWTYPE;
  v_req_id UUID;
  v_others INT;
BEGIN
  IF COALESCE(BTRIM(p_reason), '') = '' THEN RAISE EXCEPTION 'A reason is required for a reversal'; END IF;
  IF char_length(p_reason) > 500 THEN RAISE EXCEPTION 'Reason is too long (max 500)'; END IF;

  SELECT * INTO v_row FROM business_ledger WHERE id = p_ledger_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ledger entry not found'; END IF;
  IF v_row.reverses_id IS NOT NULL THEN RAISE EXCEPTION 'A reversal entry cannot be reversed again'; END IF;
  IF EXISTS (SELECT 1 FROM business_ledger WHERE reverses_id = p_ledger_id) THEN
    RAISE EXCEPTION 'This entry has already been reversed';
  END IF;

  SELECT COUNT(*) INTO v_others FROM founders WHERE active AND id <> p_founder_id;
  IF v_others = 0 THEN RAISE EXCEPTION 'No other active founders to approve'; END IF;

  BEGIN
    INSERT INTO ledger_requests (requester_id, kind, reverses_ledger_id, reason, entry_date, type, direction,
                                 amount, category, note, upi_id, account_no, ifsc)
    VALUES (p_founder_id, 'REVERSAL', v_row.id, BTRIM(p_reason), CURRENT_DATE, v_row.type,
            CASE v_row.direction WHEN 'IN' THEN 'OUT' ELSE 'IN' END,
            v_row.amount, v_row.category, 'Reversal: ' || BTRIM(p_reason), v_row.upi_id, v_row.account_no, v_row.ifsc)
    RETURNING id INTO v_req_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'A reversal is already waiting for approval on this entry';
  END;

  INSERT INTO ledger_request_approvals (request_id, approver_id)
  SELECT v_req_id, f.id FROM founders f WHERE f.active AND f.id <> p_founder_id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id, after)
  VALUES (p_founder_id, 'REVERSAL_SUBMITTED', 'ledger_request', v_req_id,
          jsonb_build_object('reverses', v_row.id, 'type', v_row.type, 'amount', v_row.amount,
                             'direction', v_row.direction, 'reason', BTRIM(p_reason)));
  RETURN v_req_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- cancel_ledger_request: now also handles reversal requests (no personal entry).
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
  IF v_req.personal_entry_id IS NOT NULL THEN
    UPDATE personal_entries SET status = 'PRIVATE', updated_at = NOW() WHERE id = v_req.personal_entry_id;
  END IF;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id)
  VALUES (p_founder_id, 'REQUEST_CANCELLED', 'ledger_request', v_req.id);
END;
$$;

-- -----------------------------------------------------------------------------
-- remind_ledger_request: requester nudges the approvers (no limit on how often).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION remind_ledger_request(p_founder_id UUID, p_request_id UUID)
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
  IF v_req.status <> 'PENDING' THEN RAISE EXCEPTION 'Only pending requests can be reminded'; END IF;

  UPDATE ledger_requests
     SET last_reminded_at = NOW(), reminder_count = reminder_count + 1
   WHERE id = v_req.id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id)
  VALUES (p_founder_id, 'REQUEST_REMINDER', 'ledger_request', v_req.id);
END;
$$;

-- -----------------------------------------------------------------------------
-- decide_ledger_request: v2 = also posts reversal rows, ignores inactive
-- founders' pending votes, and reports expired requests clearly.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION decide_ledger_request(
  p_founder_id UUID, p_request_id UUID, p_decision TEXT, p_comment TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req       ledger_requests%ROWTYPE;
  v_pending   INT;
  v_approvers UUID[];
  v_orig      business_ledger%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('APPROVED','REJECTED') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  IF p_decision = 'REJECTED' AND COALESCE(BTRIM(p_comment), '') = '' THEN
    RAISE EXCEPTION 'A comment is required when rejecting';
  END IF;

  SELECT * INTO v_req FROM ledger_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status = 'EXPIRED' THEN RAISE EXCEPTION 'This request has expired'; END IF;
  IF v_req.status <> 'PENDING' THEN RAISE EXCEPTION 'Request is no longer pending'; END IF;
  IF v_req.created_at < NOW() - INTERVAL '14 days' THEN
    RAISE EXCEPTION 'This request has expired';
  END IF;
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
    IF v_req.personal_entry_id IS NOT NULL THEN
      UPDATE personal_entries SET status = 'PRIVATE', updated_at = NOW() WHERE id = v_req.personal_entry_id;
    END IF;
    RETURN 'REJECTED';
  END IF;

  -- Votes still needed = pending votes of founders who are still active.
  SELECT COUNT(*) INTO v_pending
    FROM ledger_request_approvals a
    JOIN founders f ON f.id = a.approver_id
   WHERE a.request_id = p_request_id AND a.decision <> 'APPROVED' AND f.active;
  IF v_pending > 0 THEN RETURN 'PENDING'; END IF;

  SELECT ARRAY_AGG(approver_id) INTO v_approvers
    FROM ledger_request_approvals WHERE request_id = p_request_id AND decision = 'APPROVED';

  IF v_req.kind = 'REVERSAL' THEN
    SELECT * INTO v_orig FROM business_ledger WHERE id = v_req.reverses_ledger_id;
    -- The reversal is booked against the founder of the ORIGINAL row, so that
    -- founder's balance is cancelled out correctly. reverses_id is UNIQUE, so a
    -- row can never be reversed twice.
    INSERT INTO business_ledger (request_id, founder_id, entry_date, type, direction, amount,
                                 category, note, upi_id, account_no, ifsc, approved_by, reverses_id)
    VALUES (v_req.id, v_orig.founder_id, v_req.entry_date, v_req.type, v_req.direction, v_req.amount,
            v_req.category, v_req.note, v_req.upi_id, v_req.account_no, v_req.ifsc, v_approvers, v_orig.id);
  ELSE
    INSERT INTO business_ledger (request_id, founder_id, entry_date, type, direction, amount,
                                 category, note, upi_id, account_no, ifsc, approved_by)
    VALUES (v_req.id, v_req.requester_id, v_req.entry_date, v_req.type, v_req.direction, v_req.amount,
            v_req.category, v_req.note, v_req.upi_id, v_req.account_no, v_req.ifsc, v_approvers);
    UPDATE personal_entries SET status = 'POSTED', updated_at = NOW() WHERE id = v_req.personal_entry_id;
  END IF;

  UPDATE ledger_requests SET status = 'APPROVED', resolved_at = NOW() WHERE id = p_request_id;

  INSERT INTO ledger_audit_log (actor_id, action, entity, entity_id)
  VALUES (p_founder_id, 'POSTED_TO_BUSINESS_LEDGER', 'ledger_request', p_request_id);

  RETURN 'APPROVED';
END;
$$;

-- Only the service role may call these.
REVOKE ALL ON FUNCTION expire_stale_ledger_requests(INT)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION submit_reversal_request(UUID, UUID, TEXT)         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION cancel_ledger_request(UUID, UUID)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION remind_ledger_request(UUID, UUID)                 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION decide_ledger_request(UUID, UUID, TEXT, TEXT)     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_stale_ledger_requests(INT)              TO service_role;
GRANT EXECUTE ON FUNCTION submit_reversal_request(UUID, UUID, TEXT)      TO service_role;
GRANT EXECUTE ON FUNCTION cancel_ledger_request(UUID, UUID)              TO service_role;
GRANT EXECUTE ON FUNCTION remind_ledger_request(UUID, UUID)              TO service_role;
GRANT EXECUTE ON FUNCTION decide_ledger_request(UUID, UUID, TEXT, TEXT)  TO service_role;
